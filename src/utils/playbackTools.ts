/**
 * Pure, testable helpers for desktop playback features requested by Spotify listeners:
 * - Music Sleep Timer (minutes or End of Track)
 * - Playback Speed Control (0.75x - 1.5x)
 * - A-B Section Loop markers
 * - True Random Shuffle (unbiased Fisher-Yates)
 * - Global Song Block ("Never play this again") persisted in localStorage
 */

import { isCompoundArtistName, splitArtistCredits } from './artistMatch';
import { formatDisplayArtist, formatDisplayTitle } from './formatters';

export const PLAYBACK_SPEED_OPTIONS = [0.75, 0.85, 1, 1.25, 1.5] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEED_OPTIONS)[number];

export const SLEEP_TIMER_PRESETS = [15, 30, 45, 60] as const;
export type SleepTimerMode = 'off' | 'timer' | 'end_of_track';

export type ShuffleMode = 'smart' | 'true';

export interface BlockedTrackEntry {
  id: string;
  title: string;
  artist: string;
  blockedAt: string;
}

export const BLOCKED_TRACKS_STORAGE_KEY = 'vesper_blocked_track_ids_v1';
export const SHUFFLE_MODE_STORAGE_KEY = 'vesper_shuffle_mode_v1';

export function clampPlaybackRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  return Math.max(0.5, Math.min(2, Math.round(rate * 100) / 100));
}

export function formatPlaybackRate(rate: number): string {
  const clamped = clampPlaybackRate(rate);
  if (Math.abs(clamped - 1) < 0.001) return '1×';
  return `${clamped}×`;
}

export function formatCountdown(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

/**
 * Returns true when an A-B section loop is active and playback has reached/passed B.
 * Requires at least 1 second between A and B to avoid rapid seek jitter.
 */
export function shouldLoopAb(
  currentSec: number,
  loopA: number | null,
  loopB: number | null
): boolean {
  if (loopA === null || loopB === null) return false;
  if (!Number.isFinite(loopA) || !Number.isFinite(loopB) || !Number.isFinite(currentSec)) {
    return false;
  }
  if (loopB - loopA < 1) return false;
  return currentSec >= loopB;
}

/**
 * Pure unbiased Fisher-Yates shuffle.
 * If `currentId` is present in `items`, it stays pinned at index 0 so active playback continues uninterrupted.
 */
export function createTrueShuffleOrder<T extends { id: string }>(
  items: T[],
  currentId?: string | null,
  rng: () => number = Math.random
): T[] {
  if (items.length <= 1) return [...items];

  const pinned = currentId ? items.find((item) => item.id === currentId) ?? null : null;
  const pool = pinned ? items.filter((item) => item.id !== pinned.id) : [...items];

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }

  return pinned ? [pinned, ...pool] : pool;
}

export function isTrackBlocked(
  trackId: string | null | undefined,
  blockedIds: ReadonlySet<string>
): boolean {
  if (!trackId) return false;
  return blockedIds.has(trackId);
}

/**
 * Returns a stable normalized key for a song (stripped core title + primary artist)
 * so hiding a song also blocks alternate-ID duplicate uploads across providers.
 */
