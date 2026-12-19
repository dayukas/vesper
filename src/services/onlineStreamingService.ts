import type { ArtworkVariant, Playlist, Track } from '../types/music';
import { normalizeText } from '../utils/formatters';
import { youtubeService } from './youtubeService';
import { deezerService, isGlobalChartQuery } from './deezerService';
import { internetArchiveService } from './internetArchiveService';
import { catalogSearchService } from './catalogSearchService';

const AUDIUS_BASE = 'https://api.audius.co/v1';
const AUDIUS_APP_NAME = 'vesper';
const RADIO_BROWSER_BASE = 'https://de1.api.radio-browser.info/json';
const CACHE_KEY = 'vesper_online_cache_v1';
const CACHE_TTL_MS = 1000 * 60 * 15; // 15 minutes

interface CacheEntry<T> {
  ts: number;
  data: T;
}

const memCache = new Map<string, CacheEntry<unknown>>();
// Jamendo v3 is live-stream only — never write Jamendo responses to localStorage disk cache.
const jamendoMemCache = new Map<string, CacheEntry<Track[]>>();

function readCache<T>(key: string): T | null {
  const mem = memCache.get(key) as CacheEntry<T> | undefined;
  if (mem && Date.now() - mem.ts < CACHE_TTL_MS) {
    return mem.data;
  }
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

const MOTIFS: ArtworkVariant['motif'][] = ['waves', 'prism', 'rings', 'horizon', 'grid', 'bars'];

function deterministicMotif(seed: string): ArtworkVariant['motif'] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 33 + seed.charCodeAt(i)) >>> 0;
  }
  return MOTIFS[h % MOTIFS.length];
}

// Audius response shapes
interface AudiusArtwork {
  '150x150'?: string;
  '480x480'?: string;
  '1000x1000'?: string;
}

interface AudiusTrackRaw {
  id: string;
  title: string;
  duration?: number;
  genre?: string;
  mood?: string | null;
  play_count?: number;
  release_date?: string | null;
  artwork?: AudiusArtwork | null;
  user?: {
    name?: string;
    handle?: string;
  };
  description?: string | null;
  bpm?: number | null;
}

interface AudiusPlaylistRaw {
  id: string;
  playlist_name?: string;
  description?: string | null;
  artwork?: AudiusArtwork | null;
  user?: { name?: string };
  total_play_count?: number;
  tracks?: AudiusTrackRaw[];
  track_count?: number;
}

// Radio Browser response shape
interface RadioBrowserStationRaw {
  stationuuid: string;
  name: string;
  url_resolved?: string;
  url?: string;
  favicon?: string;
  tags?: string;
  country?: string;
  countrycode?: string;
  bitrate?: number;
  codec?: string;
  votes?: number;
  clickcount?: number;
}

function mapAudiusTrack(raw: AudiusTrackRaw): Track {
  const artworkUrl =
    raw.artwork?.['480x480'] || raw.artwork?.['1000x1000'] || raw.artwork?.['150x150'];
  const yearMatch = raw.release_date?.match(/\d{4}/);
  const artistName = raw.user?.name || raw.user?.handle || 'Audius Artist';
  const now = new Date().toISOString().slice(0, 10);

  return {
    id: `aud-live-${raw.id}`,
    title: raw.title || 'Untitled Track',
    artist: artistName,
    album: raw.mood ? `${raw.mood} Sessions` : 'Audius Stream',
    durationSec: typeof raw.duration === 'number' && raw.duration > 0 ? Math.round(raw.duration) : 210,
    source: 'audius',
    playable: true,
    streamUrl: `${AUDIUS_BASE}/tracks/${encodeURIComponent(raw.id)}/stream?app_name=${AUDIUS_APP_NAME}`,
    formatLabel: 'Audius · 320 kbps',
    genre: raw.genre || 'Electronic',
    year: yearMatch ? Number(yearMatch[0]) : undefined,
    bpm: typeof raw.bpm === 'number' ? raw.bpm : undefined,
    energy: 0.68,
    plays: typeof raw.play_count === 'number' ? raw.play_count : 0,
    addedAt: now,
    synthRootHz: 146.83,
    subtitle: raw.description || undefined,
    artwork: {
      imageUrl: artworkUrl,
      palette: ['#14080d', '#3e1222', '#f06078'],
      motif: deterministicMotif(raw.id || raw.title),
      monogram: (raw.title || 'AU').slice(0, 2).toUpperCase(),
    },
  };
}

