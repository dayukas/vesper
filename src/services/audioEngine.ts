import type { EQSettings, LoudnessMode, Track } from '../types/music';
import { sweepValueToFilter } from '../utils/labsMixer';

export const LOUDNESS_GAIN_MULTIPLIER: Record<LoudnessMode, number> = {
  off: 1.0,
  quiet: 0.562, // -5 dB relative to normal (-19 LUFS)
  normal: 0.891, // -14 LUFS baseline headroom (-1 dBTP)
  loud: 1.0, // -11 LUFS with limiter engaged
};

/**
 * Decoupled audio engine abstraction.
 * Routes real HTMLAudioElement streams (local blobs, Audius 320kbps MP3, Jamendo,
 * Radio Browser, iTunes 30s previews) through a real-time 3-band Web Audio EQ chain.
 * Never silently replaces a real stream URL with fake synth beeps on error — it retries
 * without CORS first (for radio servers omitting CORS headers) and notifies the UI if unreachable.
 */
class VesperAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private htmlGain: GainNode | null = null;
  private bassFilter: BiquadFilterNode | null = null;
  private midFilter: BiquadFilterNode | null = null;
  private trebleFilter: BiquadFilterNode | null = null;
  private lowPassFilter: BiquadFilterNode | null = null;
  private sweepFilter: BiquadFilterNode | null = null;
  private tapeDrive: WaveShaperNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedbackGain: GainNode | null = null;
  private delayWetGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private loudnessLimiter: DynamicsCompressorNode | null = null;
  private mediaElementSource: MediaElementAudioSourceNode | null = null;
  private htmlAudio: HTMLAudioElement | null = null;
  private fallbackAudio: HTMLAudioElement | null = null;
  private activeOscs: OscillatorNode[] = [];
  private chordTimer: number | null = null;
  private volume = 0.72;
  private muted = false;
  private eq: EQSettings = { enabled: true, preset: 'Warm', bassDb: 2, midDb: 0, trebleDb: 1.5 };
  private loudnessMode: LoudnessMode = 'normal';
  private isPlaying = false;
  private currentTrack: Track | null = null;
  private crossfadeSec = 3;
  private outputDevice = 'System Default Output';
  private wasapiExclusive = false;
  private playbackRate = 1;
  private preservesPitch = true;
  private reverbMix = 0;
  private filterCutoffHz = 20000;
  private filterSweep = 0;
  private delayMix = 0;
  private delayTimeMs = 320;
  private delayFeedback = 0.36;
  private warmth = 0;
  private activeSourceUrl: string | null = null;
  private prefetchAudio: HTMLAudioElement | null = null;
  private prefetchedUrl: string | null = null;
  private usingCorsBypass = false;
  private fadeTimer: number | null = null;
  private errorHandler: ((message: string) => void) | null = null;
  private endedHandler: (() => void) | null = null;

  public setCallbacks(callbacks: {
    onError?: (message: string) => void;
    onEnded?: () => void;
  }) {
    this.errorHandler = callbacks.onError ?? null;
    this.endedHandler = callbacks.onEnded ?? null;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      this.ctx = new AudioCtx();
      this.bassFilter = this.ctx.createBiquadFilter();
      this.bassFilter.type = 'lowshelf';
      this.bassFilter.frequency.value = 180;

      this.midFilter = this.ctx.createBiquadFilter();
      this.midFilter.type = 'peaking';
      this.midFilter.frequency.value = 1000;
      this.midFilter.Q.value = 1.0;

      this.trebleFilter = this.ctx.createBiquadFilter();
      this.trebleFilter.type = 'highshelf';
      this.trebleFilter.frequency.value = 3800;

      this.lowPassFilter = this.ctx.createBiquadFilter();
      this.lowPassFilter.type = 'lowpass';
      this.lowPassFilter.frequency.value = this.filterCutoffHz;
      this.lowPassFilter.Q.value = 0.7;

      // Bipolar DJ Sweep Filter (LPF <- Flat -> HPF)
      this.sweepFilter = this.ctx.createBiquadFilter();
      this.sweepFilter.type = 'lowpass';
      this.sweepFilter.frequency.value = 20000;
      this.sweepFilter.Q.value = 0.7;

      // Analog tape soft-saturation WaveShaper
      this.tapeDrive = this.ctx.createWaveShaper();
      this.tapeDrive.oversample = '2x';
      this.tapeDrive.curve = this.createWarmthCurve(this.warmth);

      // Stereo echo / delay feedback bus
      this.delayNode = this.ctx.createDelay(1.2);
      this.delayNode.delayTime.value = this.delayTimeMs / 1000;
      this.delayFeedbackGain = this.ctx.createGain();
      this.delayFeedbackGain.gain.value = this.delayFeedback;
      this.delayWetGain = this.ctx.createGain();
      this.delayWetGain.gain.value = this.delayMix * 0.65;
      this.delayNode.connect(this.delayFeedbackGain);
      this.delayFeedbackGain.connect(this.delayNode);
      this.delayNode.connect(this.delayWetGain);

      // Procedural stereo hall impulse response for real zero-download reverb
      this.convolver = this.ctx.createConvolver();
      this.convolver.buffer = this.createHallImpulseResponse(this.ctx, 2.2, 2.8);

      this.dryGain = this.ctx.createGain();
      this.wetGain = this.ctx.createGain();

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.78;

      this.loudnessLimiter = this.ctx.createDynamicsCompressor();
      this.loudnessLimiter.knee.value = 0;
      this.loudnessLimiter.ratio.value = 20;
      this.loudnessLimiter.attack.value = 0.005;
      this.loudnessLimiter.release.value = 0.1;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.getEffectiveGain() * 0.08;

      this.htmlGain = this.ctx.createGain();
      this.htmlGain.gain.value = this.muted ? 0 : this.getEffectiveGain();

      this.bassFilter.connect(this.midFilter);
      this.midFilter.connect(this.trebleFilter);
      this.trebleFilter.connect(this.tapeDrive);
      this.tapeDrive.connect(this.lowPassFilter);
      this.lowPassFilter.connect(this.sweepFilter);

      // Parallel dry + wet reverb + delay send feeding into loudness limiter -> analyser -> destination
      this.sweepFilter.connect(this.dryGain);
      this.dryGain.connect(this.loudnessLimiter);
      this.sweepFilter.connect(this.convolver);
      this.convolver.connect(this.wetGain);
      this.wetGain.connect(this.loudnessLimiter);
      this.sweepFilter.connect(this.delayNode);
      this.delayWetGain.connect(this.loudnessLimiter);

      this.loudnessLimiter.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.masterGain.connect(this.bassFilter);
      this.applyEq();
      this.applyLabNodes();
      this.applyLoudnessLimiter();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private ensureCorsAudioConnected(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null;
    const ctx = this.ensureContext();
    if (!this.htmlAudio) {
      this.htmlAudio = new Audio();
      this.htmlAudio.preload = 'auto';
      this.htmlAudio.crossOrigin = 'anonymous';
      this.htmlAudio.addEventListener('ended', () => {
        if (!this.usingCorsBypass && !this.currentTrack?.isLive) {
          this.endedHandler?.();
        }
      });
    }
    if (ctx && this.bassFilter && !this.mediaElementSource) {
      try {
        this.mediaElementSource = ctx.createMediaElementSource(this.htmlAudio);
        if (this.htmlGain) {
          this.mediaElementSource.connect(this.htmlGain);
          this.htmlGain.connect(this.bassFilter);
        } else {
          this.mediaElementSource.connect(this.bassFilter);
        }
      } catch {
        // Element may already be attached
      }
    }
    return this.htmlAudio;
  }

  private applyEq() {
    if (!this.bassFilter || !this.midFilter || !this.trebleFilter) return;
    if (!this.eq.enabled) {
      this.bassFilter.gain.value = 0;
      this.midFilter.gain.value = 0;
      this.trebleFilter.gain.value = 0;
      return;
    }
    this.bassFilter.gain.value = this.eq.bassDb;
    this.midFilter.gain.value = this.eq.midDb;
    this.trebleFilter.gain.value = this.eq.trebleDb;
  }

  private createHallImpulseResponse(
    ctx: AudioContext,
    durationSec: number,
    decay: number
  ): AudioBuffer {
    const rate = ctx.sampleRate;
    const length = Math.max(1, Math.floor(rate * durationSec));
    const impulse = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const channelData = impulse.getChannelData(ch);
      let seed = ch === 0 ? 1234567 : 7654321;
      for (let i = 0; i < length; i++) {
        // Deterministic PRNG so reverb sounds identical and lush every session
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const white = (seed / 0xffffffff) * 2 - 1;
        const env = Math.pow(1 - i / length, decay);
        // Gentle early fade-in prevents harsh initial transient
        const attack = Math.min(1, i / Math.max(1, rate * 0.018));
        channelData[i] = white * env * attack * 0.72;
      }
    }
    return impulse;
  }

  private createWarmthCurve(amount: number): Float32Array<ArrayBuffer> {
    const samples = 512;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const drive = Math.max(0, Math.min(1, amount));
    if (drive < 0.02) {
      for (let i = 0; i < samples; i++) {
        curve[i] = (i * 2) / (samples - 1) - 1;
      }
      return curve;
    }
    const k = drive * 18;
    const norm = Math.tanh(k) || 1;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * k) / norm;
    }
    return curve;
  }

  private applyLabNodes() {
    const now = this.ctx?.currentTime ?? 0;
    if (this.lowPassFilter) {
      this.lowPassFilter.frequency.setTargetAtTime(this.filterCutoffHz, now, 0.02);
    }
    if (this.sweepFilter) {
      const f = sweepValueToFilter(this.filterSweep);
      this.sweepFilter.type = f.type;
      this.sweepFilter.frequency.setTargetAtTime(f.frequency, now, 0.02);
      this.sweepFilter.Q.value = Math.abs(this.filterSweep) > 0.08 ? 1.5 : 0.7;
    }
    if (this.tapeDrive) {
      this.tapeDrive.curve = this.createWarmthCurve(this.warmth);
    }
    if (this.delayNode && this.delayFeedbackGain && this.delayWetGain) {
      this.delayNode.delayTime.setTargetAtTime(this.delayTimeMs / 1000, now, 0.03);
      this.delayFeedbackGain.gain.setTargetAtTime(this.delayFeedback, now, 0.02);
      this.delayWetGain.gain.setTargetAtTime(this.delayMix * 0.65, now, 0.02);
    }
    if (this.dryGain && this.wetGain) {
      const wet = Math.max(0, Math.min(1, this.reverbMix));
      this.dryGain.gain.setTargetAtTime(1 - wet * 0.35, now, 0.02);
      this.wetGain.gain.setTargetAtTime(wet * 0.88, now, 0.02);
    }
    const applyPitchFlag = (el: HTMLAudioElement | null) => {
      if (!el) return;
      const extended = el as HTMLAudioElement & {
        preservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
        mozPreservesPitch?: boolean;
      };
      try {
        extended.preservesPitch = this.preservesPitch;
        extended.webkitPreservesPitch = this.preservesPitch;
        extended.mozPreservesPitch = this.preservesPitch;
      } catch {
        // Ignore unsupported browser flags
      }
    };
    applyPitchFlag(this.htmlAudio);
    applyPitchFlag(this.fallbackAudio);
  }

  private getEffectiveGain(): number {
    return Math.max(0, Math.min(1, this.volume * (LOUDNESS_GAIN_MULTIPLIER[this.loudnessMode] ?? 1)));
  }

  private applyLoudnessLimiter() {
    if (!this.loudnessLimiter) return;
    if (this.loudnessMode === 'loud') {
      // Matches ITU-R BS.1770 Loud target limiter (-1 dB ceiling, 5ms attack, 100ms release)
      this.loudnessLimiter.threshold.value = -1;
      this.loudnessLimiter.ratio.value = 20;
    } else {
      // Effectively bypassed when not in Loud mode
      this.loudnessLimiter.threshold.value = 0;
      this.loudnessLimiter.ratio.value = 1;
    }
  }

  private stopSynth() {
    if (this.chordTimer !== null) {
      window.clearInterval(this.chordTimer);
      this.chordTimer = null;
    }
    for (const osc of this.activeOscs) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Already stopped
      }
    }
    this.activeOscs = [];
  }

  private startSynthForTrack(track: Track) {
    this.stopSynth();
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const root = track.synthRootHz ?? 130.81;
    const ratios = [1, 1.189, 1.498, 2.245];
    let step = 0;
    const progression = [1, 0.891, 0.794, 0.944];

    const playChord = () => {
      for (const osc of this.activeOscs) {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // noop
        }
      }
      this.activeOscs = [];
      const mult = progression[step % progression.length];
      step++;

      ratios.forEach((ratio, idx) => {
        if (!this.ctx || !this.masterGain) return;
        const osc = this.ctx.createOscillator();
        const noteGain = this.ctx.createGain();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.value = root * mult * ratio;
        const now = this.ctx.currentTime;
        noteGain.gain.setValueAtTime(0.001, now);
        noteGain.gain.linearRampToValueAtTime(idx === 0 ? 0.45 : 0.16, now + 0.8);
        noteGain.gain.exponentialRampToValueAtTime(0.001, now + 4.4);
        osc.connect(noteGain);
        noteGain.connect(this.masterGain);
        osc.start(now);
        this.activeOscs.push(osc);
      });
    };

    playChord();
    this.chordTimer = window.setInterval(playChord, 4200);
  }

  private clearFadeTimer() {
    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
  }

  private rampVolume(
    targetEl: HTMLAudioElement | null,
    targetVol: number,
    durationSec: number,
    isWebAudioRouted: boolean
  ) {
    this.clearFadeTimer();
    const clampedTarget = this.muted ? 0 : Math.max(0, Math.min(1, targetVol));
    const apply = (val: number) => {
      if (isWebAudioRouted && this.htmlGain) {
        this.htmlGain.gain.value = val;
        if (targetEl) targetEl.volume = 1;
      } else if (targetEl) {
        targetEl.volume = val;
      }
    };

    if (durationSec <= 0.1 || clampedTarget === 0) {
      apply(clampedTarget);
      return;
    }

    const steps = 10;
    const stepMs = Math.max(30, Math.round((Math.min(durationSec, 2) * 1000) / steps));
    let step = 0;
    apply(0.04);
    this.fadeTimer = window.setInterval(() => {
      step++;
      const nextVol = (step / steps) * clampedTarget;
      apply(this.muted ? 0 : Math.min(clampedTarget, nextVol));
      if (step >= steps) this.clearFadeTimer();
    }, stepMs);
  }

  private playWithoutCorsFallback(track: Track, mediaUrl: string, startSec: number) {
    if (!this.isPlaying || this.currentTrack?.id !== track.id) return;
    this.usingCorsBypass = true;
    if (this.htmlAudio) {
      this.htmlAudio.pause();
    }
    if (!this.fallbackAudio) {
      this.fallbackAudio = new Audio();
      this.fallbackAudio.preload = 'auto';
      this.fallbackAudio.addEventListener('ended', () => {
        if (this.usingCorsBypass && !this.currentTrack?.isLive) {
          this.endedHandler?.();
        }
      });
    }
    if (this.fallbackAudio.src !== mediaUrl) {
      this.fallbackAudio.src = mediaUrl;
    }
    this.fallbackAudio.playbackRate = this.playbackRate;
    this.applyLabNodes();
    if (!track.isLive && Number.isFinite(startSec) && startSec >= 0) {
      try {
        this.fallbackAudio.currentTime = startSec;
      } catch {
        // Ignore until metadata arrives
      }
    }
    this.rampVolume(this.fallbackAudio, this.getEffectiveGain(), track.isLive ? 0 : this.crossfadeSec, false);
    this.fallbackAudio.onerror = () => {
      if (this.isPlaying && this.currentTrack?.id === track.id) {
        this.errorHandler?.(`Couldn't stream "${track.title}". Skipping or try another source.`);
      }
    };
    this.fallbackAudio.play().catch((err) => {
      if (this.isPlaying && this.currentTrack?.id === track.id) {
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Click Play again to start audio in this browser.'
            : `Stream unavailable for "${track.title}".`;
        this.errorHandler?.(msg);
      }
    });
  }

  public play(track: Track, startSec = 0) {
    this.currentTrack = track;
    this.isPlaying = true;
    const mediaUrl = track.blobUrl || track.streamUrl || null;

    if (mediaUrl) {
      this.stopSynth();
      if (this.fallbackAudio) {
        this.fallbackAudio.pause();
      }
      this.usingCorsBypass = false;

      const ctx = this.ensureContext();
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const audio = this.ensureCorsAudioConnected();
      if (!audio) {
        this.playWithoutCorsFallback(track, mediaUrl, startSec);
        return;
      }

      if (this.activeSourceUrl !== mediaUrl) {
        this.activeSourceUrl = mediaUrl;
        audio.src = mediaUrl;
      }
      audio.playbackRate = this.playbackRate;
      this.applyLabNodes();
      if (!track.isLive && Number.isFinite(startSec) && startSec > 0) {
        try {
          audio.currentTime = startSec;
        } catch {
          // Will seek once metadata loads
        }
      }

      const isRouted = Boolean(this.mediaElementSource && this.htmlGain);
      this.rampVolume(audio, this.getEffectiveGain(), track.isLive ? 0 : this.crossfadeSec, isRouted);

      audio.onerror = () => {
        if (this.isPlaying && this.currentTrack?.id === track.id && !this.usingCorsBypass) {
          this.playWithoutCorsFallback(track, mediaUrl, startSec);
        }
      };

      audio.play().catch((err) => {
        if (this.isPlaying && this.currentTrack?.id === track.id && !this.usingCorsBypass) {
          if (err instanceof Error && err.name === 'NotAllowedError') {
            this.errorHandler?.('Browser blocked autoplay — press Play again.');
          } else {
            this.playWithoutCorsFallback(track, mediaUrl, startSec);
          }
        }
      });
      return;
    }

    // Only local sample tracks with no audio file/stream fall back to the ambient synth preview
    this.activeSourceUrl = null;
    this.usingCorsBypass = false;
    this.clearFadeTimer();
    if (this.htmlAudio) this.htmlAudio.pause();
    if (this.fallbackAudio) this.fallbackAudio.pause();
    this.startSynthForTrack(track);
  }

  public pause() {
    this.isPlaying = false;
    this.clearFadeTimer();
    this.stopSynth();
    if (this.htmlAudio) this.htmlAudio.pause();
    if (this.fallbackAudio) this.fallbackAudio.pause();
  }

  /** Halt internal HTMLAudio/WebAudio playback when handing off to the official YouTube IFrame Player. */
  public suspendForExternalPlayer() {
    this.pause();
    this.activeSourceUrl = null;
    this.usingCorsBypass = false;
  }

  public seek(sec: number) {
    if (!this.activeSourceUrl || this.currentTrack?.isLive) return;
    const targetEl = this.usingCorsBypass ? this.fallbackAudio : this.htmlAudio;
    if (targetEl) {
      try {
        targetEl.currentTime = Math.max(0, sec);
      } catch {
        // Ignore seek error while metadata is pending
      }
    }
  }

  /** Returns the real HTMLAudioElement playback position when streaming a real track URL. */
  public getCurrentTime(): number | null {
    if (!this.activeSourceUrl || this.currentTrack?.isLive) return null;
    const el = this.usingCorsBypass ? this.fallbackAudio : this.htmlAudio;
    if (!el || !Number.isFinite(el.currentTime)) return null;
    return el.currentTime;
  }

  public hasRealMedia(): boolean {
    return Boolean(this.activeSourceUrl);
  }

  /**
   * Warm the next queued track's HTTP stream ~15–20s before the current track finishes
   * so advancing feels instant (mirrors the planned Rust byte-range prefetcher).
   */
  public prefetch(track: Track | null) {
    if (typeof window === 'undefined' || !track || track.isLive || !track.playable) return;
    const mediaUrl = track.blobUrl || track.streamUrl || null;
    if (!mediaUrl || mediaUrl === this.activeSourceUrl || mediaUrl === this.prefetchedUrl) return;
    try {
      if (!this.prefetchAudio) {
        this.prefetchAudio = new Audio();
        this.prefetchAudio.preload = 'auto';
        this.prefetchAudio.muted = true;
      }
      this.prefetchedUrl = mediaUrl;
      this.prefetchAudio.src = mediaUrl;
      this.prefetchAudio.load();
    } catch {
      // Ignore prefetch errors silently
    }
  }

  public getPrefetchedUrl(): string | null {
    return this.prefetchedUrl;
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    const effective = this.muted ? 0 : this.getEffectiveGain();
    if (this.masterGain) {
      this.masterGain.gain.value = effective * 0.08;
    }
    if (this.htmlGain) {
      this.clearFadeTimer();
      this.htmlGain.gain.value = effective;
    }
    if (this.fallbackAudio) {
      this.clearFadeTimer();
      this.fallbackAudio.volume = effective;
    }
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    this.setVolume(this.volume);
  }

  public setEq(eq: EQSettings) {
    this.eq = eq;
    this.applyEq();
  }

  public setLoudnessMode(mode: LoudnessMode) {
    this.loudnessMode = mode;
    this.applyLoudnessLimiter();
    this.setVolume(this.volume);
  }

  public getLoudnessMode(): LoudnessMode {
    return this.loudnessMode;
  }

  public setCrossfadeSec(sec: number) {
    this.crossfadeSec = Math.max(0, Math.min(12, sec));
  }

  public setPlaybackRate(rate: number) {
    const clamped = Number.isFinite(rate) ? Math.max(0.5, Math.min(2, rate)) : 1;
    this.playbackRate = clamped;
    if (this.htmlAudio) {
      try {
        this.htmlAudio.playbackRate = clamped;
      } catch {
        // Ignore if element rejects rate before metadata loads
      }
    }
    if (this.fallbackAudio) {
      try {
        this.fallbackAudio.playbackRate = clamped;
      } catch {
        // Ignore if element rejects rate before metadata loads
      }
    }
  }

  public getPlaybackRate(): number {
    return this.playbackRate;
  }

  public setLabEffects(params: {
    reverbMix?: number;
    filterCutoffHz?: number;
    filterSweep?: number;
    delayMix?: number;
    delayTimeMs?: number;
    delayFeedback?: number;
    warmth?: number;
    preservesPitch?: boolean;
  }) {
    if (typeof params.reverbMix === 'number' && Number.isFinite(params.reverbMix)) {
      this.reverbMix = Math.max(0, Math.min(1, params.reverbMix));
    }
    if (typeof params.filterCutoffHz === 'number' && Number.isFinite(params.filterCutoffHz)) {
      this.filterCutoffHz = Math.max(800, Math.min(20000, params.filterCutoffHz));
    }
    if (typeof params.filterSweep === 'number' && Number.isFinite(params.filterSweep)) {
      this.filterSweep = Math.max(-1, Math.min(1, params.filterSweep));
    }
    if (typeof params.delayMix === 'number' && Number.isFinite(params.delayMix)) {
      this.delayMix = Math.max(0, Math.min(1, params.delayMix));
    }
    if (typeof params.delayTimeMs === 'number' && Number.isFinite(params.delayTimeMs)) {
      this.delayTimeMs = Math.max(120, Math.min(650, params.delayTimeMs));
    }
    if (typeof params.delayFeedback === 'number' && Number.isFinite(params.delayFeedback)) {
      this.delayFeedback = Math.max(0, Math.min(0.75, params.delayFeedback));
    }
    if (typeof params.warmth === 'number' && Number.isFinite(params.warmth)) {
      this.warmth = Math.max(0, Math.min(1, params.warmth));
    }
    if (typeof params.preservesPitch === 'boolean') {
      this.preservesPitch = params.preservesPitch;
    }
    this.applyLabNodes();
  }

  public getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.isPlaying || this.usingCorsBypass) return false;
    try {
      this.analyser.getByteFrequencyData(target);
      return true;
    } catch {
      return false;
    }
  }

  public setAudioOutput(device: string, wasapiExclusive: boolean) {
    this.outputDevice = device;
    this.wasapiExclusive = wasapiExclusive;
  }

  public getOutputConfig() {
    return {
      outputDevice: this.outputDevice,
      wasapiExclusive: this.wasapiExclusive,
      loudnessMode: this.loudnessMode,
      crossfadeSec: this.crossfadeSec,
    };
  }

  public getIsPlaying() {
    return this.isPlaying;
  }

  public isEqActiveOnCurrentStream(): boolean {
    return this.eq.enabled && !this.usingCorsBypass;
  }
}

export const audioEngine = new VesperAudioEngine();
