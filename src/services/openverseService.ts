import type { ArtworkVariant, Track } from '../types/music';
import { isJsonApiResponse, resolveApiUrl, shouldPreferDirectKeylessApi } from '../utils/apiBase';

interface OpenverseRawItem {
  id?: string;
  title?: string;
  creator?: string;
  album?: string;
  url?: string;
  thumbnail?: string;
  durationMs?: number;
  filetype?: string;
  license?: string;
  provider?: string;
  tags?: string[];
}

const PALETTES: Array<[string, string, string]> = [
  ['#1d111a', '#D01840', '#F06078'],
  ['#101521', '#3b2e7e', '#F06078'],
  ['#161218', '#9e1c3f', '#F85038'],
  ['#11171c', '#21546b', '#F06078'],
];

const MOTIFS: Array<ArtworkVariant['motif']> = ['waves', 'rings', 'prism', 'horizon', 'bars', 'grid'];

function hashIndex(input: string, len: number): number {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % len;
}

export function isSafeHttpsUrl(raw: string | undefined): raw is string {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host === '169.254.169.254'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export interface OpenverseService {
  searchTracks(query: string, limit?: number, signal?: AbortSignal): Promise<{ tracks: Track[]; online: boolean }>;
  clearCache(): void;
}

/**
 * Openverse CC / public-domain music client via `/api/openverse/search`.
 * Searches 5.2M+ licensed audio items (filtered to category=music) with zero API key required.
 * Strictly validates HTTPS stream URLs and keeps short in-memory cache only.
 */
export function createOpenverseService(): OpenverseService {
  const memCache = new Map<string, { expiresAt: number; tracks: Track[] }>();
  const TTL_MS = 1000 * 60 * 15;

  return {
    async searchTracks(query: string, limit = 10, signal?: AbortSignal) {
      const clean = query.trim();
      if (!clean) return { tracks: [], online: true };

      const key = `${clean.toLowerCase()}:${limit}`;
      const hit = memCache.get(key);
      if (hit && Date.now() < hit.expiresAt) {
        return { tracks: hit.tracks, online: true };
      }

      if (shouldPreferDirectKeylessApi()) {
        return { tracks: [], online: true };
      }

      try {
        const res = await fetch(
          resolveApiUrl(`/api/openverse/search?q=${encodeURIComponent(clean)}&limit=${encodeURIComponent(String(limit))}`),
          { signal, headers: { Accept: 'application/json' } }
        );
        if (!isJsonApiResponse(res)) return { tracks: [], online: false };
        const data = (await res.json()) as { results?: OpenverseRawItem[]; online?: boolean };
        const items = Array.isArray(data.results) ? data.results : [];

        const tracks: Track[] = [];
        for (const item of items) {
          const id = String(item.id || '').trim();
          const title = String(item.title || '').trim();
          if (!id || !title || !isSafeHttpsUrl(item.url)) continue;

          // Skip ultra-short sound effects (< 25s) even if tagged under music
          const durationSec = Math.round(Math.max(0, Number(item.durationMs || 0)) / 1000);
          if (durationSec > 0 && durationSec < 25) continue;

          const artist = String(item.creator || '').trim() || 'Independent Artist';
          const album = String(item.album || '').trim() || 'Openverse Collection';
          const license = String(item.license || 'CC').trim().toUpperCase();
          const filetype = String(item.filetype || 'MP3').trim().toUpperCase();
          const coverUrl = isSafeHttpsUrl(item.thumbnail) ? item.thumbnail : undefined;
          const seed = `${artist}:${title}`;

          tracks.push({
            id: `ov-${id}`,
            title,
            artist,
            album,
            durationSec: durationSec || 180,
            source: 'openverse',
            playable: true,
            streamUrl: item.url,
            formatLabel: `${license} ${filetype}`.trim(),
            genre: item.tags?.[0] || 'Creative Commons',
            tags: item.tags,
            plays: 0,
            addedAt: new Date().toISOString().slice(0, 10),
            artwork: {
              imageUrl: coverUrl,
              palette: PALETTES[hashIndex(seed, PALETTES.length)],
              motif: MOTIFS[hashIndex(title, MOTIFS.length)],
              monogram: (artist[0] || title[0] || 'O').toUpperCase(),
            },
          });
        }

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

export const openverseService = createOpenverseService();
