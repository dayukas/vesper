import type { Track } from '../types/music';
import { isJsonApiResponse, resolveApiUrl, shouldPreferDirectKeylessApi } from '../utils/apiBase';
import { isTauriDesktopRuntime } from '../utils/desktopUpdater';
import { normalizeText } from '../utils/formatters';
import { filterOutSlopAndJunk, isSlopEditVariant } from '../utils/trackQuality';
import { catalogSearchService } from './catalogSearchService';
import {
  fetchDesktopYouTubeSimilarTracks,
  searchDesktopYouTubeTracks,
} from './desktopYoutubeService';

const CACHE_KEY = 'vesper_youtube_cache_v1';
const CACHE_TTL_MS = 1000 * 60 * 60 * 2; // 2 hours client cache (server caches 6h)

interface CacheEntry<T> {
  ts: number;
  data: T;
}

const memCache = new Map<string, CacheEntry<unknown>>();

function readCache<T>(key: string): T | null {
  const mem = memCache.get(key) as CacheEntry<T> | undefined;
  if (mem && Date.now() - mem.ts < CACHE_TTL_MS) return mem.data;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const all = JSON.parse(raw) as Record<string, CacheEntry<unknown>>;
    const entry = all[key] as CacheEntry<T> | undefined;
    if (entry && Date.now() - entry.ts < CACHE_TTL_MS) {
      memCache.set(key, entry);
      return entry.data;
    }
  } catch {
    // Ignore storage issues
  }
  return null;
}

function writeCache<T>(key: string, data: T): void {
  const entry: CacheEntry<T> = { ts: Date.now(), data };
  memCache.set(key, entry);
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, CacheEntry<unknown>>) : {};
    all[key] = entry;
    const keys = Object.keys(all);
    if (keys.length > 40) {
      keys
        .sort((a, b) => all[a].ts - all[b].ts)
        .slice(0, keys.length - 40)
        .forEach((k) => delete all[k]);
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(all));
  } catch {
    // Ignore quota errors
  }
}

/** Parse ISO-8601 YouTube video duration (e.g. "PT3M42S") into whole seconds. */
export function parseYouTubeDurationSec(iso: string | undefined): number {
  if (!iso || typeof iso !== 'string') return 0;
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!match) return 0;
  return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
}

/** Extract clean artist and track title from standard YouTube Music video titles. */
export function splitYouTubeTitle(rawTitle: string, channelTitle = ''): { artist: string; title: string } {
  const cleanedChannel = channelTitle
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .replace(/\s*Official$/i, '')
    .trim();

  const stripped = rawTitle
    .replace(/\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyric(?:s)?\s*video|audio|hd|4k|hq|visualizer|mv|prod\.?[^\)\]]*)[\)\]]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const match = stripped.match(/^([^—–-]+?)\s+[—–-]\s+(.+)$/);
  if (match) {
    const artist = match[1].trim();
    const title = match[2].trim();
    if (artist.length >= 1 && title.length >= 1 && artist.length <= 60) {
      return { artist, title };
    }
  }

  return {
    artist: cleanedChannel || 'YouTube Music',
    title: stripped || rawTitle || 'Untitled Video',
  };
}

export interface YouTubeServiceResult {
  tracks: Track[];
  configured: boolean;
  online: boolean;
  cached?: boolean;
  error?: string;
}

export interface SimilarTracksParams {
  videoId?: string;
  artist?: string;
  title?: string;
  limit?: number;
}

export interface YouTubeService {
  searchTracks(query: string, limit?: number, signal?: AbortSignal): Promise<YouTubeServiceResult>;
  fetchTrendingMusic(limit?: number, signal?: AbortSignal): Promise<YouTubeServiceResult>;
  fetchSimilarTracks(params: SimilarTracksParams, signal?: AbortSignal): Promise<YouTubeServiceResult>;
  clearCache(): void;
}

/**
 * Typed YouTube Data API v3 client that routes strictly through `/api/youtube/*`.
 * `YOUTUBE_API_KEY` lives exclusively on the server / AI Studio Secrets.
 * Ready to swap 1:1 with Tauri v2 Rust `invoke(...)` proxy commands.
 */
