import type { Track } from '../types/music';
import { isJsonApiResponse, resolveApiUrl, shouldPreferDirectKeylessApi } from '../utils/apiBase';
import { normalizeText } from '../utils/formatters';

const CACHE_TTL_MS = 1000 * 60 * 20;
const memCache = new Map<string, { ts: number; tracks: Track[] }>();

function sanitizeToken(input: string): string {
  return input
    .replace(/["\\():\[\]{}^~*?!&|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
}

/**
 * Internet Archive free audio & live concert service (MP3/OGG/FLAC).
 * Queries `/api/archive/search` first, falling back cleanly to direct public archive.org endpoints.
 */
export function createInternetArchiveService() {
  return {
    async searchTracks(query: string, limit = 6, signal?: AbortSignal): Promise<{ tracks: Track[]; online: boolean }> {
      const clean = query.trim();
      if (!clean) return { tracks: [], online: true };

      const cacheKey = `${normalizeText(clean)}:${limit}`;
      const cached = memCache.get(cacheKey);
      if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
        return { tracks: cached.tracks, online: true };
      }

      // 1. Prefer server proxy route when a live backend is available
      if (!shouldPreferDirectKeylessApi()) {
        try {
          const res = await fetch(
            resolveApiUrl(`/api/archive/search?q=${encodeURIComponent(clean)}&limit=${encodeURIComponent(String(limit))}`),
            { signal, headers: { Accept: 'application/json' } }
          );
          if (isJsonApiResponse(res)) {
            const json = (await res.json()) as { tracks?: Track[]; online?: boolean };
            const tracks = Array.isArray(json.tracks) ? json.tracks : [];
            if (json.online !== false && tracks.length > 0) {
              memCache.set(cacheKey, { ts: Date.now(), tracks });
            }
            return { tracks, online: json.online !== false };
          }
        } catch {
          // Fall through to direct public archive.org lookup
        }
      }

      // 2. Direct keyless fallback (archive.org supports CORS)
      try {
        const token = sanitizeToken(clean);
        if (!token) return { tracks: [], online: true };
        const q = `mediatype:audio AND (title:(${token}) OR creator:(${token}))`;
        const searchUrl =
          `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}` +
          `&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=year&rows=${Math.min(limit, 4)}&output=json`;
        const resp = await fetch(searchUrl, {
          headers: { Accept: 'application/json' },
          signal: signal ?? AbortSignal.timeout(6000),
        });
        if (!resp.ok) return { tracks: [], online: false };
        const json = (await resp.json()) as {
          response?: { docs?: Array<{ identifier?: string; title?: string; creator?: string | string[]; year?: string | number }> };
        };
        const docs = json?.response?.docs ?? [];
        const tracks: Track[] = [];

        for (const doc of docs) {
          const id = typeof doc.identifier === 'string' ? doc.identifier.trim() : '';
          if (!id || !/^[A-Za-z0-9._-]+$/.test(id)) continue;
          const metaResp = await fetch(`https://archive.org/metadata/${encodeURIComponent(id)}`, {
            headers: { Accept: 'application/json' },
            signal: signal ?? AbortSignal.timeout(5000),
          });
          if (!metaResp.ok) continue;
          const meta = (await metaResp.json()) as {
            files?: Array<{ name?: string; length?: string | number }>;
          };
          const files = Array.isArray(meta.files) ? meta.files : [];
          const pick =
            files.find((f) => typeof f.name === 'string' && f.name.toLowerCase().endsWith('.mp3')) ||
            files.find((f) => typeof f.name === 'string' && f.name.toLowerCase().endsWith('.ogg')) ||
            files.find((f) => typeof f.name === 'string' && f.name.toLowerCase().endsWith('.flac'));
          if (!pick?.name) continue;
          const encodedFile = pick.name
            .split('/')
            .map((seg) => encodeURIComponent(seg))
            .join('/');
          const streamUrl = `https://archive.org/download/${encodeURIComponent(id)}/${encodedFile}`;
          const rawLen = Number(pick.length);
          const creatorRaw = Array.isArray(doc.creator) ? doc.creator.join(', ') : doc.creator;
          const resolvedTitle = (typeof doc.title === 'string' && doc.title.trim()) || id;
          const resolvedArtist = (typeof creatorRaw === 'string' && creatorRaw.trim()) || 'Internet Archive';
          const yearNum = Number(doc.year);
          const ext = pick.name.split('.').pop()?.toUpperCase() || 'MP3';

          tracks.push({
            id: `arc-${id}`,
            title: resolvedTitle,
            artist: resolvedArtist,
            album: 'Internet Archive',
            durationSec: Number.isFinite(rawLen) && rawLen > 0 ? Math.round(rawLen) : 0,
            source: 'archive',
            playable: true,
            streamUrl,
            formatLabel: `Archive · ${ext}`,
            genre: 'Archive',
            year: Number.isFinite(yearNum) && yearNum > 1880 ? yearNum : undefined,
            plays: 0,
            addedAt: new Date().toISOString().slice(0, 10),
            artwork: {
              palette: ['#121016', '#2a2232', '#F06078'],
              motif: 'bars',
              monogram: resolvedTitle.slice(0, 2).toUpperCase(),
            },
          });
        }

        if (tracks.length > 0) memCache.set(cacheKey, { ts: Date.now(), tracks });
        return { tracks, online: true };
      } catch {
        return { tracks: [], online: false };
      }
    },

    async findBestTrack(title: string, artist: string, signal?: AbortSignal): Promise<Track | null> {
      const primaryArtist = artist.split(',')[0]?.trim() || artist;
      const q = `${primaryArtist} ${title}`.trim();
      const res = await this.searchTracks(q, 2, signal);
      return res.tracks[0] ?? null;
    },

    clearCache() {
      memCache.clear();
    },
  };
}

export const internetArchiveService = createInternetArchiveService();
