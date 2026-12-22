import type { AlbumSummary, AlbumTrackItem, ArtworkVariant, Track } from '../types/music';
import { normalizeText } from '../utils/formatters';
import { matchesArtistName, scoreArtistCatalogOverlap } from '../utils/artistMatch';
import { deezerService } from './deezerService';

const ITUNES_BASE = 'https://itunes.apple.com';
const CACHE_KEY = 'vesper_itunes_cache_v1';
const CACHE_TTL_MS = 1000 * 60 * 60; // 1 hour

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
    if (keys.length > 50) {
      keys
        .sort((a, b) => all[a].ts - all[b].ts)
        .slice(0, keys.length - 50)
        .forEach((k) => delete all[k]);
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(all));
  } catch {
    // Ignore quota errors
  }
}

const MOTIFS: ArtworkVariant['motif'][] = ['rings', 'waves', 'grid', 'horizon', 'bars', 'prism'];

function deterministicMotif(seed: string): ArtworkVariant['motif'] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 33 + seed.charCodeAt(i)) >>> 0;
  }
  return MOTIFS[h % MOTIFS.length];
}

function upgradeArtworkUrl(url?: string): string | undefined {
  if (!url) return undefined;
  return url.replace(/\/\d+x\d+bb\./, '/500x500bb.');
}

interface ItunesSongRaw {
  trackId: number;
  collectionId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  artworkUrl60?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  releaseDate?: string;
  primaryGenreName?: string;
  trackNumber?: number;
}

interface ItunesAlbumRaw {
  collectionId: number;
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  primaryGenreName?: string;
  trackCount?: number;
}

function mapItunesSong(raw: ItunesSongRaw): Track {
  const isoDate =
    raw.releaseDate && /^\d{4}-\d{2}-\d{2}/.test(raw.releaseDate)
      ? raw.releaseDate.slice(0, 10)
      : undefined;
  const yearMatch = raw.releaseDate?.match(/\d{4}/);
  const title = raw.trackName?.trim() || 'Untitled';
  const artist = raw.artistName?.trim() || 'Unknown Artist';
  const cover = upgradeArtworkUrl(raw.artworkUrl100 || raw.artworkUrl60);
  const now = new Date().toISOString().slice(0, 10);
  const fullDurSec =
    typeof raw.trackTimeMillis === 'number' && raw.trackTimeMillis > 0
      ? Math.round(raw.trackTimeMillis / 1000)
      : undefined;

  return {
    id: `itv-${raw.trackId}`,
    title,
    artist,
    album: raw.collectionName?.trim() || 'Single',
    // Official iTunes previews are ~30 seconds; matching duration keeps progress bar & seek accurate.
    durationSec: 30,
    fullDurationSec: fullDurSec,
    source: 'preview',
    playable: Boolean(raw.previewUrl),
    isPreview: true,
    streamUrl: raw.previewUrl,
    formatLabel: 'Preview · 30s',
    genre: raw.primaryGenreName || 'Pop',
    year: yearMatch ? Number(yearMatch[0]) : undefined,
    releaseDate: isoDate,
    energy: 0.62,
    plays: 0,
    addedAt: now,
    synthRootHz: 146.83,
    subtitle: fullDurSec
      ? `Official 30s preview (full length ${Math.floor(fullDurSec / 60)}:${String(
          fullDurSec % 60
        ).padStart(2, '0')})`
      : 'Official 30s preview',
    artwork: {
      imageUrl: cover,
      palette: ['#130b10', '#351520', '#f06078'],
      motif: deterministicMotif(String(raw.trackId)),
      monogram: title.slice(0, 2).toUpperCase(),
    },
  };
}

function mapItunesAlbum(raw: ItunesAlbumRaw): AlbumSummary {
  const isoDate =
    raw.releaseDate && /^\d{4}-\d{2}-\d{2}/.test(raw.releaseDate)
      ? raw.releaseDate.slice(0, 10)
      : undefined;
  const yearMatch = raw.releaseDate?.match(/\d{4}/);
  const title = raw.collectionName?.trim() || 'Untitled Album';
  const artist = raw.artistName?.trim() || 'Unknown Artist';
  const cover = upgradeArtworkUrl(raw.artworkUrl100);

  return {
    id: `itunes-alb-${raw.collectionId}`,
    title,
    artist,
    year: yearMatch ? Number(yearMatch[0]) : undefined,
    releaseDate: isoDate,
    coverUrl: cover,
    palette: ['#140a10', '#3a1624', '#f06078'],
    motif: deterministicMotif(String(raw.collectionId)),
    monogram: title.slice(0, 2).toUpperCase(),
    source: 'itunes',
    trackCount: raw.trackCount,
    genre: raw.primaryGenreName,
    releaseId: String(raw.collectionId),
  };
}

