import type { EQSettings, Track } from '../types/music';
import { resolveApiUrl, shouldPreferDirectKeylessApi } from './apiBase';
import { splitArtistCredits } from './artistMatch';
import { normalizeText } from './formatters';
import { getCoreTrackKey } from './officialArtwork';

export interface LabEffectState {
  /** Playback speed multiplier (0.65x .. 1.50x) */
  speed: number;
  /** True = preserve pitch when changing speed; false = tape-style slowed/sped-up pitch shift */
  preservesPitch: boolean;
  /** Procedural Web Audio hall reverb wet mix (0 .. 1) */
  reverbMix: number;
  /** Low-pass warmth filter cutoff in Hz (800 .. 20000) */
  filterCutoffHz: number;
  /** Bipolar DJ sweep filter: -1 = low-pass, 0 = open, +1 = high-pass */
  filterSweep: number;
  /** Stereo echo/delay wet mix (0 .. 1) */
  delayMix: number;
  /** Delay time in milliseconds (120 .. 650) */
  delayTimeMs: number;
  /** Delay feedback regeneration (0 .. 0.75) */
  delayFeedback: number;
  /** Analog soft-saturation tape warmth (0 .. 1) */
  warmth: number;
  /** 3-band EQ gains in dB (-6 .. +6) */
  bassDb: number;
  midDb: number;
  trebleDb: number;
  /** Stereo stage width (0 = mono, 1 = natural, 1.5 = wide studio) */
  stereoWidth?: number;
  /** Active preset id if unmodified from a preset, or null when manually tweaked */
  presetId: string | null;
}

export interface LabPreset {
  id: string;
  name: string;
  description: string;
  isCustom?: boolean;
  state: Omit<LabEffectState, 'presetId'>;
}

export const DEFAULT_LAB_STATE: LabEffectState = {
  speed: 1,
  preservesPitch: true,
  reverbMix: 0,
  filterCutoffHz: 20000,
  filterSweep: 0,
  delayMix: 0,
  delayTimeMs: 320,
  delayFeedback: 0.36,
  warmth: 0,
  bassDb: 0,
  midDb: 0,
  trebleDb: 0,
  stereoWidth: 1,
  presetId: 'original',
};

