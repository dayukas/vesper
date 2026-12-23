import type { Track } from '../types/music';
import { isJsonApiResponse, resolveApiUrl, shouldPreferDirectKeylessApi } from '../utils/apiBase';

export interface WikimediaService {
  searchTracks(query: string, limit?: number, signal?: AbortSignal): Promise<{ tracks: Track[]; online: boolean }>;
  clearCache(): void;
}

interface WikimediaImageInfo {
  url?: string;
  mime?: string;
  size?: number;
  duration?: number;
  extmetadata?: {
    Artist?: { value?: string };
    ObjectName?: { value?: string };
    LicenseShortName?: { value?: string };
  };
}

interface WikimediaPage {
  pageid?: number;
  title?: string;
  imageinfo?: WikimediaImageInfo[];
}

function stripHtmlTags(raw?: string): string {
  return String(raw || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

function cleanWikiTitle(rawTitle: string): string {
  return rawTitle
    .replace(/^File:/i, '')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Wikimedia Commons audio search client via `/api/wikimedia/search` with direct
 * keyless CORS (`origin=*`) fallback so desktop downloads work with zero backend.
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

      if (!shouldPreferDirectKeylessApi()) {
        try {
          const res = await fetch(
            resolveApiUrl(`/api/wikimedia/search?q=${encodeURIComponent(clean)}&limit=${encodeURIComponent(String(limit))}`),
            { signal, headers: { Accept: 'application/json' } }
          );
          if (isJsonApiResponse(res)) {
            const data = (await res.json()) as { tracks?: Track[]; online?: boolean };
            const tracks = Array.isArray(data.tracks) ? data.tracks : [];
            if (tracks.length > 0) {
              memCache.set(key, { expiresAt: Date.now() + TTL_MS, tracks });
            }
            return { tracks, online: data.online !== false };
          }
        } catch {
          // Fall through to direct Commons API below
        }
      }

      try {
        const clamped = Math.min(Math.max(limit, 1), 12);
        const url =
          `https://commons.wikimedia.org/w/api.php?action=query&generator=search` +
          `&gsrnamespace=6&gsrsearch=${encodeURIComponent(`filetype:audio ${clean}`)}` +
          `&gsrlimit=${clamped}&prop=imageinfo&iiprop=url|mime|size|extmetadata&format=json&origin=*`;
        const res = await fetch(url, {
          headers: { Accept: 'application/json' },
          signal: signal ?? AbortSignal.timeout(6500),
        });
        if (!res.ok) return { tracks: [], online: false };
        const json = (await res.json()) as { query?: { pages?: Record<string, WikimediaPage> } };
        const pages = Object.values(json?.query?.pages || {});
        const today = new Date().toISOString().slice(0, 10);
        const tracks: Track[] = [];

        for (const page of pages) {
          const info = page.imageinfo?.[0];
          const streamUrl = info?.url;
          const mime = String(info?.mime || '').toLowerCase();
          if (!streamUrl || !/^https:\/\//i.test(streamUrl)) continue;
          if (
            !mime.startsWith('audio/') &&
            mime !== 'application/ogg' &&
            mime !== 'application/flac' &&
            !/\.(mp3|ogg|oga|opus|flac|wav|m4a)(\?|$)/i.test(streamUrl)
          ) {
            continue;
          }
          const rawDuration = Number(info?.duration || 0);
          const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : 0;
          if (durationSec > 0 && durationSec < 20) continue;

          const baseTitle = cleanWikiTitle(String(page.title || ''));
          const objectName = stripHtmlTags(info?.extmetadata?.ObjectName?.value);
          const title = objectName || baseTitle || 'Wikimedia Audio';
          const artist = stripHtmlTags(info?.extmetadata?.Artist?.value) || 'Wikimedia Commons';
          const license = stripHtmlTags(info?.extmetadata?.LicenseShortName?.value) || 'CC';
          const extMatch = streamUrl.match(/\.([a-z0-9]{2,5})(?:\?|$)/i);
          const ext = (extMatch?.[1] || 'OGG').toUpperCase();

          tracks.push({
            id: `wiki-${page.pageid || Math.abs(baseTitle.length * 997)}`,
            title,
            artist: artist.slice(0, 80),
            album: 'Wikimedia Commons',
            durationSec,
            source: 'archive',
            playable: true,
            streamUrl,
            formatLabel: `${license.slice(0, 10)} ${ext}`.trim(),
            genre: 'Public Domain',
            plays: 0,
            addedAt: today,
            artwork: {
              palette: ['#101818', '#1f4548', '#5eead4'],
              motif: 'waves',
              monogram: title.slice(0, 2).toUpperCase(),
            },
          });
        }

        if (tracks.length > 0) {
          memCache.set(key, { expiresAt: Date.now() + TTL_MS, tracks });
        }
        return { tracks, online: true };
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
