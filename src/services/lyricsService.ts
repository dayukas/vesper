import type { LyricLine, Track } from '../types/music';
import { normalizeText } from '../utils/formatters';
import { sanitizeLyricsForDuration } from '../utils/lyrics';

const LRCLIB_BASE = 'https://lrclib.net/api';
const CACHE_KEY = 'vesper_lyrics_cache_v1';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

interface CacheEntry {
  ts: number;
  lines: LyricLine[];
}

const memCache = new Map<string, CacheEntry>();

function readCache(key: string): LyricLine[] | null {
  const mem = memCache.get(key);
  if (mem && Date.now() - mem.ts < CACHE_TTL_MS) return mem.lines;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const all = JSON.parse(raw) as Record<string, CacheEntry>;
    const entry = all[key];
    if (entry && Date.now() - entry.ts < CACHE_TTL_MS) {
      memCache.set(key, entry);
      return entry.lines;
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
    if (keys.length > 80) {
      keys
        .sort((a, b) => all[a].ts - all[b].ts)
        .slice(0, keys.length - 80)
        .forEach((k) => delete all[k]);
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(all));
  } catch {
    // Ignore quota errors
  }
}

/** Parse standard LRC timestamped lyrics (`[01:12.40] line text`) into LyricLine entries. */
export function parseLrcLyrics(lrc: string): LyricLine[] {
  if (!lrc.trim()) return [];
  const lines: LyricLine[] = [];
  const timeTagRegex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

  for (const rawLine of lrc.split(/\r?\n/)) {
    const tags = Array.from(rawLine.matchAll(timeTagRegex));
    if (tags.length === 0) continue;
    const text = rawLine.replace(timeTagRegex, '').trim();
    if (!text) continue;
    for (const match of tags) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracRaw = match[3] ?? '0';
      const frac = fracRaw.length === 3 ? Number(fracRaw) / 1000 : Number(fracRaw) / 100;
      const timeSec = Math.round((mins * 60 + secs + frac) * 10) / 10;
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
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

/**
 * Strictly pick the best LRCLIB candidate from a fuzzy `/api/search` response.
 * Prevents B-sides, covers, or wrong-length live recordings from hijacking synced lyrics.
 */
export function pickBestLrcMatch(
  candidates: LrcLibResponse[],
  track: { title: string; artist: string; durationSec: number; isPreview?: boolean }
): LrcLibResponse | null {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  const targetTitle = normalizeText(track.title);
  const targetArtist = normalizeText(track.artist.split(',')[0] ?? track.artist);
  if (!targetTitle || !targetArtist) return null;

  const valid = candidates.filter((item) => {
    if (!item || (!item.syncedLyrics && !item.plainLyrics)) return false;
    const itemTitle = item.trackName ? normalizeText(item.trackName) : '';
    const itemArtist = item.artistName ? normalizeText(item.artistName.split(',')[0] ?? item.artistName) : '';
    if (!itemTitle || !itemArtist) return false;

    const titleMatches = itemTitle === targetTitle;
    const artistMatches =
      itemArtist === targetArtist ||
      itemArtist.includes(targetArtist) ||
      targetArtist.includes(itemArtist);
    if (!titleMatches || !artistMatches) return false;

    if (!track.isPreview && track.durationSec > 0 && typeof item.duration === 'number' && item.duration > 0) {
      return Math.abs(item.duration - track.durationSec) <= 5;
    }
    return true;
  });

  if (valid.length === 0) return null;
  // Prefer synced lyrics and closest duration match
  valid.sort((a, b) => {
    const syncDiff = (b.syncedLyrics ? 1 : 0) - (a.syncedLyrics ? 1 : 0);
    if (syncDiff !== 0) return syncDiff;
    if (track.durationSec > 0 && !track.isPreview) {
      const da = typeof a.duration === 'number' ? Math.abs(a.duration - track.durationSec) : 99;
      const db = typeof b.duration === 'number' ? Math.abs(b.duration - track.durationSec) : 99;
      return da - db;
    }
    return 0;
  });
  return valid[0];
}

export interface LyricsService {
  fetchSyncedLyrics(track: Track, signal?: AbortSignal): Promise<LyricLine[]>;
  clearCache(): void;
}

/**
 * Free, key-free synced lyrics service powered by LRCLIB.
 * Uses exact `/api/get` lookup first, with strictly validated `/api/search` fallback.
 */
export function createLyricsService(): LyricsService {
  return {
    async fetchSyncedLyrics(track: Track, signal?: AbortSignal): Promise<LyricLine[]> {
      if (track.isLive || !track.title.trim() || !track.artist.trim()) return [];

      const durBucket = track.isPreview ? 'prev' : String(Math.round(track.durationSec || 0));
      const cacheKey = `${normalizeText(track.artist)}::${normalizeText(track.title)}::${durBucket}`;
      const cached = readCache(cacheKey);
      if (cached) {
        return sanitizeLyricsForDuration(cached, track.durationSec);
      }

      try {
        const params = new URLSearchParams({
          track_name: track.title,
          artist_name: track.artist,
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
        } else if (res.status === 404) {
          // Strict fallback when album tag differs slightly — never blindly accept results[0]
          const searchParams = new URLSearchParams({
            track_name: track.title,
            artist_name: track.artist,
          });
          const sRes = await fetch(`${LRCLIB_BASE}/search?${searchParams.toString()}`, {
            signal,
            headers: { Accept: 'application/json' },
          });
          if (sRes.ok) {
            const arr = (await sRes.json()) as LrcLibResponse[];
            data = pickBestLrcMatch(arr, track);
          }
        }

        if (!data) {
          if (res.status === 404) writeCache(cacheKey, []);
          return [];
        }

        let parsed: LyricLine[] = [];
        if (data.syncedLyrics) {
          parsed = parseLrcLyrics(data.syncedLyrics);
        } else if (data.plainLyrics) {
          const rawLines = data.plainLyrics
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          const span = Math.max(track.durationSec || 180, 30);
          parsed = rawLines.map((text, idx) => ({
            timeSec: Math.round((idx / Math.max(1, rawLines.length)) * span),
            text,
          }));
        }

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