export function getNormalizedTrackBlockKey(track: {
  title: string;
  artist: string;
}): string {
  const cleanTitle = formatDisplayTitle(track.title, track.artist)
    .replace(
      /\([^)]*(?:remix|edit|version|lyrics?|video|audio|official|hd|4k|live|acoustic|slowed|sped|reverb|visualizer|remaster|radio|clean|explicit|extended|club|dub|original|mashup|bootleg|instrumental|mix|intro|outro|vip|part|pt\.?|feat|ft\.?|with|tiktok|tik tok|bass)[^)]*\)?/gi,
      ' '
    )
    .replace(/\[[^\]]*\]?/g, ' ')
    .replace(
      /\s*[-–—|]\s*(?:official.*|lyrics?.*|audio.*|video.*|visualizer.*|remaster.*|extended.*|radio edit.*|explicit|clean).*$/i,
      ' '
    )
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`´]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const primaryArtist = getPrimaryArtistName(track.artist);
  const artistKey = normalizeSingleArtistSlot(primaryArtist);
  if (!cleanTitle || !artistKey) return '';
  return `${cleanTitle}::${artistKey}`;
}

export function isTrackHidden(
  track: { id: string; title: string; artist: string } | null | undefined,
  blockedTrackIds: ReadonlySet<string>,
  blockedArtistKeys: ReadonlySet<string>,
  blockedTrackKeys?: ReadonlySet<string>
): boolean {
  if (!track) return false;
  if (blockedTrackIds.size > 0 && blockedTrackIds.has(track.id)) return true;
  if (blockedTrackKeys && blockedTrackKeys.size > 0) {
    const key = getNormalizedTrackBlockKey(track);
    if (key && blockedTrackKeys.has(key)) return true;
  }
  if (blockedArtistKeys.size > 0 && isArtistBlocked(track.artist, blockedArtistKeys)) {
    return true;
  }
  return false;
}

export function filterHiddenTracks<T extends { id: string; title: string; artist: string }>(
  tracks: T[],
  blockedTrackIds: ReadonlySet<string>,
  blockedArtistKeys: ReadonlySet<string>,
  blockedTrackKeys?: ReadonlySet<string>
): T[] {
  if (
    blockedTrackIds.size === 0 &&
    blockedArtistKeys.size === 0 &&
    (!blockedTrackKeys || blockedTrackKeys.size === 0)
  ) {
    return tracks;
  }
  return tracks.filter(
    (track) => !isTrackHidden(track, blockedTrackIds, blockedArtistKeys, blockedTrackKeys)
  );
}

export function loadBlockedTracks(): BlockedTrackEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(BLOCKED_TRACKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is BlockedTrackEntry => {
        return (
          Boolean(entry) &&
          typeof entry.id === 'string' &&
          entry.id.trim().length > 0 &&
          typeof entry.title === 'string' &&
          typeof entry.artist === 'string'
        );
      })
      .map((entry) => ({
        id: entry.id,
        title: entry.title,
        artist: entry.artist,
        blockedAt: typeof entry.blockedAt === 'string' ? entry.blockedAt : '',
      }));
  } catch {
    return [];
  }
}

export function saveBlockedTracks(entries: BlockedTrackEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BLOCKED_TRACKS_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors
  }
}

export function unblockTrackEntries(
  entries: BlockedTrackEntry[],
  trackId: string
): BlockedTrackEntry[] {
  const target = entries.find((entry) => entry.id === trackId);
  const targetKey = target ? getNormalizedTrackBlockKey(target) : '';
  return entries.filter((entry) => {
    if (entry.id === trackId) return false;
    if (targetKey && getNormalizedTrackBlockKey(entry) === targetKey) return false;
    return true;
  });
}

export function loadShuffleMode(): ShuffleMode {
  if (typeof window === 'undefined') return 'smart';
  try {
    const raw = window.localStorage.getItem(SHUFFLE_MODE_STORAGE_KEY);
    return raw === 'true' ? 'true' : 'smart';
  } catch {
    return 'smart';
  }
}

export function saveShuffleMode(mode: ShuffleMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SHUFFLE_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota errors
  }
}

/* -------------------------------------------------------------------------- */
/* Custom Start Screen (Default Landing Page)                                 */
/* -------------------------------------------------------------------------- */

export type StartScreen = 'home' | 'explore' | 'library' | 'favorites';
export const START_SCREEN_STORAGE_KEY = 'vesper_start_screen_v1';

export function normalizeStartScreen(value: unknown): StartScreen {
  if (value === 'explore' || value === 'library' || value === 'favorites') return value;
  return 'home';
}

export function loadStartScreen(): StartScreen {
  if (typeof window === 'undefined') return 'home';
  try {
    return normalizeStartScreen(window.localStorage.getItem(START_SCREEN_STORAGE_KEY));
  } catch {
    return 'home';
  }
}

export function saveStartScreen(screen: StartScreen): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(START_SCREEN_STORAGE_KEY, screen);
  } catch {
    // Ignore storage quota errors
  }
}

/* -------------------------------------------------------------------------- */
/* Global Artist Block                                                        */
/* -------------------------------------------------------------------------- */

export const BLOCKED_ARTISTS_STORAGE_KEY = 'vesper_blocked_artists_v1';

function normalizeSingleArtistSlot(raw: string): string {
  return formatDisplayArtist(raw)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`´]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getPrimaryArtistName(artist: string): string {
  const cleaned = formatDisplayArtist(artist).trim();
  if (!cleaned) return '';
  if (isCompoundArtistName(cleaned)) return cleaned;
  const parts = splitArtistCredits(cleaned);
  return parts[0] ?? cleaned;
}

