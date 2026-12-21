import type { LyricLine, Track } from '../types/music';
import { formatDisplayArtist, formatDisplayTitle, normalizeText } from '../utils/formatters';
import { sanitizeLyricsForDuration } from '../utils/lyrics';

const LRCLIB_BASE = 'https://lrclib.net/api';
const CACHE_KEY = 'vesper_lyrics_cache_v2';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days for hits
const MISS_TTL_MS = 1000 * 60 * 10; // 10 min for misses so transient failures recover fast

interface CacheEntry {
  ts: number;
  lines: LyricLine[];
}

const memCache = new Map<string, CacheEntry>();

function readCache(key: string): LyricLine[] | null {
  const mem = memCache.get(key);
  if (mem) {
    const ttl = mem.lines.length > 0 ? CACHE_TTL_MS : MISS_TTL_MS;
    if (Date.now() - mem.ts < ttl) return mem.lines;
  }
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const all = JSON.parse(raw) as Record<string, CacheEntry>;
    const entry = all[key];
    if (entry) {
      const ttl = entry.lines.length > 0 ? CACHE_TTL_MS : MISS_TTL_MS;
      if (Date.now() - entry.ts < ttl) {
        memCache.set(key, entry);
        return entry.lines;
      }
    }
  } catch {
    // Ignore storage issues
  }
  return null;
}

function writeCache(key: string, lines: LyricLine[]): void {
  const entry: CacheEntry = { ts: Date.now(), lines };
  memCache.set(key, entry);
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, CacheEntry>) : {};
    all[key] = entry;
    const keys = Object.keys(all);
    if (keys.length > 100) {
      keys
        .sort((a, b) => all[a].ts - all[b].ts)
        .slice(0, keys.length - 100)
        .forEach((k) => delete all[k]);
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(all));
  } catch {
    // Ignore quota errors
  }
}

/** Extract clean song title & primary artist suitable for LRCLIB lookups. */
function getCleanLyricQuery(title: string, artist: string): {
  coreTitle: string;
  primaryArtist: string;
} {
  const cleanArtist = formatDisplayArtist(artist);
  const primaryArtist =
    cleanArtist.split(/\s*(?:,|&|\/|\bx\b|\bfeat\.?|\bft\.?)\s*/i)[0]?.trim() || cleanArtist;

  const displayTitle = formatDisplayTitle(title, artist);
  const coreTitle = displayTitle
    .replace(/\((?:feat\.?|ft\.?|with\s+)[^)]+\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+\b(?:feat\.?|ft\.?)\b.*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return {
    coreTitle: coreTitle || displayTitle || title.trim(),
    primaryArtist: primaryArtist || artist.trim(),
  };
}

/**
 * Parse standard LRC timestamped lyrics (`[01:12.40] line text`) into LyricLine entries.
 * Respects LRC `[offset:+/-ms]` metadata tags for frame-accurate vocal sync.
 */
export function parseLrcLyrics(lrc: string): LyricLine[] {
  if (!lrc.trim()) return [];
  const lines: LyricLine[] = [];
  const timeTagRegex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  let offsetSec = 0;

  for (const rawLine of lrc.split(/\r?\n/)) {
    const offsetMatch = rawLine.match(/^\[offset:\s*([+-]?\d+)\s*\]$/i);
    if (offsetMatch) {
      const ms = Number(offsetMatch[1]);
      if (Number.isFinite(ms)) offsetSec = ms / 1000;
      continue;
    }

    const tags = Array.from(rawLine.matchAll(timeTagRegex));
    if (tags.length === 0) continue;
    const text = rawLine.replace(timeTagRegex, '').trim();
    if (!text) continue;
    for (const match of tags) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] ?? '0';
      const frac = fracRaw.length === 3 ? Number(fracRaw) / 1000 : Number(fracRaw) / 100;
      // Positive LRC [offset:] shifts timestamps earlier; negative shifts later
      const rawSec = mins * 60 + secs + frac - offsetSec;
      const timeSec = Math.max(0, Math.round(rawSec * 100) / 100);
      lines.push({ timeSec, text });
    }
  }

  return lines.sort((a, b) => a.timeSec - b.timeSec);
}

