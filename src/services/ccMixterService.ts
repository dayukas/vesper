import type { ArtworkVariant, Track } from '../types/music';
import { isSafeHttpsUrl } from './openverseService';

interface CcMixterRawItem {
  id?: string;
  title?: string;
  artist?: string;
  url?: string;
  durationSec?: number;
  license?: string;
  tags?: string[];
  bpm?: number;
  bitrate?: string;
}

const PALETTES: Array<[string, string, string]> = [
  ['#1c1118', '#D01840', '#F06078'],
  ['#131521', '#3b2e7e', '#F06078'],
  ['#1a1216', '#8f1f3b', '#F85038'],
  ['#11191d', '#24586a', '#F06078'],
];

const MOTIFS: Array<ArtworkVariant['motif']> = ['rings', 'waves', 'bars', 'prism', 'horizon', 'grid'];

function hashIndex(input: string, len: number): number {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % len;
}

function isAllowedCcMixterUrl(raw: string | undefined): raw is string {
  if (!isSafeHttpsUrl(raw)) return false;
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return host === 'ccmixter.org' || host.endsWith('.ccmixter.org');
  } catch {
    return false;
  }
}

export interface CcMixterService {
  searchTracks(query: string, limit?: number, signal?: AbortSignal): Promise<{ tracks: Track[]; online: boolean }>;
  clearCache(): void;
}

/**
 * Keyless ccMixter Creative Commons full-track audio client via `/api/ccmixter/search`.
 * Validates HTTPS ccmixter.org MP3 stream URLs and keeps a short in-memory cache only.
 */
export function createCcMixterService(): CcMixterService {
  const memCache = new Map<string, { expiresAt: number; tracks: Track[] }>();
  const TTL_MS = 1000 * 60 * 15;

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
          `/api/ccmixter/search?q=${encodeURIComponent(clean)}&limit=${encodeURIComponent(String(limit))}`,
          { signal, headers: { Accept: 'application/json' } }
        );
        if (!res.ok) return { tracks: [], online: false };
        const data = (await res.json()) as { results?: CcMixterRawItem[]; online?: boolean };
        const items = Array.isArray(data.results) ? data.results : [];

        const tracks: Track[] = [];
        for (const item of items) {
          const id = String(item.id || '').trim();
          const title = String(item.title || '').trim();
          if (!id || !title || !isAllowedCcMixterUrl(item.url)) continue;

          // Skip ultra-short sound clips / loops (< 25s)
          const durationSec = Math.round(Math.max(0, Number(item.durationSec || 0)));
          if (durationSec > 0 && durationSec < 25) continue;

          const artist = String(item.artist || '').trim() || 'ccMixter Artist';
          const license = String(item.license || 'CC').trim();
          const bitrate = String(item.bitrate || 'VBR').trim().slice(0, 12);
          const seed = `${artist}:${title}`;

          tracks.push({
            id: `ccm-${id}`,
            title,
            artist,
            album: 'ccMixter Community',
            durationSec: durationSec || 180,
            source: 'ccmixter',
            playable: true,
            streamUrl: item.url,
            formatLabel: `MP3 · ${bitrate}`.trim(),
            genre: item.tags?.[0] || 'Creative Commons',
            tags: item.tags,
            bpm: item.bpm && item.bpm > 0 ? Math.round(item.bpm) : undefined,
            plays: 0,
            addedAt: new Date().toISOString().slice(0, 10),
            subtitle: license,
            artwork: {
              palette: PALETTES[hashIndex(seed, PALETTES.length)],
              motif: MOTIFS[hashIndex(title, MOTIFS.length)],
              monogram: (artist[0] || title[0] || 'C').toUpperCase(),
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

export const ccMixterService = createCcMixterService();
