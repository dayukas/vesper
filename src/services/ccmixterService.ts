import type { ArtworkVariant, Track } from '../types/music';
import { isJsonApiResponse, resolveApiUrl, shouldPreferDirectKeylessApi } from '../utils/apiBase';

interface CcMixterRawItem {
  id?: string;
  title?: string;
  artist?: string;
  streamUrl?: string;
  durationSec?: number;
  bpm?: number;
  license?: string;
  tags?: string[];
  plays?: number;
  year?: number;
}

const PALETTES: Array<[string, string, string]> = [
  ['#1b0e14', '#D01840', '#F06078'],
  ['#121622', '#2e4a7d', '#F06078'],
  ['#18101c', '#6e214f', '#F85038'],
  ['#11191a', '#1e5259', '#F06078'],
];

const MOTIFS: Array<ArtworkVariant['motif']> = ['waves', 'bars', 'rings', 'prism', 'horizon', 'grid'];

function hashIndex(input: string, len: number): number {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % len;
}

export function parseCcMixterDurationSec(raw?: string): number {
  if (!raw || typeof raw !== 'string') return 0;
  const parts = raw.trim().split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function isAllowedCcMixterStreamUrl(raw: string | undefined): raw is string {
  if (!raw || typeof raw !== 'string') return false;
  if (raw.startsWith('/api/ccmixter/stream?')) return true;
  try {
    const u = new URL(raw);
    return (
      u.protocol === 'https:' &&
      u.hostname.toLowerCase() === 'ccmixter.org' &&
      u.pathname.startsWith('/content/') &&
      u.pathname.toLowerCase().endsWith('.mp3')
    );
  } catch {
    return false;
  }
}

export interface CcMixterService {
  searchTracks(query: string, limit?: number, signal?: AbortSignal): Promise<{ tracks: Track[]; online: boolean }>;
  clearCache(): void;
}

/**
 * ccMixter Creative Commons full-length music client via `/api/ccmixter/*`.
 * Streams real MP3s through the server Range proxy (handles required Referer header safely).
 */
export function createCcMixterService(): CcMixterService {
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

      if (shouldPreferDirectKeylessApi()) {
        return { tracks: [], online: true };
      }

      try {
        const res = await fetch(
          resolveApiUrl(`/api/ccmixter/search?q=${encodeURIComponent(clean)}&limit=${encodeURIComponent(String(limit))}`),
          { signal, headers: { Accept: 'application/json' } }
        );
        if (!isJsonApiResponse(res)) return { tracks: [], online: false };
        const data = (await res.json()) as { results?: CcMixterRawItem[]; online?: boolean };
        const items = Array.isArray(data.results) ? data.results : [];

        const tracks: Track[] = [];
        for (const item of items) {
          const id = String(item.id || '').trim();
          const title = String(item.title || '').trim();
          if (!id || !title || !isAllowedCcMixterStreamUrl(item.streamUrl)) continue;
          const durationSec = Math.round(Math.max(0, Number(item.durationSec || 0)));
          if (durationSec > 0 && durationSec < 25) continue;

          const artist = String(item.artist || '').trim() || 'ccMixter Artist';
          const license = String(item.license || 'CC').trim().toUpperCase();
          const seed = `${artist}:${title}`;

          tracks.push({
            id: `ccm-${id}`,
            title,
            artist,
            album: 'ccMixter Collection',
            durationSec: durationSec || 180,
            source: 'ccmixter',
            playable: true,
            streamUrl: item.streamUrl,
            formatLabel: `${license} MP3`,
            genre: item.tags?.[0] || 'Creative Commons',
            tags: item.tags,
            bpm: typeof item.bpm === 'number' && item.bpm > 0 ? item.bpm : undefined,
            year: typeof item.year === 'number' ? item.year : undefined,
            plays: typeof item.plays === 'number' ? item.plays : 0,
            addedAt: new Date().toISOString().slice(0, 10),
            energy: 0.6,
            artwork: {
              palette: PALETTES[hashIndex(seed, PALETTES.length)],
              motif: MOTIFS[hashIndex(`${seed}:m`, MOTIFS.length)],
              monogram: title.slice(0, 2).toUpperCase(),
            },
          });
        }

        if (tracks.length > 0) {
          memCache.set(key, { expiresAt: Date.now() + TTL_MS, tracks });
        }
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

export const ccmixterService = createCcMixterService();