interface LrcLibResponse {
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

/**
 * Strictly pick the best LRCLIB candidate from a fuzzy `/api/search` response.
 * Handles cleaned YouTube/Spotify titles and prefers exact duration synced lyrics
 * while rejecting karaoke, covers, and mismatched recordings.
 */
export function pickBestLrcMatch(
  candidates: LrcLibResponse[],
  track: { title: string; artist: string; album?: string; durationSec: number; isPreview?: boolean }
): LrcLibResponse | null {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const { coreTitle, primaryArtist } = getCleanLyricQuery(track.title, track.artist);
  const targetTitle = normalizeText(coreTitle) || normalizeText(track.title);
  const targetArtist = normalizeText(primaryArtist) || normalizeText(track.artist);
  const targetAlbum = track.album ? normalizeText(track.album) : '';
  if (!targetTitle || !targetArtist) return null;

  const targetWantsLive = /\blive\b/i.test(track.title);
  const targetWantsRemix = /\bremix\b/i.test(track.title);
  const maxDurationDelta =
    !track.isPreview && track.durationSec > 0
      ? Math.max(7, Math.min(18, Math.round(track.durationSec * 0.06)))
      : Infinity;

  const scored: Array<{ item: LrcLibResponse; score: number }> = [];

  for (const item of candidates) {
    if (!item || item.instrumental || (!item.syncedLyrics && !item.plainLyrics)) continue;
    const itemTitle = item.trackName ? normalizeText(formatDisplayTitle(item.trackName, item.artistName)) : '';
    const itemArtist = item.artistName
      ? normalizeText(formatDisplayArtist(item.artistName).split(/\s*(?:,|&|\bfeat\.?|\bft\.?)\s*/i)[0] ?? item.artistName)
      : '';
    if (!itemTitle || !itemArtist) continue;

    const titleMatches =
      itemTitle === targetTitle ||
      (itemTitle.length >= 4 &&
        targetTitle.length >= 4 &&
        (itemTitle.includes(targetTitle) || targetTitle.includes(itemTitle)) &&
        Math.abs(itemTitle.length - targetTitle.length) <= 8);

    const artistMatches =
      itemArtist === targetArtist ||
      itemArtist.includes(targetArtist) ||
      targetArtist.includes(itemArtist);

    if (!titleMatches || !artistMatches) continue;

    if (!track.isPreview && track.durationSec > 0 && typeof item.duration === 'number' && item.duration > 0) {
      const durDiff = Math.abs(item.duration - track.durationSec);
      if (durDiff > maxDurationDelta) continue;
    }

    // Reject karaoke/instrumental variants when user asked for the original track
    if (/\b(?:karaoke|tribute|instrumental|cover|sped up|slowed|8d audio)\b/i.test(item.trackName ?? '')) {
      continue;
    }
    if (!targetWantsLive && /\blive\b/i.test(item.trackName ?? '')) continue;
    if (!targetWantsRemix && /\bremix\b/i.test(item.trackName ?? '')) continue;

    let score = 0;
    if (item.syncedLyrics) score += 1000;
    if (itemTitle === targetTitle) score += 80;
    if (itemArtist === targetArtist) score += 60;
    if (targetAlbum && item.albumName && normalizeText(item.albumName) === targetAlbum) {
      score += 35;
    }
    if (!track.isPreview && track.durationSec > 0 && typeof item.duration === 'number' && item.duration > 0) {
      const durDiff = Math.abs(item.duration - track.durationSec);
      // Huge precision boost when duration matches within 1.5s
      if (durDiff <= 1.5) score += 120;
      else score += Math.max(0, 60 - durDiff * 5);
    }

    scored.push({ item, score });
  }

  if (scored.length === 0) return null;
  scored.sort((a, b) => b.score - a.score);
  return scored[0].item;
}

function lrcResponseToLines(data: LrcLibResponse, durationSec?: number): LyricLine[] {
  if (data.syncedLyrics) {
    return parseLrcLyrics(data.syncedLyrics);
  }
  if (data.plainLyrics) {
    const rawLines = data.plainLyrics
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const span = Math.max(durationSec || 180, 30);
    return rawLines.map((text, idx) => ({
      timeSec: Math.round((idx / Math.max(1, rawLines.length)) * span),
      text,
    }));
  }
  return [];
}

export interface LyricsService {
  fetchSyncedLyrics(track: Track, signal?: AbortSignal): Promise<LyricLine[]>;
  clearCache(): void;
}

/**
 * Free, key-free synced lyrics service powered by LRCLIB.
 * Uses cleaned exact `/api/get` lookup first, with multi-pass `/api/search`
 * duration-aware matching so even YouTube uploads lock tightly to studio LRC cues.
 */
export function createLyricsService(): LyricsService {
  return {
    async fetchSyncedLyrics(track: Track, signal?: AbortSignal): Promise<LyricLine[]> {
      if (track.isLive || !track.title.trim() || !track.artist.trim()) return [];

      const { coreTitle, primaryArtist } = getCleanLyricQuery(track.title, track.artist);
      const durBucket = track.isPreview ? 'prev' : String(Math.round(track.durationSec || 0));
      const cacheKey = `${normalizeText(primaryArtist)}::${normalizeText(coreTitle)}::${durBucket}`;
      const cached = readCache(cacheKey);
      if (cached) {
        return sanitizeLyricsForDuration(cached, track.durationSec);
      }

      try {
        const params = new URLSearchParams({
          track_name: coreTitle,
          artist_name: primaryArtist,
        });
        if (track.album && !track.isPreview) params.set('album_name', track.album);
        if (!track.isPreview && track.durationSec > 0) {
          params.set('duration', String(Math.round(track.durationSec)));
        }

        const res = await fetch(`${LRCLIB_BASE}/get?${params.toString()}`, {
          signal,
          headers: { Accept: 'application/json' },
        });

        let data: LrcLibResponse | null = null;
        if (res.ok) {
          data = (await res.json()) as LrcLibResponse;
        }

        // If 404 or only plainLyrics came back, search LRCLIB with duration-aware scoring for syncedLyrics
        if (!data || !data.syncedLyrics) {
          const searchParams = new URLSearchParams({
            track_name: coreTitle,
            artist_name: primaryArtist,
          });
          const sRes = await fetch(`${LRCLIB_BASE}/search?${searchParams.toString()}`, {
            signal,
            headers: { Accept: 'application/json' },
          });
          if (sRes.ok) {
            const arr = (await sRes.json()) as LrcLibResponse[];
            const best = pickBestLrcMatch(arr, { ...track, title: coreTitle, artist: primaryArtist });
            if (best && (best.syncedLyrics || !data)) {
              data = best;
            }
          }
        }

        // Final broad q= fallback when YouTube punctuation/diacritics differ slightly
        if (!data || !data.syncedLyrics) {
          const qParams = new URLSearchParams({
            q: `${primaryArtist} ${coreTitle}`.trim(),
          });
          const qRes = await fetch(`${LRCLIB_BASE}/search?${qParams.toString()}`, {
            signal,
            headers: { Accept: 'application/json' },
          });
          if (qRes.ok) {
            const arr = (await qRes.json()) as LrcLibResponse[];
            const best = pickBestLrcMatch(arr, { ...track, title: coreTitle, artist: primaryArtist });
            if (best && (best.syncedLyrics || !data)) {
              data = best;
            }
          }
        }

        if (!data) {
          writeCache(cacheKey, []);
          return [];
        }

        const parsed = lrcResponseToLines(data, track.durationSec);
        writeCache(cacheKey, parsed);
        return sanitizeLyricsForDuration(parsed, track.durationSec);
      } catch {
        return [];
      }
    },

    clearCache() {
      memCache.clear();
      try {
        localStorage.removeItem(CACHE_KEY);
      } catch {
        // noop
      }
    },
  };
}

export const lyricsService = createLyricsService();