export interface CatalogSearchService {
  fetchTopCharts(limit?: number, signal?: AbortSignal): Promise<{ tracks: Track[]; online: boolean }>;
  searchTracks(query: string, limit?: number, signal?: AbortSignal): Promise<{ tracks: Track[]; online: boolean }>;
  searchAlbums(query: string, limit?: number, signal?: AbortSignal): Promise<{ albums: AlbumSummary[]; online: boolean }>;
  fetchArtistCatalog(
    artistName: string,
    signal?: AbortSignal,
    options?: { seedTitles?: string[] }
  ): Promise<{ tracks: Track[]; albums: AlbumSummary[]; online: boolean }>;
  fetchItunesAlbumTracks(
    collectionId: string,
    signal?: AbortSignal
  ): Promise<{ tracks: AlbumTrackItem[]; coverUrl?: string; year?: number; online: boolean }>;
  clearCache(): void;
}

/**
 * Public iTunes Search API client for mainstream artist/album discovery and official 30s previews.
 * Requires no API key and runs cleanly inside src/services/ for easy Tauri v2 proxying later.
 */
export function createCatalogSearchService(): CatalogSearchService {
  return {
    async fetchTopCharts(limit = 16, signal?: AbortSignal) {
      const cacheKey = `charts:${limit}`;
      const cached = readCache<Track[]>(cacheKey);
      if (cached) return { tracks: cached, online: true };

      // Prefer Deezer global charts (includes rank, HD art, ISRC, and fullDurationSec for full-track matching)
      try {
        const dzr = await deezerService.fetchCharts(limit, signal);
        if (dzr.online && dzr.tracks.length > 0) {
          writeCache(cacheKey, dzr.tracks);
          return { tracks: dzr.tracks, online: true };
        }
      } catch {
        // Fall through to iTunes US RSS top songs
      }

      try {
        const res = await fetch(
          `${ITUNES_BASE}/us/rss/topsongs/limit=${Math.min(50, Math.max(5, limit))}/json`,
          { signal }
        );
        if (!res.ok) throw new Error(`iTunes Charts HTTP ${res.status}`);
        const json = (await res.json()) as {
          feed?: {
            entry?: Array<{
              id?: { attributes?: { 'im:id'?: string } };
              'im:name'?: { label?: string };
              'im:artist'?: { label?: string };
              'im:collection'?: { 'im:name'?: { label?: string } };
              'im:image'?: Array<{ label?: string }>;
              'im:releaseDate'?: { label?: string };
              category?: { attributes?: { label?: string } };
              link?: Array<{ attributes?: { type?: string; href?: string } }>;
            }>;
          };
        };

        const now = new Date().toISOString().slice(0, 10);
        const tracks: Track[] = [];
        for (const e of json.feed?.entry ?? []) {
          const id = e.id?.attributes?.['im:id'];
          const title = e['im:name']?.label?.trim();
          const artist = e['im:artist']?.label?.trim();
          const previewLink = e.link?.find((l) => l.attributes?.type?.startsWith('audio/'))?.attributes?.href;
          if (!id || !title || !artist || !previewLink) continue;

          const images = e['im:image'] ?? [];
          const rawImg = images[images.length - 1]?.label;
          const cover = rawImg ? rawImg.replace(/\/\d+x\d+bb\./, '/600x600bb.') : undefined;
          const yearMatch = e['im:releaseDate']?.label?.match(/\d{4}/);

          tracks.push({
            id: `itv-chart-${id}`,
            title,
            artist,
            album: e['im:collection']?.['im:name']?.label?.trim() || 'Top Charts',
            durationSec: 30,
            source: 'preview',
            playable: true,
            isPreview: true,
            streamUrl: previewLink,
            formatLabel: 'Preview · 30s',
            genre: e.category?.attributes?.label || 'Pop',
            year: yearMatch ? Number(yearMatch[0]) : undefined,
            energy: 0.68,
            plays: 0,
            addedAt: now,
            featuredTag: 'Trending',
            subtitle: 'Official 30s chart preview',
            artwork: {
              imageUrl: cover,
              palette: ['#18080e', '#3c1423', '#f06078'],
              motif: deterministicMotif(id),
              monogram: title.slice(0, 2).toUpperCase(),
            },
          });
        }

        if (tracks.length > 0) writeCache(cacheKey, tracks);
        return { tracks, online: true };
      } catch {
        return { tracks: [], online: false };
      }
    },

    async searchTracks(query: string, limit = 14, signal?: AbortSignal) {
      const clean = query.trim();
      if (!clean) return { tracks: [], online: true };

      const cacheKey = `tracks:${normalizeText(clean)}:${limit}`;
      const cached = readCache<Track[]>(cacheKey);
      if (cached) return { tracks: cached, online: true };

      try {
        const params = new URLSearchParams({
          term: clean,
          entity: 'song',
          limit: String(limit),
        });
        const res = await fetch(`${ITUNES_BASE}/search?${params.toString()}`, {
          signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new Error(`iTunes HTTP ${res.status}`);
        const json = (await res.json()) as { results?: ItunesSongRaw[] };
        const tracks = (json.results ?? [])
          .filter((r) => r && r.trackId && r.trackName && r.previewUrl)
          .map(mapItunesSong);
        writeCache(cacheKey, tracks);
        return { tracks, online: true };
      } catch {
        return { tracks: [], online: false };
      }
    },

    async searchAlbums(query: string, limit = 8, signal?: AbortSignal) {
      const clean = query.trim();
      if (!clean) return { albums: [], online: true };

      const cacheKey = `albums:${normalizeText(clean)}:${limit}`;
      const cached = readCache<AlbumSummary[]>(cacheKey);
      if (cached) return { albums: cached, online: true };

      try {
        const params = new URLSearchParams({
          term: clean,
          entity: 'album',
          limit: String(limit),
        });
        const res = await fetch(`${ITUNES_BASE}/search?${params.toString()}`, {
          signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new Error(`iTunes HTTP ${res.status}`);
        const json = (await res.json()) as { results?: ItunesAlbumRaw[] };
        const albums = (json.results ?? [])
          .filter((r) => r && r.collectionId && r.collectionName)
          .map(mapItunesAlbum);
        writeCache(cacheKey, albums);
        return { albums, online: true };
      } catch {
        return { albums: [], online: false };
      }
    },

    async fetchArtistCatalog(
      artistName: string,
      signal?: AbortSignal,
      options?: { seedTitles?: string[] }
    ) {
      const clean = artistName.trim();
      if (!clean) return { tracks: [], albums: [], online: true };

      const seedTitles = (options?.seedTitles ?? []).filter(Boolean);
      const cacheKey = `artist_v3:${normalizeText(clean)}`;
      const cached = readCache<{ tracks: Track[]; albums: AlbumSummary[] }>(cacheKey);
      if (
        cached &&
        cached.tracks.length >= 15 &&
        (seedTitles.length === 0 ||
          scoreArtistCatalogOverlap(cached.tracks, seedTitles) > 0 ||
          cached.tracks.length >= 40)
      ) {
        return { ...cached, online: true };
      }

      // 1. Resolve real iTunes musicArtist IDs (disambiguates homonyms cleanly)
      let artistTracks: Track[] = [];
      let artistAlbums: AlbumSummary[] = [];
      let online = false;

      try {
        const params = new URLSearchParams({
          term: clean,
          entity: 'musicArtist',
          limit: '10',
        });
        const res = await fetch(`${ITUNES_BASE}/search?${params.toString()}`, {
          signal,
          headers: { Accept: 'application/json' },
        });
        if (res.ok) {
          online = true;
          const json = (await res.json()) as {
            results?: Array<{ artistId?: number; artistName?: string }>;
          };
          const normTarget = normalizeText(clean);
          const exactCandidates = (json.results ?? [])
            .filter(
              (a) =>
                a?.artistId &&
                a?.artistName &&
                normalizeText(a.artistName) === normTarget
            )
            .slice(0, 4);

          if (exactCandidates.length > 0) {
            // Fetch songs (up to 200 each) for top exact-name candidates in parallel so homonyms
            // like Moroccan rapper "Stormy" always beat unrelated artists sharing the same name.
            const candidateResults = await Promise.all(
              exactCandidates.map(async (cand) => {
                try {
                  const songRes = await fetch(
                    `${ITUNES_BASE}/lookup?id=${encodeURIComponent(String(cand.artistId))}&entity=song&limit=200`,
                    { signal, headers: { Accept: 'application/json' } }
                  );
                  if (!songRes.ok) return { artistId: cand.artistId!, tracks: [] as Track[] };
                  const songJson = (await songRes.json()) as {
                    results?: Array<ItunesSongRaw & { wrapperType?: string }>;
                  };
                  const tracks = (songJson.results ?? [])
                    .filter((r) => r?.wrapperType === 'track' && r.trackId && r.trackName && r.previewUrl)
                    .map(mapItunesSong)
                    .filter((t) => matchesArtistName(t.artist, clean));
                  return { artistId: cand.artistId!, tracks };
                } catch {
                  return { artistId: cand.artistId!, tracks: [] as Track[] };
                }
              })
            );

            // Pick best candidate: highest seed-title overlap first, then largest catalog, then newest release
            let best = candidateResults[0];
            let bestScore = -1;
            for (const cand of candidateResults) {
              const overlap = scoreArtistCatalogOverlap(cand.tracks, seedTitles);
              const newestDate = cand.tracks.reduce(
                (max, t) => (t.releaseDate && t.releaseDate > max ? t.releaseDate : max),
                ''
              );
              const recencyBonus = newestDate.startsWith('202') ? 5 : 0;
              const totalScore = overlap * 100 + cand.tracks.length + recencyBonus;
              if (totalScore > bestScore) {
                bestScore = totalScore;
                best = cand;
              }
            }

            if (best && best.tracks.length > 0) {
              artistTracks = best.tracks;
              try {
                const albRes = await fetch(
                  `${ITUNES_BASE}/lookup?id=${encodeURIComponent(String(best.artistId))}&entity=album&limit=100`,
                  { signal, headers: { Accept: 'application/json' } }
                );
                if (albRes.ok) {
                  const albJson = (await albRes.json()) as {
                    results?: Array<ItunesAlbumRaw & { wrapperType?: string }>;
                  };
                  artistAlbums = (albJson.results ?? [])
                    .filter((r) => r?.wrapperType === 'collection' && r.collectionId && r.collectionName)
                    .map(mapItunesAlbum)
                    .filter((a) => matchesArtistName(a.artist, clean));
                }
              } catch {
                // Keep songs even if album lookup fails
              }
            }
          }
        }
      } catch {
        // Fall through to generic search fallback below
      }

      // 2. Fallback to broad keyword search if musicArtist lookup yielded too little
      if (artistTracks.length < 5) {
        const [tracksRes, albumsRes] = await Promise.all([
          this.searchTracks(clean, 50, signal),
          this.searchAlbums(clean, 25, signal),
        ]);
        online = online || tracksRes.online || albumsRes.online;
        const extraTracks = tracksRes.tracks.filter((t) => matchesArtistName(t.artist, clean));
        const extraAlbums = albumsRes.albums.filter((a) => matchesArtistName(a.artist, clean));
        if (extraTracks.length > artistTracks.length) artistTracks = extraTracks;
        if (extraAlbums.length > artistAlbums.length) artistAlbums = extraAlbums;
      }

      if (online && (artistTracks.length > 0 || artistAlbums.length > 0)) {
        writeCache(cacheKey, { tracks: artistTracks, albums: artistAlbums });
      }
      return { tracks: artistTracks, albums: artistAlbums, online };
    },

    async fetchItunesAlbumTracks(collectionId: string, signal?: AbortSignal) {
      const cleanId = collectionId.trim();
      if (!cleanId) return { tracks: [], online: false };

      const cacheKey = `lookup:${cleanId}`;
      const cached = readCache<{ tracks: AlbumTrackItem[]; coverUrl?: string; year?: number }>(cacheKey);
      if (cached) return { ...cached, online: true };

      try {
        const res = await fetch(
          `${ITUNES_BASE}/lookup?id=${encodeURIComponent(cleanId)}&entity=song`,
          { signal, headers: { Accept: 'application/json' } }
        );
        if (!res.ok) throw new Error(`iTunes HTTP ${res.status}`);
        const json = (await res.json()) as { results?: Array<ItunesSongRaw & { wrapperType?: string }> };
        const items = json.results ?? [];
        const collection = items.find((i) => i.wrapperType === 'collection');
        const songs = items.filter((i) => i.wrapperType === 'track' && i.trackName);

        const mapped: AlbumTrackItem[] = songs.map((s, idx) => {
          const track = s.previewUrl ? mapItunesSong(s) : undefined;
          return {
            position: s.trackNumber ?? idx + 1,
            title: s.trackName || 'Untitled',
            artist: s.artistName || 'Unknown Artist',
            durationSec: track ? 30 : Math.round((s.trackTimeMillis ?? 210000) / 1000),
            track,
          };
        });

        const yearMatch = collection?.releaseDate?.match(/\d{4}/);
        const payload = {
          tracks: mapped,
          coverUrl: upgradeArtworkUrl(collection?.artworkUrl100),
          year: yearMatch ? Number(yearMatch[0]) : undefined,
        };
        if (mapped.length > 0) writeCache(cacheKey, payload);
        return { ...payload, online: true };
      } catch {
        return { tracks: [], online: false };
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

export const catalogSearchService = createCatalogSearchService();
