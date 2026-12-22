import type { Track } from '../types/music';
import { isJsonApiResponse, resolveApiUrl } from '../utils/apiBase';

export interface WikimediaService {
  searchTracks(query: string, limit?: number, signal?: AbortSignal): Promise<{ tracks: Track[]; online: boolean }>;
  clearCache(): void;
}

/**
 * Wikimedia Commons audio search client via `/api/wikimedia/search`.
 * Searches public-domain & Creative Commons music/recordings (OGG, MP3, FLAC, WAV)
 * with zero API key required.
 */
export function createWikimediaService(): WikimediaService {
  const memCache = new Map<string, { expiresAt: number; tracks: Track[] }>();
  const TTL_MS = 1000 * 60 * 20;

  return {
    async searchTracks(query: string, limit = 8, signal?: AbortSignal) {
      const clean = query.trim();
      if (!clean) return { tracks: [], online: true };

      const key = `${clean.toLowerCase()}:${limit}`;
      const hit = memCache.get(key);
      if (hit && Date.now() < hit.expiresAt) {
        return { tracks: hit.tracks, online: true };
      }

      try {
        const res = await fetch(
          resolveApiUrl(`/api/wikimedia/search?q=${encodeURIComponent(clean)}&limit=${encodeURIComponent(String(limit))}`),
          { signal, headers: { Accept: 'application/json' } }
        );
        if (!isJsonApiResponse(res)) return { tracks: [], online: false };
        const data = (await res.json()) as { tracks?: Track[]; online?: boolean };
        const tracks = Array.isArray(data.tracks) ? data.tracks : [];
        memCache.set(key, { expiresAt: Date.now() + TTL_MS, tracks });
        return { tracks, online: data.online !== false };
      } catch {
        return { tracks: [], online: false };
      }
    },

    clearCache() {
      memCache.clear();
    },
  };
}

export const wikimediaService = createWikimediaService();
