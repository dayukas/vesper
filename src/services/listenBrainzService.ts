import type { AlbumSummary, ArtworkVariant } from '../types/music';
import { isJsonApiResponse, resolveApiUrl } from '../utils/apiBase';
import { isSafeHttpsUrl } from './openverseService';

interface ListenBrainzRawRelease {
  releaseMbid?: string;
  releaseGroupMbid?: string;
  title?: string;
  artist?: string;
  releaseType?: string;
  year?: number;
  coverUrl?: string;
  genre?: string;
}

const PALETTES: Array<[string, string, string]> = [
  ['#181018', '#D01840', '#F06078'],
  ['#111520', '#482868', '#F06078'],
  ['#191114', '#A81C38', '#F85038'],
  ['#10171b', '#1c4d63', '#F06078'],
];

const MOTIFS: Array<ArtworkVariant['motif']> = ['horizon', 'rings', 'prism', 'waves', 'grid', 'bars'];

function hashIndex(input: string, len: number): number {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % len;
}

export interface ListenBrainzService {
  fetchFreshReleases(limit?: number, signal?: AbortSignal): Promise<{ albums: AlbumSummary[]; online: boolean }>;
  clearCache(): void;
}

/**
 * ListenBrainz keyless discovery client for fresh releases with Cover Art Archive covers.
 * Calls Vesper's allowlisted server route `/api/listenbrainz/fresh-releases`.
 */
export function createListenBrainzService(): ListenBrainzService {
  let cache: { expiresAt: number; albums: AlbumSummary[] } | null = null;
  const TTL_MS = 1000 * 60 * 30;

  return {
    async fetchFreshReleases(limit = 10, signal?: AbortSignal) {
      if (cache && Date.now() < cache.expiresAt && cache.albums.length >= limit) {
        return { albums: cache.albums.slice(0, limit), online: true };
      }

      try {
        const res = await fetch(
          resolveApiUrl(`/api/listenbrainz/fresh-releases?days=14&limit=${encodeURIComponent(String(Math.max(limit, 12)))}`),
          { signal, headers: { Accept: 'application/json' } }
        );
        if (!isJsonApiResponse(res)) return { albums: [], online: false };
        const data = (await res.json()) as { releases?: ListenBrainzRawRelease[]; online?: boolean };
        const raw = Array.isArray(data.releases) ? data.releases : [];

        const albums: AlbumSummary[] = raw
          .filter((r) => Boolean(r.title && r.artist))
          .map((r, idx) => {
            const title = String(r.title).trim();
            const artist = String(r.artist).trim();
            const seed = `${artist}:${title}:${idx}`;
            return {
              id: `lb-${r.releaseGroupMbid || r.releaseMbid || seed}`,
              title,
              artist,
              year: typeof r.year === 'number' && Number.isFinite(r.year) ? r.year : undefined,
              coverUrl: isSafeHttpsUrl(r.coverUrl) ? r.coverUrl : undefined,
              palette: PALETTES[hashIndex(seed, PALETTES.length)],
              motif: MOTIFS[hashIndex(title, MOTIFS.length)],
              monogram: (artist[0] || title[0] || 'N').toUpperCase(),
              source: 'musicbrainz',
              releaseGroupId: r.releaseGroupMbid || undefined,
              releaseId: r.releaseMbid || undefined,
              genre: r.genre || r.releaseType || undefined,
            };
          });

        cache = { expiresAt: Date.now() + TTL_MS, albums };
        return { albums: albums.slice(0, limit), online: data.online !== false };
      } catch {
        return { albums: [], online: false };
      }
    },

    clearCache() {
      cache = null;
    },
  };
}

export const listenBrainzService = createListenBrainzService();