export function createYouTubeService(): YouTubeService {
  return {
    async searchTracks(query: string, limit = 12, signal?: AbortSignal): Promise<YouTubeServiceResult> {
      const clean = query.trim();
      if (!clean) return { tracks: [], configured: true, online: true };

      const cacheKey = `yt:search:${normalizeText(clean)}:${limit}`;
      const cached = readCache<YouTubeServiceResult>(cacheKey);
      if (cached) return { ...cached, cached: true };

      const tryDesktopInnertube = async (): Promise<YouTubeServiceResult | null> => {
        if (!isTauriDesktopRuntime()) return null;
        const raw = await searchDesktopYouTubeTracks(clean, limit, signal);
        const tracks = filterOutSlopAndJunk(raw);
        if (tracks.length === 0) return null;
        const result: YouTubeServiceResult = {
          tracks,
          configured: true,
          online: true,
          cached: false,
        };
        writeCache(cacheKey, result);
        return result;
      };

      // In Tauri without a verified JSON backend, skip doomed static HTML /api round-trips
      if (isTauriDesktopRuntime() && shouldPreferDirectKeylessApi()) {
        const desktopRes = await tryDesktopInnertube();
        if (desktopRes) return desktopRes;
      }

      try {
        const params = new URLSearchParams({ q: clean, limit: String(limit) });
        const res = await fetch(resolveApiUrl(`/api/youtube/search?${params.toString()}`), {
          signal,
          headers: { Accept: 'application/json' },
        });
        if (!isJsonApiResponse(res)) {
          const desktopRes = await tryDesktopInnertube();
          if (desktopRes) return desktopRes;
          return { tracks: [], configured: false, online: false };
        }
        const data = (await res.json()) as Partial<YouTubeServiceResult>;
        const result: YouTubeServiceResult = {
          tracks: Array.isArray(data.tracks) ? filterOutSlopAndJunk(data.tracks) : [],
          configured: Boolean(data.configured),
          online: res.ok && data.online !== false,
          cached: Boolean(data.cached),
          error: typeof data.error === 'string' ? data.error : undefined,
        };
        if (result.online && result.configured && result.tracks.length > 0) {
          writeCache(cacheKey, result);
          return result;
        }
        if (isTauriDesktopRuntime() && result.tracks.length === 0) {
          const desktopRes = await tryDesktopInnertube();
          if (desktopRes) return desktopRes;
        }
        return result;
      } catch {
        const desktopRes = await tryDesktopInnertube();
        if (desktopRes) return desktopRes;
        return { tracks: [], configured: true, online: false };
      }
    },

    async fetchTrendingMusic(limit = 12, signal?: AbortSignal): Promise<YouTubeServiceResult> {
      const cacheKey = `yt:trending:${limit}`;
      const cached = readCache<YouTubeServiceResult>(cacheKey);
      if (cached) return { ...cached, cached: true };

      if (isTauriDesktopRuntime() && shouldPreferDirectKeylessApi()) {
        // Resolve real current chart songs via keyless iTunes RSS first, then match to full desktop YouTube Music studio tracks
        try {
          const charts = await catalogSearchService.fetchTopCharts(Math.min(8, limit), signal);
          if (charts.online && charts.tracks.length > 0 && !signal?.aborted) {
            const matched = await Promise.all(
              charts.tracks.slice(0, Math.min(6, limit)).map((c) =>
                searchDesktopYouTubeTracks(`${c.artist} ${c.title}`, 1, signal).catch(() => [] as Track[])
              )
            );
            const cleanMatched = filterOutSlopAndJunk(
              matched.flatMap((list) => list)
            );
            if (cleanMatched.length >= 3) {
              const result: YouTubeServiceResult = {
                tracks: cleanMatched.slice(0, limit),
                configured: true,
                online: true,
                cached: false,
              };
              writeCache(cacheKey, result);
              return result;
            }
          }
        } catch {
          // Fall back to clean chart query below
        }
        const tracks = filterOutSlopAndJunk(
          await searchDesktopYouTubeTracks('billboard hot 100 official audio', limit, signal)
        );
        if (tracks.length > 0) {
          const result: YouTubeServiceResult = { tracks, configured: true, online: true, cached: false };
          writeCache(cacheKey, result);
          return result;
        }
      }

      try {
        const params = new URLSearchParams({ limit: String(limit) });
        const res = await fetch(resolveApiUrl(`/api/youtube/trending?${params.toString()}`), {
          signal,
          headers: { Accept: 'application/json' },
        });
        if (!isJsonApiResponse(res)) {
          return { tracks: [], configured: false, online: false };
        }
        const data = (await res.json()) as Partial<YouTubeServiceResult>;
        const result: YouTubeServiceResult = {
          tracks: Array.isArray(data.tracks) ? filterOutSlopAndJunk(data.tracks) : [],
          configured: Boolean(data.configured),
          online: res.ok && data.online !== false,
          cached: Boolean(data.cached),
          error: typeof data.error === 'string' ? data.error : undefined,
        };
        if (result.online && result.configured && result.tracks.length > 0) {
          writeCache(cacheKey, result);
        }
        return result;
      } catch {
        return { tracks: [], configured: true, online: false };
      }
    },

    async fetchSimilarTracks(
      { videoId, artist = '', title = '', limit = 12 }: SimilarTracksParams,
      signal?: AbortSignal
    ): Promise<YouTubeServiceResult> {
      const cleanId = videoId?.trim() || '';
      const cleanArtist = artist.trim();
      const cleanTitle = title.trim();
      if (!cleanId && !cleanArtist && !cleanTitle) {
        return { tracks: [], configured: true, online: true };
      }

      const cacheKey = cleanId
        ? `yt:sim:${cleanId}:${limit}`
        : `yt:sim:q:${normalizeText(cleanArtist)}:${normalizeText(cleanTitle)}:${limit}`;
      const cached = readCache<YouTubeServiceResult>(cacheKey);
      if (cached) return { ...cached, cached: true };

      const tryDesktopSimilar = async (): Promise<YouTubeServiceResult | null> => {
        if (!isTauriDesktopRuntime()) return null;
        let resolvedVideoId = cleanId;
        if (!resolvedVideoId && (cleanArtist || cleanTitle)) {
          // Resolve the seed song/artist's real YouTube Music video ID so we can use listener-overlap `music_next`
          const seedMatches = await searchDesktopYouTubeTracks(
            `${cleanArtist} ${cleanTitle}`.trim(),
            2,
            signal
          ).catch(() => [] as Track[]);
          resolvedVideoId = seedMatches.find((t) => t.youtubeVideoId)?.youtubeVideoId?.trim() || '';
        }
        const raw = resolvedVideoId
          ? await fetchDesktopYouTubeSimilarTracks(resolvedVideoId, limit, signal)
          : await searchDesktopYouTubeTracks(
              `${cleanArtist} ${cleanTitle} official audio`.trim(),
              limit,
              signal
            );
        const tracks = filterOutSlopAndJunk(raw);
        if (tracks.length === 0) return null;
        const result: YouTubeServiceResult = {
          tracks,
          configured: true,
          online: true,
          cached: false,
        };
        writeCache(cacheKey, result);
        return result;
      };

      if (isTauriDesktopRuntime() && shouldPreferDirectKeylessApi()) {
        const desktopRes = await tryDesktopSimilar();
        if (desktopRes) return desktopRes;
      }

      try {
        const params = new URLSearchParams({ limit: String(limit) });
        if (cleanId) params.set('videoId', cleanId);
        if (cleanArtist) params.set('artist', cleanArtist);
        if (cleanTitle) params.set('title', cleanTitle);
        const res = await fetch(resolveApiUrl(`/api/youtube/similar?${params.toString()}`), {
          signal,
          headers: { Accept: 'application/json' },
        });
        if (!isJsonApiResponse(res)) {
          const desktopRes = await tryDesktopSimilar();
          if (desktopRes) return desktopRes;
          return { tracks: [], configured: false, online: false };
        }
        const data = (await res.json()) as Partial<YouTubeServiceResult>;
        const seedIsEdit = isSlopEditVariant(cleanTitle);
        const serverTracks = Array.isArray(data.tracks) ? filterOutSlopAndJunk(data.tracks) : [];
        const cleanedTracks = seedIsEdit
          ? serverTracks
          : serverTracks.filter((t) => !isSlopEditVariant(t.title));
        const result: YouTubeServiceResult = {
          tracks: cleanedTracks,
          configured: true,
          online: res.ok && data.online !== false,
          cached: Boolean(data.cached),
          error: typeof data.error === 'string' ? data.error : undefined,
        };
        if (result.online && result.tracks.length > 0) {
          writeCache(cacheKey, result);
          return result;
        }
        if (isTauriDesktopRuntime() && result.tracks.length === 0) {
          const desktopRes = await tryDesktopSimilar();
          if (desktopRes) return desktopRes;
        }
        return result;
      } catch {
        const desktopRes = await tryDesktopSimilar();
        if (desktopRes) return desktopRes;
        return { tracks: [], configured: true, online: false };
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

export const youtubeService = createYouTubeService();
