import type { AlbumSummary, AlbumTrackItem, Track } from '../types/music';
import { isJsonApiResponse, resolveApiUrl, shouldPreferDirectKeylessApi } from '../utils/apiBase';
import { isTauriDesktopRuntime } from '../utils/desktopUpdater';
import { normalizeText } from '../utils/formatters';
import { matchesArtistName } from '../utils/artistMatch';
import { fetchDesktopDeezerRelatedMix } from './desktopDeezerService';

const CACHE_KEY = 'vesper_deezer_cache_v1';
const CACHE_TTL_MS = 1000 * 60 * 30; // 30 minutes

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

const GLOBAL_CHART_QUERY_PATTERN =
  /^(?:top|chart|charts|global|hits|trending|popular|billboard|top\s*\d+|top\s+charts?|top\s+hits|top\s+tracks|top\s+songs|top\s+global|global\s+hits|global\s+charts?|world\s+charts?|hot\s*\d+|most\s+played|new\s+hits|viral\s+hits)$/i;

/** Detects search queries asking for global charts or top hits. */
export function isGlobalChartQuery(query: string): boolean {
  const norm = normalizeText(query);
  if (!norm) return false;
  return GLOBAL_CHART_QUERY_PATTERN.test(norm);
}

export interface DeezerRelatedArtistItem {
  name: string;
  pictureUrl?: string;
}

export interface DeezerService {
  fetchCharts(limit?: number, signal?: AbortSignal): Promise<{ tracks: Track[]; online: boolean }>;
  fetchChartAlbums(limit?: number, signal?: AbortSignal): Promise<{ albums: AlbumSummary[]; online: boolean }>;
  searchTracks(query: string, limit?: number, signal?: AbortSignal): Promise<{ tracks: Track[]; online: boolean }>;
  searchAlbums(query: string, limit?: number, signal?: AbortSignal): Promise<{ albums: AlbumSummary[]; online: boolean }>;
  fetchAlbumTracks(
    albumId: string,
    signal?: AbortSignal
  ): Promise<{ tracks: AlbumTrackItem[]; coverUrl?: string; year?: number; online: boolean }>;
  fetchArtistCatalog(
    artistName: string,
    signal?: AbortSignal
  ): Promise<{ tracks: Track[]; albums: AlbumSummary[]; online: boolean }>;
  fetchRelatedMix(
    artistName: string,
    limit?: number,
    signal?: AbortSignal,
    trackTitle?: string
  ): Promise<{ relatedArtists: DeezerRelatedArtistItem[]; tracks: Track[]; online: boolean }>;
  clearCache(): void;
}

/**
 * Typed Deezer Public API adapter (album metadata, covers, charts, and 30s previews).
 * Routes through `/api/deezer/*` to avoid browser CORS blocks and fails gracefully when unavailable.
 * Ready to swap 1:1 with direct Rust/Tauri `reqwest` commands later.
 */
