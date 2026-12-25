import type { Track } from '../types/music';
import { normalizeText } from '../utils/formatters';
import { youtubeService } from './youtubeService';
import { onlineStreamingService } from './onlineStreamingService';
import { openverseService } from './openverseService';
import { ccmixterService } from './ccmixterService';
import { internetArchiveService } from './internetArchiveService';

export interface FullTrackTarget {
  id?: string;
  title: string;
  artist: string;
  album?: string;
  isrc?: string;
  durationSec?: number;
  fullDurationSec?: number;
  isPreview?: boolean;
  subtitle?: string;
  artwork?: Track['artwork'];
}

export interface FullTrackMatchResult {
  track: Track;
  score: number;
  durationDeltaSec: number | null;
  reason: 'isrc' | 'catalog' | 'youtube' | 'audius' | 'jamendo' | 'openverse' | 'ccmixter' | 'archive' | 'other';
}

export interface ResolveFullTrackOptions {
  signal?: AbortSignal;
  /** Optional custom provider search hook for testing or desktop backends */
  searchPrimary?: (cleanQuery: string, target: FullTrackTarget, signal?: AbortSignal) => Promise<Track[]>;
  searchFallback?: (cleanQuery: string, target: FullTrackTarget, signal?: AbortSignal) => Promise<Track[]>;
}

const UNWANTED_VARIANT_PATTERNS: Array<{ token: string; regex: RegExp }> = [
  { token: 'slowed', regex: /\bslowed\b/i },
  { token: 'reverb', regex: /\breverb\b/i },
  { token: 'nightcore', regex: /\bnightcore\b/i },
  { token: 'sped up', regex: /\bsped[\s-]?up\b/i },
  { token: '8d', regex: /\b8d\s*(?:audio|music)?\b/i },
  { token: 'karaoke', regex: /\bkaraoke\b/i },
  { token: 'instrumental', regex: /\binstrumental\b/i },
  { token: 'tribute', regex: /\btribute\b/i },
  { token: 'cover', regex: /\bcover\b/i },
  { token: 'reaction', regex: /\breaction\b/i },
  { token: 'tutorial', regex: /\btutorial\b/i },
  { token: 'loop', regex: /\b(?:1\s*hour|10\s*hours?|hour\s*loop|extended\s*loop|extended)\b/i },
  { token: 'teaser', regex: /\b(?:teaser|trailer|snippet|preview)\b/i },
  { token: 'live', regex: /\blive\s+(?:at|from|in|on)\b|\(live\)|\[live\]/i },
  { token: 'remix', regex: /\bremix\b/i },
  { token: 'acoustic', regex: /\bacoustic\b/i },
  { token: 'fingerstyle', regex: /\b(?:fingerstyle|violin\s*cover|viol[ií]n|piano\s*cover|guitar\s*cover|flute\s*cover|music\s*box|lullaby)\b/i },
];

const SOURCE_PRIORITY_BONUS: Record<string, number> = {
  local: 14,
  youtube: 10,
  audius: 8,
  hearthis: 7,
  jamendo: 6,
  fma: 4,
  openverse: 3,
  ccmixter: 3,
  archive: 2,
};

const RESOLVER_CACHE_MAX = 150;
const MISS_CACHE_TTL_MS = 60_000;
// In-memory only — never persist Jamendo matches to localStorage.
const resolverCache = new Map<string, { value: FullTrackMatchResult | null; expiresAt: number }>();

function cacheGet(key: string): FullTrackMatchResult | null | undefined {
  const entry = resolverCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    resolverCache.delete(key);
    return undefined;
  }
  return entry.value;
}

function cacheSet(key: string, value: FullTrackMatchResult | null): void {
  if (resolverCache.size >= RESOLVER_CACHE_MAX) {
    const oldest = resolverCache.keys().next().value;
    if (oldest) resolverCache.delete(oldest);
  }
  resolverCache.set(key, {
    value,
    expiresAt: value ? Number.POSITIVE_INFINITY : Date.now() + MISS_CACHE_TTL_MS,
  });
}

export function clearFullTrackResolverCache(): void {
  resolverCache.clear();
}

/**
 * Strips edition tags like "- Original", "(Remastered)", "(feat. ...)", and
 * video labels so searches hit the real recording reliably.
 */
