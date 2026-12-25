import type { Track } from '../types/music';
import { deezerService } from './deezerService';
import { onlineStreamingService } from './onlineStreamingService';
import { youtubeService } from './youtubeService';
import { matchesArtistName } from '../utils/artistMatch';
import { normalizeText } from '../utils/formatters';
import {
  mergeAndDiversifyMixTracks,
  TARGET_MIX_TRACK_COUNT,
  type CuratedMixCard,
} from '../utils/discoveryEngine';
import {
  isJunkHomeTrack,
  isOverlongForVibe,
  MAX_CURATED_TRACK_SEC,
} from '../utils/officialArtwork';
import { isTauriDesktopRuntime } from '../utils/desktopUpdater';
import { extractRelatedArtistNames } from '../utils/taste';
import { isCleanMusicTrack } from '../utils/trackQuality';
import {
  fetchDesktopYouTubeSimilarTracks,
  searchDesktopYouTubeTracks,
} from './desktopYoutubeService';

const MIX_CACHE_STORAGE_KEY = 'vesper_curated_mix_cache_v6';
const STATION_RELATED_CACHE_KEY = 'vesper_station_related_v2';
const STATION_RELATED_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
const MAX_CACHED_MIXES = 40;
const MAX_STATION_RELATED = 60;

interface CachedMixEntry {
  refreshKey: string;
  updatedAt: number;
  tracks: Track[];
  relatedArtists: string[];
}

type MixCacheMap = Record<string, CachedMixEntry>;

interface StationRelatedEntry {
  updatedAt: number;
  relatedArtists: string[];
  portraitUpdates: Record<string, string>;
  relatedTracks?: Track[];
}

type StationRelatedCacheMap = Record<string, StationRelatedEntry>;

export interface RelatedArtistsPreview {
  relatedArtists: string[];
  portraitUpdates: Record<string, string>;
  relatedTracks?: Track[];
}