export function createDeezerService(): DeezerService {
  return {
    async fetchCharts(limit = 16, signal?: AbortSignal) {
      const cacheKey = `dzr:charts:${limit}`;
      const cached = readCache<Track[]>(cacheKey);
      if (cached) return { tracks: cached, online: true };

      try {
        const res = await fetch(
          resolveApiUrl(`/api/deezer/charts?limit=${encodeURIComponent(String(limit))}`),
          {
            signal,
            headers: { Accept: 'application/json' },
          }
        );
        if (!isJsonApiResponse(res)) return { tracks: [], online: false };
        const json = (await res.json()) as { tracks?: Track[]; online?: boolean };
        const rawTracks = Array.isArray(json.tracks) ? json.tracks : [];
        const tracks = rawTracks.map((t) => ({
          ...t,
          featuredTag: t.featuredTag ?? ('Trending' as const),
        }));
        if (tracks.length > 0) writeCache(cacheKey, tracks);
        return { tracks, online: json.online !== false };
      } catch {
        return { tracks: [], online: false };
      }
    },

    async fetchChartAlbums(limit = 12, signal?: AbortSignal) {
      const cacheKey = `dzr:chart-albums:${limit}`;
      const cached = readCache<AlbumSummary[]>(cacheKey);
      if (cached) return { albums: cached, online: true };

      try {
        const res = await fetch(
          resolveApiUrl(`/api/deezer/charts/albums?limit=${encodeURIComponent(String(limit))}`),
          {
            signal,
            headers: { Accept: 'application/json' },
          }
        );
        if (!isJsonApiResponse(res)) return { albums: [], online: false };
        const json = (await res.json()) as { albums?: AlbumSummary[]; online?: boolean };
        const albums = Array.isArray(json.albums) ? json.albums : [];
        if (albums.length > 0) writeCache(cacheKey, albums);
        return { albums, online: json.online !== false };
      } catch {
        return { albums: [], online: false };
      }
    },

    async searchTracks(query: string, limit = 12, signal?: AbortSignal) {
      const clean = query.trim();
      if (!clean) return { tracks: [], online: true };

      const cacheKey = `dzr:tracks:${normalizeText(clean)}:${limit}`;
      const cached = readCache<Track[]>(cacheKey);
      if (cached) return { tracks: cached, online: true };

      try {
        const params = new URLSearchParams({ q: clean, limit: String(limit) });
        const res = await fetch(resolveApiUrl(`/api/deezer/search/tracks?${params.toString()}`), {
          signal,
          headers: { Accept: 'application/json' },
        });
        if (!isJsonApiResponse(res)) return { tracks: [], online: false };
        const json = (await res.json()) as { tracks?: Track[]; online?: boolean };
        const tracks = Array.isArray(json.tracks) ? json.tracks : [];
        if (tracks.length > 0) writeCache(cacheKey, tracks);
        return { tracks, online: json.online !== false };
      } catch {
        return { tracks: [], online: false };
      }
    },

    async searchAlbums(query: string, limit = 8, signal?: AbortSignal) {
      const clean = query.trim();
      if (!clean) return { albums: [], online: true };

      const cacheKey = `dzr:albums:${normalizeText(clean)}:${limit}`;
      const cached = readCache<AlbumSummary[]>(cacheKey);
      if (cached) return { albums: cached, online: true };

      try {
        const params = new URLSearchParams({ q: clean, limit: String(limit) });
        const res = await fetch(resolveApiUrl(`/api/deezer/search/albums?${params.toString()}`), {
          signal,
          headers: { Accept: 'application/json' },
        });
        if (!isJsonApiResponse(res)) return { albums: [], online: false };
        const json = (await res.json()) as { albums?: AlbumSummary[]; online?: boolean };
        const albums = Array.isArray(json.albums) ? json.albums : [];
        if (albums.length > 0) writeCache(cacheKey, albums);
        return { albums, online: json.online !== false };
      } catch {
        return { albums: [], online: false };
      }
    },

    async fetchAlbumTracks(albumId: string, signal?: AbortSignal) {
      const cleanId = albumId.trim();
      if (!/^\d{1,15}$/.test(cleanId)) return { tracks: [], online: false };

      const cacheKey = `dzr:album:${cleanId}`;
      const cached = readCache<{ tracks: AlbumTrackItem[]; coverUrl?: string; year?: number }>(cacheKey);
      if (cached) return { ...cached, online: true };

      try {
        const res = await fetch(
          resolveApiUrl(`/api/deezer/album/${encodeURIComponent(cleanId)}`),
          {
            signal,
            headers: { Accept: 'application/json' },
          }
        );
        if (!isJsonApiResponse(res)) return { tracks: [], online: false };
        const json = (await res.json()) as {
          tracks?: AlbumTrackItem[];
          coverUrl?: string;
          year?: number;
          online?: boolean;
        };
        const payload = {
          tracks: Array.isArray(json.tracks) ? json.tracks : [],
          coverUrl: json.coverUrl,
          year: json.year,
        };
        if (payload.tracks.length > 0) writeCache(cacheKey, payload);
        return { ...payload, online: json.online !== false };
      } catch {
        return { tracks: [], online: false };
      }
    },

    async fetchArtistCatalog(artistName: string, signal?: AbortSignal) {
      const clean = artistName.trim();
      if (!clean) return { tracks: [], albums: [], online: true };

      const cacheKey = `dzr:artist-cat:${normalizeText(clean)}`;
      const cached = readCache<{ tracks: Track[]; albums: AlbumSummary[] }>(cacheKey);
      if (cached) return { ...cached, online: true };

      const catalogPromise = fetch(
        resolveApiUrl(`/api/deezer/artist/catalog?artist=${encodeURIComponent(clean)}`),
        {
          signal,
          headers: { Accept: 'application/json' },
        }
      )
        .then(async (res) => {
          if (!isJsonApiResponse(res)) return { tracks: [] as Track[], albums: [] as AlbumSummary[], online: false };
          const json = (await res.json()) as {
            tracks?: Track[];
            albums?: AlbumSummary[];
            online?: boolean;
          };
          return {
            tracks: Array.isArray(json.tracks) ? json.tracks : [],
            albums: Array.isArray(json.albums) ? json.albums : [],
            online: json.online !== false,
          };
        })
        .catch(() => ({ tracks: [] as Track[], albums: [] as AlbumSummary[], online: false }));

      const [artistCatalogRes, tracksRes, albumsRes] = await Promise.all([
        catalogPromise,
        this.searchTracks(clean, 25, signal),
        this.searchAlbums(clean, 16, signal),
      ]);

      const mergedTracks = [...artistCatalogRes.tracks, ...tracksRes.tracks].filter((t) =>
        matchesArtistName(t.artist, clean)
      );
      const mergedAlbums = [...artistCatalogRes.albums, ...albumsRes.albums].filter((a) =>
        matchesArtistName(a.artist, clean)
      );
      const online = artistCatalogRes.online || tracksRes.online || albumsRes.online;
      if (online && (mergedTracks.length > 0 || mergedAlbums.length > 0)) {
        writeCache(cacheKey, { tracks: mergedTracks, albums: mergedAlbums });
      }

      return {
        tracks: mergedTracks,
        albums: mergedAlbums,
        online,
      };
    },

    async fetchRelatedMix(artistName: string, limit = 5, signal?: AbortSignal, trackTitle?: string) {
      const clean = artistName.trim();
      const cleanTitle = (trackTitle || '').trim();
      if (!clean) return { relatedArtists: [], tracks: [], online: true };

      const cacheKey = cleanTitle
        ? `dzr:related:${normalizeText(clean)}:${normalizeText(cleanTitle)}:${limit}`
        : `dzr:related:${normalizeText(clean)}:${limit}`;
      const cached = readCache<{ relatedArtists: DeezerRelatedArtistItem[]; tracks: Track[] }>(cacheKey);
      if (cached) return { ...cached, online: true };

      const tryDesktop = async () => {
        if (!isTauriDesktopRuntime()) return null;
        const desktopRes = await fetchDesktopDeezerRelatedMix(clean, limit, signal, cleanTitle);
        if (desktopRes.relatedArtists.length > 0 || desktopRes.tracks.length > 0) {
          writeCache(cacheKey, {
            relatedArtists: desktopRes.relatedArtists,
            tracks: desktopRes.tracks,
          });
          return desktopRes;
        }
        return desktopRes.online ? desktopRes : null;
      };

      if (isTauriDesktopRuntime() && shouldPreferDirectKeylessApi()) {
        const desktopRes = await tryDesktop();
        if (desktopRes) return desktopRes;
      }

      try {
        const params = new URLSearchParams({ artist: clean, limit: String(limit) });
        if (cleanTitle) params.set('title', cleanTitle);
        const res = await fetch(resolveApiUrl(`/api/deezer/related?${params.toString()}`), {
          signal,
          headers: { Accept: 'application/json' },
        });
        if (!isJsonApiResponse(res)) {
          const desktopRes = await tryDesktop();
          return desktopRes ?? { relatedArtists: [], tracks: [], online: false };
        }
        const json = (await res.json()) as {
          relatedArtists?: DeezerRelatedArtistItem[];
          tracks?: Track[];
          online?: boolean;
        };
        const relatedArtists = Array.isArray(json.relatedArtists) ? json.relatedArtists : [];
        const tracks = Array.isArray(json.tracks) ? json.tracks : [];
        if (relatedArtists.length > 0 || tracks.length > 0) {
          writeCache(cacheKey, { relatedArtists, tracks });
        }
        return { relatedArtists, tracks, online: json.online !== false };
      } catch {
        const desktopRes = await tryDesktop();
        return desktopRes ?? { relatedArtists: [], tracks: [], online: false };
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

export const deezerService = createDeezerService();