export const LAB_PRESETS: LabPreset[] = [
  {
    id: 'original',
    name: 'Original',
    description: 'Unprocessed studio balance',
    state: {
      speed: 1,
      preservesPitch: true,
      reverbMix: 0,
      filterCutoffHz: 20000,
      filterSweep: 0,
      delayMix: 0,
      delayTimeMs: 320,
      delayFeedback: 0.36,
      warmth: 0,
      bassDb: 0,
      midDb: 0,
      trebleDb: 0,
    },
  },
  {
    id: 'slowed-reverb',
    name: 'Slowed + Reverb',
    description: 'Dreamy tape pitch drop with hall space',
    state: {
      speed: 0.86,
      preservesPitch: false,
      reverbMix: 0.56,
      filterCutoffHz: 11500,
      filterSweep: -0.15,
      delayMix: 0.16,
      delayTimeMs: 420,
      delayFeedback: 0.42,
      warmth: 0.25,
      bassDb: 4,
      midDb: -0.5,
      trebleDb: 1,
    },
  },
  {
    id: 'sped-up',
    name: 'Sped Up',
    description: 'Crisp uptempo lift with punchy clarity',
    state: {
      speed: 1.18,
      preservesPitch: false,
      reverbMix: 0.12,
      filterCutoffHz: 20000,
      filterSweep: 0.08,
      delayMix: 0,
      delayTimeMs: 240,
      delayFeedback: 0.3,
      warmth: 0.08,
      bassDb: 2,
      midDb: 1,
      trebleDb: 3,
    },
  },
  {
    id: 'nightcore',
    name: 'Nightcore',
    description: 'Fast bright pitch-shifted rush',
    state: {
      speed: 1.28,
      preservesPitch: false,
      reverbMix: 0.16,
      filterCutoffHz: 20000,
      filterSweep: 0.12,
      delayMix: 0.08,
      delayTimeMs: 210,
      delayFeedback: 0.28,
      warmth: 0.1,
      bassDb: 2.5,
      midDb: 0.5,
      trebleDb: 4,
    },
  },
  {
    id: 'lofi-night',
    name: 'Late Night Lo-Fi',
    description: 'Soft high-cut warmth with gentle room air',
    state: {
      speed: 0.93,
      preservesPitch: false,
      reverbMix: 0.34,
      filterCutoffHz: 3200,
      filterSweep: -0.42,
      delayMix: 0.12,
      delayTimeMs: 360,
      delayFeedback: 0.32,
      warmth: 0.55,
      bassDb: 3.5,
      midDb: 0.5,
      trebleDb: -2,
    },
  },
  {
    id: 'echo-chamber',
    name: 'Echo Chamber',
    description: 'Dub-style trailing delay in a wide hall',
    state: {
      speed: 0.97,
      preservesPitch: true,
      reverbMix: 0.44,
      filterCutoffHz: 14500,
      filterSweep: 0,
      delayMix: 0.48,
      delayTimeMs: 380,
      delayFeedback: 0.56,
      warmth: 0.2,
      bassDb: 2.5,
      midDb: 0,
      trebleDb: 1,
    },
  },
  {
    id: 'vinyl-haze',
    name: 'Vinyl Haze',
    description: 'Analog saturation with soft mellow top end',
    state: {
      speed: 0.95,
      preservesPitch: false,
      reverbMix: 0.22,
      filterCutoffHz: 6800,
      filterSweep: -0.25,
      delayMix: 0.06,
      delayTimeMs: 300,
      delayFeedback: 0.22,
      warmth: 0.72,
      bassDb: 3,
      midDb: 1.5,
      trebleDb: -1.5,
    },
  },
  {
    id: 'underwater',
    name: 'Underwater',
    description: 'Deep submerged low-pass sweep & shimmer',
    state: {
      speed: 0.9,
      preservesPitch: false,
      reverbMix: 0.62,
      filterCutoffHz: 1100,
      filterSweep: -0.78,
      delayMix: 0.24,
      delayTimeMs: 460,
      delayFeedback: 0.44,
      warmth: 0.3,
      bassDb: 5,
      midDb: -1.5,
      trebleDb: -4,
    },
  },
  {
    id: 'club-bass',
    name: 'Club Bass',
    description: 'Heavy low-end punch and open highs',
    state: {
      speed: 1.03,
      preservesPitch: true,
      reverbMix: 0.2,
      filterCutoffHz: 18500,
      filterSweep: 0,
      delayMix: 0,
      delayTimeMs: 280,
      delayFeedback: 0.25,
      warmth: 0.28,
      bassDb: 6,
      midDb: -1,
      trebleDb: 2.5,
    },
  },
  {
    id: 'festival-boost',
    name: 'Festival Boost',
    description: 'Arena reverb with bright crisp air',
    state: {
      speed: 1.06,
      preservesPitch: true,
      reverbMix: 0.38,
      filterCutoffHz: 20000,
      filterSweep: 0.14,
      delayMix: 0.2,
      delayTimeMs: 300,
      delayFeedback: 0.38,
      warmth: 0.32,
      bassDb: 5,
      midDb: 0,
      trebleDb: 3.5,
    },
  },
  {
    id: 'acoustic-warmth',
    name: 'Warm Studio',
    description: 'Present vocals and gentle analog roll-off',
    state: {
      speed: 1,
      preservesPitch: true,
      reverbMix: 0.22,
      filterCutoffHz: 14000,
      filterSweep: 0,
      delayMix: 0.05,
      delayTimeMs: 260,
      delayFeedback: 0.22,
      warmth: 0.38,
      bassDb: 2,
      midDb: 2.5,
      trebleDb: 0.5,
    },
  },
];

export const CUSTOM_LAB_PRESETS_KEY = 'vesper_labs_custom_presets_v1';

