import type { ArtworkVariant, Track } from '../types/music';
import { isJsonApiResponse, resolveApiUrl, shouldPreferDirectKeylessApi } from '../utils/apiBase';

import { isJamendoHostedUrl } from '../utils/offline';

interface OpenverseRawItem {
  id?: string;
  title?: string;
  creator?: string;
  album?: string;
  url?: string;
  thumbnail?: string;
  durationMs?: number;
  duration?: number;
  filetype?: string;
  license?: string;
  provider?: string;
  source?: string;
  audio_set?: { title?: string } | null;
  tags?: Array<string | { name?: string }>;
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

export interface OpenverseSearchOptions {
  /** Excludes Jamendo-hosted CDN links (used for offline downloads where Jamendo stays stream-only). */
  excludeJamendo?: boolean;
}

export interface OpenverseService {
  searchTracks(
    query: string,
    limit?: number,
    signal?: AbortSignal,
    options?: OpenverseSearchOptions
  ): Promise<{ tracks: Track[]; online: boolean }>;
  clearCache(): void;
}

function mapOpenverseItems(items: OpenverseRawItem[], excludeJamendo: boolean): Track[] {
  const today = new Date().toISOString().slice(0, 10);
  const tracks: Track[] = [];
  for (const item of items) {
    const id = String(item.id || '').trim();
    const title = String(item.title || '').trim();
    if (!id || !title || !isSafeHttpsUrl(item.url)) continue;
    if (excludeJamendo && isJamendoHostedUrl(item.url)) continue;

    // Skip ultra-short sound effects (< 25s) even if tagged under music
    const durationRaw = Number(item.durationMs ?? item.duration ?? 0);
    const durationSec = Math.round(Math.max(0, durationRaw) / 1000);
    if (durationSec > 0 && durationSec < 25) continue;

    const artist = String(item.creator || '').trim() || 'Independent Artist';
    const album = String(item.album || item.audio_set?.title || '').trim() || 'Openverse Collection';
    const license = String(item.license || 'CC').trim().toUpperCase().slice(0, 12);
    const filetype = String(item.filetype || 'MP3').trim().toUpperCase().slice(0, 6);
    const coverUrl = isSafeHttpsUrl(item.thumbnail) ? item.thumbnail : undefined;
    const tags = Array.isArray(item.tags)
      ? item.tags
          .map((t) => (typeof t === 'string' ? t.trim() : String(t?.name || '').trim()))
          .filter(Boolean)
          .slice(0, 4)
      : [];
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
      genre: tags[0] || 'Creative Commons',
      tags,
      plays: 0,
      addedAt: today,
      artwork: {
        imageUrl: coverUrl,
        palette: PALETTES[hashIndex(seed, PALETTES.length)],
        motif: MOTIFS[hashIndex(title, MOTIFS.length)],
        monogram: (artist[0] || title[0] || 'O').toUpperCase(),
      },
    });
  }
  return tracks;
}

/**
 * Openverse CC / public-domain music client.
 * Prefers `/api/openverse/search` when a live backend exists and falls back directly to
 * `https://api.openverse.org/v1/audio/` (keyless + CORS `*`) so desktop works natively.
 */
export function createOpenverseService(): OpenverseService {
  const memCache = new Map<string, { expiresAt: number; tracks: Track[] }>();
  const TTL_MS = 1000 * 60 * 15;

  return {
    async searchTracks(query: string, limit = 10, signal?: AbortSignal, options?: OpenverseSearchOptions) {
      const clean = query.trim();
      if (!clean) return { tracks: [], online: true };
      const excludeJamendo = Boolean(options?.excludeJamendo);

      const key = `${clean.toLowerCase()}:${limit}:${excludeJamendo ? 'noj' : 'all'}`;
      const hit = memCache.get(key);
      if (hit && Date.now() < hit.expiresAt) {
        return { tracks: hit.tracks, online: true };
      }

      if (!shouldPreferDirectKeylessApi()) {
        try {
          const res = await fetch(
            resolveApiUrl(`/api/openverse/search?q=${encodeURIComponent(clean)}&limit=${encodeURIComponent(String(limit))}`),
            { signal, headers: { Accept: 'application/json' } }
          );
          if (isJsonApiResponse(res)) {
            const data = (await res.json()) as { results?: OpenverseRawItem[]; online?: boolean };
            const items = Array.isArray(data.results) ? data.results : [];
            const tracks = mapOpenverseItems(items, excludeJamendo);
            if (tracks.length > 0) {
              memCache.set(key, { expiresAt: Date.now() + TTL_MS, tracks });
              return { tracks, online: data.online !== false };
            }
          }
        } catch (err) {
          if (signal?.aborted) throw err;
          // Fall through to direct CORS Openverse API below
        }
      }

      // Direct keyless CORS lookup (api.openverse.org returns ACAO: *)
      try {
        const pageSize = Math.min(Math.max(limit, 4), 20);
        const params = new URLSearchParams({
          q: clean,
          category: 'music',
          page_size: String(pageSize),
        });
        const timeout = AbortSignal.timeout(6500);
        const combinedSignal = signal
          ? typeof AbortSignal.any === 'function'
            ? AbortSignal.any([signal, timeout])
            : signal
          : timeout;
        const res = await fetch(`https://api.openverse.org/v1/audio/?${params.toString()}`, {
          signal: combinedSignal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) return { tracks: [], online: res.status === 429 };
        const data = (await res.json()) as { results?: OpenverseRawItem[] };
        const items = Array.isArray(data.results) ? data.results : [];
        const tracks = mapOpenverseItems(items, excludeJamendo);
        if (tracks.length > 0) {
          memCache.set(key, { expiresAt: Date.now() + TTL_MS, tracks });
        }
        return { tracks, online: true };
      } catch (err) {
        if (signal?.aborted) throw err;
        return { tracks: [], online: false };
      }
    },

    clearCache() {
      memCache.clear();
    },
  };
}

export const openverseService = createOpenverseService();
