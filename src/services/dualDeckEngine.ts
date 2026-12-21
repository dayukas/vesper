import {
  buildProxiedStreamUrl,
  computeCrossfaderGains,
  resolveWebAudioStreamUrl,
  sweepValueToFilter,
  type CrossfaderCurve,
} from '../utils/labsMixer';

export type DeckId = 'A' | 'B';

export interface DeckEqState {
  lowDb: number;
  midDb: number;
  highDb: number;
  killLow: boolean;
  killMid: boolean;
  killHigh: boolean;
}

export interface DeckSnapshot {
  isPlaying: boolean;
  currentTimeSec: number;
  durationSec: number;
  hasSource: boolean;
  error: string | null;
}

interface InternalDeck {
  audio: HTMLAudioElement | null;
  source: MediaElementAudioSourceNode | null;
  lowFilter: BiquadFilterNode | null;
  midFilter: BiquadFilterNode | null;
  highFilter: BiquadFilterNode | null;
  sweepFilter: BiquadFilterNode | null;
  channelGain: GainNode | null;
  xfaderGain: GainNode | null;
  echoSend: GainNode | null;
  reverbSend: GainNode | null;
  analyser: AnalyserNode | null;
  volume: number;
  rate: number;
  preservesPitch: boolean;
  sweep: number;
  echoAmount: number;
  reverbAmount: number;
  eq: DeckEqState;
  url: string | null;
  rawUrl: string | null;
  triedProxyFallback: boolean;
  isObjectUrl: boolean;
  error: string | null;
  loopStartSec: number | null;
  loopEndSec: number | null;
}

function createHallImpulse(ctx: AudioContext, durationSec = 2.0, decay = 2.7): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * durationSec));
  const buffer = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let seed = ch === 0 ? 4194301 : 8388593;
    for (let i = 0; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      const env = Math.pow(1 - i / length, decay);
      const attack = Math.min(1, i / Math.max(1, rate * 0.016));
      data[i] = white * env * attack * 0.72;
    }
  }
  return buffer;
}

function makeDefaultDeck(): InternalDeck {
  return {
    audio: null,
    source: null,
    lowFilter: null,
    midFilter: null,
    highFilter: null,
    sweepFilter: null,
    channelGain: null,
    xfaderGain: null,
    echoSend: null,
    reverbSend: null,
    analyser: null,
    volume: 0.9,
    rate: 1,
    preservesPitch: true,
    sweep: 0,
    echoAmount: 0,
    reverbAmount: 0,
    eq: {
      lowDb: 0,
      midDb: 0,
      highDb: 0,
      killLow: false,
      killMid: false,
      killHigh: false,
    },
    url: null,
    rawUrl: null,
    triedProxyFallback: false,
    isObjectUrl: false,
    error: null,
    loopStartSec: null,
    loopEndSec: null,
  };
}

/**
 * Dual-Deck Web Audio API DJ mixer engine.
 * Plays two audio tracks simultaneously through independent 3-band EQ + Kill switches,
 * bipolar low-pass/high-pass sweep filters, echo & hall reverb sends, peak meters,
 * and an equal-power / linear / sharp-cut crossfader into a master limiter.
 */
class DualDeckAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterAnalyser: AnalyserNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private delayReturn: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private reverbReturn: GainNode | null = null;
  private crossfaderPos = 0.5;
  private crossfaderCurve: CrossfaderCurve = 'equal-power';
  private masterVolume = 0.85;
  private endedHandler: ((id: DeckId) => void) | null = null;
  private decks: Record<DeckId, InternalDeck> = {
    A: makeDefaultDeck(),
    B: makeDefaultDeck(),
  };

  public setDeckEndedHandler(handler: ((id: DeckId) => void) | null) {
    this.endedHandler = handler;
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
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;

      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -1.5;
      this.limiter.knee.value = 6;
      this.limiter.ratio.value = 12;
      this.limiter.attack.value = 0.004;
      this.limiter.release.value = 0.12;

      this.masterAnalyser = this.ctx.createAnalyser();
      this.masterAnalyser.fftSize = 128;
      this.masterAnalyser.smoothingTimeConstant = 0.78;

      // Shared tempo-syncable Echo / Delay bus
      this.delayNode = this.ctx.createDelay(1.2);
      this.delayNode.delayTime.value = 0.375;
      this.delayFeedback = this.ctx.createGain();
      this.delayFeedback.gain.value = 0.48;
      this.delayReturn = this.ctx.createGain();
      this.delayReturn.gain.value = 0.78;
      this.delayNode.connect(this.delayFeedback);
      this.delayFeedback.connect(this.delayNode);
      this.delayNode.connect(this.delayReturn);
      this.delayReturn.connect(this.masterGain);

      // Shared procedural Hall Reverb bus
      this.convolver = this.ctx.createConvolver();
      this.convolver.buffer = createHallImpulse(this.ctx, 2.0, 2.7);
      this.reverbReturn = this.ctx.createGain();
      this.reverbReturn.gain.value = 0.82;
      this.convolver.connect(this.reverbReturn);
      this.reverbReturn.connect(this.masterGain);

      this.masterGain.connect(this.limiter);
      this.limiter.connect(this.masterAnalyser);
      this.masterAnalyser.connect(this.ctx.destination);
      return this.ctx;
    } catch {
      return null;
    }
  }

  private ensureDeckGraph(id: DeckId): InternalDeck | null {
    const ctx = this.ensureContext();
    const deck = this.decks[id];
    if (!ctx || !this.masterGain) return null;

    if (!deck.audio) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.crossOrigin = 'anonymous';
      audio.addEventListener('error', () => {
        if (!deck.url) return;
        const proxied =
          !deck.isObjectUrl && !deck.triedProxyFallback && deck.rawUrl
            ? buildProxiedStreamUrl(deck.rawUrl)
            : '';
        if (proxied && proxied !== deck.url) {
          const shouldResume = !audio.paused;
          deck.triedProxyFallback = true;
          deck.error = null;
          deck.url = proxied;
          audio.src = proxied;
          audio.load();
          if (shouldResume) {
            void audio.play().catch(() => {});
          }
          return;
        }
        deck.error = 'Audio stream blocked or unavailable for live mixing — try a local MP3/WAV.';
      });
      audio.addEventListener('ended', () => {
        this.endedHandler?.(id);
      });
      audio.addEventListener('timeupdate', () => {
        if (
          deck.loopStartSec !== null &&
          deck.loopEndSec !== null &&
          deck.loopEndSec > deck.loopStartSec + 0.3 &&
          audio.currentTime >= deck.loopEndSec
        ) {
          audio.currentTime = deck.loopStartSec;
        }
      });
      deck.audio = audio;
    }

    if (!deck.source) {
      try {
        deck.lowFilter = ctx.createBiquadFilter();
        deck.lowFilter.type = 'lowshelf';
        deck.lowFilter.frequency.value = 200;

        deck.midFilter = ctx.createBiquadFilter();
        deck.midFilter.type = 'peaking';
        deck.midFilter.frequency.value = 1100;
        deck.midFilter.Q.value = 0.9;

        deck.highFilter = ctx.createBiquadFilter();
        deck.highFilter.type = 'highshelf';
        deck.highFilter.frequency.value = 3600;

        deck.sweepFilter = ctx.createBiquadFilter();
        deck.sweepFilter.type = 'lowpass';
        deck.sweepFilter.frequency.value = 20000;
        deck.sweepFilter.Q.value = 1.1;

        deck.channelGain = ctx.createGain();
        deck.xfaderGain = ctx.createGain();
        deck.echoSend = ctx.createGain();
        deck.reverbSend = ctx.createGain();

        deck.analyser = ctx.createAnalyser();
        deck.analyser.fftSize = 64;
        deck.analyser.smoothingTimeConstant = 0.7;

        deck.source = ctx.createMediaElementSource(deck.audio);
        deck.source.connect(deck.lowFilter);
        deck.lowFilter.connect(deck.midFilter);
        deck.midFilter.connect(deck.highFilter);
        deck.highFilter.connect(deck.sweepFilter);
        deck.sweepFilter.connect(deck.channelGain);
        deck.channelGain.connect(deck.analyser);
        deck.analyser.connect(deck.xfaderGain);
        deck.xfaderGain.connect(this.masterGain);

        if (this.delayNode) {
          deck.sweepFilter.connect(deck.echoSend);
          deck.echoSend.connect(this.delayNode);
        }
        if (this.convolver) {
          deck.sweepFilter.connect(deck.reverbSend);
          deck.reverbSend.connect(this.convolver);
        }

        this.applyDeckParams(id);
        this.applyCrossfader();
      } catch {
        deck.error = 'Could not initialize Web Audio graph for this deck.';
        return null;
      }
    }

    return deck;
  }

  private applyPitchFlag(el: HTMLAudioElement | null, preservesPitch: boolean) {
    if (!el) return;
    const ext = el as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
      mozPreservesPitch?: boolean;
    };
    try {
      ext.preservesPitch = preservesPitch;
      ext.webkitPreservesPitch = preservesPitch;
      ext.mozPreservesPitch = preservesPitch;
    } catch {
      // Unsupported browser flag
    }
  }

  private applyDeckParams(id: DeckId) {
    const deck = this.decks[id];
    const now = this.ctx?.currentTime ?? 0;

    if (deck.lowFilter) {
      const target = deck.eq.killLow ? -44 : deck.eq.lowDb;
      deck.lowFilter.gain.setTargetAtTime(target, now, 0.015);
    }
    if (deck.midFilter) {
      const target = deck.eq.killMid ? -44 : deck.eq.midDb;
      deck.midFilter.gain.setTargetAtTime(target, now, 0.015);
    }
    if (deck.highFilter) {
      const target = deck.eq.killHigh ? -44 : deck.eq.highDb;
      deck.highFilter.gain.setTargetAtTime(target, now, 0.015);
    }
    if (deck.sweepFilter) {
      const filter = sweepValueToFilter(deck.sweep);
      deck.sweepFilter.type = filter.type;
      deck.sweepFilter.frequency.setTargetAtTime(filter.frequency, now, 0.02);
      deck.sweepFilter.Q.value = Math.abs(deck.sweep) > 0.08 ? 1.8 : 0.7;
    }
    if (deck.channelGain) {
      deck.channelGain.gain.setTargetAtTime(deck.volume, now, 0.015);
    }
    if (deck.echoSend) {
      deck.echoSend.gain.setTargetAtTime(deck.echoAmount * 0.75, now, 0.02);
    }
    if (deck.reverbSend) {
      deck.reverbSend.gain.setTargetAtTime(deck.reverbAmount * 0.75, now, 0.02);
    }
    if (deck.audio) {
      try {
        deck.audio.playbackRate = deck.rate;
      } catch {
        // Ignore before metadata loads
      }
      this.applyPitchFlag(deck.audio, deck.preservesPitch);
    }
  }

  private applyCrossfader() {
    const { gainA, gainB } = computeCrossfaderGains(this.crossfaderPos, this.crossfaderCurve);
    const now = this.ctx?.currentTime ?? 0;
    this.decks.A.xfaderGain?.gain.setTargetAtTime(gainA, now, 0.01);
    this.decks.B.xfaderGain?.gain.setTargetAtTime(gainB, now, 0.01);
  }

  public loadDeck(id: DeckId, url: string, options?: { isObjectUrl?: boolean }): boolean {
    const deck = this.ensureDeckGraph(id);
    if (!deck || !deck.audio) return false;
    if (deck.isObjectUrl && deck.url && deck.url !== url) {
      try {
        URL.revokeObjectURL(deck.url);
      } catch {
        // Ignore revoke failure
      }
    }
    const isObj = Boolean(options?.isObjectUrl);
    const resolvedUrl = isObj ? url : resolveWebAudioStreamUrl(url);
    deck.error = null;
    deck.loopStartSec = null;
    deck.loopEndSec = null;
    deck.rawUrl = url;
    deck.url = resolvedUrl;
    deck.triedProxyFallback = resolvedUrl !== url;
    deck.isObjectUrl = isObj;
    deck.audio.src = resolvedUrl;
    deck.audio.load();
    this.applyDeckParams(id);
    return true;
  }

  public async playDeck(id: DeckId): Promise<boolean> {
    const deck = this.ensureDeckGraph(id);
    if (!deck || !deck.audio || !deck.url) return false;
    deck.error = null;
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    try {
      await deck.audio.play();
      return true;
    } catch (err) {
      const proxied =
        !deck.isObjectUrl && !deck.triedProxyFallback && deck.rawUrl
          ? buildProxiedStreamUrl(deck.rawUrl)
          : '';
      if (proxied && proxied !== deck.url && !(err instanceof Error && err.name === 'NotAllowedError')) {
        deck.triedProxyFallback = true;
        deck.url = proxied;
        deck.audio.src = proxied;
        deck.audio.load();
        try {
          await deck.audio.play();
          return true;
        } catch {
          // Fall through to error message
        }
      }
      deck.error = 'Playback blocked — try clicking Play again or pick a local MP3/WAV.';
      return false;
    }
  }

  public pauseDeck(id: DeckId) {
    this.decks[id].audio?.pause();
  }

  public pauseAll() {
    this.decks.A.audio?.pause();
    this.decks.B.audio?.pause();
  }

  public seekDeck(id: DeckId, sec: number) {
    const audio = this.decks[id].audio;
    if (!audio || !Number.isFinite(sec)) return;
    try {
      const dur = Number.isFinite(audio.duration) ? audio.duration : sec;
      audio.currentTime = Math.max(0, Math.min(dur, sec));
    } catch {
      // Ignore seek before metadata ready
    }
  }

  public setDeckLoop(id: DeckId, startSec: number, endSec: number) {
    const deck = this.decks[id];
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec + 0.3) return;
    deck.loopStartSec = Math.max(0, startSec);
    deck.loopEndSec = endSec;
  }

  public clearDeckLoop(id: DeckId) {
    this.decks[id].loopStartSec = null;
    this.decks[id].loopEndSec = null;
  }

  public setDeckVolume(id: DeckId, volume: number) {
    this.decks[id].volume = Math.max(0, Math.min(1, volume));
    this.applyDeckParams(id);
  }

  public setDeckEq(id: DeckId, eq: DeckEqState) {
    this.decks[id].eq = { ...eq };
    this.applyDeckParams(id);
  }

  public setDeckFilter(id: DeckId, sweep: number) {
    this.decks[id].sweep = Math.max(-1, Math.min(1, sweep));
    this.applyDeckParams(id);
  }

  public setDeckEcho(id: DeckId, amount: number) {
    this.decks[id].echoAmount = Math.max(0, Math.min(1, amount));
    this.applyDeckParams(id);
  }

  public setDeckReverb(id: DeckId, amount: number) {
    this.decks[id].reverbAmount = Math.max(0, Math.min(1, amount));
    this.applyDeckParams(id);
  }

  public setDeckRate(id: DeckId, rate: number, preservesPitch: boolean) {
    this.decks[id].rate = Math.max(0.65, Math.min(1.5, rate));
    this.decks[id].preservesPitch = preservesPitch;
    this.applyDeckParams(id);
  }

  public setDelayTimeMs(ms: number) {
    if (!this.delayNode || !this.ctx) return;
    const sec = Math.max(0.12, Math.min(0.85, ms / 1000));
    this.delayNode.delayTime.setTargetAtTime(sec, this.ctx.currentTime, 0.03);
  }

  public setCrossfader(position: number, curve?: CrossfaderCurve) {
    this.crossfaderPos = Math.max(0, Math.min(1, position));
    if (curve) this.crossfaderCurve = curve;
    this.applyCrossfader();
  }

  public setMasterVolume(volume: number) {
    this.masterVolume = Math.max(0, Math.min(1, volume));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.015);
    }
  }

  public getDeckSnapshot(id: DeckId): DeckSnapshot {
    const deck = this.decks[id];
    const audio = deck.audio;
    return {
      isPlaying: Boolean(audio && !audio.paused && !audio.ended),
      currentTimeSec: audio && Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
      durationSec: audio && Number.isFinite(audio.duration) ? audio.duration : 0,
      hasSource: Boolean(deck.url),
      error: deck.error,
    };
  }

  public getDeckLevel(id: DeckId): number {
    const deck = this.decks[id];
    if (!deck.analyser || !deck.audio || deck.audio.paused) return 0;
    const buf = new Uint8Array(new ArrayBuffer(32));
    try {
      deck.analyser.getByteFrequencyData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i];
      return Math.min(1, sum / (buf.length * 180));
    } catch {
      return 0;
    }
  }

  public getMasterFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.masterAnalyser) return false;
    const active =
      (this.decks.A.audio && !this.decks.A.audio.paused) ||
      (this.decks.B.audio && !this.decks.B.audio.paused);
    if (!active) return false;
    try {
      this.masterAnalyser.getByteFrequencyData(target);
      return true;
    } catch {
      return false;
    }
  }

  public isAnyPlaying(): boolean {
    return (
      Boolean(this.decks.A.audio && !this.decks.A.audio.paused) ||
      Boolean(this.decks.B.audio && !this.decks.B.audio.paused)
    );
  }
}

export const dualDeckEngine = new DualDeckAudioEngine();