export function getCleanTitleOnly(title: string): string {
  return (title || '')
    .replace(/\s*[\(\[][^)\]]*(?:remaster(?:ed)?|deluxe|bonus|edition|explicit|clean|official\s*(?:music\s*)?(?:video|audio)|lyric(?:s)?(?:\s*video)?|hd|4k|hq|visualizer|mv|mono|stereo|anniversary|album\s*version|radio\s*edit|single\s*version|original(?:\s+soundtrack|\s+mix|\s+version)?|from\s+)[^)\]]*[\)\]]/gi, '')
    .replace(/\s*[\(\[](?:feat\.?|ft\.?|with)\s+[^)\]]+[\)\]]/gi, '')
    .replace(/\s+(?:feat\.?|ft\.?)\s+.+$/gi, '')
    .replace(/\s+[-—–]\s*(?:original(?:\s+mix|\s+version|\s+soundtrack)?|remaster(?:ed)?(?:\s+\d{4})?|\d{4}\s+remaster(?:ed)?|single\s*version|album\s*version|radio\s*edit|theme|ost).*$/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Strips edition tags, video labels, and featured artist noise so cross-source
 * search hits the official studio recording reliably.
 */
export function buildCleanResolverQuery(title: string, artist: string): string {
  const cleanTitle = getCleanTitleOnly(title);

  const primaryArtist = (artist || '')
    .split(/\s*(?:,|&|;|\/|\bx\b|\bfeat\.?\b|\bft\.?\b|\bwith\b)\s*/i)[0]
    ?.trim() || (artist || '').trim();

  return `${primaryArtist} ${cleanTitle || title}`.replace(/\s{2,}/g, ' ').trim();
}

/**
 * Extracts the real full song length in seconds when available, even for 30s
 * Deezer/iTunes preview objects.
 */
export function getTargetFullDurationSec(target: FullTrackTarget): number | null {
  if (typeof target.fullDurationSec === 'number' && target.fullDurationSec > 35) {
    return Math.round(target.fullDurationSec);
  }
  if (typeof target.subtitle === 'string') {
    const m = target.subtitle.match(/full\s+length\s+(\d+):(\d{2})/i);
    if (m) {
      const parsed = Number(m[1]) * 60 + Number(m[2]);
      if (parsed > 35) return parsed;
    }
  }
  if (!target.isPreview && typeof target.durationSec === 'number' && target.durationSec > 35) {
    return Math.round(target.durationSec);
  }
  return null;
}

function getCoreTitle(raw: string): string {
  return normalizeText(getCleanTitleOnly(raw));
}

function tokenOverlap(a: string, b: string): number {
  const ta = a.split(' ').filter((w) => w.length > 1);
  const tb = b.split(' ').filter((w) => w.length > 1);
  if (ta.length === 0 || tb.length === 0) return 0;
  const setB = new Set(tb);
  let hits = 0;
  for (const w of ta) {
    if (setB.has(w)) hits += 1;
  }
  return hits / Math.max(ta.length, tb.length);
}

function hasUnwantedVariant(candidateTitle: string, targetTitle: string): boolean {
  for (const p of UNWANTED_VARIANT_PATTERNS) {
    if (p.regex.test(candidateTitle) && !p.regex.test(targetTitle)) {
      return true;
    }
  }
  return false;
}

function mapReasonFromSource(source: Track['source']): FullTrackMatchResult['reason'] {
  if (source === 'youtube') return 'youtube';
  if (source === 'audius') return 'audius';
  if (source === 'jamendo') return 'jamendo';
  if (source === 'openverse') return 'openverse';
  if (source === 'ccmixter') return 'ccmixter';
  if (source === 'archive') return 'archive';
  if (source === 'local') return 'catalog';
  return 'other';
}

export function needsFullTrackUpgrade(track: Partial<Track> | null | undefined): boolean {
  if (!track || track.playable === false || track.isLive) return false;
  if (track.isPreview || track.source === 'preview') return true;
  if (track.source === 'deezer') {
    return !track.durationSec || track.durationSec <= 35;
  }
  return false;
}

const GENERIC_STREAM_ARTIST_RE =
  /^(?:internet\s*archive|archive|audius|audius\s*stream|jamendo|openverse|ccmixter|youtube|youtube\s*music|unknown(?:\s*artist)?|various\s*artists)$/i;
const GENERIC_STREAM_ALBUM_RE =
  /^(?:youtube\s*music|single|internet\s*archive|archive|audius|audius\s*stream|jamendo|openverse|ccmixter|unknown(?:\s*album)?)$/i;

export function mergeResolvedFullTrack(previewTrack: Track, fullTrack: Track): Track {
  const previewArtist = (previewTrack.artist || '').trim();
  const keepPreviewArtist = Boolean(previewArtist) && !GENERIC_STREAM_ARTIST_RE.test(previewArtist);
  const previewTitle = (previewTrack.title || '').trim();
  const keepPreviewTitle = Boolean(previewTitle);
  const keepPreviewAlbum =
    Boolean(previewTrack.album) &&
    (!fullTrack.album || GENERIC_STREAM_ALBUM_RE.test(fullTrack.album.trim()));
  return {
    ...fullTrack,
    title: keepPreviewTitle ? previewTrack.title : fullTrack.title,
    artist: keepPreviewArtist ? previewTrack.artist : fullTrack.artist,
    spotifyUri: previewTrack.spotifyUri || fullTrack.spotifyUri,
    isPreview: false,
    isrc: fullTrack.isrc || previewTrack.isrc,
    album: keepPreviewAlbum ? previewTrack.album : fullTrack.album,
    year: fullTrack.year ?? previewTrack.year,
    artwork: previewTrack.artwork?.imageUrl
      ? previewTrack.artwork
      : fullTrack.artwork,
  };
}

/**
 * Filters candidates for background audio fallback (e.g. YouTube background pause),
 * strictly forbidding 30-second previews, Deezer snippets, and <45s clips.
 */
export function filterFullLengthFallbackCandidates(
  candidates: Track[],
  excludedTrackId?: string
): Track[] {
  return candidates.filter(
    (t) =>
      Boolean(t) &&
      t.id !== excludedTrackId &&
      t.playable &&
      !t.isLive &&
      !t.isPreview &&
      t.source !== 'preview' &&
      t.source !== 'deezer' &&
      t.source !== 'youtube' &&
      t.source !== 'radio' &&
      Boolean(t.streamUrl || t.blobUrl) &&
      (!t.durationSec || t.durationSec >= 45)
  );
}

/**
 * Picks the highest-confidence FULL-LENGTH playable match for a target track
 * using normalized title/artist matching, variant rejection (slowed/nightcore/
 * karaoke/loops/live), and strict duration scoring.
 */
export function pickBestFullTrackMatch(
  target: FullTrackTarget,
  candidates: Track[]
): FullTrackMatchResult | null {
  const targetIsrc = target.isrc?.trim().toUpperCase();
  const targetCoreTitle = getCoreTitle(target.title);
  const targetNormTitle = normalizeText(target.title);
  const targetArtistPrimary = normalizeText(
    (target.artist || '').split(/\s*(?:,|&|;|\/|\bfeat\.?\b|\bft\.?\b)\s*/i)[0] || target.artist
  );
  const targetFullDur = getTargetFullDurationSec(target);

  if (!targetCoreTitle && !targetIsrc) return null;

  let best: FullTrackMatchResult | null = null;

  for (const cand of candidates) {
    if (!cand.playable || cand.isPreview || needsFullTrackUpgrade(cand) || cand.isLive || cand.source === 'radio') continue;
    if (cand.id && target.id && cand.id === target.id) continue;
    // Reject obvious ultra-short clips/snippets
    if (cand.durationSec > 0 && cand.durationSec < 45) continue;

    // 1. Exact ISRC match on a full playable stream
    if (targetIsrc && cand.isrc && cand.isrc.trim().toUpperCase() === targetIsrc) {
      const delta =
        targetFullDur && cand.durationSec > 0 ? Math.abs(cand.durationSec - targetFullDur) : null;
      return { track: cand, score: 150, durationDeltaSec: delta, reason: 'isrc' };
    }

    // 2. Reject unwanted edits/uploads unless target specifically requested them
    if (hasUnwantedVariant(cand.title, target.title)) continue;

    const candCoreTitle = getCoreTitle(cand.title);
    const candNormTitle = normalizeText(cand.title);
    const candNormArtist = normalizeText(cand.artist);

    // Title matching
    let titleScore = 0;
    if (candCoreTitle && candCoreTitle === targetCoreTitle) {
      titleScore = 50;
    } else if (candNormTitle && candNormTitle === targetNormTitle) {
      titleScore = 48;
    } else if (
      targetCoreTitle.length >= 4 &&
      candCoreTitle.includes(targetCoreTitle) &&
      candCoreTitle.length <= targetCoreTitle.length + 18
    ) {
      titleScore = 36;
    } else {
      const overlap = tokenOverlap(targetCoreTitle, candCoreTitle);
      if (overlap >= 0.75) titleScore = 34;
      else if (overlap >= 0.5 && candCoreTitle.includes(targetArtistPrimary)) titleScore = 26;
      else continue;
    }

    // Artist matching (check all listed artists & YouTube-style titles/subtitles)
    const allTargetArtists = (target.artist || '')
      .split(/\s*(?:,|&|;|\/|\bfeat\.?\b|\bft\.?\b)\s*/i)
      .map((a) => normalizeText(a))
      .filter((a) => a.length >= 2);
    const candCombined = `${candNormArtist} ${candNormTitle} ${normalizeText(cand.subtitle || '')}`;

    let artistScore = 0;
    if (allTargetArtists.length > 0) {
      if (candNormArtist === targetArtistPrimary) {
        artistScore = 34;
      } else if (
        candNormArtist.includes(targetArtistPrimary) ||
        targetArtistPrimary.includes(candNormArtist)
      ) {
        artistScore = 28;
      } else if (allTargetArtists.some((a) => candCombined.includes(a))) {
        artistScore = 24;
      } else if (tokenOverlap(targetArtistPrimary, candNormArtist) >= 0.6) {
        artistScore = 22;
      } else if (
        targetFullDur &&
        cand.durationSec > 45 &&
        Math.abs(cand.durationSec - targetFullDur) <= 8 &&
        titleScore >= 34
      ) {
        // Tight title + exact duration fallback for OSTs/channel uploads/artist typos
        artistScore = 14;
      } else {
        continue;
      }
    }

    // Duration accuracy scoring (crucial for matching official studio master)
    let durationScore = 0;
    let durationDeltaSec: number | null = null;
    if (targetFullDur && cand.durationSec > 0) {
      durationDeltaSec = Math.abs(cand.durationSec - targetFullDur);
      if (durationDeltaSec <= 3) {
        durationScore = 40;
      } else if (durationDeltaSec <= 10) {
        durationScore = 26;
      } else if (durationDeltaSec <= 20) {
        durationScore = 10;
      } else if (durationDeltaSec <= 35) {
        durationScore = -12;
      } else {
        // Way too long or short (likely medley, extended video intro, or wrong song)
        continue;
      }
    } else if (cand.durationSec >= 90 && cand.durationSec <= 480) {
      durationScore = 8;
    }

    const sourceBonus = SOURCE_PRIORITY_BONUS[cand.source] ?? 0;
    const score = titleScore + artistScore + durationScore + sourceBonus;

    // Require strong combined confidence
    const minScore = targetFullDur ? 88 : 78;
    if (score < minScore) continue;

    if (!best || score > best.score) {
      best = {
        track: cand,
        score,
        durationDeltaSec,
        reason: mapReasonFromSource(cand.source),
      };
    }
  }

  return best;
}

function makeCacheKey(target: FullTrackTarget): string {
  if (target.isrc?.trim()) return `isrc:${target.isrc.trim().toUpperCase()}`;
  const dur = getTargetFullDurationSec(target) ?? 0;
  return `q:${normalizeText(target.artist)}|${getCoreTitle(target.title)}|${dur}`;
}

async function defaultSearchPrimary(
  cleanQuery: string,
  target: FullTrackTarget,
  signal?: AbortSignal
): Promise<Track[]> {
  const pool: Track[] = [];
  const cleanTitleOnly = getCleanTitleOnly(target.title);
  const [ytRes, audRes, jamRes] = await Promise.allSettled([
    youtubeService.searchTracks(cleanQuery, 8, signal),
    onlineStreamingService.searchAudiusTracks(cleanQuery, 5, signal),
    onlineStreamingService.searchJamendoTracks(cleanQuery, 4, signal),
  ]);

  if (ytRes.status === 'fulfilled' && ytRes.value.online) {
    pool.push(...ytRes.value.tracks);
  }
  if (audRes.status === 'fulfilled' && audRes.value.online) {
    pool.push(...audRes.value.tracks);
  }
  if (jamRes.status === 'fulfilled' && jamRes.value.online) {
    pool.push(...jamRes.value.tracks);
  }

  // If the first YouTube pass didn't yield a confident match, try "official audio" and clean title alone
  if (!pickBestFullTrackMatch(target, pool) && !signal?.aborted) {
    const extraQueries = [
      `${cleanQuery} official audio`,
      cleanTitleOnly && cleanTitleOnly.toLowerCase() !== cleanQuery.toLowerCase() ? cleanTitleOnly : '',
    ].filter(Boolean);

    for (const q of extraQueries) {
      if (signal?.aborted) break;
      const ytExtra = await youtubeService.searchTracks(q, 8, signal);
      if (ytExtra.online && ytExtra.tracks.length > 0) {
        pool.push(...ytExtra.tracks);
        if (pickBestFullTrackMatch(target, pool)) break;
      }
    }
  }
  return pool;
}

async function defaultSearchFallback(
  cleanQuery: string,
  _target: FullTrackTarget,
  signal?: AbortSignal
): Promise<Track[]> {
  const pool: Track[] = [];
  const [ovRes, ccmRes, arcRes] = await Promise.allSettled([
    openverseService.searchTracks(cleanQuery, 5, signal),
    ccmixterService.searchTracks(cleanQuery, 5, signal),
    internetArchiveService.searchTracks(cleanQuery, 4, signal),
  ]);

  if (ovRes.status === 'fulfilled' && ovRes.value.online) {
    pool.push(...ovRes.value.tracks);
  }
  if (ccmRes.status === 'fulfilled' && ccmRes.value.online) {
    pool.push(...ccmRes.value.tracks);
  }
  if (arcRes.status === 'fulfilled' && arcRes.value.online) {
    pool.push(...arcRes.value.tracks);
  }
  return pool;
}

/**
 * Resolves any 30s preview or metadata-only track to a verified full-length
 * playable stream across local catalog -> YouTube -> Audius -> Jamendo ->
 * Openverse -> Internet Archive. Preserves original album art when missing.
 */
export async function resolveFullTrack(
  target: FullTrackTarget,
  catalog: Track[],
  options: ResolveFullTrackOptions = {}
): Promise<FullTrackMatchResult | null> {
  const {
    signal,
    searchPrimary = defaultSearchPrimary,
    searchFallback = defaultSearchFallback,
  } = options;

  // Phase 0: Instant in-memory catalog check (0ms)
  const localHit = pickBestFullTrackMatch(target, catalog);
  if (localHit) {
    const merged: Track = {
      ...localHit.track,
      artwork: localHit.track.artwork?.imageUrl ? localHit.track.artwork : target.artwork || localHit.track.artwork,
    };
    return { ...localHit, track: merged, reason: 'catalog' };
  }

  const key = makeCacheKey(target);
  const cached = cacheGet(key);
  if (cached !== undefined) return cached;

  const cleanQuery = buildCleanResolverQuery(target.title, target.artist);
  if (!cleanQuery) return null;

  let hadProviderFailure = false;
  // Phase 1: YouTube Music + Audius + Jamendo in parallel
  try {
    const primaryCandidates = await searchPrimary(cleanQuery, target, signal);
    if (signal?.aborted) return null;
    const primaryHit = pickBestFullTrackMatch(target, primaryCandidates);
    if (primaryHit) {
      const enriched: FullTrackMatchResult = {
        ...primaryHit,
        track: {
          ...primaryHit.track,
          isrc: primaryHit.track.isrc || target.isrc,
          album:
            target.album && (!primaryHit.track.album || primaryHit.track.album === 'YouTube Music')
              ? target.album
              : primaryHit.track.album,
          artwork: target.artwork?.imageUrl
            ? target.artwork
            : primaryHit.track.artwork,
        },
      };
      cacheSet(key, enriched);
      return enriched;
    }
  } catch {
    hadProviderFailure = true;
    if (signal?.aborted) return null;
  }

  // Phase 2: Openverse + Internet Archive fallback
  try {
    const fallbackCandidates = await searchFallback(cleanQuery, target, signal);
    if (signal?.aborted) return null;
    const fallbackHit = pickBestFullTrackMatch(target, fallbackCandidates);
    if (fallbackHit) {
      const enriched: FullTrackMatchResult = {
        ...fallbackHit,
        track: {
          ...fallbackHit.track,
          isrc: fallbackHit.track.isrc || target.isrc,
          artwork: target.artwork?.imageUrl
            ? target.artwork
            : fallbackHit.track.artwork,
        },
      };
      cacheSet(key, enriched);
      return enriched;
    }
  } catch {
    hadProviderFailure = true;
    if (signal?.aborted) return null;
  }

  if (!hadProviderFailure) {
    cacheSet(key, null);
  }
  return null;
}