function mapRadioStation(raw: RadioBrowserStationRaw): Track {
  const stream = raw.url_resolved || raw.url || '';
  const tags = (raw.tags || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const primaryGenre = tags[0]
    ? tags[0].charAt(0).toUpperCase() + tags[0].slice(1)
    : 'Radio';
  const codec = raw.codec ? raw.codec.toUpperCase() : 'MP3';
  const br = raw.bitrate && raw.bitrate > 0 ? `${raw.bitrate} kbps` : 'Live';
  const countryLabel = raw.country || raw.countrycode || 'Global';

  return {
    id: `rad-live-${raw.stationuuid}`,
    title: raw.name?.trim() || 'Live Radio Station',
    artist: `${countryLabel} · ${primaryGenre}`,
    album: 'Radio Browser Live',
    durationSec: 0,
    source: 'radio',
    playable: Boolean(stream),
    isLive: true,
    streamUrl: stream,
    listeners: raw.clickcount ?? raw.votes ?? 0,
    streamFrequency: raw.countrycode || 'WEB',
    formatLabel: `Live · ${codec} ${br}`,
    genre: primaryGenre,
    country: countryLabel,
    tags: tags.slice(0, 4),
    energy: 0.55,
    plays: raw.clickcount ?? 0,
    addedAt: new Date().toISOString().slice(0, 10),
    synthRootHz: 123.47,
    subtitle: tags.length > 0 ? `Tags: ${tags.slice(0, 4).join(', ')}` : `Live internet radio from ${countryLabel}.`,
    artwork: {
      imageUrl: raw.favicon && raw.favicon.startsWith('https://') ? raw.favicon : undefined,
      palette: ['#1b060b', '#4d0f1d', '#f85038'],
      motif: deterministicMotif(raw.stationuuid),
      monogram: (raw.name || 'FM').slice(0, 2).toUpperCase(),
    },
  };
}

export interface RadioSearchParams {
  query?: string;
  tag?: string;
  country?: string;
  limit?: number;
}

export type FallbackSource = 'youtube' | 'audius' | 'jamendo' | 'archive' | 'deezer' | 'itunes' | null;

export interface OnlineStreamingService {
  fetchAudiusTrending(limit?: number, signal?: AbortSignal): Promise<{ tracks: Track[]; online: boolean }>;
  searchAudiusTracks(query: string, limit?: number, signal?: AbortSignal): Promise<{ tracks: Track[]; online: boolean }>;
  fetchAudiusTrendingPlaylists(
    limit?: number,
    signal?: AbortSignal
  ): Promise<{ playlists: Playlist[]; tracks: Track[]; online: boolean }>;
  searchRadioStations(
    params?: RadioSearchParams,
    signal?: AbortSignal
  ): Promise<{ stations: Track[]; online: boolean }>;
  searchJamendoTracks(
    query: string,
    limit?: number,
    signal?: AbortSignal
  ): Promise<{ tracks: Track[]; configured: boolean; online: boolean }>;
  fetchTrendingWithFallback(
    limit?: number,
    signal?: AbortSignal
  ): Promise<{ tracks: Track[]; playlists: Playlist[]; source: FallbackSource; online: boolean }>;
  searchWithFallback(
    query: string,
    limit?: number,
    signal?: AbortSignal
  ): Promise<{ tracks: Track[]; source: FallbackSource; online: boolean }>;
  clearCache(): void;
}

/**
 * Clean typed client for Vesper's online streaming providers (Main → Fallback priority):
 * 1. YouTube Data API v3 (full songs via `/api/youtube/*`, server-side secret, cached 6h)
 * 2. Audius v1 (direct keyless 320 kbps full streams)
 * 3. Jamendo v3 (CC full tracks via `/api/jamendo/*`, live-stream only — NO disk cache)
 * 4. Internet Archive (free FLAC/OGG/MP3 live concerts & audio via `/api/archive/*`)
 * 5. Deezer Public API (via `/api/deezer/*`, charts, 1000px covers & 30s previews)
 * 6. iTunes Search (fast cover art & 30s preview fallback)
 * - Live Radio: Radio Browser with dynamic `_api._tcp.radio-browser.info` SRV mirror discovery
 *
 * Ready to swap 1:1 with Tauri v2 Rust `invoke(...)` HTTP proxy commands.
 */
export function createOnlineStreamingService(): OnlineStreamingService {
  return {
    async fetchAudiusTrending(limit = 16, signal?: AbortSignal) {
      const cacheKey = `audius:trending:${limit}`;
      const cached = readCache<Track[]>(cacheKey);
      if (cached) return { tracks: cached, online: true };

      try {
        const url = `${AUDIUS_BASE}/tracks/trending?app_name=${AUDIUS_APP_NAME}&limit=${limit}`;
        const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error(`Audius HTTP ${res.status}`);
        const json = (await res.json()) as { data?: AudiusTrackRaw[] };
        const tracks = (json.data ?? []).filter((t) => t && t.id && t.title).map(mapAudiusTrack);
        if (tracks.length > 0) writeCache(cacheKey, tracks);
        return { tracks, online: true };
      } catch {
        return { tracks: [], online: false };
      }
    },

    async searchAudiusTracks(query: string, limit = 15, signal?: AbortSignal) {
      const clean = query.trim();
      if (!clean) return { tracks: [], online: true };

      const cacheKey = `audius:search:${normalizeText(clean)}:${limit}`;
      const cached = readCache<Track[]>(cacheKey);
      if (cached) return { tracks: cached, online: true };

      try {
        const url = `${AUDIUS_BASE}/tracks/search?query=${encodeURIComponent(clean)}&app_name=${AUDIUS_APP_NAME}&limit=${limit}`;
        const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error(`Audius HTTP ${res.status}`);
        const json = (await res.json()) as { data?: AudiusTrackRaw[] };
        const tracks = (json.data ?? []).filter((t) => t && t.id && t.title).map(mapAudiusTrack);
        writeCache(cacheKey, tracks);
        return { tracks, online: true };
      } catch {
        return { tracks: [], online: false };
      }
    },

    async fetchAudiusTrendingPlaylists(limit = 4, signal?: AbortSignal) {
      const cacheKey = `audius:playlists:${limit}`;
      const cached = readCache<{ playlists: Playlist[]; tracks: Track[] }>(cacheKey);
      if (cached) return { ...cached, online: true };

      try {
        const url = `${AUDIUS_BASE}/playlists/trending?app_name=${AUDIUS_APP_NAME}&limit=${limit}`;
        const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error(`Audius HTTP ${res.status}`);
        const json = (await res.json()) as { data?: AudiusPlaylistRaw[] };
        const now = new Date().toISOString().slice(0, 10);
        const tracks: Track[] = [];
        const seenTrackIds = new Set<string>();
        const playlists: Playlist[] = [];

        for (const raw of (json.data ?? []).slice(0, limit)) {
          if (!raw.id || !raw.playlist_name) continue;
          const trackIds: string[] = [];
          for (const tr of (raw.tracks ?? []).slice(0, 12)) {
            if (!tr.id || !tr.title) continue;
            const mapped = mapAudiusTrack(tr);
            trackIds.push(mapped.id);
            if (!seenTrackIds.has(mapped.id)) {
              seenTrackIds.add(mapped.id);
              tracks.push(mapped);
            }
          }
          const img = raw.artwork?.['480x480'] || raw.artwork?.['1000x1000'] || raw.artwork?.['150x150'];
          playlists.push({
            id: `pl-aud-live-${raw.id}`,
            name: raw.playlist_name,
            description: raw.description?.trim() || `Trending on Audius by ${raw.user?.name || 'community selector'}.`,
            trackIds,
            createdAt: now,
            updatedAt: now,
            origin: 'curated',
            artwork: {
              imageUrl: img,
              palette: ['#1a0909', '#4a1514', '#f85038'],
              motif: deterministicMotif(raw.id),
              monogram: raw.playlist_name.slice(0, 2).toUpperCase(),
            },
          });
        }

        const payload = { playlists, tracks };
        if (playlists.length > 0) writeCache(cacheKey, payload);
        return { ...payload, online: true };
      } catch {
        return { playlists: [], tracks: [], online: false };
      }
    },

    async searchRadioStations(params: RadioSearchParams = {}, signal?: AbortSignal) {
      const { query = '', tag = '', country = '', limit = 18 } = params;
      const cacheKey = `radio:${normalizeText(query)}:${normalizeText(tag)}:${normalizeText(country)}:${limit}`;
      const cached = readCache<Track[]>(cacheKey);
      if (cached) return { stations: cached, online: true };

      // 1. Prefer server proxy with dynamic _api._tcp.radio-browser.info SRV mirror discovery
      try {
        const proxyParams = new URLSearchParams({ limit: String(limit) });
        if (query.trim()) proxyParams.set('q', query.trim());
        if (tag.trim()) proxyParams.set('tag', tag.trim());
        if (country.trim()) proxyParams.set('country', country.trim());
        const proxyRes = await fetch(`/api/radio/stations?${proxyParams.toString()}`, {
          signal,
          headers: { Accept: 'application/json' },
        });
        if (proxyRes.ok) {
          const json = (await proxyRes.json()) as { stations?: Track[]; online?: boolean };
          if (Array.isArray(json.stations) && json.stations.length > 0) {
            writeCache(cacheKey, json.stations);
            return { stations: json.stations, online: true };
          }
        }
      } catch {
        // Fall through to direct mirror lookup
      }

      try {
        const search = new URLSearchParams({
          limit: String(limit),
          hidebroken: 'true',
          lastcheckok: '1',
          order: 'clickcount',
          reverse: 'true',
        });
        if (query.trim()) search.set('name', query.trim());
        if (tag.trim()) search.set('tag', tag.trim());
        if (country.trim()) search.set('country', country.trim());

        const url = `${RADIO_BROWSER_BASE}/stations/search?${search.toString()}`;
        const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error(`Radio Browser HTTP ${res.status}`);
        const raw = (await res.json()) as RadioBrowserStationRaw[];

        const stations = raw
          .filter((s) => s && s.stationuuid && (s.url_resolved || s.url))
          .sort((a, b) => {
            const aHttps = (a.url_resolved || a.url || '').startsWith('https://') ? 1 : 0;
            const bHttps = (b.url_resolved || b.url || '').startsWith('https://') ? 1 : 0;
            if (aHttps !== bHttps) return bHttps - aHttps;
            return (b.clickcount ?? 0) - (a.clickcount ?? 0);
          })
          .map(mapRadioStation);

        if (stations.length > 0) writeCache(cacheKey, stations);
        return { stations, online: true };
      } catch {
        return { stations: [], online: false };
      }
    },

    async searchJamendoTracks(query: string, limit = 16, signal?: AbortSignal) {
      const cleanQuery = query.trim();
      const cacheKey = `jamendo:${cleanQuery ? normalizeText(cleanQuery) : '__popular__'}:${limit}`;
      // In-memory only — honor Jamendo live-stream-only rule (never persist to localStorage disk cache)
      const mem = jamendoMemCache.get(cacheKey);
      if (mem && Date.now() - mem.ts < CACHE_TTL_MS) {
        return { tracks: mem.data, configured: true, online: true };
      }

      try {
        const params = new URLSearchParams({ limit: String(limit) });
        if (cleanQuery) params.set('q', cleanQuery);
        const res = await fetch(`/api/jamendo/tracks?${params.toString()}`, {
          signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) return { tracks: [], configured: true, online: false };
        const json = (await res.json()) as {
          tracks?: Track[];
          configured?: boolean;
          online?: boolean;
        };
        const tracks = Array.isArray(json.tracks) ? json.tracks : [];
        const configured = json.configured !== false;
        const online = json.online !== false;
        if (configured && online && tracks.length > 0) {
          jamendoMemCache.set(cacheKey, { ts: Date.now(), data: tracks });
        }
        return { tracks, configured, online };
      } catch {
        return { tracks: [], configured: true, online: false };
      }
    },

    async fetchTrendingWithFallback(limit = 16, signal?: AbortSignal) {
      const [yt, audPlaylists, dzr] = await Promise.all([
        youtubeService.fetchTrendingMusic(limit, signal),
        this.fetchAudiusTrendingPlaylists(4, signal),
        deezerService.fetchCharts(limit, signal),
      ]);

      const mergeWithGlobalHits = (primary: Track[], globalHits: Track[]): Track[] => {
        if (globalHits.length === 0) return primary;
        const seen = new Map<string, number>();
        const merged: Track[] = primary.map((t, i) => {
          seen.set(`${normalizeText(t.title)}::${normalizeText(t.artist)}`, i);
          return t;
        });
        for (const hit of globalHits) {
          const key = `${normalizeText(hit.title)}::${normalizeText(hit.artist)}`;
          const idx = seen.get(key);
          if (idx !== undefined) {
            const existing = merged[idx];
            merged[idx] = {
              ...existing,
              artwork: existing.artwork?.imageUrl ? existing.artwork : hit.artwork,
              isrc: existing.isrc || hit.isrc,
              fullDurationSec: existing.fullDurationSec || hit.fullDurationSec,
              plays: Math.max(existing.plays || 0, hit.plays || 0),
              featuredTag: existing.featuredTag ?? 'Trending',
            };
          } else {
            seen.set(key, merged.length);
            merged.push(hit);
          }
        }
        return merged.slice(0, Math.max(limit, primary.length));
      };

      if (yt.configured && yt.online && yt.tracks.length > 0) {
        return {
          tracks: mergeWithGlobalHits(yt.tracks, dzr.tracks),
          playlists: audPlaylists.playlists,
          source: 'youtube' as const,
          online: true,
        };
      }

      const audTracks = await this.fetchAudiusTrending(limit, signal);
      if (audTracks.online && audTracks.tracks.length > 0) {
        return {
          tracks: mergeWithGlobalHits(audTracks.tracks, dzr.tracks),
          playlists: audPlaylists.playlists,
          source: 'audius' as const,
          online: true,
        };
      }

      const jam = await this.searchJamendoTracks('', limit, signal);
      if (jam.configured && jam.online && jam.tracks.length > 0) {
        return {
          tracks: mergeWithGlobalHits(jam.tracks, dzr.tracks),
          playlists: audPlaylists.playlists,
          source: 'jamendo' as const,
          online: true,
        };
      }

      if (dzr.online && dzr.tracks.length > 0) {
        return {
          tracks: dzr.tracks,
          playlists: audPlaylists.playlists,
          source: 'deezer' as const,
          online: true,
        };
      }

      const itv = await catalogSearchService.fetchTopCharts(limit, signal);
      if (itv.online && itv.tracks.length > 0) {
        return {
          tracks: itv.tracks,
          playlists: audPlaylists.playlists,
          source: 'itunes' as const,
          online: true,
        };
      }

      return {
        tracks: [],
        playlists: [],
        source: null,
        online: yt.online || audTracks.online || jam.online || dzr.online || itv.online,
      };
    },

    async searchWithFallback(query: string, limit = 16, signal?: AbortSignal) {
      const clean = query.trim();
      if (!clean) {
        const res = await this.fetchTrendingWithFallback(limit, signal);
        return { tracks: res.tracks, source: res.source, online: res.online };
      }

      // Direct global chart intent queries ("top hits", "charts", "global", "trending")
      if (isGlobalChartQuery(clean)) {
        const chartRes = await deezerService.fetchCharts(limit, signal);
        if (chartRes.online && chartRes.tracks.length > 0) {
          return { tracks: chartRes.tracks, source: 'deezer' as const, online: true };
        }
      }

      // Main → Fallback: Full streams first (YouTube -> Audius -> Jamendo -> Internet Archive),
      // then official 30s previews (Deezer -> iTunes Search)
      const yt = await youtubeService.searchTracks(clean, limit, signal);
      if (yt.configured && yt.online && yt.tracks.length > 0) {
        return { tracks: yt.tracks, source: 'youtube' as const, online: true };
      }

      const aud = await this.searchAudiusTracks(clean, limit, signal);
      if (aud.online && aud.tracks.length > 0) {
        return { tracks: aud.tracks, source: 'audius' as const, online: true };
      }

      const jam = await this.searchJamendoTracks(clean, limit, signal);
      if (jam.configured && jam.online && jam.tracks.length > 0) {
        return { tracks: jam.tracks, source: 'jamendo' as const, online: true };
      }

      const arc = await internetArchiveService.searchTracks(clean, Math.min(limit, 8), signal);
      if (arc.online && arc.tracks.length > 0) {
        return { tracks: arc.tracks, source: 'archive' as const, online: true };
      }

      const dzr = await deezerService.searchTracks(clean, limit, signal);
      if (dzr.online && dzr.tracks.length > 0) {
        return { tracks: dzr.tracks, source: 'deezer' as const, online: true };
      }

      const itv = await catalogSearchService.searchTracks(clean, limit, signal);
      if (itv.online && itv.tracks.length > 0) {
        return { tracks: itv.tracks, source: 'itunes' as const, online: true };
      }

      return {
        tracks: [],
        source: null,
        online: yt.online || aud.online || jam.online || arc.online || dzr.online || itv.online,
      };
    },

    clearCache() {
      memCache.clear();
      jamendoMemCache.clear();
      try {
        localStorage.removeItem(CACHE_KEY);
      } catch {
        // noop
      }
    },
  };
}

export const onlineStreamingService = createOnlineStreamingService();
