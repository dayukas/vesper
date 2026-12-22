import type { AlbumSummary, AlbumTrackItem, ArtworkVariant, Track } from '../types/music';
import { isJsonApiResponse, resolveApiUrl } from '../utils/apiBase';
import { normalizeText } from '../utils/formatters';

const MB_BASE = 'https://musicbrainz.org/ws/2';
const CAA_BASE = 'https://coverartarchive.org';
const CACHE_KEY = 'vesper_mb_cache_v1';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
const MIN_REQUEST_INTERVAL_MS = 1050; // ~1 req/sec to respect MusicBrainz rate limit

interface CacheEntry<T> {
  ts: number;
  data: T;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();
let queueChain: Promise<void> = Promise.resolve();
let lastRequestAt = 0;

function readStorageCache<T>(key: string): T | null {
  const mem = memoryCache.get(key) as CacheEntry<T> | undefined;
  if (mem && Date.now() - mem.ts < CACHE_TTL_MS) {
    return mem.data;
  }

  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const all = JSON.parse(raw) as Record<string, CacheEntry<unknown>>;
    const entry = all[key] as CacheEntry<T> | undefined;
    if (entry && Date.now() - entry.ts < CACHE_TTL_MS) {
      memoryCache.set(key, entry);
      return entry.data;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function writeStorageCache<T>(key: string, data: T): void {
  const entry: CacheEntry<T> = { ts: Date.now(), data };
  memoryCache.set(key, entry);
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, CacheEntry<unknown>>) : {};
    all[key] = entry;
    // Cap cache size to keep localStorage fast
    const keys = Object.keys(all);
    if (keys.length > 60) {
      keys
        .sort((a, b) => all[a].ts - all[b].ts)
        .slice(0, keys.length - 60)
        .forEach((k) => delete all[k]);
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(all));
  } catch {
    // Ignore quota errors
  }
}

async function rateLimitedFetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  let release!: () => void;
  const previous = queueChain;
  queueChain = new Promise<void>((resolve) => {
    release = resolve;
  });

