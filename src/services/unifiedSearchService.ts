import { isJsonApiResponse, resolveApiUrl } from '../utils/apiBase';
import type {
  AlbumSummary,
  ArtistProfile,
  AudioSourceType,
  Playlist,
  Track,
} from '../types/music';
import { normalizeText } from '../utils/formatters';
import { pickPreferredArtwork } from '../utils/officialArtwork';
import { youtubeService } from './youtubeService';
import { onlineStreamingService } from './onlineStreamingService';
import { openverseService } from './openverseService';
import { ccmixterService } from './ccmixterService';
import { internetArchiveService } from './internetArchiveService';
import { deezerService, isGlobalChartQuery } from './deezerService';
import { catalogSearchService } from './catalogSearchService';
import { musicBrainzService } from './musicBrainzService';
import { theAudioDbService } from './theAudioDbService';

export interface SearchArtistResult {
  name: string;
  imageUrl?: string;
  genre?: string;
  country?: string;
  trackCount: number;
  verified?: boolean;
}

export type TopSearchResult =
  | { kind: 'artist'; artist: SearchArtistResult }
  | { kind: 'track'; track: Track }
  | { kind: 'album'; album: AlbumSummary };

export interface UnifiedSearchSnapshot {
  query: string;
  tracks: Track[];
  albums: AlbumSummary[];
  artists: SearchArtistResult[];
  stations: Track[];
  playlists: Playlist[];
  topResult: TopSearchResult | null;
  fallbackHits?: Track[];
  isChartQuery?: boolean;
  pendingSources: number;
  totalSources: number;
  offline: boolean;
}

const SOURCE_PRIORITY: Record<AudioSourceType, number> = {
  local: 100,
  youtube: 92,
  audius: 84,
  hearthis: 82,
  jamendo: 78,
  fma: 74,
  openverse: 72,
  ccmixter: 70,
  archive: 68,
  deezer: 45,
  preview: 42,
  radio: 35,
  imported: 10,
};

const RECENT_SEARCHES_KEY = 'vesper_recent_searches_v1';
const MAX_RECENT_SEARCHES = 8;

export function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter((s) => s.length >= 2)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