function loadMixCache(): MixCacheMap {
  try {
    const raw = localStorage.getItem(MIX_CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as MixCacheMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveMixCache(cache: MixCacheMap): void {
  try {
    const entries = Object.entries(cache)
      .sort((a, b) => (b[1].updatedAt ?? 0) - (a[1].updatedAt ?? 0))
      .slice(0, MAX_CACHED_MIXES);
    const trimmed: MixCacheMap = {};
    for (const [k, v] of entries) {
      trimmed[k] = {
        ...v,
        tracks: v.tracks.map((t) => ({ ...t, blobUrl: undefined })),
      };
    }
    localStorage.setItem(MIX_CACHE_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

function loadStationRelatedCache(): StationRelatedCacheMap {
  try {
    const raw = localStorage.getItem(STATION_RELATED_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StationRelatedCacheMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveStationRelatedCache(cache: StationRelatedCacheMap): void {
  try {
    const entries = Object.entries(cache)
      .sort((a, b) => (b[1].updatedAt ?? 0) - (a[1].updatedAt ?? 0))
      .slice(0, MAX_STATION_RELATED);
    const trimmed: StationRelatedCacheMap = {};
    for (const [k, v] of entries) {
      trimmed[k] = v;
    }
    localStorage.setItem(STATION_RELATED_CACHE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

function buildStationRelatedCacheKey(artist: string, trackTitle?: string): string {
  const artistKey = normalizeText(artist);
  if (!artistKey) return '';
  const titleKey = trackTitle ? normalizeText(trackTitle) : '';
  return titleKey ? `${artistKey}::${titleKey}` : artistKey;
}

export function getCachedStationRelated(artist: string, trackTitle?: string): RelatedArtistsPreview | null {
  const key = buildStationRelatedCacheKey(artist, trackTitle);
  if (!key) return null;
  const cache = loadStationRelatedCache();
  const entry = cache[key];
  if (!entry || Date.now() - entry.updatedAt > STATION_RELATED_TTL_MS) return null;
  if (!Array.isArray(entry.relatedArtists) || entry.relatedArtists.length === 0) return null;
  return {
    relatedArtists: entry.relatedArtists,
    portraitUpdates: entry.portraitUpdates ?? {},
    relatedTracks: entry.relatedTracks ?? [],
  };
}

/**
 * Lightweight preview fetcher for Recommended Stations cards so trio circles and
 * "With A, B, C and more" captions show genuine related musical peers before opening.
 */
export async function fetchRelatedArtistsPreview(
  artist: string,
  signal?: AbortSignal,
  options?: { trackTitle?: string }
): Promise<RelatedArtistsPreview> {
  const clean = artist.trim();
  const trackTitle = options?.trackTitle?.trim() || '';
  const artistKey = normalizeText(clean);
  const key = buildStationRelatedCacheKey(clean, trackTitle);
  if (!clean || !artistKey || !key) return { relatedArtists: [], portraitUpdates: {} };

  const cached = getCachedStationRelated(clean, trackTitle);
  if (cached) return cached;

  try {
    const res = await deezerService.fetchRelatedMix(clean, 6, signal, trackTitle || undefined);
    const seen = new Set<string>([artistKey]);
    const relatedArtists: string[] = [];
    const portraitUpdates: Record<string, string> = {};

    for (const item of res.relatedArtists) {
      const name = item.name?.trim();
      if (!name) continue;
      const itemKey = normalizeText(name);
      if (!itemKey || seen.has(itemKey) || matchesArtistName(name, clean)) continue;
      seen.add(itemKey);
      relatedArtists.push(name);
      if (item.pictureUrl) {
        portraitUpdates[name] = item.pictureUrl;
      }
      if (relatedArtists.length >= 6) break;
    }

    const relatedTracks = res.tracks
      .filter(
        (t) =>
          t &&
          !matchesArtistName(t.artist, clean) &&
          isCleanMusicTrack(t, { maxDurationSec: MAX_CURATED_TRACK_SEC, strictSourceTrust: true, minAudiusPlays: 500 })
      )
      .slice(0, 14)
      .map((t) => ({ ...t, blobUrl: undefined }));

    // On Tauri desktop (if Deezer was unavailable or returned no peers), build genuine listener-overlap peers via YouTube Music `RDAMVM`
    let finalRelatedArtists = relatedArtists;
    let finalRelatedTracks = relatedTracks;
    if (finalRelatedArtists.length === 0 && isTauriDesktopRuntime() && !signal?.aborted) {
      try {
        const seedQuery = trackTitle ? `${clean} ${trackTitle}` : `${clean} official audio`;
        const seedSongs = await searchDesktopYouTubeTracks(seedQuery, 2, signal);
        const seedVid = seedSongs.find((t) => t.youtubeVideoId)?.youtubeVideoId;
        if (seedVid && !signal?.aborted) {
          const nextTracks = await fetchDesktopYouTubeSimilarTracks(seedVid, 20, signal);
          const cleanNext = nextTracks.filter(
            (t) =>
              !matchesArtistName(t.artist, clean) &&
              isCleanMusicTrack(t, { maxDurationSec: MAX_CURATED_TRACK_SEC })
          );
          if (cleanNext.length > 0) {
            finalRelatedArtists = extractRelatedArtistNames(clean, cleanNext, 6);
            finalRelatedTracks = cleanNext.slice(0, 12).map((t) => ({ ...t, blobUrl: undefined }));
          }
        }
      } catch {
        // Ignore optional desktop fallback error
      }
    }

    if ((finalRelatedArtists.length > 0 || finalRelatedTracks.length > 0) && !signal?.aborted) {
      const cache = loadStationRelatedCache();
      cache[key] = {
        updatedAt: Date.now(),
        relatedArtists: finalRelatedArtists,
        portraitUpdates,
        relatedTracks: finalRelatedTracks,
      };
      saveStationRelatedCache(cache);
    }

    return { relatedArtists: finalRelatedArtists, portraitUpdates, relatedTracks: finalRelatedTracks };
  } catch {
    return { relatedArtists: [], portraitUpdates: {}, relatedTracks: [] };
  }
}

export function getCachedMixEntry(mixId: string, refreshKey: string): CachedMixEntry | null {
  const cache = loadMixCache();
  const entry = cache[mixId];
  if (!entry || entry.refreshKey !== refreshKey || !Array.isArray(entry.tracks) || entry.tracks.length === 0) {
    return null;
  }
  const cleanTracks = entry.tracks.filter(
    (t) =>
      t &&
      !isOverlongForVibe(t, MAX_CURATED_TRACK_SEC) &&
      !isJunkHomeTrack(t) &&
      isCleanMusicTrack(t, { maxDurationSec: MAX_CURATED_TRACK_SEC, strictSourceTrust: true, minAudiusPlays: 500 })
  );
  if (cleanTracks.length === 0) return null;
  return { ...entry, tracks: cleanTracks };
}

export interface ExpandMixOptions {
  targetCount?: number;
  forceRefresh?: boolean;
  excludeIds?: Set<string>;
  blockedTrackIds?: Set<string>;
  blockedArtistKeys?: Set<string>;
  signal?: AbortSignal;
  onProgress?: (tracks: Track[], relatedArtists: string[]) => void;
}

export interface ExpandMixResult {
  tracks: Track[];
  relatedArtists: string[];
  fromCache: boolean;
}

function sortByNewestRelease(tracks: Track[]): Track[] {
  return [...tracks].sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
}

function matchesArtistSet(track: Track, artistNames: Iterable<string>): boolean {
  for (const name of artistNames) {
    if (name && matchesArtistName(track.artist, name)) return true;
  }
  return false;
}

function filterRelevantCatalogTracks(
  catalogPool: Track[],
  mix: CuratedMixCard,
  relatedSet: Set<string>
): Track[] {
  if (catalogPool.length === 0) return [];
  const targetArtists = new Set<string>([
    ...mix.seedArtists.filter(Boolean),
    ...Array.from(relatedSet).filter(Boolean),
  ]);
  const relevant = catalogPool.filter((t) => {
    if (!isCleanMusicTrack(t, { maxDurationSec: MAX_CURATED_TRACK_SEC, strictSourceTrust: true, minAudiusPlays: 500 })) {
      return false;
    }
    if (targetArtists.size > 0 && matchesArtistSet(t, targetArtists)) return true;
    return false;
  });
  return mix.kind === 'release-radar' ? sortByNewestRelease(relevant) : relevant;
}

export async function expandMixToTarget(
  mix: CuratedMixCard,
  catalogPool: Track[],
  options: ExpandMixOptions = {}
): Promise<ExpandMixResult> {
  const targetCount = options.targetCount ?? mix.targetCount ?? TARGET_MIX_TRACK_COUNT;
  const { signal, onProgress, forceRefresh } = options;

  if (!forceRefresh) {
    const cached = getCachedMixEntry(mix.id, mix.refreshKey);
    if (cached && cached.tracks.length >= Math.min(targetCount, 40)) {
      const sanitized = mergeAndDiversifyMixTracks(cached.tracks, [], {
        targetCount,
        excludeIds: options.excludeIds,
        blockedTrackIds: options.blockedTrackIds,
        blockedArtistKeys: options.blockedArtistKeys,
        seedKey: `${mix.id}-${mix.refreshKey}`,
        maxTotalPerArtist: mix.maxTotalPerArtist,
        preserveOrder: true,
        lockExisting: true,
      });
      onProgress?.(sanitized, cached.relatedArtists);
      return { tracks: sanitized, relatedArtists: cached.relatedArtists, fromCache: true };
    }
  }

  // Start ONLY from the mix's already relevance-filtered seed tracks (never dump raw catalogPool up front),
  // preserving their displayed order so rows 1..K never jump while async batches stream in.
  let collected: Track[] = forceRefresh
    ? []
    : mergeAndDiversifyMixTracks(
        mix.kind === 'release-radar' ? sortByNewestRelease(mix.tracks) : mix.tracks,
        [],
        {
          targetCount,
          excludeIds: options.excludeIds,
          blockedTrackIds: options.blockedTrackIds,
          blockedArtistKeys: options.blockedArtistKeys,
          seedKey: `${mix.id}-${mix.refreshKey}`,
          maxTotalPerArtist: mix.maxTotalPerArtist,
          preserveOrder: true,
          lockExisting: true,
        }
      );

  if (collected.length > 0 && !forceRefresh) {
    onProgress?.(collected, mix.featuredArtists);
  }

  const seedArtistLower = new Set(mix.seedArtists.map((a) => normalizeText(a)));
  const relatedSet = new Set<string>(
    mix.kind === 'radio-station'
      ? mix.featuredArtists.filter((a) => !seedArtistLower.has(normalizeText(a)))
      : mix.featuredArtists
  );
  const discoveredArtists = new Set<string>();
  let batchSeq = 0;

  const pushIncoming = (incoming: Track[], relatedNames: string[] = []) => {
    for (const rawName of relatedNames) {
      const clean = rawName?.trim();
      if (!clean) continue;
      if (mix.kind === 'radio-station' && seedArtistLower.has(normalizeText(clean))) continue;
      relatedSet.add(clean);
      discoveredArtists.add(clean);
    }
    if (incoming.length === 0) return;

    const cleanIncoming = incoming.filter((t) =>
      isCleanMusicTrack(t, { maxDurationSec: MAX_CURATED_TRACK_SEC, strictSourceTrust: true, minAudiusPlays: 500 })
    );
    if (cleanIncoming.length === 0) return;

    // For Radio Stations & Artist Mixes, order relevant seed & discovered peer artists ahead of unrelated filler
    let prepared: Track[];
    if (mix.kind === 'release-radar') {
      prepared = sortByNewestRelease(cleanIncoming);
    } else if (mix.kind === 'radio-station') {
      const seedPeers = new Set<string>([...mix.seedArtists, ...relatedSet].filter(Boolean));
      const directSeed: Track[] = [];
      const peerMatch: Track[] = [];
      const otherClean: Track[] = [];
      for (const t of cleanIncoming) {
        if (matchesArtistSet(t, mix.seedArtists)) directSeed.push(t);
        else if (matchesArtistSet(t, seedPeers)) peerMatch.push(t);
        else otherClean.push(t);
      }
      prepared = [...directSeed, ...peerMatch, ...otherClean];
    } else {
      prepared = cleanIncoming;
    }

    batchSeq += 1;
    const prevCount = collected.length;
    collected = mergeAndDiversifyMixTracks(collected, prepared, {
      targetCount,
      excludeIds: options.excludeIds,
      blockedTrackIds: options.blockedTrackIds,
      blockedArtistKeys: options.blockedArtistKeys,
      seedKey: `${mix.id}-${mix.refreshKey}-b${batchSeq}`,
      maxTotalPerArtist: mix.maxTotalPerArtist,
      preserveOrder: mix.preserveOrder,
      lockExisting: prevCount > 0,
    });
    if (collected.length !== prevCount || relatedNames.length > 0) {
      onProgress?.(collected, Array.from(relatedSet).slice(0, 6));
    }
  };

  // Phase 1: Seed artist expansion via YouTube + Deezer related mix.
  // For radio stations starting empty, resolve the lead seed artist first so track #1 is an authentic
  // flagship seed track instead of whichever secondary peer artist resolved first over the network.
  const artistSeeds = mix.seedArtists.filter(Boolean).slice(0, mix.kind === 'release-radar' ? 4 : 3);
  const expandOneArtistSeed = async (artist: string, includeLeadFlagship: boolean) => {
    if (signal?.aborted || collected.length >= targetCount) return;
    const releaseQuery = `${artist} new song ${new Date().getFullYear()} official audio`;
    const [ytRes, dzRes, flagshipRes] = await Promise.all([
      mix.kind === 'release-radar'
        ? youtubeService.searchTracks(releaseQuery, 18).catch(() => ({ tracks: [] as Track[] }))
        : youtubeService.fetchSimilarTracks({ artist, limit: 22 }).catch(() => ({ tracks: [] as Track[] })),
      deezerService.fetchRelatedMix(artist, 6, signal).catch(() => ({ relatedArtists: [], tracks: [] as Track[] })),
      includeLeadFlagship
        ? youtubeService.searchTracks(`${artist} official audio`, 10).catch(() => ({ tracks: [] as Track[] }))
        : Promise.resolve({ tracks: [] as Track[] }),
    ]);
    if (signal?.aborted) return;
    const relatedNames = dzRes.relatedArtists.map((r) => r.name);
    const dzTracks =
      mix.kind === 'release-radar'
        ? dzRes.tracks.filter(
            (t) => matchesArtistName(t.artist, artist) || relatedNames.some((n) => matchesArtistName(t.artist, n))
          )
        : dzRes.tracks;
    pushIncoming([...flagshipRes.tracks, ...ytRes.tracks, ...dzTracks], relatedNames);
  };

  if (artistSeeds.length > 0 && !signal?.aborted) {
    if (mix.kind === 'radio-station') {
      await expandOneArtistSeed(artistSeeds[0], true);
      if (artistSeeds.length > 1 && !signal?.aborted && collected.length < targetCount) {
        await Promise.allSettled(artistSeeds.slice(1).map((artist) => expandOneArtistSeed(artist, false)));
      }
    } else {
      await Promise.allSettled(artistSeeds.map((artist) => expandOneArtistSeed(artist, false)));
    }
  }

  // Phase 2: Query-based expansion tuned to the mix's genre, mood, or weekly theme
  const queries = mix.seedQueries.filter(Boolean);
  for (const query of queries) {
    if (signal?.aborted || collected.length >= targetCount) break;
    const ytQuery = await youtubeService.searchTracks(query, 24).catch(() => ({ tracks: [] as Track[] }));
    if (signal?.aborted) break;
    pushIncoming(ytQuery.tracks);
    if (collected.length >= targetCount) break;
    if (ytQuery.tracks.length < 6) {
      const fallback = await onlineStreamingService.searchWithFallback(query, 18).catch(() => ({ tracks: [] as Track[] }));
      if (signal?.aborted) break;
      const vettedFallback = fallback.tracks.filter((t) =>
        isCleanMusicTrack(t, { maxDurationSec: MAX_CURATED_TRACK_SEC, strictSourceTrust: true, minAudiusPlays: 500 })
      );
      pushIncoming(vettedFallback);
    }
  }

  // Phase 3: Expand from genuinely discovered related artists to reach 50 relevant songs
  if (collected.length < targetCount && !signal?.aborted) {
    const extraArtists = Array.from(new Set([...discoveredArtists, ...relatedSet]))
      .filter((a) => !seedArtistLower.has(normalizeText(a)))
      .slice(0, 5);
    for (const artist of extraArtists) {
      if (signal?.aborted || collected.length >= targetCount) break;
      const res = await youtubeService.fetchSimilarTracks({ artist, limit: 20 }).catch(() => ({ tracks: [] as Track[] }));
      if (signal?.aborted) break;
      pushIncoming(res.tracks);
    }
  }

  // Phase 4: Backfill from catalogPool ONLY if tracks match this mix's seed or related artists
  if (collected.length < targetCount && catalogPool.length > 0 && !signal?.aborted) {
    const relevantCatalog = filterRelevantCatalogTracks(catalogPool, mix, relatedSet);
    if (relevantCatalog.length > 0) {
      collected = mergeAndDiversifyMixTracks(collected, relevantCatalog, {
        targetCount,
        excludeIds: options.excludeIds,
        blockedTrackIds: options.blockedTrackIds,
        blockedArtistKeys: options.blockedArtistKeys,
        seedKey: `${mix.id}-${mix.refreshKey}-rel`,
        maxTotalPerArtist: mix.maxTotalPerArtist,
        preserveOrder: mix.preserveOrder,
        lockExisting: collected.length > 0,
      });
    }
  }

  // Last-resort offline safety net ONLY when online sources yielded fewer than 12 playable songs
  if (collected.length < 12 && catalogPool.length > 0 && !signal?.aborted) {
    collected = mergeAndDiversifyMixTracks(collected, catalogPool, {
      targetCount: Math.min(targetCount, 24),
      blockedTrackIds: options.blockedTrackIds,
      blockedArtistKeys: options.blockedArtistKeys,
      seedKey: `${mix.id}-${mix.refreshKey}-offline`,
      lockExisting: collected.length > 0,
    });
  }

  const relatedArtists = Array.from(relatedSet).slice(0, 6);
  if (!signal?.aborted && collected.length > 0) {
    const cache = loadMixCache();
    cache[mix.id] = {
      refreshKey: mix.refreshKey,
      updatedAt: Date.now(),
      tracks: collected,
      relatedArtists,
    };
    saveMixCache(cache);
    onProgress?.(collected, relatedArtists);
  }

  return { tracks: collected, relatedArtists, fromCache: false };
}
