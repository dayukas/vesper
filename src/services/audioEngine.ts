import type { EQSettings, LoudnessMode, Track } from '../types/music';
import { resolveWebAudioStreamUrl, sweepValueToFilter } from '../utils/labsMixer';
import {
  buildSilentKeepAliveWavDataUri,
  setNavigatorAudioSession,
} from '../utils/backgroundAudio';
import { isTauriDesktopRuntime } from '../utils/desktopUpdater';

export const LOUDNESS_GAIN_MULTIPLIER: Record<LoudnessMode, number> = {
  off: 1.0,
  quiet: 0.562, // -5 dB relative to normal (-19 LUFS)
  normal: 0.891, // -14 LUFS baseline headroom (-1 dBTP)
  loud: 1.0, // -11 LUFS with limiter engaged
};

interface AudioSlot {
  audio: HTMLAudioElement;
  source: MediaElementAudioSourceNode | null;
  gain: GainNode | null;
  url: string | null;
}

/**
 * Dual-slot Web Audio engine with genuine gapless prefetching & overlapping crossfades.
 * Two Web Audio-connected HTMLAudioElements (Slot A / Slot B) alternate so the next
 * queued song pre-buffers straight into the idle deck and crossfades with sample-accurate
 * linear/equal-power gain ramps — zero silent gaps or click pops between tracks.
 */
class VesperAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bassFilter: BiquadFilterNode | null = null;
  private midFilter: BiquadFilterNode | null = null;
  private trebleFilter: BiquadFilterNode | null = null;
  private lowPassFilter: BiquadFilterNode | null = null;
  private sweepFilter: BiquadFilterNode | null = null;
  private widthSplitter: ChannelSplitterNode | null = null;
  private widthMerger: ChannelMergerNode | null = null;
  private widthMidL: GainNode | null = null;
  private widthMidR: GainNode | null = null;
  private widthSideGainL: GainNode | null = null;
  private widthSideGainR: GainNode | null = null;
  private tapeDrive: WaveShaperNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedbackGain: GainNode | null = null;
  private delayWetGain: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private loudnessLimiter: DynamicsCompressorNode | null = null;

  private slots: [AudioSlot | null, AudioSlot | null] = [null, null];
  private activeSlotIdx: 0 | 1 = 0;
  private slotPauseTimer: number | null = null;
  private fallbackAudio: HTMLAudioElement | null = null;
  private fallbackFadeRaf: number | null = null;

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
  private stereoWidth = 1;
  private activeSourceUrl: string | null = null;
  private prefetchedUrl: string | null = null;
  private usingCorsBypass = false;
  private errorHandler: ((message: string, options?: { fatal?: boolean }) => void) | null = null;
  private endedHandler: (() => void) | null = null;
  private autoplayBlockedHandler: ((track: Track) => void) | null = null;
  private backgroundEnabled = true;
  private keepAliveAudio: HTMLAudioElement | null = null;
  private visibilityBound = false;
  private unlockBound = false;
  private playAttemptToken = 0;
  private stallWatchdogTimer: number | null = null;

  public setCallbacks(callbacks: {
    onError?: (message: string, options?: { fatal?: boolean }) => void;
    onEnded?: () => void;
    onAutoplayBlocked?: (track: Track) => void;
  }) {
    this.errorHandler = callbacks.onError ?? null;
    this.endedHandler = callbacks.onEnded ?? null;
    this.autoplayBlockedHandler = callbacks.onAutoplayBlocked ?? null;
  }

  private clearStallWatchdog() {
    if (this.stallWatchdogTimer !== null) {
      window.clearTimeout(this.stallWatchdogTimer);
      this.stallWatchdogTimer = null;
    }
  }

  private isAbortError(err: unknown): boolean {
    return err instanceof Error && err.name === 'AbortError';
  }

  private armStallWatchdog(
    el: HTMLAudioElement,
    attemptToken: number,
    timeoutMs: number,
    onStall: () => void
  ) {
    this.clearStallWatchdog();
    const initialTime = Number.isFinite(el.currentTime) ? el.currentTime : 0;
    const clearIfPlaying = () => {
      if (this.playAttemptToken !== attemptToken) return;
      this.clearStallWatchdog();
      el.removeEventListener('playing', clearIfPlaying);
      el.removeEventListener('timeupdate', onProgress);
    };
    const onProgress = () => {
      if (this.playAttemptToken !== attemptToken) {
        el.removeEventListener('timeupdate', onProgress);
        return;
      }
      if (el.currentTime > initialTime + 0.08) {
        clearIfPlaying();
      }
    };
    el.addEventListener('playing', clearIfPlaying, { once: true });
    el.addEventListener('timeupdate', onProgress);

    this.stallWatchdogTimer = window.setTimeout(() => {
      el.removeEventListener('playing', clearIfPlaying);
      el.removeEventListener('timeupdate', onProgress);
      this.stallWatchdogTimer = null;
      if (this.playAttemptToken !== attemptToken || !this.isPlaying) return;
      const stillStuck = el.readyState < 3 || el.currentTime <= initialTime + 0.02;
      if (stillStuck) {
        onStall();
      }
    }, timeoutMs);
  }

  public setBackgroundPlaybackEnabled(enabled: boolean) {
    this.backgroundEnabled = enabled;
    setNavigatorAudioSession(enabled ? 'playback' : 'auto');
    if (!enabled) {
      this.stopKeepAliveSession();
    } else if (this.isPlaying) {
      this.bindBackgroundListeners();
      this.ensureKeepAliveSession();
    }
  }

  public holdBackgroundSessionForExternalResolve(hold: boolean) {
    if (!this.backgroundEnabled) return;
    if (hold) {
      setNavigatorAudioSession('playback');
      this.ensureKeepAliveSession();
    } else if (!this.isPlaying) {
      this.stopKeepAliveSession();
    }
  }

  private configureAudioElementForMobile(audio: HTMLAudioElement) {
    audio.preload = 'auto';
    audio.setAttribute('playsinline', 'true');
    audio.setAttribute('webkit-playsinline', 'true');
    audio.setAttribute('x-webkit-airplay', 'allow');
    try {
      (audio as HTMLAudioElement & { disableRemotePlayback?: boolean }).disableRemotePlayback = false;
    } catch {
      // Ignore read-only environments
    }
  }

  private ensureKeepAliveSession() {
    // Desktop WebView2 runs natively without mobile OS audio suspension;
    // avoid competing silent <audio>.play() calls against real track playback.
    if (typeof window === 'undefined' || !this.backgroundEnabled || isTauriDesktopRuntime()) {
      return;
    }
    try {
      if (!this.keepAliveAudio) {
        const el = new Audio(buildSilentKeepAliveWavDataUri());
        el.loop = true;
        el.volume = 0.001;
        this.configureAudioElementForMobile(el);
        this.keepAliveAudio = el;
      }
      if (this.keepAliveAudio.paused) {
        this.keepAliveAudio.play().catch(() => {});
      }
    } catch {
      // Ignore keep-alive setup errors
    }
  }

  private stopKeepAliveSession() {
    if (this.keepAliveAudio) {
      try {
        this.keepAliveAudio.pause();
      } catch {
        // Ignore pause errors
      }
    }
  }

  private bindBackgroundListeners() {
    if (typeof document === 'undefined') return;
    if (!this.unlockBound) {
      this.unlockBound = true;
      const unlockAudioContext = () => {
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
      };
      document.addEventListener('pointerdown', unlockAudioContext, { passive: true });
      document.addEventListener('keydown', unlockAudioContext, { passive: true });
    }
    if (this.visibilityBound) return;
    this.visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (!this.backgroundEnabled || !this.isPlaying) return;
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.activeSourceUrl) {
        const activeEl = this.usingCorsBypass
          ? this.fallbackAudio
          : this.slots[this.activeSlotIdx]?.audio;
        if (activeEl && activeEl.paused && !activeEl.ended) {
          activeEl.play().catch(() => {});
        }
      }
    });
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

      // Mid-Side stereo width matrix (unity at stereoWidth = 1)
      this.widthSplitter = this.ctx.createChannelSplitter(2);
      this.widthMerger = this.ctx.createChannelMerger(2);
      this.widthMidL = this.ctx.createGain();
      this.widthMidR = this.ctx.createGain();
      const invertRForSide = this.ctx.createGain();
      invertRForSide.gain.value = -1;
      const sideBus = this.ctx.createGain();
      sideBus.gain.value = 0.5;
      this.widthSideGainL = this.ctx.createGain();
      this.widthSideGainR = this.ctx.createGain();
      const midBus = this.ctx.createGain();
      midBus.gain.value = 0.5;

      this.widthMidL.gain.value = 1;
      this.widthMidR.gain.value = 1;
      this.widthSideGainL.gain.value = this.stereoWidth;
      this.widthSideGainR.gain.value = -this.stereoWidth;

      this.sweepFilter.connect(this.widthSplitter);
      // Mid = 0.5 * (L + R)
      this.widthSplitter.connect(this.widthMidL, 0);
      this.widthSplitter.connect(this.widthMidR, 1);
      this.widthMidL.connect(midBus);
      this.widthMidR.connect(midBus);
      midBus.connect(this.widthMerger, 0, 0);
      midBus.connect(this.widthMerger, 0, 1);

      // Side = 0.5 * width * (L - R)
      this.widthSplitter.connect(sideBus, 0);
      this.widthSplitter.connect(invertRForSide, 1);
      invertRForSide.connect(sideBus);
      sideBus.connect(this.widthSideGainL);
      sideBus.connect(this.widthSideGainR);
      this.widthSideGainL.connect(this.widthMerger, 0, 0);
      this.widthSideGainR.connect(this.widthMerger, 0, 1);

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

      this.bassFilter.connect(this.midFilter);
      this.midFilter.connect(this.trebleFilter);
      this.trebleFilter.connect(this.tapeDrive);
      this.tapeDrive.connect(this.lowPassFilter);
      this.lowPassFilter.connect(this.sweepFilter);

      // Parallel dry + wet reverb + delay send feeding into loudness limiter -> analyser -> destination
      this.widthMerger.connect(this.dryGain);
      this.dryGain.connect(this.loudnessLimiter);
      this.widthMerger.connect(this.convolver);
      this.convolver.connect(this.wetGain);
      this.wetGain.connect(this.loudnessLimiter);
      this.widthMerger.connect(this.delayNode);
      this.delayWetGain.connect(this.loudnessLimiter);

      this.loudnessLimiter.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.masterGain.connect(this.bassFilter);
      this.applyEq();
      this.applyLabNodes();
      this.applyLoudnessLimiter();

      this.ctx.onstatechange = () => {
        if (this.backgroundEnabled && this.isPlaying && this.ctx?.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
      };
      return this.ctx;
    } catch {
      return null;
    }
  }

  private ensureSlot(idx: 0 | 1): AudioSlot | null {
    if (typeof window === 'undefined') return null;
    const ctx = this.ensureContext();
    let slot = this.slots[idx];
    if (!slot) {
      const audio = new Audio();
      this.configureAudioElementForMobile(audio);
      audio.crossOrigin = 'anonymous';
      audio.addEventListener('ended', () => {
        if (this.activeSlotIdx === idx && !this.usingCorsBypass && !this.currentTrack?.isLive) {
          this.endedHandler?.();
        }
      });
      slot = { audio, source: null, gain: null, url: null };
      this.slots[idx] = slot;
    }
    if (ctx && this.bassFilter && !slot.source) {
      try {
        slot.gain = ctx.createGain();
        slot.gain.gain.value = idx === this.activeSlotIdx && !this.muted ? this.getEffectiveGain() : 0;
        slot.source = ctx.createMediaElementSource(slot.audio);
        slot.source.connect(slot.gain);
        slot.gain.connect(this.bassFilter);
      } catch {
        // Element may already be attached
      }
    }
    return slot;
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
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const white = (seed / 0xffffffff) * 2 - 1;
        const env = Math.pow(1 - i / length, decay);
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
    if (this.widthSideGainL && this.widthSideGainR) {
      const w = Math.max(0, Math.min(1.5, this.stereoWidth));
      this.widthSideGainL.gain.setTargetAtTime(w, now, 0.02);
      this.widthSideGainR.gain.setTargetAtTime(-w, now, 0.02);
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
    const applyPitchFlag = (el: HTMLAudioElement | null | undefined) => {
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
    applyPitchFlag(this.slots[0]?.audio);
    applyPitchFlag(this.slots[1]?.audio);
    applyPitchFlag(this.fallbackAudio);
  }

  private getEffectiveGain(): number {
    return Math.max(0, Math.min(1, this.volume * (LOUDNESS_GAIN_MULTIPLIER[this.loudnessMode] ?? 1)));
  }

  private applyLoudnessLimiter() {
    if (!this.loudnessLimiter) return;
    if (this.loudnessMode === 'loud') {
      this.loudnessLimiter.threshold.value = -1;
      this.loudnessLimiter.ratio.value = 20;
    } else {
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

  private clearPendingSlotCleanup() {
    if (this.slotPauseTimer !== null) {
      window.clearTimeout(this.slotPauseTimer);
      this.slotPauseTimer = null;
    }
    if (this.fallbackFadeRaf !== null) {
      window.cancelAnimationFrame(this.fallbackFadeRaf);
      this.fallbackFadeRaf = null;
    }
  }

  private rampGainNode(gainNode: GainNode | null, from: number, to: number, fadeSec: number) {
    if (!gainNode || !this.ctx) return;
    const now = this.ctx.currentTime;
    try {
      gainNode.gain.cancelScheduledValues(now);
      if (fadeSec <= 0.03) {
        gainNode.gain.setValueAtTime(to, now);
      } else {
        gainNode.gain.setValueAtTime(from, now);
        gainNode.gain.linearRampToValueAtTime(to, now + fadeSec);
      }
    } catch {
      gainNode.gain.value = to;
    }
  }

  private rampFallbackElement(el: HTMLAudioElement, targetVol: number, fadeSec: number) {
    if (this.fallbackFadeRaf !== null) {
      window.cancelAnimationFrame(this.fallbackFadeRaf);
      this.fallbackFadeRaf = null;
    }
    const clampedTarget = this.muted ? 0 : Math.max(0, Math.min(1, targetVol));
    if (fadeSec <= 0.05 || clampedTarget === 0) {
      el.volume = clampedTarget;
      return;
    }
    const durationMs = Math.min(fadeSec, 3) * 1000;
    const start = performance.now();
    el.volume = 0.01;
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / durationMs);
      el.volume = this.muted ? 0 : clampedTarget * p;
      if (p < 1) {
        this.fallbackFadeRaf = window.requestAnimationFrame(step);
      } else {
        this.fallbackFadeRaf = null;
      }
    };
    this.fallbackFadeRaf = window.requestAnimationFrame(step);
  }

  private applyStartSec(
    el: HTMLAudioElement,
    startSec: number,
    durationFallback: number | undefined,
    isStillValid: () => boolean
  ) {
    const performSeek = () => {
      if (!isStillValid()) return;
      const maxDur =
        Number.isFinite(el.duration) && el.duration > 0
          ? el.duration
          : durationFallback && durationFallback > 0
          ? durationFallback
          : undefined;
      const target =
        maxDur !== undefined ? Math.max(0, Math.min(startSec, Math.max(0, maxDur - 0.25))) : Math.max(0, startSec);
      try {
        el.currentTime = target;
      } catch {
        // Ignore browser seek rejection
      }
    };
    if (el.readyState >= 1) {
      performSeek();
      return;
    }
    el.addEventListener('loadedmetadata', performSeek, { once: true });
  }

  private playWithoutCorsFallback(track: Track, mediaUrl: string, startSec: number) {
    if (!this.isPlaying || this.currentTrack?.id !== track.id) return;
    const attemptToken = ++this.playAttemptToken;
    this.clearStallWatchdog();
    this.usingCorsBypass = true;
    this.clearPendingSlotCleanup();
    this.slots[0]?.audio.pause();
    this.slots[1]?.audio.pause();

    if (!this.fallbackAudio) {
      this.fallbackAudio = new Audio();
      this.configureAudioElementForMobile(this.fallbackAudio);
      this.fallbackAudio.addEventListener('ended', () => {
        if (this.usingCorsBypass && !this.currentTrack?.isLive) {
          this.endedHandler?.();
        }
      });
    }
    let resolvedMediaUrl = mediaUrl;
    try {
      resolvedMediaUrl = new URL(mediaUrl, window.location.href).href;
    } catch {
      resolvedMediaUrl = mediaUrl;
    }
    const isSameSrc = this.fallbackAudio.src === resolvedMediaUrl;
    const needsReload =
      !isSameSrc ||
      Boolean(this.fallbackAudio.error) ||
      this.fallbackAudio.readyState === 0;
    if (!isSameSrc) {
      this.fallbackAudio.src = mediaUrl;
    } else if (needsReload) {
      try {
        this.fallbackAudio.load();
      } catch {
        // Ignore reload errors
      }
    }
    this.fallbackAudio.playbackRate = this.playbackRate;
    this.applyLabNodes();
    if (!track.isLive && Number.isFinite(startSec) && startSec >= 0) {
      this.applyStartSec(
        this.fallbackAudio,
        startSec,
        track.durationSec,
        () => this.usingCorsBypass && this.currentTrack?.id === track.id
      );
    }
    this.rampFallbackElement(
      this.fallbackAudio,
      this.getEffectiveGain(),
      track.isLive ? 0 : Math.min(this.crossfadeSec, 1.5)
    );
    this.fallbackAudio.onerror = () => {
      if (this.playAttemptToken === attemptToken && this.isPlaying && this.currentTrack?.id === track.id) {
        this.clearStallWatchdog();
        this.errorHandler?.(`Couldn't stream "${track.title}". Try another source or skip ahead.`, {
          fatal: true,
        });
      }
    };
    this.armStallWatchdog(this.fallbackAudio, attemptToken, 8500, () => {
      this.errorHandler?.(`"${track.title}" took too long to buffer. Press Play to retry.`, {
        fatal: true,
      });
    });
    this.fallbackAudio.play().catch((err) => {
      if (this.isAbortError(err)) return;
      if (this.playAttemptToken === attemptToken && this.isPlaying && this.currentTrack?.id === track.id) {
        this.clearStallWatchdog();
        const isBlocked = err instanceof Error && err.name === 'NotAllowedError';
        if (isBlocked) {
          this.autoplayBlockedHandler?.(track);
        }
        const msg = isBlocked
          ? 'Click Play again to start audio in this browser.'
          : `Stream unavailable for "${track.title}".`;
        this.errorHandler?.(msg, { fatal: true });
      }
    });
  }

  public play(
    track: Track,
    startSec = 0,
    options?: { crossfade?: boolean; crossfadeDurationSec?: number }
  ) {
    const prevTrack = this.currentTrack;
    const wasPlaying = this.isPlaying;
    this.currentTrack = track;
    this.isPlaying = true;
    if (this.backgroundEnabled) {
      setNavigatorAudioSession('playback');
      this.bindBackgroundListeners();
      this.ensureKeepAliveSession();
    }
    const rawMediaUrl = track.blobUrl || track.streamUrl || null;
    const mediaUrl = rawMediaUrl ? resolveWebAudioStreamUrl(rawMediaUrl) : null;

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

      const curSlot = this.ensureSlot(this.activeSlotIdx);
      const idleIdx: 0 | 1 = this.activeSlotIdx === 0 ? 1 : 0;

      // Fast resume on same URL if already loaded in current slot
      if (
        curSlot &&
        curSlot.url === mediaUrl &&
        prevTrack?.id === track.id &&
        startSec === 0
      ) {
        const attemptToken = ++this.playAttemptToken;
        if (curSlot.audio.error || curSlot.audio.readyState === 0) {
          try {
            curSlot.audio.load();
          } catch {
            // Ignore reload errors
          }
        }
        const effective = this.muted ? 0 : this.getEffectiveGain();
        this.rampGainNode(curSlot.gain, effective, effective, 0.04);
        curSlot.audio.playbackRate = this.playbackRate;
        this.applyLabNodes();
        this.armStallWatchdog(curSlot.audio, attemptToken, 5500, () => {
          this.playWithoutCorsFallback(track, mediaUrl, 0);
        });
        curSlot.audio.play().catch((err) => {
          if (this.isAbortError(err) || this.playAttemptToken !== attemptToken) return;
          if (err instanceof Error && err.name === 'NotAllowedError') {
            this.clearStallWatchdog();
            this.autoplayBlockedHandler?.(track);
            this.errorHandler?.('Browser blocked autoplay — press Play again.', { fatal: true });
          } else {
            this.playWithoutCorsFallback(track, mediaUrl, 0);
          }
        });
        return;
      }

      // Same URL seek / replay
      if (curSlot && curSlot.url === mediaUrl && prevTrack?.id === track.id) {
        const attemptToken = ++this.playAttemptToken;
        if (curSlot.audio.error || curSlot.audio.readyState === 0) {
          try {
            curSlot.audio.load();
          } catch {
            // Ignore reload errors
          }
        }
        curSlot.audio.playbackRate = this.playbackRate;
        this.applyLabNodes();
        if (!track.isLive && Number.isFinite(startSec) && startSec >= 0) {
          this.applyStartSec(
            curSlot.audio,
            startSec,
            track.durationSec,
            () => !this.usingCorsBypass && this.currentTrack?.id === track.id && curSlot.url === mediaUrl
          );
        }
        const effective = this.muted ? 0 : this.getEffectiveGain();
        this.rampGainNode(curSlot.gain, effective, effective, 0.05);
        this.armStallWatchdog(curSlot.audio, attemptToken, 5500, () => {
          this.playWithoutCorsFallback(track, mediaUrl, startSec);
        });
        curSlot.audio.play().catch((err) => {
          if (this.isAbortError(err) || this.playAttemptToken !== attemptToken) return;
          if (err instanceof Error && err.name === 'NotAllowedError') {
            this.clearStallWatchdog();
            this.autoplayBlockedHandler?.(track);
            this.errorHandler?.('Browser blocked autoplay — press Play again.', { fatal: true });
          } else {
            this.playWithoutCorsFallback(track, mediaUrl, startSec);
          }
        });
        return;
      }

      // Alternate into the idle deck so prefetched tracks play with 0ms re-fetch and allow true overlapping crossfades
      const nextSlot = this.ensureSlot(idleIdx);
      if (!nextSlot || !curSlot) {
        this.playWithoutCorsFallback(track, mediaUrl, startSec);
        return;
      }

      this.clearPendingSlotCleanup();

      const oldActiveIdx = this.activeSlotIdx;
      const oldSlot = this.slots[oldActiveIdx];
      this.activeSlotIdx = idleIdx;
      this.activeSourceUrl = mediaUrl;
      if (this.prefetchedUrl === mediaUrl) {
        this.prefetchedUrl = null;
      }

      if (nextSlot.url !== mediaUrl) {
        nextSlot.url = mediaUrl;
        nextSlot.audio.src = mediaUrl;
      } else if (nextSlot.audio.currentTime > 0 && startSec === 0) {
        try {
          nextSlot.audio.currentTime = 0;
        } catch {
          // Ignore seek before metadata
        }
      }

      nextSlot.audio.muted = false;
      nextSlot.audio.volume = 1;
      nextSlot.audio.playbackRate = this.playbackRate;
      this.applyLabNodes();
      if (!track.isLive && Number.isFinite(startSec) && startSec > 0) {
        this.applyStartSec(
          nextSlot.audio,
          startSec,
          track.durationSec,
          () => !this.usingCorsBypass && this.currentTrack?.id === track.id && nextSlot.url === mediaUrl
        );
      }

      const oldWasAudible = Boolean(
        wasPlaying && oldSlot && !oldSlot.audio.paused && oldSlot.url && !track.isLive
      );
      const pageHidden = typeof document !== 'undefined' && document.hidden;
      const requestedFade =
        typeof options?.crossfadeDurationSec === 'number'
          ? options.crossfadeDurationSec
          : this.crossfadeSec;
      const fadeSec =
        track.isLive || pageHidden
          ? 0.04
          : options?.crossfade && oldWasAudible
          ? Math.max(0.5, Math.min(12, requestedFade))
          : oldWasAudible
          ? Math.min(0.25, Math.max(0.08, requestedFade * 0.25))
          : 0.04;

      const targetGain = this.muted ? 0 : this.getEffectiveGain();

      if (oldWasAudible && oldSlot && !pageHidden) {
        const startOldGain = oldSlot.gain?.gain.value ?? targetGain;
        this.rampGainNode(oldSlot.gain, startOldGain, 0, fadeSec);
        this.slotPauseTimer = window.setTimeout(() => {
          oldSlot.audio.pause();
          this.slotPauseTimer = null;
        }, Math.round((fadeSec + 0.08) * 1000));
      } else if (oldSlot) {
        oldSlot.audio.pause();
        this.rampGainNode(oldSlot.gain, 0, 0, 0);
      }

      this.rampGainNode(
        nextSlot.gain,
        fadeSec > 0.1 ? 0.001 : targetGain,
        targetGain,
        fadeSec
      );

      const attemptToken = ++this.playAttemptToken;
      if (nextSlot.audio.error) {
        try {
          nextSlot.audio.load();
        } catch {
          // Ignore reload errors
        }
      }

      nextSlot.audio.onerror = () => {
        if (
          this.playAttemptToken === attemptToken &&
          this.isPlaying &&
          this.currentTrack?.id === track.id &&
          this.activeSlotIdx === idleIdx &&
          !this.usingCorsBypass
        ) {
          this.playWithoutCorsFallback(track, mediaUrl, startSec);
        }
      };

      this.armStallWatchdog(nextSlot.audio, attemptToken, 5500, () => {
        if (
          this.isPlaying &&
          this.currentTrack?.id === track.id &&
          this.activeSlotIdx === idleIdx &&
          !this.usingCorsBypass
        ) {
          this.playWithoutCorsFallback(track, mediaUrl, startSec);
        }
      });

      nextSlot.audio.play().catch((err) => {
        if (this.isAbortError(err) || this.playAttemptToken !== attemptToken) return;
        if (
          this.isPlaying &&
          this.currentTrack?.id === track.id &&
          this.activeSlotIdx === idleIdx &&
          !this.usingCorsBypass
        ) {
          if (err instanceof Error && err.name === 'NotAllowedError') {
            this.clearStallWatchdog();
            this.autoplayBlockedHandler?.(track);
            this.errorHandler?.('Browser blocked autoplay — press Play again.', { fatal: true });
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
    this.clearStallWatchdog();
    this.clearPendingSlotCleanup();
    this.slots[0]?.audio.pause();
    this.slots[1]?.audio.pause();
    if (this.fallbackAudio) this.fallbackAudio.pause();
    this.startSynthForTrack(track);
  }

  public pause() {
    this.isPlaying = false;
    this.playAttemptToken += 1;
    this.clearStallWatchdog();
    this.clearPendingSlotCleanup();
    this.stopSynth();
    this.slots[0]?.audio.pause();
    this.slots[1]?.audio.pause();
    if (this.fallbackAudio) this.fallbackAudio.pause();
    this.stopKeepAliveSession();
  }

  /** Halt internal HTMLAudio/WebAudio playback when handing off to the official YouTube IFrame Player. */
  public suspendForExternalPlayer() {
    this.pause();
    this.activeSourceUrl = null;
    this.usingCorsBypass = false;
  }

  public seek(sec: number) {
    if (!this.activeSourceUrl || this.currentTrack?.isLive) return;
    const targetEl = this.usingCorsBypass
      ? this.fallbackAudio
      : this.slots[this.activeSlotIdx]?.audio;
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
    const el = this.usingCorsBypass
      ? this.fallbackAudio
      : this.slots[this.activeSlotIdx]?.audio;
    if (!el || !Number.isFinite(el.currentTime)) return null;
    return el.currentTime;
  }

  public hasRealMedia(): boolean {
    return Boolean(this.activeSourceUrl);
  }

  public canSeamlessCrossfade(): boolean {
    return Boolean(
      this.activeSourceUrl &&
        !this.usingCorsBypass &&
        !this.currentTrack?.isLive &&
        this.slots[this.activeSlotIdx]?.gain
    );
  }

  /**
   * Warm the next queued track directly inside the inactive audio slot (~20s before end)
   * so advancing triggers zero HTTP/decode stall.
   */
  public prefetch(track: Track | null) {
    if (typeof window === 'undefined' || !track || track.isLive || !track.playable) return;
    const rawMediaUrl = track.blobUrl || track.streamUrl || null;
    const mediaUrl = rawMediaUrl ? resolveWebAudioStreamUrl(rawMediaUrl) : null;
    if (!mediaUrl || mediaUrl === this.activeSourceUrl || mediaUrl === this.prefetchedUrl) return;
    try {
      const idleIdx: 0 | 1 = this.activeSlotIdx === 0 ? 1 : 0;
      const idleSlot = this.ensureSlot(idleIdx);
      if (!idleSlot) return;
      // Don't interrupt an active outgoing crossfade tail on the idle slot
      if (!idleSlot.audio.paused && this.slotPauseTimer !== null) return;
      this.prefetchedUrl = mediaUrl;
      idleSlot.url = mediaUrl;
      idleSlot.audio.src = mediaUrl;
      idleSlot.audio.load();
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
    const activeSlot = this.slots[this.activeSlotIdx];
    if (activeSlot?.gain) {
      this.rampGainNode(activeSlot.gain, activeSlot.gain.gain.value, effective, 0.02);
    }
    if (this.fallbackAudio) {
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

  public getCrossfadeSec(): number {
    return this.crossfadeSec;
  }

  public setPlaybackRate(rate: number) {
    const clamped = Number.isFinite(rate) ? Math.max(0.5, Math.min(2, rate)) : 1;
    this.playbackRate = clamped;
    const apply = (el?: HTMLAudioElement | null) => {
      if (!el) return;
      try {
        el.playbackRate = clamped;
      } catch {
        // Ignore before metadata loads
      }
    };
    apply(this.slots[0]?.audio);
    apply(this.slots[1]?.audio);
    apply(this.fallbackAudio);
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
    stereoWidth?: number;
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
    if (typeof params.stereoWidth === 'number' && Number.isFinite(params.stereoWidth)) {
      this.stereoWidth = Math.max(0, Math.min(1.5, params.stereoWidth));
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