export function saveRecentSearch(query: string): string[] {
  const clean = query.trim();
  if (clean.length < 2) return loadRecentSearches();
  const existing = loadRecentSearches().filter(
    (s) => s.toLowerCase() !== clean.toLowerCase()
  );
  const next = [clean, ...existing].slice(0, MAX_RECENT_SEARCHES);
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function removeRecentSearch(query: string): string[] {
  const next = loadRecentSearches().filter(
    (s) => s.toLowerCase() !== query.trim().toLowerCase()
  );
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function clearRecentSearches(): string[] {
  try {
    localStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    // Ignore storage errors
  }
  return [];
}

function getSourceWeight(track: Track): number {
  if (!track.playable) return 0;
  if (track.isPreview) return Math.min(SOURCE_PRIORITY[track.source] ?? 40, 48);
  return SOURCE_PRIORITY[track.source] ?? 50;
}

function scoreTrackRelevance(track: Track, queryNorm: string, queryTokens: string[]): number {
  const titleNorm = normalizeText(track.title);
  const artistNorm = normalizeText(track.artist);
  const albumNorm = normalizeText(track.album);
  const genreNorm = normalizeText(track.genre || '');

  let score = 0;

  if (!queryNorm) {
    return getSourceWeight(track) + Math.min(10, Math.log10((track.plays || 0) + 1));
  }

  // Exact & prefix matching
  if (titleNorm === queryNorm) score += 160;
  else if (titleNorm.startsWith(queryNorm)) score += 110;
  else if (titleNorm.includes(queryNorm)) score += 75;

  if (artistNorm === queryNorm) score += 145;
  else if (artistNorm.startsWith(queryNorm)) score += 95;
  else if (artistNorm.includes(queryNorm)) score += 65;

  if (albumNorm.includes(queryNorm)) score += 35;
  if (genreNorm.includes(queryNorm)) score += 20;

  // Token coverage bonus for multi-word queries like "stormy moon"
  if (queryTokens.length > 1) {
    const combined = `${titleNorm} ${artistNorm} ${albumNorm}`;
    let matchedTokens = 0;
    for (const tok of queryTokens) {
      if (combined.includes(tok)) matchedTokens += 1;
    }
    score += (matchedTokens / queryTokens.length) * 60;
  }

  // Strongly prefer full playable tracks over 30s previews & unmatched metadata
  const sourceWeight = getSourceWeight(track);
  if (track.playable && !track.isPreview) {
    score += 55 + sourceWeight * 0.25;
  } else if (track.playable && track.isPreview) {
    score += 18 + sourceWeight * 0.15;
  } else {
    score -= 20;
  }

  // Tiny quality bonuses (cover art + plays)
  if (track.artwork?.imageUrl) score += 4;
  if (track.plays > 0) score += Math.min(8, Math.log10(track.plays + 1) * 2);

  return score;
}

/**
 * Deduplicates tracks across overlapping providers by normalized (title, artist),
 * always keeping the highest-priority playable version (Full > Preview > Unmatched),
 * then ranks by query relevance.
 */
export function rankAndDeduplicateTracks(tracks: Track[], query: string): Track[] {
  const queryNorm = normalizeText(query);
  const queryTokens = queryNorm.split(' ').filter(Boolean);
  const bestByKey = new Map<string, Track>();

  for (const track of tracks) {
    if (track.source === 'radio' || track.isLive) continue;
    const tNorm = normalizeText(track.title);
    const aNorm = normalizeText(track.artist);
    if (!tNorm) continue;

    // Require at least some relevance when query is non-empty
    if (queryNorm) {
      const haystack = `${tNorm} ${aNorm} ${normalizeText(track.album)} ${normalizeText(track.genre || '')}`;
      const anyMatch =
        haystack.includes(queryNorm) ||
        queryTokens.some((tok) => tok.length >= 2 && haystack.includes(tok));
      if (!anyMatch) continue;
    }

    const dedupeKey = `${tNorm}::${aNorm}`;
    const existing = bestByKey.get(dedupeKey);
    if (!existing) {
      bestByKey.set(dedupeKey, track);
      continue;
    }

    const existingWeight = getSourceWeight(existing);
    const nextWeight = getSourceWeight(track);

    if (nextWeight > existingWeight) {
      // Preserve official square artwork, ISRC, full duration, and popularity rank
      const mergedArtwork = pickPreferredArtwork(track.artwork, existing.artwork);
      bestByKey.set(dedupeKey, {
        ...track,
        artwork: mergedArtwork,
        isrc: track.isrc || existing.isrc,
        fullDurationSec: track.fullDurationSec || existing.fullDurationSec,
        plays: Math.max(track.plays || 0, existing.plays || 0),
        featuredTag: track.featuredTag ?? existing.featuredTag,
      });
    } else {
      const mergedArtwork = pickPreferredArtwork(existing.artwork, track.artwork);
      const needsMerge =
        mergedArtwork.imageUrl !== existing.artwork?.imageUrl ||
        (!existing.isrc && track.isrc) ||
        (!existing.fullDurationSec && track.fullDurationSec) ||
        ((track.plays || 0) > (existing.plays || 0));
      if (needsMerge) {
        bestByKey.set(dedupeKey, {
          ...existing,
          artwork: mergedArtwork,
          isrc: existing.isrc || track.isrc,
          fullDurationSec: existing.fullDurationSec || track.fullDurationSec,
          plays: Math.max(existing.plays || 0, track.plays || 0),
          featuredTag: existing.featuredTag ?? track.featuredTag,
        });
      }
    }
  }

  return Array.from(
    new Map(
      Array.from(bestByKey.values()).map((t) => [t.id, t] as const)
    ).values()
  ).sort(
    (a, b) =>
      scoreTrackRelevance(b, queryNorm, queryTokens) -
      scoreTrackRelevance(a, queryNorm, queryTokens)
  );
}

/**
 * Deduplicates albums across Deezer, iTunes, MusicBrainz, and local catalog.
 * Prefers albums with high-res artwork and track counts.
 */
export function rankAndDeduplicateAlbums(albums: AlbumSummary[], query: string): AlbumSummary[] {
  const queryNorm = normalizeText(query);
  const byKey = new Map<string, AlbumSummary>();

  for (const album of albums) {
    const key = `${normalizeText(album.title)}::${normalizeText(album.artist)}`;
    if (key === '::') continue;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, album);
      continue;
    }
    const prevScore = (prev.coverUrl ? 10 : 0) + (prev.trackCount ? 4 : 0) + (prev.year ? 2 : 0);
    const nextScore = (album.coverUrl ? 10 : 0) + (album.trackCount ? 4 : 0) + (album.year ? 2 : 0);
    if (nextScore > prevScore) {
      byKey.set(key, {
        ...album,
        coverUrl: album.coverUrl || prev.coverUrl,
        releaseGroupId: album.releaseGroupId || prev.releaseGroupId,
        releaseId: album.releaseId || prev.releaseId,
      });
    } else if (!prev.coverUrl && album.coverUrl) {
      byKey.set(key, { ...prev, coverUrl: album.coverUrl });
    }
  }

  return Array.from(
    new Map(
      Array.from(byKey.values()).map((a) => [a.id, a] as const)
    ).values()
  ).sort((a, b) => {
    const score = (alb: AlbumSummary) => {
      const t = normalizeText(alb.title);
      const ar = normalizeText(alb.artist);
      let s = 0;
      if (queryNorm && t === queryNorm) s += 80;
      else if (queryNorm && t.startsWith(queryNorm)) s += 50;
      else if (queryNorm && t.includes(queryNorm)) s += 30;
      if (queryNorm && ar === queryNorm) s += 45;
      else if (queryNorm && ar.includes(queryNorm)) s += 25;
      if (alb.coverUrl) s += 10;
      if (alb.year) s += Math.min(8, Math.max(0, (alb.year - 2000) / 4));
      return s;
    };
    return score(b) - score(a);
  });
}