  await previous;
  try {
    const waitMs = Math.max(0, MIN_REQUEST_INTERVAL_MS - (Date.now() - lastRequestAt));
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
    lastRequestAt = Date.now();
    const res = await fetch(url, {
      signal,
      headers: {
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`MusicBrainz HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    release();
  }
}

const PALETTES: Array<[string, string, string]> = [
  ['#1a070c', '#4d1020', '#f06078'],
  ['#160c0a', '#3a1b16', '#f85038'],
  ['#0c0a0d', '#291a20', '#d01840'],
  ['#0b0f17', '#1e2836', '#b8b8c0'],
  ['#18100a', '#3d281a', '#f85038'],
];

const MOTIFS: ArtworkVariant['motif'][] = ['rings', 'waves', 'horizon', 'grid', 'bars', 'prism'];

function pickVisuals(seed: string): { palette: [string, string, string]; motif: ArtworkVariant['motif'] } {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return {
    palette: PALETTES[hash % PALETTES.length],
    motif: MOTIFS[hash % MOTIFS.length],
  };
}

export function getCoverArtArchiveUrl(releaseGroupId?: string, releaseId?: string): string | undefined {
  if (releaseGroupId) {
    return `${CAA_BASE}/release-group/${encodeURIComponent(releaseGroupId)}/front-500`;
  }
  if (releaseId) {
    return `${CAA_BASE}/release/${encodeURIComponent(releaseId)}/front-500`;
  }
  return undefined;
}

interface MbReleaseGroupRaw {
  id: string;
  title: string;
  disambiguation?: string;
  'primary-type'?: string;
  'first-release-date'?: string;
  'artist-credit'?: Array<{ name?: string; artist?: { name?: string } }>;
  tags?: Array<{ name?: string }>;
}

interface MbReleaseGroupSearchResponse {
  'release-groups'?: MbReleaseGroupRaw[];
}

interface MbReleaseLookupResponse {
  releases?: Array<{
    id: string;
    date?: string;
    'track-count'?: number;
    status?: string;
  }>;
}

interface MbReleaseDetailResponse {
  id: string;
  title: string;
  date?: string;
  'artist-credit'?: Array<{ name?: string; artist?: { name?: string } }>;
  media?: Array<{
    tracks?: Array<{
      number?: string;
      position?: number;
      title?: string;
      length?: number | null;
      recording?: {
        id?: string;
        title?: string;
        length?: number | null;
      };
    }>;
  }>;
}

export interface MusicBrainzService {
  searchAlbums(query: string, limit?: number, signal?: AbortSignal): Promise<AlbumSummary[]>;
  fetchAlbumTracks(
    album: AlbumSummary,
    catalog: Track[],
    signal?: AbortSignal
  ): Promise<{ tracks: AlbumTrackItem[]; releaseId?: string; year?: number; coverUrl?: string }>;
  clearCache(): void;
}

/**
 * Typed MusicBrainz + Cover Art Archive client.
 * Designed to swap 1:1 with Tauri v2 Rust `invoke('mb_search_albums', ...)` commands
 * (adding a custom User-Agent header natively in Rust for optimal throughput).
 */
export function createMusicBrainzService(): MusicBrainzService {
  return {
    async searchAlbums(query: string, limit = 12, signal?: AbortSignal): Promise<AlbumSummary[]> {
      const clean = query.trim();
      if (!clean) return [];

      const cacheKey = `mb:rg-search:${normalizeText(clean)}:${limit}`;
      const cached = readStorageCache<AlbumSummary[]>(cacheKey);
      if (cached) return cached;

      try {
        let json: MbReleaseGroupSearchResponse | null = null;
        try {
          const proxyRes = await fetch(
            resolveApiUrl(`/api/musicbrainz/release-groups?q=${encodeURIComponent(clean)}&limit=${limit}`),
            { signal, headers: { Accept: 'application/json' } }
          );
          if (isJsonApiResponse(proxyRes)) {
            json = (await proxyRes.json()) as MbReleaseGroupSearchResponse;
          }
        } catch {
          // Fall back to direct browser request below
        }
        if (!json) {
          const url = `${MB_BASE}/release-group/?query=${encodeURIComponent(clean)}&limit=${limit}&fmt=json`;
          json = await rateLimitedFetchJson<MbReleaseGroupSearchResponse>(url, signal);
        }
        const groups = (json['release-groups'] ?? []).filter((rg) => {
          const wantsLive = /\b(live|bootleg|concert|session)\b/i.test(clean);
          if (wantsLive) return true;
          const disambig = rg.disambiguation ?? '';
          return !/\b(bootleg|unofficial)\b/i.test(disambig);
        });

        const albums: AlbumSummary[] = groups.map((rg) => {
          const artist =
            rg['artist-credit']
              ?.map((ac) => ac.name || ac.artist?.name)
              .filter(Boolean)
              .join(', ') || 'Unknown Artist';
          const yearMatch = rg['first-release-date']?.match(/\d{4}/);
          const visuals = pickVisuals(rg.id || rg.title);
          return {
            id: `mb-${rg.id}`,
            title: rg.title,
            artist,
            year: yearMatch ? Number(yearMatch[0]) : undefined,
            coverUrl: getCoverArtArchiveUrl(rg.id),
            palette: visuals.palette,
            motif: visuals.motif,
            monogram: rg.title.slice(0, 2).toUpperCase(),
            source: 'musicbrainz',
            releaseGroupId: rg.id,
            genre: rg.tags?.[0]?.name || rg['primary-type'] || 'Album',
          };
        });

        writeStorageCache(cacheKey, albums);
        return albums;
      } catch {
        return [];
      }
    },

    async fetchAlbumTracks(
      album: AlbumSummary,
      catalog: Track[],
      signal?: AbortSignal
    ): Promise<{ tracks: AlbumTrackItem[]; releaseId?: string; year?: number; coverUrl?: string }> {
      // Match local/library tracks if album comes from catalog
      const matchingLocal = catalog.filter(
        (t) =>
          t.source !== 'radio' &&
          normalizeText(t.album) === normalizeText(album.title) &&
          (!album.artist || normalizeText(t.artist).includes(normalizeText(album.artist).split(' ')[0] ?? ''))
      );

      if (album.source !== 'musicbrainz' && !album.releaseGroupId) {
        return {
          tracks: matchingLocal.map((t, i) => ({
            position: i + 1,
            title: t.title,
            artist: t.artist,
            durationSec: t.durationSec,
            track: t,
          })),
          year: album.year,
          coverUrl: album.coverUrl,
        };
      }

      const rgId = album.releaseGroupId;
      if (!rgId) {
        return { tracks: [], year: album.year, coverUrl: album.coverUrl };
      }

      const cacheKey = `mb:rg-tracks:${rgId}`;
      const cached = readStorageCache<{
        tracks: Array<{ position: number; title: string; artist: string; durationSec: number }>;
        releaseId?: string;
        year?: number;
        coverUrl?: string;
      }>(cacheKey);

      const hydrateWithCatalog = (
        rows: Array<{ position: number; title: string; artist: string; durationSec: number }>
      ): AlbumTrackItem[] =>
        rows.map((row) => {
          const matched = catalog.find(
            (t) =>
              t.playable &&
              normalizeText(t.title) === normalizeText(row.title) &&
              normalizeText(t.artist).includes(normalizeText(row.artist).split(' ')[0] ?? '')
          );
          return {
            ...row,
            track: matched,
          };
        });

      if (cached) {
        return {
          tracks: hydrateWithCatalog(cached.tracks),
          releaseId: cached.releaseId,
          year: cached.year ?? album.year,
          coverUrl: cached.coverUrl ?? album.coverUrl,
        };
      }

      try {
        let releaseId = album.releaseId;
        if (!releaseId) {
          let rgData: MbReleaseLookupResponse | null = null;
          try {
            const pRes = await fetch(
              resolveApiUrl(`/api/musicbrainz/release-group/${encodeURIComponent(rgId)}`),
              {
                signal,
                headers: { Accept: 'application/json' },
              }
            );
            if (isJsonApiResponse(pRes)) rgData = (await pRes.json()) as MbReleaseLookupResponse;
          } catch {
            // Fall back to direct fetch
          }
          if (!rgData) {
            const rgUrl = `${MB_BASE}/release-group/${encodeURIComponent(rgId)}?inc=releases&fmt=json`;
            rgData = await rateLimitedFetchJson<MbReleaseLookupResponse>(rgUrl, signal);
          }
          const releases = rgData.releases ?? [];
          const official =
            releases.find((r) => r.status === 'Official') ?? releases[0];
          releaseId = official?.id;
        }

        if (!releaseId) {
          return { tracks: [], year: album.year, coverUrl: album.coverUrl };
        }

        let relData: MbReleaseDetailResponse | null = null;
        try {
          const pRes = await fetch(
            resolveApiUrl(`/api/musicbrainz/release/${encodeURIComponent(releaseId)}`),
            {
              signal,
              headers: { Accept: 'application/json' },
            }
          );
          if (isJsonApiResponse(pRes)) relData = (await pRes.json()) as MbReleaseDetailResponse;
        } catch {
          // Fall back to direct fetch
        }
        if (!relData) {
          const relUrl = `${MB_BASE}/release/${encodeURIComponent(releaseId)}?inc=recordings+artist-credits&fmt=json`;
          relData = await rateLimitedFetchJson<MbReleaseDetailResponse>(relUrl, signal);
        }
        const yearMatch = relData.date?.match(/\d{4}/);
        const artistFallback =
          relData['artist-credit']
            ?.map((ac) => ac.name || ac.artist?.name)
            .filter(Boolean)
            .join(', ') || album.artist;

        const rawTracks: Array<{ position: number; title: string; artist: string; durationSec: number }> = [];
        let pos = 1;
        for (const medium of relData.media ?? []) {
          for (const tr of medium.tracks ?? []) {
            const title = tr.title || tr.recording?.title || `Track ${pos}`;
            const ms = tr.length ?? tr.recording?.length ?? 0;
            rawTracks.push({
              position: pos++,
              title,
              artist: artistFallback,
              durationSec: ms && ms > 0 ? Math.round(ms / 1000) : 0,
            });
          }
        }

        const payload = {
          tracks: rawTracks,
          releaseId,
          year: yearMatch ? Number(yearMatch[0]) : album.year,
          coverUrl: getCoverArtArchiveUrl(rgId, releaseId),
        };
        writeStorageCache(cacheKey, payload);

        return {
          tracks: hydrateWithCatalog(rawTracks),
          releaseId: payload.releaseId,
          year: payload.year,
          coverUrl: payload.coverUrl,
        };
      } catch {
        return {
          tracks: matchingLocal.map((t, i) => ({
            position: i + 1,
            title: t.title,
            artist: t.artist,
            durationSec: t.durationSec,
            track: t,
          })),
          year: album.year,
          coverUrl: album.coverUrl,
        };
      }
    },

    clearCache() {
      memoryCache.clear();
      try {
        localStorage.removeItem(CACHE_KEY);
      } catch {
        // noop
      }
    },
  };
}

export const musicBrainzService = createMusicBrainzService();
