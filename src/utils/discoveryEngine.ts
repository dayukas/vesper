import type { ArtworkVariant, Playlist, Track } from '../types/music';
import { matchesArtistName, splitArtistCredits } from './artistMatch';
import { formatDisplayArtist, formatDisplayTitle, normalizeText } from './formatters';
import {
  getCoreTrackKey,
  hasRealUserMusic,
  isDemoSeedTrack,
  isJunkHomeTrack,
  isOverlongForVibe,
  isVideoThumbnailUrl,
  MAX_CURATED_TRACK_SEC,
} from './officialArtwork';
import { isArtistBlocked, isTrackHidden } from './playbackTools';
import { scoreTrackForTaste, type TasteProfile } from './taste';
import { getCleanGenre } from './vibeQueue';
import {
  isCleanMusicTrack,
  isLikelyAiOrSlopTrack,
  isLowTrustAlgorithmicTrack,
  isSlopArtistName,
} from './trackQuality';

export const TARGET_MIX_TRACK_COUNT = 50;
export const MAX_TRACK_MIX_APPEARANCES = 3; // Allow natural overlap (1–3 mixes), never repeat across all mixes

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
  maxTotalPerArtist?: number;
  preserveOrder?: boolean;
}

export type MoreLikeShelfItem =
  | {
      kind: 'track';
      id: string;
      title: string;
      subtitle: string;
      track: Track;
    }
  | {
      kind: 'radio';
      id: string;
      title: string;
      subtitle: string;
      mix: CuratedMixCard;
    }
  | {
      kind: 'mix';
      id: string;
      title: string;
      eyebrow: string;
      subtitle: string;
      accentColor: string;
      surfacePalette: [string, string, string];
      mix: CuratedMixCard;
    }
  | {
      kind: 'artist';
      id: string;
      artistName: string;
      subtitle: string;
    };

export interface MoreLikeArtistShelf {
  id: string;
  artistName: string;
  artistKey: string;
  score: number;
  genreHint?: string;
  relatedArtists: string[];
  radioMix: CuratedMixCard;
  items: MoreLikeShelfItem[];
  allTracks: Track[];
}