export function normalizeArtistKey(name: string): string {
  const primary = getPrimaryArtistName(name);
  return normalizeSingleArtistSlot(primary || name);
}

export function isArtistBlocked(
  artist: string | null | undefined,
  blockedArtistKeys: ReadonlySet<string>
): boolean {
  if (!artist || blockedArtistKeys.size === 0) return false;
  const fullNorm = normalizeSingleArtistSlot(artist);
  if (fullNorm && blockedArtistKeys.has(fullNorm)) return true;

  const primaryNorm = normalizeArtistKey(artist);
  if (primaryNorm && blockedArtistKeys.has(primaryNorm)) return true;

  // Match every credited collaborator/featured slot (e.g. "Stormy, mikeeysmind", "Drake feat. Future")
  // while keeping compound bands ("Earth, Wind & Fire", "Tyler, The Creator") intact and avoiding
  // loose substring matches ("Nas" vs "Lil Nas X").
  const credits = splitArtistCredits(artist);
  for (const credit of credits) {
    const slotKey = normalizeSingleArtistSlot(credit);
    if (!slotKey) continue;
    if (blockedArtistKeys.has(slotKey)) return true;
    const noThe = slotKey.replace(/^the\s+/, '');
    if (noThe.length >= 3 && noThe !== slotKey && blockedArtistKeys.has(noThe)) {
      return true;
    }
  }
  return false;
}

export function loadBlockedArtists(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(BLOCKED_ARTISTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  } catch {
    return [];
  }
}

export function saveBlockedArtists(artists: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BLOCKED_ARTISTS_STORAGE_KEY, JSON.stringify(artists));
  } catch {
    // Ignore storage quota errors
  }
}

export function unblockArtistEntries(artists: string[], targetArtist: string): string[] {
  const targetLower = targetArtist.trim().toLowerCase();
  const targetFull = normalizeSingleArtistSlot(targetArtist);
  const targetPrimary = normalizeArtistKey(targetArtist);
  const targetNoThe = targetFull.replace(/^the\s+/, '');
  const targetPrimaryNoThe = targetPrimary.replace(/^the\s+/, '');

  return artists.filter((entry) => {
    if (entry.trim().toLowerCase() === targetLower) return false;
    const entryFull = normalizeSingleArtistSlot(entry);
    if (targetFull && entryFull === targetFull) return false;
    const entryPrimary = normalizeArtistKey(entry);
    if (targetPrimary && entryPrimary === targetPrimary) return false;
    const entryNoThe = entryFull.replace(/^the\s+/, '');
    const entryPrimaryNoThe = entryPrimary.replace(/^the\s+/, '');
    if (targetNoThe.length >= 3 && entryNoThe === targetNoThe) return false;
    if (
      targetPrimaryNoThe.length >= 3 &&
      (entryPrimaryNoThe === targetPrimaryNoThe || entryNoThe === targetPrimaryNoThe)
    ) {
      return false;
    }
    return true;
  });
}

/* -------------------------------------------------------------------------- */
/* Cross-Session Non-Repeating Shuffle Memory                                 */
/* -------------------------------------------------------------------------- */

export const SHUFFLE_HISTORY_STORAGE_KEY = 'vesper_shuffle_history_v1';
export type ShuffleHistoryMap = Record<string, string[]>;

