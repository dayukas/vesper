import type { ArtworkVariant, Playlist, Track } from '../types/music';
import { matchesArtistName, splitArtistCredits } from './artistMatch';
import { formatDisplayArtist, normalizeText } from './formatters';
import {
  getCoreTrackKey,
  hasRealUserMusic,
  isDemoSeedTrack,
  isJunkHomeTrack,
  isVideoThumbnailUrl,
} from './officialArtwork';
import { isArtistBlocked } from './playbackTools';
import { scoreTrackForTaste, type TasteProfile } from './taste';

export const TARGET_MIX_TRACK_COUNT = 50;

export type CuratedMixShelf = 'made-for' | 'stations' | 'top-mixes';
export type CuratedMixKind =
  | 'discover-weekly'
  | 'daily-mix'
  | 'release-radar'
  | 'radio-station'
  | 'top-mix';

export interface CuratedMixCard {
  id: string;
  shelf: CuratedMixShelf;
  kind: CuratedMixKind;
  title: string;
  shortNumber?: string;
  badgeLabel?: string;
  subtitle: string;
  description: string;
  accentColor: string;
  accentTextColor: string;
  surfaceColor: string;
  seedArtists: string[];
  seedQueries: string[];
  featuredArtists: string[];
  tracks: Track[];
  artwork: ArtworkVariant;
  coverUrl?: string;
  updatedLabel: string;
  refreshKey: string;
  targetCount: number;
  excludePlayed?: boolean;
}

export interface CuratedHomeShelves {
  madeFor: CuratedMixCard[];
  stations: CuratedMixCard[];
  topMixes: CuratedMixCard[];
}

const DAILY_MIX_THEMES = [
  { num: '01', accent: '#f06078', text: '#fcfcfc', surface: '#220b12', palette: ['#16070c', '#6e1930', '#f06078'] as [string, string, string] },
  { num: '02', accent: '#d01840', text: '#fcfcfc', surface: '#240912', palette: ['#1a060b', '#87112b', '#d01840'] as [string, string, string] },
  { num: '03', accent: '#f07c66', text: '#fcfcfc', surface: '#240d0b', palette: ['#1c0907', '#782216', '#f07c66'] as [string, string, string] },
  { num: '04', accent: '#e888a4', text: '#fcfcfc', surface: '#220e16', palette: ['#1a0a0f', '#692438', '#e888a4'] as [string, string, string] },
  { num: '05', accent: '#c97ba3', text: '#fcfcfc', surface: '#1f0d18', palette: ['#180912', '#5e203e', '#c97ba3'] as [string, string, string] },
  { num: '06', accent: '#d8b4a0', text: '#fcfcfc', surface: '#1d1411', palette: ['#17100c', '#543425', '#d8b4a0'] as [string, string, string] },
];

const STATION_THEMES = [
  { bg: '#5a1226', ink: '#fcfcfc', ring: '#5a1226', palette: ['#1a060b', '#5a1226', '#f06078'] as [string, string, string] },
  { bg: '#21131b', ink: '#fcfcfc', ring: '#21131b', palette: ['#0e070a', '#381523', '#d01840'] as [string, string, string] },
  { bg: '#42182d', ink: '#fcfcfc', ring: '#42182d', palette: ['#170710', '#42182d', '#e66c96'] as [string, string, string] },
  { bg: '#3e1a18', ink: '#fcfcfc', ring: '#3e1a18', palette: ['#1c0907', '#5c211b', '#f85038'] as [string, string, string] },
  { bg: '#2d1526', ink: '#fcfcfc', ring: '#2d1526', palette: ['#120810', '#3d1d34', '#d978a0'] as [string, string, string] },
  { bg: '#1e1920', ink: '#fcfcfc', ring: '#1e1920', palette: ['#0b0a0d', '#332028', '#f06078'] as [string, string, string] },
  { bg: '#36121d', ink: '#fcfcfc', ring: '#36121d', palette: ['#14060b', '#521829', '#f06078'] as [string, string, string] },
  { bg: '#2a1d19', ink: '#fcfcfc', ring: '#2a1d19', palette: ['#140d0b', '#473028', '#d8b4a0'] as [string, string, string] },
];

const TOP_MIX_THEMES = [
  { accent: '#d01840', text: '#fcfcfc', palette: ['#1a060b', '#751128', '#d01840'] as [string, string, string] },
  { accent: '#f06078', text: '#fcfcfc', palette: ['#1c090e', '#6e1e33', '#f06078'] as [string, string, string] },
  { accent: '#e86852', text: '#fcfcfc', palette: ['#1f0a07', '#702216', '#e86852'] as [string, string, string] },
  { accent: '#e08aa4', text: '#fcfcfc', palette: ['#1f0b11', '#632537', '#e08aa4'] as [string, string, string] },
  { accent: '#d8b4a0', text: '#fcfcfc', palette: ['#1c130c', '#543824', '#d8b4a0'] as [string, string, string] },
  { accent: '#9e224c', text: '#fcfcfc', palette: ['#1a070f', '#5e142f', '#d95782'] as [string, string, string] },
];

