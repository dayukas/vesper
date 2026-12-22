import type { ArtistProfile } from '../types/music';
import {
  isJsonApiResponse,
  resolveApiUrl,
  shouldPreferDirectKeylessApi,
  THEAUDIODB_PUBLIC_KEY,
} from '../utils/apiBase';
import { isAudioDbArtistMatch } from '../utils/artistMatch';
import { normalizeText } from '../utils/formatters';

const CACHE_KEY = 'vesper_audiodb_cache_v1';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours

interface CacheEntry {
  ts: number;
  profile: ArtistProfile | null;
}

const memCache = new Map<string, CacheEntry>();

function readCache(key: string): CacheEntry | null {
  const mem = memCache.get(key);
  if (mem && Date.now() - mem.ts < CACHE_TTL_MS) return mem;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const all = JSON.parse(raw) as Record<string, CacheEntry>;
    const entry = all[key];
    if (entry && Date.now() - entry.ts < CACHE_TTL_MS) {
      memCache.set(key, entry);
      return entry;
    }
  } catch {
    // Ignore storage issues
  }
  return null;
}

function writeCache(key: string, profile: ArtistProfile | null): void {
  const entry: CacheEntry = { ts: Date.now(), profile };
  memCache.set(key, entry);
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, CacheEntry>) : {};
    all[key] = entry;
    const keys = Object.keys(all);
    if (keys.length > 60) {
      keys
        .sort((a, b) => all[a].ts - all[b].ts)
        .slice(0, keys.length - 60)
        .forEach((k) => delete all[k]);
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(all));
  } catch {
    // Ignore quota issues
  }
}

function safeHttps(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

export interface TheAudioDbService {
  fetchArtistProfile(artistName: string, signal?: AbortSignal): Promise<{ artist: ArtistProfile | null; online: boolean }>;
  clearCache(): void;
}

/**
 * TheAudioDB v1 client for artist photos, banners, logos, and biographies.
 * Uses Vesper's server proxy (`/api/audiodb/artist`) and caches results for 24h.
 */
export function createTheAudioDbService(): TheAudioDbService {
  return {
    async fetchArtistProfile(artistName: string, signal?: AbortSignal) {
      const clean = artistName.trim();
      if (!clean) return { artist: null, online: true };

      const cacheKey = normalizeText(clean);
      const cached = readCache(cacheKey);
      if (cached) {
        const validCached =
          cached.profile && isAudioDbArtistMatch(cached.profile.name, clean)
            ? cached.profile
            : null;
        return { artist: validCached, online: true };
      }

      const mapRawAudioDbArtist = (raw: Record<string, unknown>): ArtistProfile | null => {
        const name = typeof raw.strArtist === 'string' ? raw.strArtist.trim() : '';
        if (!name || !isAudioDbArtistMatch(name, clean)) return null;
        const yearNum = Number.parseInt(String(raw.intFormedYear ?? ''), 10);
        return {
          id: typeof raw.idArtist === 'string' ? raw.idArtist : undefined,
          name,
          thumbUrl: safeHttps(raw.strArtistThumb),
          bannerUrl: safeHttps(raw.strArtistBanner),
          fanartUrl: safeHttps(raw.strArtistFanart),
          logoUrl: safeHttps(raw.strArtistLogo),
          bio:
            typeof raw.strBiographyEN === 'string' && raw.strBiographyEN.trim()
              ? raw.strBiographyEN.trim()
              : undefined,
          genre: typeof raw.strGenre === 'string' ? raw.strGenre : undefined,
          style: typeof raw.strStyle === 'string' ? raw.strStyle : undefined,
          mood: typeof raw.strMood === 'string' ? raw.strMood : undefined,
          country: typeof raw.strCountry === 'string' ? raw.strCountry : undefined,
          formedYear: Number.isFinite(yearNum) && yearNum > 1800 ? yearNum : undefined,
          website: safeHttps(raw.strWebsite ? (String(raw.strWebsite).startsWith('http') ? raw.strWebsite : `https://${raw.strWebsite}`) : undefined),
        };
      };

      const tryDirectKeylessAudioDb = async (): Promise<{ artist: ArtistProfile | null; online: boolean } | null> => {
        try {
          const directUrl = `https://www.theaudiodb.com/api/v1/json/${THEAUDIODB_PUBLIC_KEY}/search.php?s=${encodeURIComponent(clean)}`;
          const directRes = await fetch(directUrl, { signal, headers: { Accept: 'application/json' } });
          if (!isJsonApiResponse(directRes)) return null;
          const json = (await directRes.json()) as { artists?: Array<Record<string, unknown>> | null };
          const list = Array.isArray(json.artists) ? json.artists : [];
          const matched = list.map(mapRawAudioDbArtist).find(Boolean) ?? null;
          writeCache(cacheKey, matched);
          return { artist: matched, online: true };
        } catch {
          return null;
        }
      };

      try {
        if (shouldPreferDirectKeylessApi()) {
          const directResult = await tryDirectKeylessAudioDb();
          if (directResult) return directResult;
        }

        const res = await fetch(resolveApiUrl(`/api/audiodb/artist?name=${encodeURIComponent(clean)}`), {
          signal,
          headers: { Accept: 'application/json' },
        });
        if (!isJsonApiResponse(res)) {
          const directResult = await tryDirectKeylessAudioDb();
          if (directResult) return directResult;
          return { artist: null, online: false };
        }
        const json = (await res.json()) as { artist?: Partial<ArtistProfile> | null; online?: boolean };
        const raw = json.artist;
        if (!raw || !raw.name || !isAudioDbArtistMatch(raw.name, clean)) {
          if (json.online !== false) writeCache(cacheKey, null);
          return { artist: null, online: json.online !== false };
        }
        const profile: ArtistProfile = {
          id: raw.id,
          name: raw.name,
          thumbUrl: safeHttps(raw.thumbUrl),
          bannerUrl: safeHttps(raw.bannerUrl),
          fanartUrl: safeHttps(raw.fanartUrl),
          logoUrl: safeHttps(raw.logoUrl),
          bio: typeof raw.bio === 'string' && raw.bio.trim() ? raw.bio.trim() : undefined,
          genre: raw.genre,
          style: raw.style,
          mood: raw.mood,
          country: raw.country,
          formedYear: raw.formedYear,
          website: safeHttps(raw.website),
        };
        writeCache(cacheKey, profile);
        return { artist: profile, online: true };
      } catch {
        const directResult = await tryDirectKeylessAudioDb();
        if (directResult) return directResult;
        return { artist: null, online: false };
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

export const theAudioDbService = createTheAudioDbService();