export function loadShuffleHistory(): ShuffleHistoryMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(SHUFFLE_HISTORY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: ShuffleHistoryMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (Array.isArray(v)) {
        out[k] = v.filter((id): id is string => typeof id === 'string').slice(-500);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveShuffleHistory(history: ShuffleHistoryMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SHUFFLE_HISTORY_STORAGE_KEY, JSON.stringify(history));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Reorders `items` so tracks NOT yet recorded in `seenIds` always come first.
 * When every track has already been heard in this context, returns `{ items, reset: true }`
 * so the cycle starts fresh automatically.
 */
export function prioritizeUnplayedShuffle<T extends { id: string }>(
  items: T[],
  seenIds: readonly string[],
  rng: () => number = Math.random
): { ordered: T[]; reset: boolean } {
  if (items.length <= 1) return { ordered: [...items], reset: false };
  const seenSet = new Set(seenIds);
  const unplayed = items.filter((item) => !seenSet.has(item.id));
  if (unplayed.length === 0) {
    return { ordered: createTrueShuffleOrder(items, null, rng), reset: true };
  }
  const played = items.filter((item) => seenSet.has(item.id));
  return {
    ordered: [
      ...createTrueShuffleOrder(unplayed, null, rng),
      ...createTrueShuffleOrder(played, null, rng),
    ],
    reset: false,
  };
}

/* -------------------------------------------------------------------------- */
/* Playlist Duplicate Finder & Cleaner                                        */
/* -------------------------------------------------------------------------- */

function getDuplicateKey(track: { id: string; title: string; artist: string }): string {
  const normTitle = track.title
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const normArtist = normalizeArtistKey(track.artist);
  if (normTitle && normArtist) return `${normTitle}::${normArtist}`;
  return `id::${track.id}`;
}

export function findDuplicateTrackIndices(
  orderedTracks: Array<{ id: string; title: string; artist: string }>
): number[] {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const dupIndices: number[] = [];

  for (let i = 0; i < orderedTracks.length; i++) {
    const t = orderedTracks[i];
    const key = getDuplicateKey(t);
    if (seenIds.has(t.id) || seenKeys.has(key)) {
      dupIndices.push(i);
      continue;
    }
    seenIds.add(t.id);
    seenKeys.add(key);
  }
  return dupIndices;
}

export function removeDuplicateTrackIds(
  trackIds: string[],
  trackById: ReadonlyMap<string, { id: string; title: string; artist: string }>
): { cleanedIds: string[]; removedCount: number } {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const cleanedIds: string[] = [];
  let removedCount = 0;

  for (const id of trackIds) {
    if (seenIds.has(id)) {
      removedCount++;
      continue;
    }
    const track = trackById.get(id);
    if (track) {
      const key = getDuplicateKey(track);
      if (seenKeys.has(key)) {
        removedCount++;
        continue;
      }
      seenKeys.add(key);
    }
    seenIds.add(id);
    cleanedIds.push(id);
  }

  return { cleanedIds, removedCount };
}

/* -------------------------------------------------------------------------- */
/* Synced Lyrics Timing Offset (±0.5s nudge per track)                        */
/* -------------------------------------------------------------------------- */

export const LYRICS_OFFSET_STORAGE_KEY = 'vesper_lyrics_offset_v1';

export function clampLyricsOffset(offsetSec: number): number {
  if (!Number.isFinite(offsetSec)) return 0;
  return Math.max(-10, Math.min(10, Math.round(offsetSec * 10) / 10));
}

export function formatLyricsOffset(offsetSec: number): string {
  const c = clampLyricsOffset(offsetSec);
  if (Math.abs(c) < 0.05) return '0.0s';
  return `${c > 0 ? '+' : ''}${c.toFixed(1)}s`;
}

export function loadLyricsOffsets(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LYRICS_OFFSET_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) >= 0.05) {
        out[k] = clampLyricsOffset(v);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveLyricsOffsets(offsets: Record<string, number>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LYRICS_OFFSET_STORAGE_KEY, JSON.stringify(offsets));
  } catch {
    // Ignore storage quota errors
  }
}

/* -------------------------------------------------------------------------- */
/* Vibe Boosts ("I like this vibe" / "More like this")                        */
/* -------------------------------------------------------------------------- */

export interface VibeBoostEntry {
  trackId: string;
  title: string;
  artist: string;
  genre?: string;
  boostedAt: number;
}

export const VIBE_BOOSTS_STORAGE_KEY = 'vesper_vibe_boosts_v1';

export function loadVibeBoosts(): VibeBoostEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(VIBE_BOOSTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e): e is VibeBoostEntry => {
        return (
          Boolean(e) &&
          typeof e.trackId === 'string' &&
          typeof e.title === 'string' &&
          typeof e.artist === 'string'
        );
      })
      .slice(0, 40);
  } catch {
    return [];
  }
}

export function saveVibeBoosts(boosts: VibeBoostEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VIBE_BOOSTS_STORAGE_KEY, JSON.stringify(boosts.slice(0, 40)));
  } catch {
    // Ignore storage quota errors
  }
}

export function recordVibeBoost(
  existing: VibeBoostEntry[],
  track: { id: string; title: string; artist: string; genre?: string },
  now = Date.now()
): VibeBoostEntry[] {
  const entry: VibeBoostEntry = {
    trackId: track.id,
    title: track.title,
    artist: track.artist,
    genre: track.genre,
    boostedAt: now,
  };
  return [entry, ...existing.filter((e) => e.trackId !== track.id)].slice(0, 40);
}