export function getDailySeedKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getWeeklySeedKey(date: Date = new Date()): string {
  const copy = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = copy.getUTCDay() || 7;
  copy.setUTCDate(copy.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(copy.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((copy.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${copy.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function hashSeedString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createSeededRandom(seedKey: string): () => number {
  let a = hashSeedString(seedKey) || 0x9e3779b9;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function getPrimaryArtistKey(artist: string): string {
  const clean = formatDisplayArtist(artist).split(/,|&|\bx\b|\bfeat\.?\b|\bft\.?\b/i)[0]?.trim() ?? '';
  return normalizeText(clean || artist);
}

function prioritizeRealPlayable(tracks: Track[]): Track[] {
  const ytFull = tracks.filter((t) => t.source === 'youtube' && Boolean(t.youtubeVideoId) && !t.isPreview);
  const fullOther = tracks.filter(
    (t) => t.source !== 'youtube' && Boolean(t.streamUrl || t.blobUrl) && !t.isPreview
  );
  const previews = tracks.filter((t) => Boolean(t.streamUrl) && t.isPreview);
  const fallback = tracks.filter((t) => t.source !== 'youtube' && !t.streamUrl && !t.blobUrl);
  return [...ytFull, ...fullOther, ...previews, ...fallback];
}

/**
 * Greedy MMR-style artist-spacing re-ranker that deduplicates exact/remix core keys
 * and avoids placing the same primary artist within a sliding window.
 */
export function enforceDiversityOrder(
  tracks: Track[],
  options: {
    targetCount?: number;
    windowSize?: number;
    maxPerArtist?: number;
    maxTotalPerArtist?: number;
    seedKey?: string;
  } = {}
): Track[] {
  const targetCount = options.targetCount ?? TARGET_MIX_TRACK_COUNT;
  const windowSize = options.windowSize ?? 3;
  const maxPerArtist = options.maxPerArtist ?? 1;
  const maxTotalPerArtist = options.maxTotalPerArtist ?? 8;

  // Deduplicate by id + core track key
  const seenIds = new Set<string>();
  const seenCores = new Set<string>();
  const unique: Track[] = [];
  for (const t of tracks) {
    if (!t || !t.id || seenIds.has(t.id)) continue;
    const core = getCoreTrackKey(t);
    if (core !== '::' && seenCores.has(core)) continue;
    seenIds.add(t.id);
    if (core !== '::') seenCores.add(core);
    unique.push(t);
  }

  // Light seeded tie-break shuffle only inside the same priority tier when requested
  const pool = [...unique];
  if (options.seedKey) {
    const rand = createSeededRandom(options.seedKey);
    const jittered = pool.map((t, idx) => ({ t, score: idx + (rand() - 0.5) * 3.5 }));
    jittered.sort((a, b) => a.score - b.score);
    pool.splice(0, pool.length, ...jittered.map((j) => j.t));
  }

  const out: Track[] = [];
  const totalCounts = new Map<string, number>();
  const remaining = [...pool];

  while (out.length < targetCount && remaining.length > 0) {
    const recentArtists = out
      .slice(Math.max(0, out.length - windowSize))
      .map((t) => getPrimaryArtistKey(t.artist));

    let chosenIdx = -1;
    // Pass 1: respect both sliding window spacing and total artist cap
    for (let i = 0; i < remaining.length; i++) {
      const aKey = getPrimaryArtistKey(remaining[i].artist);
      const total = totalCounts.get(aKey) ?? 0;
      const inWindow = recentArtists.filter((k) => k === aKey).length;
      if (total < maxTotalPerArtist && inWindow < maxPerArtist) {
        chosenIdx = i;
        break;
      }
    }

    // Pass 2: relax sliding window if needed to reach 50 songs
    if (chosenIdx < 0) {
      for (let i = 0; i < remaining.length; i++) {
        const aKey = getPrimaryArtistKey(remaining[i].artist);
        const total = totalCounts.get(aKey) ?? 0;
        if (total < maxTotalPerArtist) {
          chosenIdx = i;
          break;
        }
      }
    }

    // Pass 3: pick the next best track if catalog pool is small
    if (chosenIdx < 0) {
      chosenIdx = 0;
    }

    const [picked] = remaining.splice(chosenIdx, 1);
    const pickedKey = getPrimaryArtistKey(picked.artist);
    totalCounts.set(pickedKey, (totalCounts.get(pickedKey) ?? 0) + 1);
    out.push(picked);
  }

  return out;
}

export function extractFeaturedArtists(tracks: Track[], seedArtists: string[] = [], limit = 3): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    const clean = formatDisplayArtist(raw).split(/,|&|\bx\b|\bfeat\.?\b|\bft\.?\b/i)[0]?.trim() ?? '';
    const key = normalizeText(clean);
    if (!clean || !key || seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };
  seedArtists.forEach(push);
  tracks.forEach((t) => push(t.artist));
  return out.slice(0, limit);
}

export function buildMixSubtitle(
  featuredArtists: string[],
  style: 'artists' | 'with' | 'discover' | 'release-radar'
): string {
  if (style === 'release-radar') {
    return 'Catch all the latest music from artists you follow';
  }
  if (style === 'discover') {
    if (featuredArtists.length >= 2) {
      return `Hidden gems, deep cuts, and fresh picks near ${featuredArtists[0]} & ${featuredArtists[1]}`;
    }
    return 'Your shortcut to hidden gems, deep cuts, and fresh picks';
  }
  const clean = featuredArtists.filter(Boolean).slice(0, 3);
  if (clean.length === 0) return style === 'with' ? 'Non-stop station mix' : 'Curated mix for you';
  const joined = clean.join(', ');
  return style === 'with' ? `With ${joined} and more` : `${joined} and more`;
}

function pickBestCover(tracks: Track[], usedUrls: Set<string>): string | undefined {
  const officialUnused = tracks.find(
    (t) =>
      t.artwork?.imageUrl &&
      !isVideoThumbnailUrl(t.artwork.imageUrl) &&
      !usedUrls.has(t.artwork.imageUrl)
  );
  if (officialUnused?.artwork.imageUrl) {
    usedUrls.add(officialUnused.artwork.imageUrl);
    return officialUnused.artwork.imageUrl;
  }
  const anyUnused = tracks.find(
    (t) => t.artwork?.imageUrl && !usedUrls.has(t.artwork.imageUrl)
  );
  if (anyUnused?.artwork.imageUrl) {
    usedUrls.add(anyUnused.artwork.imageUrl);
    return anyUnused.artwork.imageUrl;
  }
  return tracks.find((t) => Boolean(t.artwork?.imageUrl))?.artwork.imageUrl;
}

export function mergeAndDiversifyMixTracks(
  existing: Track[],
  incoming: Track[],
  options: {
    targetCount?: number;
    excludeIds?: Set<string>;
    blockedTrackIds?: Set<string>;
    blockedArtistKeys?: Set<string>;
    seedKey?: string;
    maxTotalPerArtist?: number;
  } = {}
): Track[] {
  const targetCount = options.targetCount ?? TARGET_MIX_TRACK_COUNT;
  const excludeIds = options.excludeIds;
  const blockedTrackIds = options.blockedTrackIds;
  const blockedArtistKeys = options.blockedArtistKeys;

  const usable = prioritizeRealPlayable(
    [...existing, ...incoming].filter((t) => {
      if (!t || !t.playable || t.source === 'radio' || t.isLive) return false;
      if (isJunkHomeTrack(t)) return false;
      if (blockedTrackIds?.has(t.id)) return false;
      if (blockedArtistKeys && blockedArtistKeys.size > 0 && isArtistBlocked(t.artist, blockedArtistKeys)) {
        return false;
      }
      if (excludeIds?.has(t.id)) return false;
      return true;
    })
  );

  return enforceDiversityOrder(usable, {
    targetCount,
    windowSize: 3,
    maxPerArtist: 1,
    maxTotalPerArtist: options.maxTotalPerArtist ?? 6,
    seedKey: options.seedKey,
  });
}

function matchesMoodKeywords(track: Track, keywords: string[]): boolean {
  const hay = normalizeText(`${track.genre} ${track.album} ${track.title} ${track.artist}`);
  return keywords.some((kw) => hay.includes(kw));
}

export interface BuildCuratedShelvesInput {
  tracks: Track[];
  playlists: Playlist[];
  likedTrackIds: Set<string>;
  recentIds: string[];
  followedArtists: string[];
  playCounts: Record<string, number>;
  blockedTrackIds?: Set<string>;
  blockedArtistKeys?: Set<string>;
  tasteProfile?: TasteProfile;
  personalizedArtists: string[];
  dateKey?: string;
  weekKey?: string;
  refreshNonce?: number;
}

const CURATED_FALLBACK_ARTISTS = [
  'The Weeknd',
  'Daft Punk',
  'Tame Impala',
  'SZA',
  'Billie Eilish',
  'Frank Ocean',
  'Fred again..',
  'Drake',
  'Kendrick Lamar',
  'Travis Scott',
  'Metro Boomin',
  'Kaytranada',
  'Arctic Monkeys',
  'Lana Del Rey',
  'Tyler, The Creator',
  'Central Cee',
  'Rosalía',
  'Dua Lipa',
];

const JUNK_ARTIST_NAME_RE =
  /^(?:various artists?|unknown(?: artist)?|n\/a|none|va|soundtrack|ost|artist|feat\.?|ft\.?|null|undefined|youtube music|spotify)$/i;

function isCleanArtistName(raw: string): boolean {
  const clean = raw.trim();
  if (clean.length < 2 || clean.length > 44) return false;
  if (JUNK_ARTIST_NAME_RE.test(clean)) return false;
  if (/^\d+$/.test(clean)) return false;
  if (!/[a-zA-Z\u00C0-\u024F\u0400-\u04FF\u0600-\u06FF\u3040-\u9FFF]/.test(clean)) return false;
  return true;
}

function getArtistCreditsForTrack(track: Track): string[] {
  const formatted = formatDisplayArtist(track.artist);
  return splitArtistCredits(formatted)
    .map((n) => n.trim())
    .filter(isCleanArtistName);
}

function buildPlaylistCoOccurrence(
  playlists: Playlist[],
  trackById: Map<string, Track>
): Map<string, Map<string, number>> {
  const coMap = new Map<string, Map<string, number>>();
  for (const pl of playlists) {
    if (!pl.trackIds || pl.trackIds.length < 2) continue;
    const artistSet = new Map<string, string>();
    for (const id of pl.trackIds) {
      const tr = trackById.get(id);
      if (!tr) continue;
      for (const name of getArtistCreditsForTrack(tr)) {
        const key = normalizeText(name);
        if (key && !artistSet.has(key)) artistSet.set(key, name);
      }
    }
    const keys = Array.from(artistSet.keys());
    if (keys.length < 2 || keys.length > 200) continue;
    for (const a of keys) {
      let inner = coMap.get(a);
      if (!inner) {
        inner = new Map<string, number>();
        coMap.set(a, inner);
      }
      for (const b of keys) {
        if (a === b) continue;
        inner.set(b, (inner.get(b) ?? 0) + 1);
      }
    }
  }
  return coMap;
}

function getFridayReleaseSeedKey(date: Date = new Date()): string {
  const copy = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = copy.getUTCDay(); // 0=Sun .. 5=Fri .. 6=Sat
  const daysSinceFriday = (day + 2) % 7;
  copy.setUTCDate(copy.getUTCDate() - daysSinceFriday);
  return `${copy.getUTCFullYear()}-F${String(copy.getUTCMonth() + 1).padStart(2, '0')}-${String(
    copy.getUTCDate()
  ).padStart(2, '0')}`;
}

export function buildCuratedHomeShelves(input: BuildCuratedShelvesInput): CuratedHomeShelves {
  const {
    tracks,
    playlists,
    likedTrackIds,
    recentIds,
    followedArtists,
    playCounts,
    blockedTrackIds,
    blockedArtistKeys,
    tasteProfile,
    personalizedArtists,
  } = input;

  const dateKey = input.dateKey ?? getDailySeedKey();
  const weekKey = input.weekKey ?? getWeeklySeedKey();
  const fridayKey = input.weekKey ? `R-${input.weekKey}` : getFridayReleaseSeedKey();
  const nonceSuffix = input.refreshNonce ? `-r${input.refreshNonce}` : '';

  const useRealOnly = hasRealUserMusic(tracks, likedTrackIds, recentIds);
  const rawPool = tracks.filter((t) => {
    if (!t.playable || t.source === 'radio' || t.isLive) return false;
    if (isJunkHomeTrack(t)) return false;
    if (useRealOnly && isDemoSeedTrack(t)) return false;
    if (blockedTrackIds?.has(t.id)) return false;
    if (blockedArtistKeys && blockedArtistKeys.size > 0 && isArtistBlocked(t.artist, blockedArtistKeys)) {
      return false;
    }
    return true;
  });

  const basePlayable = prioritizeRealPlayable(
    rawPool.length > 0
      ? rawPool
      : tracks.filter((t) => t.playable && t.source !== 'radio' && !t.isLive)
  );

  const trackById = new Map<string, Track>();
  for (const t of tracks) {
    if (t?.id) trackById.set(t.id, t);
  }

  // Order by taste affinity if user has listening signals
  const tasteRanked = tasteProfile?.hasSignal
    ? [...basePlayable].sort(
        (a, b) =>
          scoreTrackForTaste(b, tasteProfile, likedTrackIds, recentIds, playCounts) -
          scoreTrackForTaste(a, tasteProfile, likedTrackIds, recentIds, playCounts)
      )
    : basePlayable;

  // Build playlist co-occurrence graph & canonical artist display-name lookup
  const canonicalArtistName = new Map<string, string>();
  const artistWeight = new Map<string, number>();
  const artistGenreMap = new Map<string, Set<string>>();

  const recordArtistWeight = (rawName: string, weight: number, genre?: string) => {
    const clean = rawName.trim();
    if (!isCleanArtistName(clean)) return;
    if (blockedArtistKeys && blockedArtistKeys.size > 0 && isArtistBlocked(clean, blockedArtistKeys)) {
      return;
    }
    const key = normalizeText(clean);
    if (!key) return;
    if (!canonicalArtistName.has(key)) canonicalArtistName.set(key, clean);
    artistWeight.set(key, (artistWeight.get(key) ?? 0) + weight);
    const g = normalizeText(genre ?? '');
    if (g && g !== 'music' && g !== 'unknown' && g !== 'all') {
      let set = artistGenreMap.get(key);
      if (!set) {
        set = new Set<string>();
        artistGenreMap.set(key, set);
      }
      set.add(g);
    }
  };

  followedArtists.forEach((a, i) => recordArtistWeight(a, 18 - Math.min(i, 10)));
  personalizedArtists.forEach((a, i) => recordArtistWeight(a, 14 - Math.min(i, 8)));

  for (const pl of playlists) {
    for (const id of pl.trackIds ?? []) {
      const tr = trackById.get(id);
      if (!tr || (useRealOnly && isDemoSeedTrack(tr))) continue;
      getArtistCreditsForTrack(tr).forEach((name) => recordArtistWeight(name, 4, tr.genre));
    }
  }
  for (const id of likedTrackIds) {
    const tr = trackById.get(id);
    if (!tr) continue;
    getArtistCreditsForTrack(tr).forEach((name) => recordArtistWeight(name, 6, tr.genre));
  }
  for (const [id, count] of Object.entries(playCounts)) {
    const tr = trackById.get(id);
    if (!tr || count <= 0) continue;
    getArtistCreditsForTrack(tr).forEach((name) => recordArtistWeight(name, Math.min(count * 2, 10), tr.genre));
  }

  const hasUserPersonalSignals =
    playlists.some((p) => (p.trackIds?.length ?? 0) > 0) ||
    likedTrackIds.size > 0 ||
    followedArtists.length > 0 ||
    Object.values(playCounts).some((c) => c > 0);

  if (hasUserPersonalSignals) {
    for (const tr of tasteRanked) {
      getArtistCreditsForTrack(tr).forEach((name) => recordArtistWeight(name, 1, tr.genre));
    }
  }

  const coOccurrence = buildPlaylistCoOccurrence(playlists, trackById);

  // Build ranked artist pool (up to 18 unique artists, filling with curated fallbacks only if sparse)
  const rankedRealArtists = Array.from(artistWeight.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([key]) => canonicalArtistName.get(key) ?? '')
    .filter(Boolean);

  const stationArtistPool: string[] = [];
  const stationArtistSeen = new Set<string>();
  const pushPoolArtist = (name: string) => {
    const clean = name.trim();
    const key = normalizeText(clean);
    if (!clean || !key || stationArtistSeen.has(key)) return;
    if (blockedArtistKeys && blockedArtistKeys.size > 0 && isArtistBlocked(clean, blockedArtistKeys)) return;
    stationArtistSeen.add(key);
    stationArtistPool.push(clean);
  };
  rankedRealArtists.forEach(pushPoolArtist);
  if (stationArtistPool.length < 18) {
    CURATED_FALLBACK_ARTISTS.forEach(pushPoolArtist);
  }
  const topArtists = stationArtistPool.slice(0, 18);
  const topGenres = tasteProfile?.topGenres ?? [];

  // Helper: find genuinely distinct musical peers for any artist using playlist co-occurrence -> genre overlap -> rotated pool
  const getPeersForArtist = (artist: string, limit = 3, rotateOffset = 0): string[] => {
    const selfKey = normalizeText(artist);
    const out: string[] = [];
    const seen = new Set<string>([selfKey]);

    const addCandidate = (cand: string) => {
      const clean = cand.trim();
      const key = normalizeText(clean);
      if (!clean || !key || seen.has(key) || matchesArtistName(clean, artist)) return;
      if (blockedArtistKeys && blockedArtistKeys.size > 0 && isArtistBlocked(clean, blockedArtistKeys)) return;
      seen.add(key);
      out.push(clean);
    };

    // 1. Playlist co-occurrence peers (strongest real-world signal)
    const coMap = coOccurrence.get(selfKey);
    if (coMap && coMap.size > 0) {
      const rankedPeers = Array.from(coMap.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([k]) => canonicalArtistName.get(k) ?? '')
        .filter(Boolean);
      for (const peer of rankedPeers) {
        addCandidate(peer);
        if (out.length >= limit) return out;
      }
    }

    // 2. Shared genre peers in the user's library
    const myGenres = artistGenreMap.get(selfKey);
    if (myGenres && myGenres.size > 0) {
      const genrePeers = Array.from(artistGenreMap.entries())
        .filter(([otherKey, gs]) => otherKey !== selfKey && Array.from(gs).some((g) => myGenres.has(g)))
        .sort((a, b) => (artistWeight.get(b[0]) ?? 0) - (artistWeight.get(a[0]) ?? 0))
        .map(([k]) => canonicalArtistName.get(k) ?? '')
        .filter(Boolean);
      for (const peer of genrePeers) {
        addCandidate(peer);
        if (out.length >= limit) return out;
      }
    }

    // 3. Rotated distinct fallback across the pool so stations never display identical caption triples
    const fallbackList = stationArtistPool.filter((a) => normalizeText(a) !== selfKey);
    if (fallbackList.length > 0) {
      const start = (rotateOffset * 2) % fallbackList.length;
      for (let i = 0; i < fallbackList.length && out.length < limit; i++) {
        addCandidate(fallbackList[(start + i) % fallbackList.length]);
      }
    }
    return out.slice(0, limit);
  };

  const usedCovers = new Set<string>();
  const likedSet = likedTrackIds;
  const recentSet = new Set(recentIds.slice(0, 20));
  const currentYear = new Date().getFullYear();

  // --- 1. Made For You (8 cards: Discover Weekly + Daily Mix 01..06 + Release Radar) ---
  const unseenDiscoveryPool = tasteRanked.filter(
    (t) => !likedSet.has(t.id) && !recentSet.has(t.id) && (playCounts[t.id] ?? 0) <= 1
  );
  const discoverSeeds = topArtists.slice(0, 4);
  const discoverSeedMatches = unseenDiscoveryPool.filter((t) =>
    discoverSeeds.some((a) => matchesArtistName(t.artist, a))
  );
  const discoverTracks = enforceDiversityOrder(
    discoverSeedMatches.length >= 12
      ? discoverSeedMatches
      : hasUserPersonalSignals && unseenDiscoveryPool.length >= 12
      ? unseenDiscoveryPool
      : discoverSeedMatches,
    {
      targetCount: TARGET_MIX_TRACK_COUNT,
      windowSize: 4,
      maxPerArtist: 1,
      maxTotalPerArtist: 3,
      seedKey: `discover-${weekKey}${nonceSuffix}`,
    }
  );
  const discoverFeatured = extractFeaturedArtists(discoverTracks, discoverSeeds.slice(0, 2), 3);

  const discoverWeekly: CuratedMixCard = {
    id: 'discover-weekly',
    shelf: 'made-for',
    kind: 'discover-weekly',
    title: 'Discover Weekly',
    badgeLabel: 'Weekly',
    subtitle: buildMixSubtitle(discoverFeatured, 'discover'),
    description: 'Your weekly mixtape of hidden gems, deep cuts, and fresh music tuned to your taste.',
    accentColor: '#f06078',
    accentTextColor: '#1a0409',
    surfaceColor: '#14090e',
    seedArtists: discoverSeeds,
    seedQueries: [
      ...discoverSeeds.slice(0, 2).map((a) => `${a} similar artists underground`),
      ...topGenres.slice(0, 2).map((g) => `best ${g} deep cuts`),
      discoverSeeds[2] ? `${discoverSeeds[2]} radio mix` : 'indie hidden gems new music',
    ],
    featuredArtists: discoverFeatured,
    tracks: discoverTracks,
    coverUrl: pickBestCover(discoverTracks, usedCovers),
    artwork: {
      palette: ['#12080d', '#7d1534', '#f06078'],
      motif: 'prism',
      monogram: 'DW',
    },
    updatedLabel: 'Updates weekly · 50 songs',
    refreshKey: `${weekKey}${nonceSuffix}`,
    targetCount: TARGET_MIX_TRACK_COUNT,
    excludePlayed: true,
  };

  // Partition taste pool into distinct mood/energy clusters for Daily Mix 01..06
  const energyPool = tasteRanked.filter(
    (t) =>
      (t.energy ?? 0.5) >= 0.62 ||
      matchesMoodKeywords(t, ['hip hop', 'rap', 'electronic', 'dance', 'house', 'trap', 'hype', 'pop', 'rock', 'phonk', 'drill'])
  );
  const chillPool = tasteRanked.filter(
    (t) =>
      (t.energy ?? 0.5) <= 0.56 ||
      matchesMoodKeywords(t, ['chill', 'ambient', 'r b', 'soul', 'jazz', 'acoustic', 'lofi', 'night', 'dream', 'indie', 'downtempo'])
  );
  const deepCutsPool = tasteRanked.filter((t) => (playCounts[t.id] ?? 0) === 0 && !likedSet.has(t.id));

  // Build 6 Daily Mix clusters anchored to 6 DISTINCT lead artists wherever available
  const dailyLeadArtists: string[] = [];
  for (let i = 0; i < 6; i++) {
    dailyLeadArtists.push(topArtists[i % topArtists.length] ?? CURATED_FALLBACK_ARTISTS[i]);
  }

  const dailyClusterConfigs = dailyLeadArtists.map((lead, idx) => {
    const peers = getPeersForArtist(lead, 2, idx + 1);
    const genreHint = topGenres[idx % Math.max(1, topGenres.length)];
    const artistCluster = tasteRanked.filter(
      (t) =>
        matchesArtistName(t.artist, lead) ||
        peers.some((p) => matchesArtistName(t.artist, p))
    );
    const genreSupplement = !hasUserPersonalSignals
      ? []
      : idx === 2
      ? energyPool
      : idx === 3
      ? chillPool
      : idx === 4
      ? deepCutsPool
      : idx === 5
      ? energyPool.filter((t) => !artistCluster.some((c) => c.id === t.id))
      : [];
    const strictPool = [...artistCluster, ...genreSupplement];
    const querySuffix =
      idx === 2
        ? 'hype upbeat mix'
        : idx === 3
        ? 'chill late night'
        : idx === 4
        ? 'deep cuts essentials'
        : idx === 5
        ? 'new wave mix'
        : 'mix';

    return {
      seedArtist: lead,
      peers,
      genreHint,
      pool: strictPool,
      queries: [
        `${lead} ${querySuffix}`,
        peers[0] ? `${peers[0]} similar songs` : `${lead} radio`,
        peers[1] ? `${peers[1]} best tracks` : genreHint ? `${genreHint} playlist` : `${lead} top songs`,
      ],
    };
  });

  const dailyMixes: CuratedMixCard[] = dailyClusterConfigs.map((cfg, idx) => {
    const theme = DAILY_MIX_THEMES[idx];
    const seeds = [cfg.seedArtist, ...cfg.peers].filter(Boolean);
    const mixTracks = enforceDiversityOrder(cfg.pool, {
      targetCount: TARGET_MIX_TRACK_COUNT,
      windowSize: 3,
      maxPerArtist: 1,
      maxTotalPerArtist: 5,
      seedKey: `daily-${theme.num}-${dateKey}${nonceSuffix}`,
    });
    const cover = pickBestCover(mixTracks, usedCovers);
    const featured = extractFeaturedArtists(mixTracks, seeds, 3);

    return {
      id: `daily-mix-${theme.num}`,
      shelf: 'made-for',
      kind: 'daily-mix',
      title: `Daily Mix ${theme.num}`,
      shortNumber: theme.num,
      badgeLabel: 'Daily Mix',
      subtitle: buildMixSubtitle(featured, 'artists'),
      description: `Made for you · Daily rotation blending ${featured.join(', ')}${cfg.genreHint ? ` and ${cfg.genreHint}` : ''}.`,
      accentColor: theme.accent,
      accentTextColor: theme.text,
      surfaceColor: theme.surface,
      seedArtists: seeds,
      seedQueries: cfg.queries,
      featuredArtists: featured,
      tracks: mixTracks,
      coverUrl: cover,
      artwork: {
        imageUrl: cover,
        palette: theme.palette,
        motif: 'waves',
        monogram: theme.num,
      },
      updatedLabel: 'Updates daily · 50 songs',
      refreshKey: `${dateKey}${nonceSuffix}`,
      targetCount: TARGET_MIX_TRACK_COUNT,
    };
  });

  // Release Radar (card #8 — newest tracks from followed/liked/top artists)
  const releaseRadarSeeds = Array.from(
    new Set([...followedArtists.filter(isCleanArtistName), ...topArtists].slice(0, 6))
  ).slice(0, 6);
  const releaseLeadArtist = releaseRadarSeeds[1] ?? releaseRadarSeeds[0] ?? 'The Weeknd';
  const releasePoolRaw = tasteRanked.filter((t) =>
    releaseRadarSeeds.some((a) => matchesArtistName(t.artist, a))
  );
  const releasePoolSorted = [...releasePoolRaw].sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
  const releaseTracks = enforceDiversityOrder(releasePoolSorted, {
    targetCount: TARGET_MIX_TRACK_COUNT,
    windowSize: 3,
    maxPerArtist: 1,
    maxTotalPerArtist: 4,
    seedKey: `release-radar-${fridayKey}${nonceSuffix}`,
  });
  const releaseCover = pickBestCover(releaseTracks, usedCovers);
  const releaseFeatured = extractFeaturedArtists(releaseTracks, releaseRadarSeeds.slice(0, 3), 3);

  const releaseRadar: CuratedMixCard = {
    id: 'release-radar',
    shelf: 'made-for',
    kind: 'release-radar',
    title: 'Release Radar',
    badgeLabel: 'Release Radar',
    subtitle: buildMixSubtitle(releaseFeatured, 'release-radar'),
    description: `Catch all the latest music from artists you follow, plus fresh singles picked for you.`,
    accentColor: '#d01840',
    accentTextColor: '#fcfcfc',
    surfaceColor: '#17090f',
    seedArtists: [releaseLeadArtist, ...releaseRadarSeeds.filter((a) => a !== releaseLeadArtist)].slice(0, 4),
    seedQueries: [
      ...releaseRadarSeeds.slice(0, 3).map((a) => `${a} new song ${currentYear}`),
      ...releaseRadarSeeds.slice(0, 2).map((a) => `${a} latest release ${currentYear - 1}`),
    ],
    featuredArtists: releaseFeatured,
    tracks: releaseTracks,
    coverUrl: releaseCover,
    artwork: {
      imageUrl: releaseCover,
      palette: ['#14070c', '#8a1230', '#f06078'],
      motif: 'rings',
      monogram: 'RR',
    },
    updatedLabel: 'Updates Fridays · 50 songs',
    refreshKey: `${fridayKey}${nonceSuffix}`,
    targetCount: TARGET_MIX_TRACK_COUNT,
  };

  // --- 2. Recommended Stations (up to 18 vibrant pastel radio cards with real peer trios) ---
  const stations: CuratedMixCard[] = topArtists.slice(0, 18).map((artist, idx) => {
    const theme = STATION_THEMES[idx % STATION_THEMES.length];
    const neighborArtists = getPeersForArtist(artist, 3, idx);
    const exactArtistTracks = tasteRanked.filter((t) => matchesArtistName(t.artist, artist));
    const peerTracks = tasteRanked.filter(
      (t) =>
        !matchesArtistName(t.artist, artist) &&
        neighborArtists.some((n) => matchesArtistName(t.artist, n))
    );
    const initialPool = [...exactArtistTracks, ...peerTracks];

    const stationTracks = enforceDiversityOrder(initialPool, {
      targetCount: TARGET_MIX_TRACK_COUNT,
      windowSize: 3,
      maxPerArtist: 1,
      maxTotalPerArtist: 7,
      seedKey: `station-${normalizeText(artist)}-${dateKey}${nonceSuffix}`,
    });

    // Exclude the station's own lead artist from "With A, B, C and more"
    const featured = neighborArtists.slice(0, 3);

    return {
      id: `station-${normalizeText(artist).replace(/[^a-z0-9]+/g, '-') || idx}`,
      shelf: 'stations',
      kind: 'radio-station',
      title: artist,
      badgeLabel: 'RADIO',
      subtitle: buildMixSubtitle(featured, 'with'),
      description: `Non-stop radio station inspired by ${artist}, featuring similar artists and sounds.`,
      accentColor: theme.bg,
      accentTextColor: theme.ink,
      surfaceColor: theme.bg,
      seedArtists: [artist, ...neighborArtists.slice(0, 2)],
      seedQueries: [
        `${artist} radio mix`,
        `${artist} similar artists`,
        ...neighborArtists.slice(0, 2).map((n) => `${n} best tracks`),
      ],
      featuredArtists: featured,
      tracks: stationTracks,
      coverUrl:
        exactArtistTracks.find((t) => t.artwork?.imageUrl && !isVideoThumbnailUrl(t.artwork.imageUrl))
          ?.artwork.imageUrl ??
        stationTracks.find((t) => t.artwork?.imageUrl && !isVideoThumbnailUrl(t.artwork.imageUrl))
          ?.artwork.imageUrl,
      artwork: {
        imageUrl: exactArtistTracks.find((t) => t.artwork?.imageUrl)?.artwork.imageUrl,
        palette: theme.palette,
        motif: 'rings',
        monogram: artist.slice(0, 2).toUpperCase(),
      },
      updatedLabel: 'Non-stop station · 50 songs',
      refreshKey: `${dateKey}${nonceSuffix}`,
      targetCount: TARGET_MIX_TRACK_COUNT,
    };
  });

  // --- 3. Your top mixes (6 bottom-strip editorial mixes) ---
  const formatGenreTitle = (raw?: string, fallback = 'Indie') => {
    const clean = (raw ?? fallback).trim();
    if (!clean) return fallback;
    return clean.charAt(0).toUpperCase() + clean.slice(1) + ' Mix';
  };

  const topMixSpecs = [
    {
      id: 'top-hype',
      title: 'Hype Mix',
      desc: 'High-energy anthems and heavy rotation bangers tuned to your taste.',
      pool: energyPool,
      seeds: [topArtists[5] ?? topArtists[1], topArtists[0]].filter(Boolean),
      queries: ['hype rap electronic mix', 'high energy bangers', topArtists[0] ? `${topArtists[0]} upbeat` : 'gym music'],
    },
    {
      id: 'top-chill',
      title: 'Chill Mix',
      desc: 'Smooth, laid-back favorites for winding down or background listening.',
      pool: chillPool,
      seeds: [topArtists[1], topArtists[2]].filter(Boolean),
      queries: ['chill vibes playlist', 'laid back indie r&b', topArtists[2] ? `${topArtists[2]} chill` : 'chill songs'],
    },
    {
      id: 'top-late-night',
      title: 'Late Night Mix',
      desc: 'Atmospheric midnight cuts for quiet drives and after-hours sessions.',
      pool: tasteRanked.filter(
        (t) =>
          ((t.energy ?? 0.5) >= 0.25 && (t.energy ?? 0.5) <= 0.65) ||
          matchesMoodKeywords(t, ['night', 'dark', 'noir', 'synth', 'r b', 'dream', 'slow', 'midnight'])
      ),
      seeds: [topArtists[3] ?? topArtists[2], topArtists[0]].filter(Boolean),
      queries: ['late night drive music', 'dark synthwave r&b', 'midnight vibes mix'],
    },
    {
      id: 'top-artist-spotlight',
      title: `${topArtists[0]} Mix`,
      desc: `Inspired by ${topArtists[0]} and the artists orbiting their sound.`,
      pool: tasteRanked.filter(
        (t) =>
          matchesArtistName(t.artist, topArtists[0]) ||
          getPeersForArtist(topArtists[0], 3, 0).some((p) => matchesArtistName(t.artist, p))
      ),
      seeds: [topArtists[0], ...getPeersForArtist(topArtists[0], 2, 0)].filter(Boolean),
      queries: [`${topArtists[0]} best songs`, `${topArtists[0]} similar artists`, topArtists[1] ? `${topArtists[1]} mix` : 'pop hits'],
    },
    {
      id: 'top-genre-spotlight',
      title: formatGenreTitle(topGenres[0], 'Electronic'),
      desc: `The best of ${topGenres[0] || 'electronic'} pulled from your favorites and fresh releases.`,
      pool: topGenres[0]
        ? tasteRanked.filter((t) => normalizeText(t.genre).includes(normalizeText(topGenres[0])))
        : tasteRanked,
      seeds: [topArtists[2] ?? topArtists[1], topArtists[3]].filter(Boolean),
      queries: [`best ${topGenres[0] || 'electronic'} songs`, `${topGenres[0] || 'electronic'} mix ${currentYear}`, topArtists[2] ? `${topArtists[2]} mix` : 'electronic'],
    },
    {
      id: 'top-focus',
      title: 'Focus Mix',
      desc: 'Steady grooves, ambient cuts, and low-distraction tracks for deep work.',
      pool: tasteRanked.filter(
        (t) =>
          (t.energy ?? 0.5) <= 0.52 ||
          matchesMoodKeywords(t, ['ambient', 'lofi', 'instrumental', 'focus', 'piano', 'minimal', 'classical', 'study'])
      ),
      seeds: [topArtists[4] ?? topArtists[2], topArtists[5]].filter(Boolean),
      queries: ['deep focus instrumental ambient', 'lofi study chill beats', 'minimal electronic focus'],
    },
  ];

  const topMixes: CuratedMixCard[] = topMixSpecs.map((spec, idx) => {
    const theme = TOP_MIX_THEMES[idx % TOP_MIX_THEMES.length];
    const sourcePool = spec.pool.length > 0 ? spec.pool : tasteRanked;
    const mixTracks = enforceDiversityOrder(sourcePool, {
      targetCount: TARGET_MIX_TRACK_COUNT,
      windowSize: 3,
      maxPerArtist: 1,
      maxTotalPerArtist: 5,
      seedKey: `${spec.id}-${dateKey}${nonceSuffix}`,
    });
    const cover = pickBestCover(mixTracks, usedCovers);
    const featured = extractFeaturedArtists(mixTracks, spec.seeds, 3);

    return {
      id: spec.id,
      shelf: 'top-mixes',
      kind: 'top-mix',
      title: spec.title,
      badgeLabel: 'Top Mix',
      subtitle: buildMixSubtitle(featured, 'artists'),
      description: spec.desc,
      accentColor: theme.accent,
      accentTextColor: theme.text,
      surfaceColor: '#14141b',
      seedArtists: spec.seeds,
      seedQueries: spec.queries,
      featuredArtists: featured,
      tracks: mixTracks,
      coverUrl: cover,
      artwork: {
        imageUrl: cover,
        palette: theme.palette,
        motif: 'horizon',
        monogram: spec.title.slice(0, 2).toUpperCase(),
      },
      updatedLabel: 'Updates daily · 50 songs',
      refreshKey: `${dateKey}${nonceSuffix}`,
      targetCount: TARGET_MIX_TRACK_COUNT,
    };
  });

  return {
    madeFor: [discoverWeekly, ...dailyMixes, releaseRadar],
    stations,
    topMixes,
  };
}
