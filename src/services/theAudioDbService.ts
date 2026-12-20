import type { ArtistProfile } from '../types/music';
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

      try {
        const res = await fetch(`/api/audiodb/artist?name=${encodeURIComponent(clean)}`, {
          signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) return { artist: null, online: false };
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