export function isValidSearchArtistName(rawName: string): boolean {
  const name = rawName.trim();
  if (!name || name.length < 2 || name.length > 48) return false;
  if (/^[$@#]/.test(name)) return false;
  if (/\b(fantoken|fan\s*token|airdrop|crypto|giveaway|youtube\s*music)\b/i.test(name)) return false;
  const norm = normalizeText(name);
  if (!norm || norm === 'unknown artist' || norm === 'independent artist' || norm === 'youtube music') {
    return false;
  }
  return true;
}

export function deriveArtists(
  tracks: Track[],
  albums: AlbumSummary[],
  query: string,
  audioDbProfile: ArtistProfile | null
): SearchArtistResult[] {
  const queryNorm = normalizeText(query);
  const map = new Map<string, SearchArtistResult>();

  const touch = (rawName: string, imageUrl?: string, genre?: string) => {
    const name = rawName.split(',')[0].split('&')[0].trim();
    if (!isValidSearchArtistName(name)) return;
    const norm = normalizeText(name);
    const prev = map.get(norm);
    if (!prev) {
      map.set(norm, {
        name,
        imageUrl,
        genre,
        trackCount: 1,
      });
    } else {
      prev.trackCount += 1;
      if (!prev.imageUrl && imageUrl) prev.imageUrl = imageUrl;
      if (!prev.genre && genre) prev.genre = genre;
    }
  };

  for (const track of tracks) {
    touch(track.artist, track.artwork?.imageUrl, track.genre);
  }
  for (const alb of albums) {
    touch(alb.artist, alb.coverUrl, alb.genre);
  }

  if (audioDbProfile?.name) {
    const norm = normalizeText(audioDbProfile.name);
    const existing = map.get(norm);
    const merged: SearchArtistResult = {
      name: audioDbProfile.name,
      imageUrl: audioDbProfile.thumbUrl || existing?.imageUrl,
      genre: audioDbProfile.genre || existing?.genre,
      country: audioDbProfile.country,
      trackCount: existing?.trackCount ?? 0,
      verified: true,
    };
    map.set(norm, merged);
  }

  return Array.from(map.values())
    .sort((a, b) => {
      const score = (ar: SearchArtistResult) => {
        const n = normalizeText(ar.name);
        let s = ar.trackCount * 3;
        if (queryNorm && n === queryNorm) s += 120;
        else if (queryNorm && n.startsWith(queryNorm)) s += 65;
        else if (queryNorm && n.includes(queryNorm)) s += 35;
        if (ar.verified) s += 40;
        if (ar.imageUrl) s += 8;
        return s;
      };
      return score(b) - score(a);
    })
    .slice(0, 8);
}

/**
 * Picks the single best spotlight Top Result matching Spotify's search hero.
 */
export function pickTopResult(
  query: string,
  tracks: Track[],
  artists: SearchArtistResult[],
  albums: AlbumSummary[]
): TopSearchResult | null {
  const queryNorm = normalizeText(query);
  const topArtist = artists[0];
  const topTrack = tracks.find((t) => t.playable) ?? tracks[0];
  const topAlbum = albums[0];

  if (!topArtist && !topTrack && !topAlbum) return null;

  if (queryNorm && topArtist) {
    const artistNorm = normalizeText(topArtist.name);
    if (
      artistNorm === queryNorm ||
      (topArtist.verified && artistNorm.includes(queryNorm) && (!topTrack || normalizeText(topTrack.title) !== queryNorm))
    ) {
      return { kind: 'artist', artist: topArtist };
    }
  }

  if (queryNorm && topTrack && normalizeText(topTrack.title) === queryNorm && topTrack.playable) {
    return { kind: 'track', track: topTrack };
  }

  if (queryNorm && topAlbum && normalizeText(topAlbum.title) === queryNorm) {
    return { kind: 'album', album: topAlbum };
  }

  if (topTrack) {
    return { kind: 'track', track: topTrack };
  }
  if (topArtist) {
    return { kind: 'artist', artist: topArtist };
  }
  if (topAlbum) {
    return { kind: 'album', album: topAlbum };
  }
  return null;
}

export interface UnifiedSearchParams {
  query: string;
  localTracks: Track[];
  playlists: Playlist[];
  signal: AbortSignal;
  onUpdate: (snapshot: UnifiedSearchSnapshot) => void;
  onDiscoveredTracks?: (tracks: Track[]) => void;
}

/**
 * Fires ALL legal music sources in parallel (local library, YouTube Music, Audius, Jamendo,
 * Openverse CC Music, Internet Archive, Deezer tracks/albums, iTunes tracks/albums,
 * MusicBrainz albums, Radio Browser, and TheAudioDB artist metadata) and streams partial
 * results progressively as each provider finishes — fast hits show immediately!
 */
export function runUnifiedSearch({
  query,
  localTracks,
  playlists,
  signal,
  onUpdate,
  onDiscoveredTracks,
}: UnifiedSearchParams): void {
  const clean = query.trim();
  if (!clean) return;
  const qNorm = normalizeText(clean);

  // Instant local match emission (0ms)
  const localMatchedTracks = localTracks.filter((t) => {
    if (t.source === 'radio' || t.isLive) return false;
    const hay = `${normalizeText(t.title)} ${normalizeText(t.artist)} ${normalizeText(t.album)} ${normalizeText(t.genre || '')}`;
    return hay.includes(qNorm);
  });
  const localStations = localTracks.filter((t) => {
    if (t.source !== 'radio' && !t.isLive) return false;
    const hay = `${normalizeText(t.title)} ${normalizeText(t.artist)} ${normalizeText(t.genre || '')} ${normalizeText(t.country || '')}`;
    return hay.includes(qNorm);
  });
  const matchedPlaylists = playlists.filter((pl) => {
    const hay = `${normalizeText(pl.name)} ${normalizeText(pl.description || '')}`;
    return hay.includes(qNorm);
  });

  const isChartQuery = isGlobalChartQuery(clean);
  const collectedTracks: Track[] = [...localMatchedTracks];
  const collectedChartTracks: Track[] = [];
  const collectedAlbums: AlbumSummary[] = [];
  const collectedStations: Track[] = [...localStations];
  let fallbackHits: Track[] = [];
  let fallbackRequested = false;
  let artistProfile: ArtistProfile | null = null;
  let anyOnline = false;

  const tasks: Array<() => Promise<void>> = [];
  let pendingSources = 0;

  const emit = () => {
    if (signal.aborted) return;
    const rankedTracks = isChartQuery
      ? rankAndDeduplicateTracks(
          [...collectedChartTracks, ...collectedTracks],
          ''
        ).sort((a, b) => {
          const aChart = a.featuredTag === 'Trending' ? 1 : 0;
          const bChart = b.featuredTag === 'Trending' ? 1 : 0;
          if (aChart !== bChart) return bChart - aChart;
          return (b.plays || 0) - (a.plays || 0);
        })
      : rankAndDeduplicateTracks(collectedTracks, clean);
    const rankedAlbums = rankAndDeduplicateAlbums(
      collectedAlbums,
      isChartQuery ? '' : clean
    );
    const artists = deriveArtists(rankedTracks, rankedAlbums, clean, artistProfile);
    const topResult = pickTopResult(clean, rankedTracks, artists, rankedAlbums);

    // Deduplicate stations by normalized name
    const stationSeen = new Set<string>();
    const uniqueStations: Track[] = [];
    for (const s of collectedStations) {
      const k = normalizeText(s.title);
      if (!k || stationSeen.has(k)) continue;
      stationSeen.add(k);
      uniqueStations.push(s);
    }

    onUpdate({
      query: clean,
      tracks: rankedTracks,
      albums: rankedAlbums,
      artists,
      stations: uniqueStations.slice(0, 12),
      playlists: matchedPlaylists,
      topResult,
      fallbackHits: fallbackHits.length > 0 ? fallbackHits : undefined,
      isChartQuery,
      pendingSources,
      totalSources: tasks.length,
      offline: pendingSources === 0 && !anyOnline,
    });
  };

  const addDiscovered = (items: Track[]) => {
    if (items.length === 0 || signal.aborted) return;
    collectedTracks.push(...items);
    onDiscoveredTracks?.(items);
  };

  const maybeLoadFallbackGlobalHits = () => {
    if (
      signal.aborted ||
      isChartQuery ||
      fallbackRequested ||
      pendingSources > 0
    ) {
      return;
    }
    const rankedCount = rankAndDeduplicateTracks(collectedTracks, clean).length;
    if (rankedCount > 0) return;
    fallbackRequested = true;
    deezerService
      .fetchCharts(12, signal)
      .then((res) => {
        if (signal.aborted || !res.online || res.tracks.length === 0) return;
        anyOnline = true;
        fallbackHits = res.tracks;
        onDiscoveredTracks?.(res.tracks);
        emit();
      })
      .catch(() => {
        // Ignore fallback error cleanly
      });
  };

  // Build parallel fan-out list
  tasks.push(
    async () => {
      const res = await youtubeService.searchTracks(clean, 10, signal);
      if (res.online) anyOnline = true;
      addDiscovered(res.tracks);
    },
    async () => {
      const res = await onlineStreamingService.searchAudiusTracks(clean, 10, signal);
      if (res.online) anyOnline = true;
      addDiscovered(res.tracks);
    },
    async () => {
      const res = await onlineStreamingService.searchJamendoTracks(clean, 8, signal);
      if (res.online) anyOnline = true;
      addDiscovered(res.tracks);
    },
    async () => {
      const res = await openverseService.searchTracks(clean, 10, signal);
      if (res.online) anyOnline = true;
      addDiscovered(res.tracks);
    },
    async () => {
      const res = await ccmixterService.searchTracks(clean, 8, signal);
      if (res.online) anyOnline = true;
      addDiscovered(res.tracks);
    },
    async () => {
      const res = await internetArchiveService.searchTracks(clean, 6, signal);
      if (res.online) anyOnline = true;
      addDiscovered(res.tracks);
    },
    async () => {
      const res = await deezerService.searchTracks(clean, 10, signal);
      if (res.online) anyOnline = true;
      addDiscovered(res.tracks);
    },
    async () => {
      const res = await deezerService.searchAlbums(clean, 8, signal);
      if (res.online) anyOnline = true;
      collectedAlbums.push(...res.albums);
    },
    async () => {
      const res = await catalogSearchService.searchTracks(clean, 8, signal);
      if (res.online) anyOnline = true;
      addDiscovered(res.tracks);
    },
    async () => {
      const res = await catalogSearchService.searchAlbums(clean, 8, signal);
      if (res.online) anyOnline = true;
      collectedAlbums.push(...res.albums);
    },
    async () => {
      const res = await theAudioDbService.fetchArtistProfile(clean, signal);
      if (res.online) anyOnline = true;
      if (res.artist) artistProfile = res.artist;
    }
  );

  if (isChartQuery) {
    tasks.push(
      async () => {
        const res = await deezerService.fetchCharts(20, signal);
        if (res.online) anyOnline = true;
        if (res.tracks.length > 0 && !signal.aborted) {
          collectedChartTracks.push(...res.tracks);
          onDiscoveredTracks?.(res.tracks);
        }
      },
      async () => {
        const res = await deezerService.fetchChartAlbums(10, signal);
        if (res.online) anyOnline = true;
        collectedAlbums.push(...res.albums);
      }
    );
  }

  if (/\bphish\b/i.test(clean)) {
    tasks.push(async () => {
      try {
        const resp = await fetch(
          resolveApiUrl(`/api/phishin/search?q=${encodeURIComponent(clean)}&limit=6`),
          {
            signal,
            headers: { Accept: 'application/json' },
          }
        );
        if (!isJsonApiResponse(resp)) return;
        const data = (await resp.json()) as { tracks?: Track[]; online?: boolean };
        if (data.online) anyOnline = true;
        if (Array.isArray(data.tracks) && data.tracks.length > 0) {
          addDiscovered(data.tracks);
        }
      } catch {
        // Ignore optional live concert search failure
      }
    });
  }

  if (clean.length >= 3 && !isChartQuery) {
    tasks.push(async () => {
      const albums = await musicBrainzService.searchAlbums(clean, 6, signal);
      if (albums.length > 0) anyOnline = true;
      collectedAlbums.push(...albums);
    });
  }

  pendingSources = tasks.length;
  emit();

  for (const runTask of tasks) {
    runTask()
      .catch(() => {
        // Ignore individual provider failures; other catalogs keep streaming in
      })
      .finally(() => {
        pendingSources = Math.max(0, pendingSources - 1);
        emit();
        if (pendingSources === 0) {
          maybeLoadFallbackGlobalHits();
        }
      });
  }
}