export interface CuratedHomeShelves {
  madeFor: CuratedMixCard[];
  stations: CuratedMixCard[];
  topMixes: CuratedMixCard[];
  moreLikeArtists: MoreLikeArtistShelf[];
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

function isPreviewOnlyTrack(t: Track): boolean {
  return Boolean(
    t.isPreview ||
      t.source === 'preview' ||
      (t.source === 'deezer' && (!t.durationSec || t.durationSec <= 35))
  );
}

function prioritizeRealPlayable(tracks: Track[]): Track[] {
  const ytFull = tracks.filter(
    (t) => t.source === 'youtube' && Boolean(t.youtubeVideoId) && !isPreviewOnlyTrack(t)
  );
  const fullOther = tracks.filter(
    (t) => t.source !== 'youtube' && Boolean(t.streamUrl || t.blobUrl) && !isPreviewOnlyTrack(t)
  );
  const previews = tracks.filter((t) => Boolean(t.streamUrl) && isPreviewOnlyTrack(t));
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
    preserveOrder?: boolean;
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

  // Partition playable full-length tracks strictly ahead of 30s previews and non-stream fallbacks,
  // and only jitter within each priority tier so a 30s preview never jumps ahead of a full song.
  const fullTier: Track[] = [];
  const previewTier: Track[] = [];
  const fallbackTier: Track[] = [];
  for (const t of unique) {
    if (isPreviewOnlyTrack(t)) {
      previewTier.push(t);
    } else if (t.source === 'youtube' ? Boolean(t.youtubeVideoId) : Boolean(t.streamUrl || t.blobUrl)) {
      fullTier.push(t);
    } else {
      fallbackTier.push(t);
    }
  }

  if (options.seedKey && !options.preserveOrder) {
    const rand = createSeededRandom(options.seedKey);
    const jitterTier = (tier: Track[]) => {
      const jittered = tier.map((t, idx) => ({ t, score: idx + (rand() - 0.5) * 3.5 }));
      jittered.sort((a, b) => a.score - b.score);
      return jittered.map((j) => j.t);
    };
    fullTier.splice(0, fullTier.length, ...jitterTier(fullTier));
    previewTier.splice(0, previewTier.length, ...jitterTier(previewTier));
    fallbackTier.splice(0, fallbackTier.length, ...jitterTier(fallbackTier));
  }

  return appendWithDiversitySpacing(
    [],
    [...fullTier, ...previewTier, ...fallbackTier],
    {
      targetCount,
      windowSize,
      maxPerArtist,
      maxTotalPerArtist,
    }
  );
}

function appendWithDiversitySpacing(
  lockedPrefix: Track[],
  incomingCandidates: Track[],
  options: {
    targetCount: number;
    windowSize: number;
    maxPerArtist: number;
    maxTotalPerArtist: number;
  }
): Track[] {
  const { targetCount, windowSize, maxPerArtist, maxTotalPerArtist } = options;
  const out: Track[] = [...lockedPrefix.slice(0, targetCount)];
  const totalCounts = new Map<string, number>();
  for (const t of out) {
    const k = getPrimaryArtistKey(t.artist);
    totalCounts.set(k, (totalCounts.get(k) ?? 0) + 1);
  }
  const remaining = [...incomingCandidates];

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

    // Pass 2: relax sliding window if needed to reach targetCount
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

function getExposureKey(track: Track): string {
  const core = getCoreTrackKey(track);
  if (core && core !== '::') return core;
  return track.id;
}

/**
 * Ranks tracks by how few curated mixes/playlists already include them,
 * preferring fresh songs (0 uses), then 1–2 overlaps, and capping at `maxUses`
 * unless the pool would otherwise run empty.
 */
export function prioritizeByExposure(
  candidates: Track[],
  exposure: Map<string, number>,
  options: {
    maxUses?: number;
    minFallbackCount?: number;
  } = {}
): Track[] {
  const maxUses = options.maxUses ?? MAX_TRACK_MIX_APPEARANCES;
  const minFallback = options.minFallbackCount ?? 8;

  const seen = new Set<string>();
  const fresh: Track[] = [];
  const low: Track[] = [];
  const capped: Track[] = [];

  for (const t of candidates) {
    if (!t || !t.id) continue;
    const key = getExposureKey(t);
    if (seen.has(key)) continue;
    seen.add(key);
    const uses = exposure.get(key) ?? 0;
    if (uses === 0) fresh.push(t);
    else if (uses < maxUses) low.push({ ...t });
    else capped.push(t);
  }

  // Sort moderate-overlap tracks by ascending usage so 1-use beats 2-use
  low.sort((a, b) => (exposure.get(getExposureKey(a)) ?? 0) - (exposure.get(getExposureKey(b)) ?? 0));

  const underCap = [...fresh, ...low];
  if (underCap.length >= minFallback || capped.length === 0) {
    return underCap;
  }
  capped.sort((a, b) => (exposure.get(getExposureKey(a)) ?? 0) - (exposure.get(getExposureKey(b)) ?? 0));
  return [...underCap, ...capped.slice(0, Math.max(0, minFallback - underCap.length))];
}

function recordMixExposure(tracks: Track[], ...maps: Array<Map<string, number>>): void {
  const seen = new Set<string>();
  for (const t of tracks) {
    const key = getExposureKey(t);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    for (const map of maps) {
      map.set(key, (map.get(key) ?? 0) + 1);
    }
  }
}

export function mergeAndDiversifyMixTracks(
  existing: Track[],
  incoming: Track[],
  options: {
    targetCount?: number;
    excludeIds?: Set<string>;
    blockedTrackIds?: Set<string>;
    blockedTrackKeys?: ReadonlySet<string>;
    blockedArtistKeys?: Set<string>;
    seedKey?: string;
    maxTotalPerArtist?: number;
    preserveOrder?: boolean;
    lockExisting?: boolean;
  } = {}
): Track[] {
  const targetCount = options.targetCount ?? TARGET_MIX_TRACK_COUNT;
  const excludeIds = options.excludeIds;
  const blockedTrackIds = options.blockedTrackIds;
  const blockedTrackKeys = options.blockedTrackKeys;
  const blockedArtistKeys = options.blockedArtistKeys;
  const emptyIds = blockedTrackIds ?? new Set<string>();
  const emptyArtists = blockedArtistKeys ?? new Set<string>();
  const maxTotalPerArtist = options.maxTotalPerArtist ?? 6;

  const isUsable = (t: Track): boolean => {
    if (!isCleanMusicTrack(t, { maxDurationSec: MAX_CURATED_TRACK_SEC })) return false;
    if (isTrackHidden(t, emptyIds, emptyArtists, blockedTrackKeys)) return false;
    if (excludeIds?.has(t.id)) return false;
    return true;
  };

  // Append-only stable mode: preserve existing track positions 0..K-1 intact and ONLY
  // diversity-order & append genuinely new incoming tracks below them so live expansion
  // never causes rows 1..K to jump or swap indices while the user watches or listens.
  if (options.lockExisting && existing.length > 0) {
    const seenIds = new Set<string>();
    const seenCores = new Set<string>();
    const lockedPrefix: Track[] = [];
    for (const t of existing) {
      if (!t || !t.id || seenIds.has(t.id) || !isUsable(t)) continue;
      const core = getCoreTrackKey(t);
      if (core !== '::' && seenCores.has(core)) continue;
      seenIds.add(t.id);
      if (core !== '::') seenCores.add(core);
      lockedPrefix.push(t);
      if (lockedPrefix.length >= targetCount) break;
    }

    if (lockedPrefix.length >= targetCount || incoming.length === 0) {
      return lockedPrefix;
    }

    const usableIncoming = prioritizeRealPlayable(
      incoming.filter((t) => {
        if (!t || !t.id || seenIds.has(t.id) || !isUsable(t)) return false;
        const core = getCoreTrackKey(t);
        if (core !== '::' && seenCores.has(core)) return false;
        return true;
      })
    );
    const trustedIncoming = usableIncoming.filter(
      (t) => !isLowTrustAlgorithmicTrack(t, { minAudiusPlays: 350 })
    );
    const incomingPool =
      lockedPrefix.length + trustedIncoming.length >= Math.min(targetCount, 10)
        ? trustedIncoming
        : usableIncoming;

    const rankedIncoming = enforceDiversityOrder(incomingPool, {
      targetCount: Math.max(targetCount - lockedPrefix.length, incomingPool.length),
      windowSize: 3,
      maxPerArtist: 1,
      maxTotalPerArtist,
      seedKey: options.seedKey,
      preserveOrder: options.preserveOrder,
    });

    const tailOnly: Track[] = [];
    for (const t of rankedIncoming) {
      if (seenIds.has(t.id)) continue;
      const core = getCoreTrackKey(t);
      if (core !== '::' && seenCores.has(core)) continue;
      seenIds.add(t.id);
      if (core !== '::') seenCores.add(core);
      tailOnly.push(t);
    }

    return appendWithDiversitySpacing(lockedPrefix, tailOnly, {
      targetCount,
      windowSize: 3,
      maxPerArtist: 1,
      maxTotalPerArtist,
    });
  }

  const usable = prioritizeRealPlayable([...existing, ...incoming].filter(isUsable));
  const trustedUsable = usable.filter((t) => !isLowTrustAlgorithmicTrack(t, { minAudiusPlays: 350 }));
  const finalPool = trustedUsable.length >= Math.min(targetCount, 10) ? trustedUsable : usable;

  return enforceDiversityOrder(finalPool, {
    targetCount,
    windowSize: 3,
    maxPerArtist: 1,
    maxTotalPerArtist,
    seedKey: options.seedKey,
    preserveOrder: options.preserveOrder,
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
  blockedTrackKeys?: ReadonlySet<string>;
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
  /^(?:various artists?|unknown(?: artist)?|n\/a|none|va|soundtrack|ost|artist|feat\.?|ft\.?|null|undefined|youtube music|youtube|spotify|deezer|audius|release|topic|vevo|official|ncs|no copyright sounds|deep house chill|chill vibes?|lofi beats?|lofi girl|study music|night drive|workout mix|chill mix|top hits?|best songs?|music mix|playlist)$/i;

const MOOD_CHANNEL_ARTIST_RE =
  /\b(?:deep\s+house\s+chill|lofi\s+(?:beats?|chill|girl|study)|chill\s+(?:out|vibes?|beats?|music)|study\s+(?:beats?|music)|sleep\s+music|ambient\s+music|relaxing\s+music|workout\s+(?:mix|music)|gym\s+mix|party\s+mix|top\s+\d+\s+hits|non[\s-]*stop\s+mix|radio\s+mix|-\s*topic$)\b/i;

function isCleanArtistName(raw: string): boolean {
  const clean = raw.trim();
  if (clean.length < 2 || clean.length > 44) return false;
  if (JUNK_ARTIST_NAME_RE.test(clean)) return false;
  if (MOOD_CHANNEL_ARTIST_RE.test(clean)) return false;
  if (isSlopArtistName(clean)) return false;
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
    blockedTrackKeys,
    blockedArtistKeys,
    tasteProfile,
    personalizedArtists,
  } = input;

  const dateKey = input.dateKey ?? getDailySeedKey();
  const weekKey = input.weekKey ?? getWeeklySeedKey();
  const fridayKey = input.weekKey ? `R-${input.weekKey}` : getFridayReleaseSeedKey();
  const nonceSuffix = input.refreshNonce ? `-r${input.refreshNonce}` : '';

  const emptyIds = blockedTrackIds ?? new Set<string>();
  const emptyArtists = blockedArtistKeys ?? new Set<string>();
  const useRealOnly = hasRealUserMusic(tracks, likedTrackIds, recentIds);
  const rawPool = tracks.filter((t) => {
    if (!isCleanMusicTrack(t, { maxDurationSec: MAX_CURATED_TRACK_SEC })) return false;
    if (useRealOnly && isDemoSeedTrack(t)) return false;
    if (isTrackHidden(t, emptyIds, emptyArtists, blockedTrackKeys)) return false;
    return true;
  });

  const trustedPool = rawPool.filter((t) => !isLowTrustAlgorithmicTrack(t, { minAudiusPlays: 500 }));
  const chosenPool = trustedPool.length >= 12 ? trustedPool : rawPool;

  const basePlayable = prioritizeRealPlayable(
    chosenPool.length > 0
      ? chosenPool
      : tracks.filter(
          (t) =>
            t.playable &&
            t.source !== 'radio' &&
            !t.isLive &&
            !isOverlongForVibe(t, MAX_CURATED_TRACK_SEC) &&
            !isLikelyAiOrSlopTrack(t) &&
            !isTrackHidden(t, emptyIds, emptyArtists, blockedTrackKeys)
        )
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

  const canonicalArtistName = new Map<string, string>();
  const artistWeight = new Map<string, number>();
  const artistGenreMap = new Map<string, Set<string>>();
  const artistYearsMap = new Map<string, number[]>();

  const setCanonicalArtistName = (key: string, clean: string) => {
    const prev = canonicalArtistName.get(key);
    if (!prev) {
      canonicalArtistName.set(key, clean);
      return;
    }
    const isPrevFlatCase = prev === prev.toLowerCase() || prev === prev.toUpperCase();
    const isNextMixedCase = clean !== clean.toLowerCase() && clean !== clean.toUpperCase();
    if (isPrevFlatCase && isNextMixedCase) {
      canonicalArtistName.set(key, clean);
    }
  };

  const recordArtistWeight = (rawName: string, weight: number, genre?: string, year?: number) => {
    const clean = rawName.trim();
    if (!isCleanArtistName(clean)) return;
    if (blockedArtistKeys && blockedArtistKeys.size > 0 && isArtistBlocked(clean, blockedArtistKeys)) {
      return;
    }
    const key = normalizeText(clean);
    if (!key) return;
    setCanonicalArtistName(key, clean);
    artistWeight.set(key, (artistWeight.get(key) ?? 0) + weight);
    const cleanedGenre = getCleanGenre(genre);
    const g = normalizeText(cleanedGenre);
    if (g) {
      let set = artistGenreMap.get(key);
      if (!set) {
        set = new Set<string>();
        artistGenreMap.set(key, set);
      }
      set.add(g);
    }
    if (typeof year === 'number' && year >= 1950 && year <= 2030) {
      let yrs = artistYearsMap.get(key);
      if (!yrs) {
        yrs = [];
        artistYearsMap.set(key, yrs);
      }
      yrs.push(year);
    }
  };

  followedArtists.forEach((a, i) => recordArtistWeight(a, 18 - Math.min(i, 10)));
  personalizedArtists.forEach((a, i) => recordArtistWeight(a, 14 - Math.min(i, 8)));

  for (const pl of playlists) {
    for (const id of pl.trackIds ?? []) {
      const tr = trackById.get(id);
      if (!tr || (useRealOnly && isDemoSeedTrack(tr))) continue;
      getArtistCreditsForTrack(tr).forEach((name) => recordArtistWeight(name, 4, tr.genre, tr.year));
    }
  }
  for (const id of likedTrackIds) {
    const tr = trackById.get(id);
    if (!tr) continue;
    getArtistCreditsForTrack(tr).forEach((name) => recordArtistWeight(name, 6, tr.genre, tr.year));
  }
  for (const [id, count] of Object.entries(playCounts)) {
    const tr = trackById.get(id);
    if (!tr || count <= 0) continue;
    getArtistCreditsForTrack(tr).forEach((name) => recordArtistWeight(name, Math.min(count * 2, 10), tr.genre, tr.year));
  }

  const hasUserPersonalSignals =
    playlists.some((p) => (p.trackIds?.length ?? 0) > 0) ||
    likedTrackIds.size > 0 ||
    followedArtists.length > 0 ||
    Object.values(playCounts).some((c) => c > 0);

  if (hasUserPersonalSignals) {
    for (const tr of tasteRanked) {
      getArtistCreditsForTrack(tr).forEach((name) => recordArtistWeight(name, 1, tr.genre, tr.year));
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
  const topGenres = (tasteProfile?.topGenres ?? []).map((g) => getCleanGenre(g)).filter(Boolean);

  const getArtistMedianYear = (key: string): number | null => {
    const yrs = artistYearsMap.get(key);
    if (!yrs || yrs.length === 0) return null;
    const sorted = [...yrs].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };

  // Helper: find genuinely distinct musical peers for any artist using playlist co-occurrence -> genre overlap -> era-compatible rotated pool
  const getPeersForArtist = (artist: string, limit = 3, rotateOffset = 0): string[] => {
    const selfKey = normalizeText(artist);
    const selfYear = getArtistMedianYear(selfKey);
    const out: string[] = [];
    const seen = new Set<string>([selfKey]);

    const addCandidate = (cand: string, enforceEra = false) => {
      const clean = cand.trim();
      const key = normalizeText(clean);
      if (!clean || !key || seen.has(key) || matchesArtistName(clean, artist)) return;
      if (blockedArtistKeys && blockedArtistKeys.size > 0 && isArtistBlocked(clean, blockedArtistKeys)) return;
      if (enforceEra && selfYear !== null) {
        const peerYear = getArtistMedianYear(key);
        if (peerYear !== null && Math.abs(selfYear - peerYear) >= 18) return;
      }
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
        addCandidate(peer, true);
        if (out.length >= limit) return out;
      }
    }

    // 2. Shared genre peers in the user's library (era-compatible first)
    const myGenres = artistGenreMap.get(selfKey);
    if (myGenres && myGenres.size > 0) {
      const genrePeers = Array.from(artistGenreMap.entries())
        .filter(([otherKey, gs]) => otherKey !== selfKey && Array.from(gs).some((g) => myGenres.has(g)))
        .sort((a, b) => (artistWeight.get(b[0]) ?? 0) - (artistWeight.get(a[0]) ?? 0))
        .map(([k]) => canonicalArtistName.get(k) ?? '')
        .filter(Boolean);
      for (const peer of genrePeers) {
        addCandidate(peer, true);
        if (out.length >= limit) return out;
      }
    }

    // 3. Era-compatible rotated fallback so 1980s pop never lands inside modern radios
    const fallbackList = stationArtistPool.filter((a) => normalizeText(a) !== selfKey);
    if (fallbackList.length > 0) {
      const start = (rotateOffset * 2) % fallbackList.length;
      for (let i = 0; i < fallbackList.length && out.length < limit; i++) {
        addCandidate(fallbackList[(start + i) % fallbackList.length], true);
      }
      // Relax era only if fewer than `limit` peers exist in the entire pool
      for (let i = 0; i < fallbackList.length && out.length < limit; i++) {
        addCandidate(fallbackList[(start + i) % fallbackList.length], false);
      }
    }
    return out.slice(0, limit);
  };

  const usedCovers = new Set<string>();
  const globalMixExposure = new Map<string, number>();
  const dailyMixExposure = new Map<string, number>();
  const topMixExposure = new Map<string, number>();
  const likedSet = likedTrackIds;
  const recentSet = new Set(recentIds.slice(0, 20));
  const currentYear = new Date().getFullYear();

  // Track pure listening-affinity score (play counts + recency + likes + follows + playlists)
  // Used specifically to pick 1, 2, or 3 genuine "More like [Artist]" shelves without inventing random picks.
  const personalAffinityWeight = new Map<string, number>();
  const recordAffinity = (rawName: string, weight: number) => {
    const clean = rawName.trim();
    if (!isCleanArtistName(clean)) return;
    if (blockedArtistKeys && blockedArtistKeys.size > 0 && isArtistBlocked(clean, blockedArtistKeys)) {
      return;
    }
    const key = normalizeText(clean);
    if (!key) return;
    if (!canonicalArtistName.has(key)) canonicalArtistName.set(key, clean);
    personalAffinityWeight.set(key, (personalAffinityWeight.get(key) ?? 0) + weight);
  };

  followedArtists.forEach((a, i) => recordAffinity(a, 14 - Math.min(i, 6)));
  for (const [id, count] of Object.entries(playCounts)) {
    const tr = trackById.get(id);
    if (!tr || count <= 0 || (useRealOnly && isDemoSeedTrack(tr))) continue;
    getArtistCreditsForTrack(tr).forEach((name) => recordAffinity(name, Math.min(count * 4, 28)));
  }
  recentIds.slice(0, 20).forEach((id, idx) => {
    const tr = trackById.get(id);
    if (!tr || (useRealOnly && isDemoSeedTrack(tr))) return;
    const recencyBoost = idx < 5 ? 6 : idx < 12 ? 4 : 2;
    getArtistCreditsForTrack(tr).forEach((name) => recordAffinity(name, recencyBoost));
  });
  for (const id of likedTrackIds) {
    const tr = trackById.get(id);
    if (!tr || (useRealOnly && isDemoSeedTrack(tr))) continue;
    getArtistCreditsForTrack(tr).forEach((name) => recordAffinity(name, 5));
  }
  for (const pl of playlists) {
    if (pl.origin === 'curated') continue;
    for (const id of pl.trackIds ?? []) {
      const tr = trackById.get(id);
      if (!tr || (useRealOnly && isDemoSeedTrack(tr))) continue;
      getArtistCreditsForTrack(tr).forEach((name) => recordAffinity(name, 2));
    }
  }

  // --- 1. Made For You (8 cards: Discover Weekly + Daily Mix 01..06 + Release Radar) ---
  // Discover Weekly mirrors Spotify's novelty-first model: exclude liked/recent/heavily played,
  // prioritize adjacent peer artists (co-occurrence + genre neighbors) before falling back to top artists.
  const unseenDiscoveryPool = tasteRanked.filter(
    (t) => !likedSet.has(t.id) && !recentSet.has(t.id) && (playCounts[t.id] ?? 0) <= 1
  );
  const discoverAnchorArtists = topArtists.slice(0, 4);
  const discoverPeerSet = new Set<string>();
  const discoverPeerNames: string[] = [];
  for (const anchor of discoverAnchorArtists) {
    for (const peer of getPeersForArtist(anchor, 3, 1)) {
      const pKey = normalizeText(peer);
      if (!pKey || discoverPeerSet.has(pKey)) continue;
      if (discoverAnchorArtists.some((a) => normalizeText(a) === pKey)) continue;
      discoverPeerSet.add(pKey);
      discoverPeerNames.push(peer);
    }
  }
  const discoverSeeds =
    discoverPeerNames.length >= 2
      ? [...discoverPeerNames.slice(0, 3), discoverAnchorArtists[0]].filter(Boolean)
      : discoverAnchorArtists;

  const discoverPeerMatches = unseenDiscoveryPool.filter((t) =>
    discoverPeerNames.some((p) => matchesArtistName(t.artist, p))
  );
  const discoverAnchorMatches = unseenDiscoveryPool.filter(
    (t) =>
      !discoverPeerMatches.some((pm) => pm.id === t.id) &&
      discoverAnchorArtists.some((a) => matchesArtistName(t.artist, a))
  );
  const discoverCandidatePool = [...discoverPeerMatches, ...discoverAnchorMatches];
  const discoverTracks = enforceDiversityOrder(
    discoverCandidatePool.length >= 12
      ? discoverCandidatePool
      : hasUserPersonalSignals && unseenDiscoveryPool.length >= 12
      ? [...discoverCandidatePool, ...unseenDiscoveryPool]
      : discoverCandidatePool,
    {
      targetCount: TARGET_MIX_TRACK_COUNT,
      windowSize: 4,
      maxPerArtist: 1,
      maxTotalPerArtist: 2,
      seedKey: `discover-${weekKey}${nonceSuffix}`,
    }
  );
  recordMixExposure(discoverTracks, globalMixExposure);
  const discoverFeatured = extractFeaturedArtists(
    discoverTracks,
    discoverPeerNames.length >= 2 ? discoverPeerNames.slice(0, 2) : discoverAnchorArtists.slice(0, 2),
    3
  );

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
      ...discoverAnchorArtists.slice(0, 2).map((a) => `${a} similar artists underground`),
      ...discoverPeerNames.slice(0, 2).map((p) => `${p} deep cuts`),
      ...topGenres.slice(0, 1).map((g) => `best ${g} deep cuts`),
      discoverAnchorArtists[2] ? `${discoverAnchorArtists[2]} radio mix` : 'indie hidden gems new music',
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
    maxTotalPerArtist: 2,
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
    const leadKey = normalizeText(lead);
    const leadGenres = artistGenreMap.get(leadKey);
    const genreHint =
      (leadGenres && leadGenres.size > 0 ? Array.from(leadGenres)[0] : undefined) ??
      topGenres[idx % Math.max(1, topGenres.length)];

    // Core familiar cluster tracks (lead + co-occurrence/genre peers)
    const artistCluster = tasteRanked.filter(
      (t) =>
        matchesArtistName(t.artist, lead) ||
        peers.some((p) => matchesArtistName(t.artist, p))
    );
    const clusterIds = new Set(artistCluster.map((t) => t.id));

    // Coherent same-genre supplement so Daily Mix 01–06 stay musically focused instead of dumping unrelated tracks
    const sameGenreSupplement = genreHint
      ? tasteRanked.filter(
          (t) =>
            !clusterIds.has(t.id) &&
            normalizeText(t.genre ?? '').includes(normalizeText(genreHint))
        )
      : [];

    const moodFallback = !hasUserPersonalSignals
      ? []
      : idx === 2
      ? energyPool
      : idx === 3
      ? chillPool
      : idx === 4
      ? deepCutsPool
      : idx === 5
      ? energyPool
      : [];
    const filteredMoodSupplement = moodFallback.filter(
      (t) => !clusterIds.has(t.id) && !sameGenreSupplement.some((g) => g.id === t.id)
    );

    // Keep familiar cluster first, fill with same-genre neighbors, and only lean on mood fallback when sparse
    const strictPool =
      artistCluster.length >= 10
        ? [...artistCluster, ...sameGenreSupplement.slice(0, 12)]
        : [...artistCluster, ...sameGenreSupplement.slice(0, 18), ...filteredMoodSupplement.slice(0, 18)];

    const querySuffix =
      idx === 2
        ? 'hype upbeat songs'
        : idx === 3
        ? 'chill late night songs'
        : idx === 4
        ? 'deep cuts essentials'
        : idx === 5
        ? 'new wave songs'
        : 'top songs';

    return {
      seedArtist: lead,
      peers,
      genreHint,
      pool: strictPool,
      queries: [
        `${lead} ${querySuffix}`,
        peers[0] ? `${peers[0]} similar songs` : `${lead} similar songs`,
        peers[1] ? `${peers[1]} best tracks` : genreHint ? `${genreHint} top songs` : `${lead} official audio`,
      ],
    };
  });

  const dailyMixes: CuratedMixCard[] = dailyClusterConfigs.map((cfg, idx) => {
    const theme = DAILY_MIX_THEMES[idx];
    const seeds = [cfg.seedArtist, ...cfg.peers].filter(Boolean);
    const budgetPool = prioritizeByExposure(cfg.pool, dailyMixExposure, {
      maxUses: 2,
      minFallbackCount: 10,
    });
    const mixTracks = enforceDiversityOrder(budgetPool, {
      targetCount: TARGET_MIX_TRACK_COUNT,
      windowSize: 3,
      maxPerArtist: 1,
      maxTotalPerArtist: 6,
      seedKey: `daily-${theme.num}-${dateKey}${nonceSuffix}`,
    });
    recordMixExposure(mixTracks, dailyMixExposure, globalMixExposure);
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
      maxTotalPerArtist: 6,
    };
  });

  // Release Radar (card #8 — newest tracks from followed/liked/top artists, strict newest-first ordering)
  const releaseRadarSeeds = Array.from(
    new Set([...followedArtists.filter(isCleanArtistName), ...topArtists].slice(0, 6))
  ).slice(0, 6);
  const followedLower = new Set(followedArtists.map((a) => normalizeText(a)));
  const releaseLeadArtist = releaseRadarSeeds[1] ?? releaseRadarSeeds[0] ?? 'The Weeknd';
  const releasePoolRaw = tasteRanked.filter((t) =>
    releaseRadarSeeds.some((a) => matchesArtistName(t.artist, a))
  );
  const releasePoolSorted = [...releasePoolRaw].sort((a, b) => {
    const yearDiff = (b.year ?? 0) - (a.year ?? 0);
    if (yearDiff !== 0) return yearDiff;
    const aFollowed = followedLower.has(getPrimaryArtistKey(a.artist)) ? 1 : 0;
    const bFollowed = followedLower.has(getPrimaryArtistKey(b.artist)) ? 1 : 0;
    return bFollowed - aFollowed;
  });
  const releaseTracks = enforceDiversityOrder(
    prioritizeByExposure(releasePoolSorted, globalMixExposure, {
      maxUses: MAX_TRACK_MIX_APPEARANCES,
      minFallbackCount: 12,
    }),
    {
      targetCount: TARGET_MIX_TRACK_COUNT,
      windowSize: 3,
      maxPerArtist: 1,
      maxTotalPerArtist: 4,
      seedKey: `release-radar-${fridayKey}${nonceSuffix}`,
      preserveOrder: true,
    }
  );
  recordMixExposure(releaseTracks, globalMixExposure);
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
    maxTotalPerArtist: 4,
    preserveOrder: true,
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

    const stationTracksRaw = enforceDiversityOrder(initialPool, {
      targetCount: TARGET_MIX_TRACK_COUNT,
      windowSize: 3,
      maxPerArtist: 1,
      maxTotalPerArtist: 7,
      seedKey: `station-${normalizeText(artist)}-${dateKey}${nonceSuffix}`,
    });
    // Ensure a radio station opens on its seed artist when an exact flagship track exists
    const seedLeadIdx = stationTracksRaw.findIndex((t) => matchesArtistName(t.artist, artist));
    const stationTracks =
      seedLeadIdx > 0
        ? [
            stationTracksRaw[seedLeadIdx],
            ...stationTracksRaw.slice(0, seedLeadIdx),
            ...stationTracksRaw.slice(seedLeadIdx + 1),
          ]
        : stationTracksRaw;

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
        `${artist} top songs`,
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

  const top0Peers = getPeersForArtist(topArtists[0], 3, 0);
  const topMixSpecs = [
    {
      id: 'top-hype',
      title: 'Hype Mix',
      desc: 'High-energy anthems and heavy rotation bangers tuned to your taste.',
      pool: energyPool,
      seeds: [topArtists[5] ?? topArtists[1], topArtists[0]].filter(Boolean),
      queries: ['hype rap electronic songs', 'high energy bangers', topArtists[0] ? `${topArtists[0]} upbeat songs` : 'workout songs'],
    },
    {
      id: 'top-chill',
      title: 'Chill Mix',
      desc: 'Smooth, laid-back favorites for winding down or background listening.',
      pool: chillPool,
      seeds: [topArtists[1], topArtists[2]].filter(Boolean),
      queries: ['chill indie r&b songs', 'laid back acoustic pop', topArtists[2] ? `${topArtists[2]} chill songs` : 'chill songs'],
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
      queries: ['late night drive songs', 'dark synthwave r&b', 'midnight vibes songs'],
    },
    {
      id: 'top-artist-spotlight',
      title: `${topArtists[0]} Mix`,
      desc: `Inspired by ${topArtists[0]} and the artists orbiting their sound.`,
      pool: tasteRanked.filter(
        (t) =>
          matchesArtistName(t.artist, topArtists[0]) ||
          top0Peers.some((p) => matchesArtistName(t.artist, p))
      ),
      seeds: [topArtists[0], ...top0Peers.slice(0, 2)].filter(Boolean),
      queries: [`${topArtists[0]} best songs`, `${topArtists[0]} similar artists`, topArtists[1] ? `${topArtists[1]} top songs` : 'pop hits'],
    },
    {
      id: 'top-genre-spotlight',
      title: formatGenreTitle(topGenres[0], 'Electronic'),
      desc: `The best of ${topGenres[0] || 'electronic'} pulled from your favorites and fresh releases.`,
      pool: topGenres[0]
        ? tasteRanked.filter((t) => normalizeText(t.genre).includes(normalizeText(topGenres[0])))
        : tasteRanked,
      seeds: [topArtists[2] ?? topArtists[1], topArtists[3]].filter(Boolean),
      queries: [`best ${topGenres[0] || 'electronic'} songs`, `${topGenres[0] || 'electronic'} hits ${currentYear}`, topArtists[2] ? `${topArtists[2]} top songs` : 'electronic songs'],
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
    const budgetPool = prioritizeByExposure(
      prioritizeByExposure(sourcePool, topMixExposure, {
        maxUses: 2,
        minFallbackCount: 10,
      }),
      globalMixExposure,
      {
        maxUses: MAX_TRACK_MIX_APPEARANCES,
        minFallbackCount: 8,
      }
    );
    const mixTracks = enforceDiversityOrder(budgetPool, {
      targetCount: TARGET_MIX_TRACK_COUNT,
      windowSize: 3,
      maxPerArtist: 1,
      maxTotalPerArtist: 5,
      seedKey: `${spec.id}-${dateKey}${nonceSuffix}`,
    });
    recordMixExposure(mixTracks, topMixExposure, globalMixExposure);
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
      maxTotalPerArtist: 5,
    };
  });

  // --- 4. Dynamic "More like [Artist]" shelves (1, 2, or 3 based on strongest real listening affinity) ---
  // Shows 0 when a user has no real listening history yet (no random filler).
  const rankedAffinityEntries = Array.from(personalAffinityWeight.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([key, score]) => ({
      key,
      name: canonicalArtistName.get(key) ?? '',
      score,
    }))
    .filter((entry) => Boolean(entry.name) && entry.score >= 4);

  const selectedMoreLike: typeof rankedAffinityEntries = [];
  if (rankedAffinityEntries.length >= 1) {
    const topScore = rankedAffinityEntries[0].score;
    selectedMoreLike.push(rankedAffinityEntries[0]);
    if (
      rankedAffinityEntries.length >= 2 &&
      rankedAffinityEntries[1].score >= Math.max(8, topScore * 0.25)
    ) {
      selectedMoreLike.push(rankedAffinityEntries[1]);
    }
    if (
      rankedAffinityEntries.length >= 3 &&
      rankedAffinityEntries[2].score >= Math.max(8, topScore * 0.18)
    ) {
      selectedMoreLike.push(rankedAffinityEntries[2]);
    }
  }

  const MORE_LIKE_ACCENTS: Array<{ accent: string; palette: [string, string, string] }> = [
    { accent: '#d01840', palette: ['#16060b', '#6d1229', '#d01840'] },
    { accent: '#f06078', palette: ['#17080e', '#651e34', '#f06078'] },
    { accent: '#e86852', palette: ['#1a0907', '#6c2217', '#e86852'] },
  ];

  const moreLikeArtists: MoreLikeArtistShelf[] = selectedMoreLike.map((entry, idx) => {
    const artistName = entry.name;
    const artistKey = entry.key;
    const slug = artistKey.replace(/[^a-z0-9]+/g, '-') || String(idx);
    const matchingStation = stations.find((s) => normalizeText(s.title) === artistKey);
    const peers = matchingStation
      ? matchingStation.featuredArtists.filter((p) => normalizeText(p) !== artistKey).slice(0, 5)
      : getPeersForArtist(artistName, 5, idx + 2);
    const myGenres = artistGenreMap.get(artistKey);
    const candidateRawGenre =
      myGenres && myGenres.size > 0
        ? Array.from(myGenres)[0]
        : topGenres[idx % Math.max(1, topGenres.length)];
    const rawGenre = getCleanGenre(candidateRawGenre) || undefined;
    const prettyGenre = rawGenre
      ? rawGenre
          .split(/\s+/)
          .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : ''))
          .join(' ')
      : undefined;

    const peerTracks = tasteRanked.filter(
      (t) =>
        !matchesArtistName(t.artist, artistName) &&
        peers.some((p) => matchesArtistName(t.artist, p))
    );
    const genreTracks =
      rawGenre && peerTracks.length < 8
        ? tasteRanked.filter(
            (t) =>
              !matchesArtistName(t.artist, artistName) &&
              !peerTracks.some((pt) => pt.id === t.id) &&
              normalizeText(t.genre ?? '').includes(normalizeText(rawGenre))
          )
        : [];
    const selfTracks = tasteRanked.filter((t) => matchesArtistName(t.artist, artistName));

    const combinedPool = enforceDiversityOrder([...peerTracks, ...genreTracks, ...selfTracks], {
      targetCount: TARGET_MIX_TRACK_COUNT,
      windowSize: 2,
      maxPerArtist: 1,
      maxTotalPerArtist: 5,
      seedKey: `more-like-${slug}-${dateKey}${nonceSuffix}`,
    });

    const accentTheme = MORE_LIKE_ACCENTS[idx % MORE_LIKE_ACCENTS.length];
    const stationTheme = STATION_THEMES[idx % STATION_THEMES.length];

    // Strict dedupe for More Like shelf track cards so duplicate uploads / remixes / mashups never appear twice
    const seenShelfCore = new Set<string>();
    const seenShelfTitle = new Set<string>();
    const trackCandidates: Track[] = [];
    for (const tr of [...peerTracks, ...genreTracks]) {
      if (!isCleanMusicTrack(tr, { maxDurationSec: MAX_CURATED_TRACK_SEC })) continue;
      const core = getCoreTrackKey(tr);
      const displayTitleKey = normalizeText(
        formatDisplayTitle(tr.title, tr.artist).replace(/\([^)]*$/g, '').trim()
      );
      if (core !== '::' && seenShelfCore.has(core)) continue;
      if (displayTitleKey && displayTitleKey.length >= 3 && seenShelfTitle.has(displayTitleKey)) continue;
      if (core !== '::') seenShelfCore.add(core);
      if (displayTitleKey) seenShelfTitle.add(displayTitleKey);
      trackCandidates.push(tr);
    }

    const usedMoreLikeCovers = new Set<string>();
    if (trackCandidates[0]?.artwork?.imageUrl) {
      usedMoreLikeCovers.add(trackCandidates[0].artwork.imageUrl);
    }
    if (trackCandidates[1]?.artwork?.imageUrl) {
      usedMoreLikeCovers.add(trackCandidates[1].artwork.imageUrl);
    }
    const freshCover = pickBestCover(combinedPool, usedMoreLikeCovers);
    const waveCover = pickBestCover(
      [...combinedPool.slice(1), ...genreTracks, ...peerTracks],
      usedMoreLikeCovers
    );

    const radioMix: CuratedMixCard = matchingStation ?? {
      id: `station-${slug}`,
      shelf: 'stations',
      kind: 'radio-station',
      title: artistName,
      badgeLabel: 'RADIO',
      subtitle: buildMixSubtitle(peers.slice(0, 3), 'with'),
      description: `Non-stop radio station inspired by ${artistName}, featuring similar artists and sounds.`,
      accentColor: stationTheme.bg,
      accentTextColor: stationTheme.ink,
      surfaceColor: stationTheme.bg,
      seedArtists: [artistName, ...peers.slice(0, 2)],
      seedQueries: [
        `${artistName} top songs`,
        `${artistName} similar artists`,
        ...peers.slice(0, 2).map((p) => `${p} best tracks`),
      ],
      featuredArtists: peers.slice(0, 3),
      tracks: combinedPool,
      coverUrl:
        selfTracks.find((t) => t.artwork?.imageUrl && !isVideoThumbnailUrl(t.artwork.imageUrl))
          ?.artwork.imageUrl ??
        combinedPool.find((t) => t.artwork?.imageUrl && !isVideoThumbnailUrl(t.artwork.imageUrl))
          ?.artwork.imageUrl,
      artwork: {
        imageUrl: selfTracks.find((t) => t.artwork?.imageUrl)?.artwork.imageUrl,
        palette: stationTheme.palette,
        motif: 'rings',
        monogram: artistName.slice(0, 2).toUpperCase(),
      },
      updatedLabel: 'Non-stop station · 50 songs',
      refreshKey: `${dateKey}${nonceSuffix}`,
      targetCount: TARGET_MIX_TRACK_COUNT,
      maxTotalPerArtist: 6,
    };

    const freshFindsMix: CuratedMixCard = {
      id: `more-like-fresh-${slug}`,
      shelf: 'top-mixes',
      kind: 'top-mix',
      title: prettyGenre ? `${prettyGenre} Finds` : `${artistName} Scene`,
      badgeLabel: 'Fresh Finds',
      subtitle: buildMixSubtitle(peers.slice(0, 3), 'artists'),
      description: `Fresh picks and underrated releases orbiting ${artistName}${prettyGenre ? ` in ${prettyGenre}` : ''}.`,
      accentColor: accentTheme.accent,
      accentTextColor: '#fcfcfc',
      surfaceColor: '#14141b',
      seedArtists: [artistName, ...peers.slice(0, 2)],
      seedQueries: [
        prettyGenre ? `fresh ${prettyGenre} ${currentYear}` : `${artistName} underground songs`,
        `${artistName} similar songs`,
        peers[0] ? `${peers[0]} top songs` : `${artistName} similar artists`,
      ],
      featuredArtists: peers.slice(0, 3),
      tracks: combinedPool,
      coverUrl: freshCover,
      artwork: {
        imageUrl: freshCover,
        palette: accentTheme.palette,
        motif: 'prism',
        monogram: (prettyGenre ?? artistName).slice(0, 2).toUpperCase(),
      },
      updatedLabel: 'Updates daily · 50 songs',
      refreshKey: `${dateKey}${nonceSuffix}`,
      targetCount: TARGET_MIX_TRACK_COUNT,
      maxTotalPerArtist: 5,
    };

    const nextWaveMix: CuratedMixCard = {
      id: `more-like-wave-${slug}`,
      shelf: 'top-mixes',
      kind: 'top-mix',
      title: prettyGenre ? `${prettyGenre} Next` : 'Next Wave',
      badgeLabel: 'Curated Mix',
      subtitle: peers.length >= 2 ? `With ${peers.slice(0, 3).join(', ')} and more` : `Sounds close to ${artistName}`,
      description: `Rising artists and deep cuts listeners of ${artistName} also spin.`,
      accentColor: '#f07c66',
      accentTextColor: '#fcfcfc',
      surfaceColor: '#181014',
      seedArtists: [...peers.slice(0, 3), artistName].filter(Boolean),
      seedQueries: [
        peers[0] ? `${peers[0]} similar artists` : `${artistName} hidden gems`,
        prettyGenre ? `rising ${prettyGenre} artists ${currentYear}` : `${artistName} playlist`,
      ],
      featuredArtists: peers.slice(0, 3),
      tracks: enforceDiversityOrder([...genreTracks, ...peerTracks], {
        targetCount: TARGET_MIX_TRACK_COUNT,
        windowSize: 3,
        maxPerArtist: 1,
        maxTotalPerArtist: 4,
        seedKey: `more-like-wave-${slug}-${dateKey}${nonceSuffix}`,
      }),
      coverUrl: waveCover,
      artwork: {
        imageUrl: waveCover,
        palette: ['#180b0e', '#5a1e2e', '#f07c66'],
        motif: 'horizon',
        monogram: 'NW',
      },
      updatedLabel: 'Updates daily · 50 songs',
      refreshKey: `${dateKey}${nonceSuffix}`,
      targetCount: TARGET_MIX_TRACK_COUNT,
      maxTotalPerArtist: 4,
    };

    // Compose Spotify-inspired mixed row: Track -> Editorial Mix -> Track -> Radio -> Next Wave -> Artist(s) -> more tracks
    const items: MoreLikeShelfItem[] = [];
    if (trackCandidates[0]) {
      items.push({
        kind: 'track',
        id: `ml-${slug}-t0-${trackCandidates[0].id}`,
        title: formatDisplayTitle(trackCandidates[0].title, trackCandidates[0].artist),
        subtitle: formatDisplayArtist(trackCandidates[0].artist),
        track: trackCandidates[0],
      });
    }
    items.push({
      kind: 'mix',
      id: freshFindsMix.id,
      title: freshFindsMix.title,
      eyebrow: 'Fresh Finds',
      subtitle: freshFindsMix.subtitle,
      accentColor: accentTheme.accent,
      surfacePalette: accentTheme.palette,
      mix: freshFindsMix,
    });
    if (trackCandidates[1]) {
      items.push({
        kind: 'track',
        id: `ml-${slug}-t1-${trackCandidates[1].id}`,
        title: formatDisplayTitle(trackCandidates[1].title, trackCandidates[1].artist),
        subtitle: formatDisplayArtist(trackCandidates[1].artist),
        track: trackCandidates[1],
      });
    }
    items.push({
      kind: 'radio',
      id: `ml-${slug}-radio`,
      title: `${artistName} Radio`,
      subtitle: radioMix.subtitle,
      mix: radioMix,
    });
    items.push({
      kind: 'mix',
      id: nextWaveMix.id,
      title: nextWaveMix.title,
      eyebrow: 'Up Next',
      subtitle: nextWaveMix.subtitle,
      accentColor: '#f07c66',
      surfacePalette: ['#180b0e', '#5a1e2e', '#f07c66'],
      mix: nextWaveMix,
    });
    peers.slice(0, 2).forEach((peerName, pIdx) => {
      items.push({
        kind: 'artist',
        id: `ml-${slug}-artist-${pIdx}-${normalizeText(peerName)}`,
        artistName: peerName,
        subtitle: 'Artist',
      });
    });
    trackCandidates.slice(2, 5).forEach((tr, tIdx) => {
      items.push({
        kind: 'track',
        id: `ml-${slug}-tx-${tIdx}-${tr.id}`,
        title: formatDisplayTitle(tr.title, tr.artist),
        subtitle: formatDisplayArtist(tr.artist),
        track: tr,
      });
    });

    return {
      id: `more-like-${slug}`,
      artistName,
      artistKey,
      score: entry.score,
      genreHint: prettyGenre,
      relatedArtists: peers,
      radioMix,
      items,
      allTracks: combinedPool,
    };
  });

  return {
    madeFor: [discoverWeekly, ...dailyMixes, releaseRadar],
    stations,
    topMixes,
    moreLikeArtists,
  };
}
