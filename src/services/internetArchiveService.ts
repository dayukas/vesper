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

import { pickBestArchiveAudioFileClient, type ArchiveFileCandidate } from '../utils/offline';

function combineSignal(external: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!external) return timeout;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([external, timeout]) : external;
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
              return { tracks, online: true };
            }
          }
        } catch (err) {
          if (signal?.aborted) throw err;
          // Fall through to direct public archive.org lookup
        }
      }

      // 2. Direct keyless fallback (archive.org supports CORS `*`)
      try {
        const token = sanitizeToken(clean);
        if (!token) return { tracks: [], online: true };
        const q = `mediatype:audio AND (title:(${token}) OR creator:(${token}))`;
        const rows = Math.min(Math.max(limit, 4), 8);
        const searchUrl =
          `https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}` +
          `&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=year&fl[]=downloads&sort[]=downloads+desc&rows=${rows}&output=json`;
        const resp = await fetch(searchUrl, {
          headers: { Accept: 'application/json' },
          signal: combineSignal(signal, 6000),
        });
        if (!resp.ok) return { tracks: [], online: false };
        const json = (await resp.json()) as {
          response?: {
            docs?: Array<{
              identifier?: string;
              title?: string;
              creator?: string | string[];
              year?: string | number;
              downloads?: number;
            }>;
          };
        };
        const docs = (json?.response?.docs ?? []).slice(0, Math.min(limit, 6));
        const today = new Date().toISOString().slice(0, 10);

        const settled = await Promise.allSettled(
          docs.map(async (doc): Promise<Track | null> => {
            const id = typeof doc.identifier === 'string' ? doc.identifier.trim() : '';
            if (!id || !/^[A-Za-z0-9._-]+$/.test(id)) return null;
            const metaResp = await fetch(`https://archive.org/metadata/${encodeURIComponent(id)}/files`, {
              headers: { Accept: 'application/json' },
              signal: combineSignal(signal, 4800),
            });
            if (!metaResp.ok) return null;
            const meta = (await metaResp.json()) as {
              result?: ArchiveFileCandidate[];
              files?: ArchiveFileCandidate[];
            };
            const files = Array.isArray(meta.result)
              ? meta.result
              : Array.isArray(meta.files)
              ? meta.files
              : [];
            const picked = pickBestArchiveAudioFileClient(files, clean);
            if (!picked?.file.name) return null;
            const encodedFile = picked.file.name
              .split('/')
              .map((seg) => encodeURIComponent(seg))
              .join('/');
            const streamUrl = `https://archive.org/download/${encodeURIComponent(id)}/${encodedFile}`;
            const creatorRaw = Array.isArray(doc.creator) ? doc.creator.join(', ') : doc.creator;
            const fileTitle = typeof picked.file.title === 'string' ? picked.file.title.trim() : '';
            const resolvedTitle = fileTitle || (typeof doc.title === 'string' && doc.title.trim()) || id;
            const resolvedArtist = (typeof creatorRaw === 'string' && creatorRaw.trim()) || 'Internet Archive';
            const yearNum = Number(doc.year);
            const suffix = picked.file.name.replace(/[^a-z0-9]/gi, '').slice(-8);

            return {
              id: `arc-${id}-${suffix}`,
              title: resolvedTitle.slice(0, 120),
              artist: resolvedArtist.slice(0, 100),
              album: (typeof doc.title === 'string' && doc.title.trim()) || 'Internet Archive',
              durationSec: picked.durationSec,
              source: 'archive',
              playable: true,
              streamUrl,
              formatLabel: `Archive · ${picked.ext}`,
              genre: 'Archive',
              year: Number.isFinite(yearNum) && yearNum > 1880 ? yearNum : undefined,
              plays: Number(doc.downloads || 0),
              addedAt: today,
              artwork: {
                imageUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
                palette: ['#121016', '#2a2232', '#F06078'],
                motif: 'bars',
                monogram: resolvedTitle.slice(0, 2).toUpperCase(),
              },
            };
          })
        );

        const tracks = settled
          .map((r) => (r.status === 'fulfilled' ? r.value : null))
          .filter((t): t is Track => Boolean(t));

        if (tracks.length > 0) memCache.set(cacheKey, { ts: Date.now(), tracks });
        return { tracks, online: true };
      } catch (err) {
        if (signal?.aborted) throw err;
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
