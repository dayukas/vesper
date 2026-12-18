import type { EQSettings, Track } from '../types/music';

/**
 * Decoupled audio engine abstraction.
 * In Tauri v2, swap this implementation for a Rust rodio/symphonia/cpal bridge
 * while keeping React transport controls identical.
 */
class VesperAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bassFilter: BiquadFilterNode | null = null;
  private midFilter: BiquadFilterNode | null = null;
  private trebleFilter: BiquadFilterNode | null = null;
  private activeOscs: OscillatorNode[] = [];
  private chordTimer: number | null = null;
  private htmlAudio: HTMLAudioElement | null = null;
  private volume = 0.72;
  private muted = false;
  private eq: EQSettings = { enabled: true, preset: 'Warm', bassDb: 2, midDb: 0, trebleDb: 1.5 };
  private isPlaying = false;
  private currentTrack: Track | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume * 0.08;

      this.bassFilter.connect(this.midFilter);
      this.midFilter.connect(this.trebleFilter);
      this.trebleFilter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
      this.applyEq();
      return this.ctx;
    } catch {
      return null;
    }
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
    if (!ctx || !this.bassFilter) return;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const root = track.synthRootHz ?? 130.81;
    // Soft minor-9th nocturnal chord voicing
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
        if (!this.ctx || !this.bassFilter) return;
        const osc = this.ctx.createOscillator();
        const noteGain = this.ctx.createGain();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.value = root * mult * ratio;
        const now = this.ctx.currentTime;
        noteGain.gain.setValueAtTime(0.001, now);
        noteGain.gain.linearRampToValueAtTime(idx === 0 ? 0.45 : 0.16, now + 0.8);
        noteGain.gain.exponentialRampToValueAtTime(0.001, now + 4.4);
        osc.connect(noteGain);
        noteGain.connect(this.bassFilter);
        osc.start(now);
        this.activeOscs.push(osc);
      });
    };

    playChord();
    this.chordTimer = window.setInterval(playChord, 4200);
  }

  public play(track: Track, startSec = 0) {
    this.currentTrack = track;
    this.isPlaying = true;

    if (track.blobUrl) {
      this.stopSynth();
      if (!this.htmlAudio) {
        this.htmlAudio = new Audio();
      }
      if (this.htmlAudio.src !== track.blobUrl) {
        this.htmlAudio.src = track.blobUrl;
      }
      this.htmlAudio.currentTime = startSec;
      this.htmlAudio.volume = this.muted ? 0 : this.volume;
      this.htmlAudio.play().catch(() => {});
      return;
    }

    if (this.htmlAudio) {
      this.htmlAudio.pause();
    }
    this.startSynthForTrack(track);
  }

  public pause() {
    this.isPlaying = false;
    this.stopSynth();
    if (this.htmlAudio) {
      this.htmlAudio.pause();
    }
  }

  public seek(sec: number) {
    if (this.currentTrack?.blobUrl && this.htmlAudio) {
      this.htmlAudio.currentTime = Math.max(0, sec);
    }
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain) {
      this.masterGain.gain.value = this.muted ? 0 : this.volume * 0.08;
    }
    if (this.htmlAudio) {
      this.htmlAudio.volume = this.muted ? 0 : this.volume;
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

  public getIsPlaying() {
    return this.isPlaying;
  }
}

export const audioEngine = new VesperAudioEngine();