export function clampLabValue(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

export function sanitizeLabState(raw: Partial<LabEffectState>): LabEffectState {
  return {
    speed: Math.round(clampLabValue(raw.speed ?? 1, 0.65, 1.5, 1) * 100) / 100,
    preservesPitch: typeof raw.preservesPitch === 'boolean' ? raw.preservesPitch : true,
    reverbMix: Math.round(clampLabValue(raw.reverbMix ?? 0, 0, 1, 0) * 100) / 100,
    filterCutoffHz: Math.round(clampLabValue(raw.filterCutoffHz ?? 20000, 800, 20000, 20000)),
    filterSweep: Math.round(clampLabValue(raw.filterSweep ?? 0, -1, 1, 0) * 100) / 100,
    delayMix: Math.round(clampLabValue(raw.delayMix ?? 0, 0, 1, 0) * 100) / 100,
    delayTimeMs: Math.round(clampLabValue(raw.delayTimeMs ?? 320, 120, 650, 320)),
    delayFeedback: Math.round(clampLabValue(raw.delayFeedback ?? 0.36, 0, 0.75, 0.36) * 100) / 100,
    warmth: Math.round(clampLabValue(raw.warmth ?? 0, 0, 1, 0) * 100) / 100,
    bassDb: Math.round(clampLabValue(raw.bassDb ?? 0, -6, 6, 0) * 2) / 2,
    midDb: Math.round(clampLabValue(raw.midDb ?? 0, -6, 6, 0) * 2) / 2,
    trebleDb: Math.round(clampLabValue(raw.trebleDb ?? 0, -6, 6, 0) * 2) / 2,
    stereoWidth: Math.round(clampLabValue(raw.stereoWidth ?? 1, 0, 1.5, 1) * 100) / 100,
    presetId: typeof raw.presetId === 'string' ? raw.presetId : null,
  };
}

export function labStateToEq(state: LabEffectState): EQSettings {
  return {
    enabled: true,
    preset: 'Custom',
    bassDb: Math.max(-6, Math.min(6, state.bassDb)),
    midDb: Math.max(-6, Math.min(6, state.midDb)),
    trebleDb: Math.max(-6, Math.min(6, state.trebleDb)),
  };
}

export function loadCustomLabPresets(): LabPreset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_LAB_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: LabPreset[] = [];
    for (const item of parsed) {
      if (!item || typeof item.id !== 'string' || typeof item.name !== 'string' || !item.state) continue;
      const sanitized = sanitizeLabState(item.state);
      out.push({
        id: item.id,
        name: item.name.trim().slice(0, 32),
        description: typeof item.description === 'string' ? item.description.slice(0, 60) : 'Custom mix preset',
        isCustom: true,
        state: {
          speed: sanitized.speed,
          preservesPitch: sanitized.preservesPitch,
          reverbMix: sanitized.reverbMix,
          filterCutoffHz: sanitized.filterCutoffHz,
          filterSweep: sanitized.filterSweep,
          delayMix: sanitized.delayMix,
          delayTimeMs: sanitized.delayTimeMs,
          delayFeedback: sanitized.delayFeedback,
          warmth: sanitized.warmth,
          stereoWidth: sanitized.stereoWidth,
          bassDb: sanitized.bassDb,
          midDb: sanitized.midDb,
          trebleDb: sanitized.trebleDb,
        },
      });
      if (out.length >= 12) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function saveCustomLabPresets(presets: LabPreset[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUSTOM_LAB_PRESETS_KEY, JSON.stringify(presets.slice(0, 12)));
  } catch {
    // Ignore storage quota issues
  }
}

export function formatCutoffHz(hz: number): string {
  if (hz >= 19500) return 'Open';
  if (hz >= 1000) return `${(hz / 1000).toFixed(1)} kHz`;
  return `${Math.round(hz)} Hz`;
}

export function formatSweepLabel(sweep: number): string {
  if (Math.abs(sweep) < 0.04) return 'Flat';
  if (sweep < 0) return `LPF ${Math.round(Math.abs(sweep) * 100)}%`;
  return `HPF ${Math.round(sweep * 100)}%`;
}

/**
 * Logarithmic bipolar DJ sweep filter mapping:
 * -1.0 -> warm low-pass at 220 Hz
 *  0.0 -> wide-open low-pass at 20,000 Hz
 * +1.0 -> crisp high-pass at 4,200 Hz
 */
export function sweepValueToFilter(sweep: number): {
  type: 'lowpass' | 'highpass';
  frequency: number;
} {
  const s = clampLabValue(sweep, -1, 1, 0);
  if (s < -0.02) {
    const t = 1 + s; // 0 at -1, 1 at 0
    const freq = Math.round(220 * Math.pow(20000 / 220, Math.max(0, t)));
    return { type: 'lowpass', frequency: Math.max(220, Math.min(20000, freq)) };
  }
  if (s > 0.02) {
    const freq = Math.round(45 * Math.pow(4200 / 45, s));
    return { type: 'highpass', frequency: Math.max(45, Math.min(4200, freq)) };
  }
  return { type: 'lowpass', frequency: 20000 };
}

export type CrossfaderCurve = 'equal-power' | 'linear' | 'sharp-cut';

/**
 * Computes stereo-safe DJ crossfader gain pair for position 0 (Deck A) .. 1 (Deck B).
 * Equal-power uses cosine/sine law to eliminate the -3 dB volume dip in the center.
 */
export function computeCrossfaderGains(
  position: number,
  curve: CrossfaderCurve = 'equal-power'
): { gainA: number; gainB: number } {
  const p = clampLabValue(position, 0, 1, 0.5);
  if (curve === 'linear') {
    return { gainA: 1 - p, gainB: p };
  }
  if (curve === 'sharp-cut') {
    const gainA = p < 0.9 ? 1 : (1 - p) / 0.1;
    const gainB = p > 0.1 ? 1 : p / 0.1;
    return {
      gainA: Math.max(0, Math.min(1, gainA)),
      gainB: Math.max(0, Math.min(1, gainB)),
    };
  }
  const angle = p * 0.5 * Math.PI;
  return {
    gainA: Math.round(Math.cos(angle) * 1000) / 1000,
    gainB: Math.round(Math.sin(angle) * 1000) / 1000,
  };
}

/**
 * Calculates tempo sync rate to match sourceBpm onto targetBpm.
 * Automatically folds half-time / double-time relations (e.g. 70 <-> 140 BPM).
 */
export function computeBpmSyncRate(sourceBpm: number, targetBpm: number): number {
  if (!Number.isFinite(sourceBpm) || !Number.isFinite(targetBpm) || sourceBpm <= 30 || targetBpm <= 30) {
    return 1;
  }
  const candidates = [
    targetBpm / sourceBpm,
    (targetBpm * 2) / sourceBpm,
    targetBpm / (sourceBpm * 2),
  ];
  let best = candidates[0];
  let bestDist = Math.abs(Math.log(best));
  for (const c of candidates) {
    const dist = Math.abs(Math.log(c));
    if (dist < bestDist) {
      bestDist = dist;
      best = c;
    }
  }
  return Math.round(clampLabValue(best, 0.65, 1.5, 1) * 100) / 100;
}

export interface LoopBounds {
  startSec: number;
  endSec: number;
  lengthSec: number;
}

/**
 * Computes safe loop start/end boundaries clamped inside track duration.
 */
export function computeLoopBounds(
  anchorSec: number,
  lengthSec: number,
  durationSec: number
): LoopBounds | null {
  if (!Number.isFinite(lengthSec) || lengthSec <= 0.5) return null;
  if (!Number.isFinite(durationSec) || durationSec <= 1) return null;
  const clampedLen = Math.min(lengthSec, durationSec);
  const start = Math.max(0, Math.min(durationSec - clampedLen, Number.isFinite(anchorSec) ? anchorSec : 0));
  const end = Math.min(durationSec, start + clampedLen);
  if (end - start < 0.5) return null;
  return {
    startSec: Math.round(start * 100) / 100,
    endSec: Math.round(end * 100) / 100,
    lengthSec: Math.round((end - start) * 100) / 100,
  };
}

export interface DeckCompatibility {
  effectiveBpmA: number | null;
  effectiveBpmB: number | null;
  deltaBpm: number | null;
  status: 'locked' | 'blend-ready' | 'sync-needed' | 'unknown';
  label: string;
}

/**
 * Evaluates live tempo alignment between Deck A and Deck B accounting for half/double-time relations.
 */
export function computeDeckCompatibility(
  bpmA: number | null | undefined,
  rateA: number,
  bpmB: number | null | undefined,
  rateB: number
): DeckCompatibility {
  const effA = typeof bpmA === 'number' && bpmA > 35 ? Math.round(bpmA * clampLabValue(rateA, 0.5, 2, 1)) : null;
  const effB = typeof bpmB === 'number' && bpmB > 35 ? Math.round(bpmB * clampLabValue(rateB, 0.5, 2, 1)) : null;
  if (!effA || !effB) {
    return { effectiveBpmA: effA, effectiveBpmB: effB, deltaBpm: null, status: 'unknown', label: 'Free Blend' };
  }
  const delta = Math.round(
    Math.min(
      Math.abs(effA - effB),
      Math.abs(effA * 2 - effB),
      Math.abs(effA - effB * 2)
    )
  );
  if (delta <= 1) {
    return { effectiveBpmA: effA, effectiveBpmB: effB, deltaBpm: delta, status: 'locked', label: 'BPM Locked' };
  }
  if (delta <= 5) {
    return { effectiveBpmA: effA, effectiveBpmB: effB, deltaBpm: delta, status: 'blend-ready', label: `±${delta} BPM · Ready` };
  }
  return { effectiveBpmA: effA, effectiveBpmB: effB, deltaBpm: delta, status: 'sync-needed', label: `±${delta} BPM · Tap SYNC` };
}

export interface TransitionQuality {
  score: number;
  label: 'Seamless' | 'Smooth' | 'Bridge' | 'Jump';
  bpmDelta: number | null;
  energyDelta: number | null;
  sameGenre: boolean;
}

/**
 * Estimates transition smoothness between two adjacent songs (inspired by Automix DJ engines).
 */
export function computeTransitionQuality(from: Track, to: Track): TransitionQuality {
  const bpmA = typeof from.bpm === 'number' && from.bpm > 40 ? from.bpm : null;
  const bpmB = typeof to.bpm === 'number' && to.bpm > 40 ? to.bpm : null;
  let bpmDelta: number | null = null;
  let score = 70;

  if (bpmA && bpmB) {
    const rawDiff = Math.abs(bpmA - bpmB);
    const halfDiff = Math.abs(bpmA * 2 - bpmB);
    const doubleDiff = Math.abs(bpmA - bpmB * 2);
    bpmDelta = Math.round(Math.min(rawDiff, halfDiff, doubleDiff));
    if (bpmDelta <= 4) score += 20;
    else if (bpmDelta <= 10) score += 12;
    else if (bpmDelta <= 20) score += 2;
    else if (bpmDelta <= 32) score -= 10;
    else score -= 22;
  }

  const eA = typeof from.energy === 'number' && Number.isFinite(from.energy) ? from.energy : null;
  const eB = typeof to.energy === 'number' && Number.isFinite(to.energy) ? to.energy : null;
  let energyDelta: number | null = null;
  if (eA !== null && eB !== null) {
    energyDelta = Math.round(Math.abs(eA - eB) * 100) / 100;
    if (energyDelta <= 0.14) score += 10;
    else if (energyDelta <= 0.28) score += 4;
    else if (energyDelta > 0.45) score -= 10;
  }

  const gA = normalizeText(from.genre || '');
  const gB = normalizeText(to.genre || '');
  const sameGenre = Boolean(gA && gB && (gA === gB || gA.includes(gB) || gB.includes(gA)));
  if (sameGenre) score += 8;

  const clamped = Math.max(20, Math.min(100, Math.round(score)));
  const label: TransitionQuality['label'] =
    clamped >= 86 ? 'Seamless' : clamped >= 72 ? 'Smooth' : clamped >= 56 ? 'Bridge' : 'Jump';

  return { score: clamped, label, bpmDelta, energyDelta, sameGenre };
}

export function computeMixTransitionScore(tracks: Track[]): number | null {
  if (tracks.length < 2) return null;
  let sum = 0;
  for (let i = 0; i < tracks.length - 1; i++) {
    sum += computeTransitionQuality(tracks[i], tracks[i + 1]).score;
  }
  return Math.round(sum / (tracks.length - 1));
}

export type MixFlowStyle =
  | 'alternating'
  | 'bpm-bridge'
  | 'smooth-arc'
  | 'peak-energy'
  | 'chill-fade'
  | 'random-fusion';

export interface LabMixItem {
  track: Track;
  deck: 'A' | 'B';
  transitionFromPrev?: TransitionQuality;
}

export interface LabMixResult {
  items: LabMixItem[];
  tracks: Track[];
  avgBpm: number | null;
  avgEnergy: number | null;
  transitionScore: number | null;
  totalDurationSec: number;
}

function getPrimaryArtistKey(artist: string): string {
  const first = splitArtistCredits(artist)[0] ?? artist;
  return normalizeText(first);
}

function createSeededRand(seed: number): () => number {
  let s = (seed >>> 0) || 1337;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dedupePlayable(list: Track[]): Track[] {
  const seenIds = new Set<string>();
  const seenCores = new Set<string>();
  const out: Track[] = [];
  for (const t of list) {
    if (!t || !t.playable || seenIds.has(t.id)) continue;
    const ck = getCoreTrackKey(t);
    if (ck && ck !== '::' && seenCores.has(ck)) continue;
    seenIds.add(t.id);
    if (ck && ck !== '::') seenCores.add(ck);
    out.push(t);
  }
  return out;
}

function getEnergyEstimate(track: Track): number {
  if (typeof track.energy === 'number' && Number.isFinite(track.energy)) {
    return Math.max(0, Math.min(1, track.energy));
  }
  if (typeof track.bpm === 'number' && track.bpm > 40) {
    return Math.max(0.15, Math.min(0.95, (track.bpm - 65) / 95));
  }
  return 0.5;
}

/**
 * Pure playlist & vibe mashup engine for Vesper Labs.
 * Blends Deck A and Deck B according to `ratioB` (0..1), removes duplicates,
 * enforces artist spacing, and shapes energy/tempo/BPM-bridge flow.
 */
export function buildLabMix(
  deckATracks: Track[],
  deckBTracks: Track[],
  options: {
    /** 0 = 100% Deck A, 0.5 = balanced 50/50, 1 = 100% Deck B */
    ratioB?: number;
    maxTracks?: number;
    flowStyle?: MixFlowStyle;
    seed?: number;
  } = {}
): LabMixResult {
  const ratioB = clampLabValue(options.ratioB ?? 0.5, 0, 1, 0.5);
  const maxTracks = Math.max(2, Math.min(50, Math.round(options.maxTracks ?? 20)));
  const flowStyle: MixFlowStyle = options.flowStyle ?? 'alternating';
  const rand = createSeededRand(options.seed ?? 42);

  const cleanA = dedupePlayable(deckATracks);
  const usedIds = new Set<string>(cleanA.map((t) => t.id));
  const usedCores = new Set<string>(cleanA.map((t) => getCoreTrackKey(t)).filter((k) => k && k !== '::'));
  const cleanB = dedupePlayable(deckBTracks).filter((t) => {
    if (usedIds.has(t.id)) return false;
    const ck = getCoreTrackKey(t);
    if (ck && ck !== '::' && usedCores.has(ck)) return false;
    return true;
  });

  if (cleanA.length === 0 && cleanB.length === 0) {
    return {
      items: [],
      tracks: [],
      avgBpm: null,
      avgEnergy: null,
      transitionScore: null,
      totalDurationSec: 0,
    };
  }

  const targetB =
    cleanB.length === 0
      ? 0
      : cleanA.length === 0
      ? Math.min(maxTracks, cleanB.length)
      : Math.min(cleanB.length, Math.round(maxTracks * ratioB));
  const targetA =
    cleanA.length === 0
      ? 0
      : Math.min(cleanA.length, maxTracks - targetB);

  const shuffleList = (arr: Track[]) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const poolA = shuffleList(cleanA).slice(0, targetA);
  const poolB = shuffleList(cleanB).slice(0, targetB);

  if (poolA.length + poolB.length < maxTracks) {
    const spareA = shuffleList(cleanA.filter((t) => !poolA.some((p) => p.id === t.id)));
    const spareB = shuffleList(cleanB.filter((t) => !poolB.some((p) => p.id === t.id)));
    const combinedSpare = [...spareA, ...spareB];
    while (poolA.length + poolB.length < maxTracks && combinedSpare.length > 0) {
      const extra = combinedSpare.shift()!;
      if (cleanA.some((t) => t.id === extra.id)) poolA.push(extra);
      else poolB.push(extra);
    }
  }

  const combined: LabMixItem[] = [
    ...poolA.map((track) => ({ track, deck: 'A' as const })),
    ...poolB.map((track) => ({ track, deck: 'B' as const })),
  ];

  let ordered: LabMixItem[] = [];

  if (flowStyle === 'alternating') {
    const qA = [...poolA];
    const qB = [...poolB];
    let nextDeck: 'A' | 'B' = qA.length >= qB.length ? 'A' : 'B';
    while (qA.length > 0 || qB.length > 0) {
      if (nextDeck === 'A' && qA.length > 0) {
        ordered.push({ track: qA.shift()!, deck: 'A' });
        nextDeck = qB.length > 0 ? 'B' : 'A';
      } else if (qB.length > 0) {
        ordered.push({ track: qB.shift()!, deck: 'B' });
        nextDeck = qA.length > 0 ? 'A' : 'B';
      } else if (qA.length > 0) {
        ordered.push({ track: qA.shift()!, deck: 'A' });
      }
    }
  } else if (flowStyle === 'bpm-bridge') {
    // Spotify Smart Reorder style: greedy nearest-neighbor maximizing transition smoothness & deck weave
    const remaining = [...combined];
    const startIdx = Math.floor(rand() * remaining.length);
    ordered.push(remaining.splice(startIdx, 1)[0]);
    while (remaining.length > 0) {
      const prev = ordered[ordered.length - 1];
      const prevArtist = getPrimaryArtistKey(prev.track.artist);
      let bestIdx = 0;
      let bestScore = -Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const cand = remaining[i];
        let s = computeTransitionQuality(prev.track, cand.track).score;
        if (cand.deck !== prev.deck) s += 8; // gentle A/B weave bonus
        if (getPrimaryArtistKey(cand.track.artist) === prevArtist) s -= 28; // avoid back-to-back artist
        if (s > bestScore) {
          bestScore = s;
          bestIdx = i;
        }
      }
      ordered.push(remaining.splice(bestIdx, 1)[0]);
    }
  } else if (flowStyle === 'peak-energy') {
    ordered = [...combined].sort((x, y) => getEnergyEstimate(x.track) - getEnergyEstimate(y.track));
  } else if (flowStyle === 'chill-fade') {
    ordered = [...combined].sort((x, y) => getEnergyEstimate(y.track) - getEnergyEstimate(x.track));
  } else if (flowStyle === 'smooth-arc') {
    const byEnergy = [...combined].sort((x, y) => getEnergyEstimate(x.track) - getEnergyEstimate(y.track));
    const rising: LabMixItem[] = [];
    const falling: LabMixItem[] = [];
    byEnergy.forEach((item, idx) => {
      if (idx % 3 === 2) falling.unshift(item);
      else rising.push(item);
    });
    ordered = [...rising, ...falling];
  } else {
    const remaining = [...combined];
    for (let i = remaining.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [remaining[i], remaining[j]] = [remaining[j], remaining[i]];
    }
    while (remaining.length > 0) {
      const lastArtist = ordered.length > 0 ? getPrimaryArtistKey(ordered[ordered.length - 1].track.artist) : '';
      let pickIdx = remaining.findIndex((item) => getPrimaryArtistKey(item.track.artist) !== lastArtist);
      if (pickIdx < 0) pickIdx = 0;
      ordered.push(remaining.splice(pickIdx, 1)[0]);
    }
  }

  for (let i = 1; i < ordered.length - 1; i++) {
    const prevA = getPrimaryArtistKey(ordered[i - 1].track.artist);
    const curA = getPrimaryArtistKey(ordered[i].track.artist);
    if (prevA && curA && prevA === curA) {
      const swapIdx = ordered.findIndex(
        (cand, idx) =>
          idx > i &&
          getPrimaryArtistKey(cand.track.artist) !== prevA &&
          getPrimaryArtistKey(cand.track.artist) !== getPrimaryArtistKey(ordered[i + 1].track.artist)
      );
      if (swapIdx > i) {
        [ordered[i], ordered[swapIdx]] = [ordered[swapIdx], ordered[i]];
      }
    }
  }

  const sliced = ordered.slice(0, maxTracks);
  const finalItems: LabMixItem[] = sliced.map((it, idx) => ({
    ...it,
    transitionFromPrev: idx > 0 ? computeTransitionQuality(sliced[idx - 1].track, it.track) : undefined,
  }));
  const finalTracks = finalItems.map((it) => it.track);
  const bpms = finalItems
    .map((it) => it.track.bpm)
    .filter((b): b is number => typeof b === 'number' && b > 40 && b < 240);
  const energies = finalItems
    .map((it) => it.track.energy)
    .filter((e): e is number => typeof e === 'number' && Number.isFinite(e));
  const totalDurationSec = finalItems.reduce((sum, it) => sum + (it.track.durationSec || 0), 0);

  return {
    items: finalItems,
    tracks: finalTracks,
    avgBpm: bpms.length > 0 ? Math.round(bpms.reduce((s, v) => s + v, 0) / bpms.length) : null,
    avgEnergy: energies.length > 0 ? Math.round((energies.reduce((s, v) => s + v, 0) / energies.length) * 100) / 100 : null,
    transitionScore: computeMixTransitionScore(finalTracks),
    totalDurationSec,
  };
}

export type AutoMixTransitionStyle = 'smooth-blend' | 'bass-swap' | 'filter-fade' | 'echo-out';

const DIRECT_DECK_SOURCES = new Set<Track['source']>([
  'local',
  'jamendo',
  'audius',
  'openverse',
  'ccmixter',
  'archive',
  'deezer',
]);

export function isDirectDeckTrack(track: Track | null | undefined): track is Track {
  if (!track || !track.playable) return false;
  if (!track.blobUrl && !track.streamUrl) return false;
  return DIRECT_DECK_SOURCES.has(track.source) || track.offlineCached === true;
}

/**
 * Builds an ordered Auto-Mix deck queue from playable direct-stream tracks,
 * optionally smart-ordering by BPM/energy transition score and spacing artists.
 */
export function buildAutoMixQueue(
  tracks: Track[],
  options: { smartOrder?: boolean; startTrackId?: string } = {}
): Track[] {
  const unique: Track[] = [];
  const seenIds = new Set<string>();
  const seenCores = new Set<string>();

  for (const t of tracks) {
    if (!isDirectDeckTrack(t) || seenIds.has(t.id)) continue;
    const ck = getCoreTrackKey(t);
    if (ck && ck !== '::' && seenCores.has(ck)) continue;
    seenIds.add(t.id);
    if (ck && ck !== '::') seenCores.add(ck);
    unique.push(t);
  }

  if (unique.length <= 1 || options.smartOrder === false) {
    if (!options.startTrackId) return unique;
    const idx = unique.findIndex((t) => t.id === options.startTrackId);
    if (idx <= 0) return unique;
    return [unique[idx], ...unique.slice(0, idx), ...unique.slice(idx + 1)];
  }

  const remaining = [...unique];
  const ordered: Track[] = [];
  const startIdx = options.startTrackId
    ? Math.max(0, remaining.findIndex((t) => t.id === options.startTrackId))
    : 0;
  ordered.push(remaining.splice(startIdx, 1)[0]);

  while (remaining.length > 0) {
    const prev = ordered[ordered.length - 1];
    const prevArtist = getPrimaryArtistKey(prev.artist);
    let bestIdx = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      let score = computeTransitionQuality(prev, cand).score;
      if (prevArtist && getPrimaryArtistKey(cand.artist) === prevArtist) {
        score -= 28;
      }
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    ordered.push(remaining.splice(bestIdx, 1)[0]);
  }

  return ordered;
}

/**
 * Computes gentle Auto-Mix tempo-lock playback rate capped inside [0.92, 1.08]
 * so tracks lock tempo without noticeable pitch/timbre artifacts.
 */
export function computeAutoMixRate(
  incomingTrack: Track | null | undefined,
  outgoingTrack: Track | null | undefined,
  outgoingRate = 1
): number {
  const inBpm = incomingTrack?.bpm;
  const outBpm = outgoingTrack?.bpm;
  if (
    typeof inBpm !== 'number' ||
    typeof outBpm !== 'number' ||
    inBpm <= 35 ||
    outBpm <= 35
  ) {
    return 1;
  }
  const effectiveOut = outBpm * clampLabValue(outgoingRate, 0.75, 1.35, 1);
  const rawSync = computeBpmSyncRate(inBpm, effectiveOut);
  return Math.round(clampLabValue(rawSync, 0.92, 1.08, 1) * 100) / 100;
}

export function getEffectiveAutoMixFadeSec(durationSec: number, fadeSec: number): number {
  const targetFade = clampLabValue(fadeSec, 4, 24, 10);
  if (!Number.isFinite(durationSec) || durationSec <= 0) return targetFade;
  return Math.min(targetFade, Math.max(4, durationSec * 0.35));
}

export function shouldTriggerAutoMix(
  elapsedSec: number,
  durationSec: number,
  fadeSec: number,
  alreadyTriggered = false
): boolean {
  if (alreadyTriggered) return false;
  if (!Number.isFinite(elapsedSec) || !Number.isFinite(durationSec) || !Number.isFinite(fadeSec)) {
    return false;
  }
  if (durationSec <= Math.max(8, fadeSec + 4)) return false;
  const remaining = durationSec - elapsedSec;
  return remaining <= fadeSec && remaining > 0.25;
}

export interface AutoMixFrame {
  crossfaderPos: number;
  outgoingLowDb: number;
  incomingLowDb: number;
  outgoingSweep: number;
  incomingSweep: number;
  outgoingEcho: number;
  outgoingReverb: number;
}

/**
 * Computes per-frame crossfader, EQ, filter sweep, and echo values for smooth DJ auto-transitions.
 */
export function computeAutoMixFrame(
  rawProgress: number,
  style: AutoMixTransitionStyle,
  fromDeck: 'A' | 'B'
): AutoMixFrame {
  const t = clampLabValue(rawProgress, 0, 1, 0);
  const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  const crossfaderPos = fromDeck === 'A' ? eased : 1 - eased;

  if (style === 'bass-swap') {
    const bassT = clampLabValue((t - 0.35) / 0.35, 0, 1, 0);
    return {
      crossfaderPos,
      outgoingLowDb: Math.round(-12 * bassT * 10) / 10,
      incomingLowDb: Math.round(-12 * (1 - bassT) * 10) / 10,
      outgoingSweep: 0,
      incomingSweep: 0,
      outgoingEcho: 0,
      outgoingReverb: 0,
    };
  }

  if (style === 'filter-fade') {
    return {
      crossfaderPos,
      outgoingLowDb: 0,
      incomingLowDb: 0,
      outgoingSweep: Math.round(-0.72 * eased * 100) / 100,
      incomingSweep: Math.round(0.45 * (1 - eased) * 100) / 100,
      outgoingEcho: 0,
      outgoingReverb: 0,
    };
  }

  if (style === 'echo-out') {
    const tail = clampLabValue(t * 1.35, 0, 1, 0);
    return {
      crossfaderPos,
      outgoingLowDb: Math.round(-6 * eased * 10) / 10,
      incomingLowDb: 0,
      outgoingSweep: 0,
      incomingSweep: 0,
      outgoingEcho: Math.round(0.68 * tail * 100) / 100,
      outgoingReverb: Math.round(0.48 * tail * 100) / 100,
    };
  }

  return {
    crossfaderPos,
    outgoingLowDb: 0,
    incomingLowDb: 0,
    outgoingSweep: 0,
    incomingSweep: 0,
    outgoingEcho: 0,
    outgoingReverb: 0,
  };
}

const CORS_RESTRICTED_AUDIO_HOST_SUFFIXES = [
  'jamendo.com',
  'openverse.org',
  'archive.org',
  'dzcdn.net',
];

/**
 * Wraps an external HTTPS audio URL through Vesper's Range-capable `/api/audio/stream` proxy
 * so Web Audio (`crossOrigin="anonymous"`) can process EQ, Stereo Width, and Live Decks without CORS blocks.
 */
export function buildProxiedStreamUrl(url: string): string {
  const clean = String(url || '').trim();
  if (!clean) return '';
  if (clean.startsWith('/api/') || clean.startsWith('blob:') || clean.startsWith('data:')) {
    return resolveApiUrl(clean);
  }
  return resolveApiUrl(`/api/audio/stream?url=${encodeURIComponent(clean)}`);
}

/**
 * Returns a same-origin proxy URL upfront for hosts known to omit CORS headers,
 * while leaving CORS-enabled CDNs, `blob:`, and `/api/...` routes untouched.
 */
export function resolveWebAudioStreamUrl(
  url: string,
  options?: { preferDirect?: boolean }
): string {
  const clean = String(url || '').trim();
  if (!clean) return '';
  if (clean.startsWith('blob:') || clean.startsWith('data:')) {
    return clean;
  }
  const preferDirect =
    options?.preferDirect !== undefined ? options.preferDirect : shouldPreferDirectKeylessApi();
  if (clean.startsWith('/api/')) {
    return preferDirect ? '' : resolveApiUrl(clean);
  }
  if (preferDirect) {
    return clean;
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:') return clean;
    const host = parsed.hostname.toLowerCase();
    const needsProxy = CORS_RESTRICTED_AUDIO_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
    return needsProxy ? resolveApiUrl(`/api/audio/stream?url=${encodeURIComponent(clean)}`) : clean;
  } catch {
    return clean;
  }
}

/**
 * Estimates BPM from a sequence of recent tap timestamps in milliseconds.
 * Discards pauses longer than 2.5 seconds and clamps results to 50..220 BPM.
 */
export function computeTapTempoBpm(tapsMs: number[]): number | null {
  if (!Array.isArray(tapsMs) || tapsMs.length < 2) return null;
  const intervals: number[] = [];
  for (let i = 1; i < tapsMs.length; i++) {
    const dt = tapsMs[i] - tapsMs[i - 1];
    if (dt >= 250 && dt <= 2500) {
      intervals.push(dt);
    }
  }
  if (intervals.length === 0) return null;
  const recent = intervals.slice(-7);
  const avgMs = recent.reduce((sum, v) => sum + v, 0) / recent.length;
  if (!Number.isFinite(avgMs) || avgMs <= 0) return null;
  const bpm = Math.round(60000 / avgMs);
  return Math.max(50, Math.min(220, bpm));
}
