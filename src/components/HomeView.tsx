import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Shuffle,
  Sparkles,
} from 'lucide-react';
import { HERO_BANNER_IMAGE } from '../data/mockCatalog';
import type { NavRoute, Playlist, Track } from '../types/music';
import { deezerService } from '../services/deezerService';
import { theAudioDbService } from '../services/theAudioDbService';
import { onlineStreamingService } from '../services/onlineStreamingService';
import { youtubeService } from '../services/youtubeService';
import { buildDailyMixes, filterTracksByMood, MOOD_TABS, type MoodId } from '../utils/mixGenerator';
import { formatDisplayArtist, formatDisplayTitle, formatTime, normalizeText } from '../utils/formatters';
import { matchesArtistName, splitArtistCredits } from '../utils/artistMatch';
import {
  fetchArtistPortrait,
  getCoreTrackKey,
  getUserShowcasePlaylists,
  hasRealUserMusic,
  isDemoSeedTrack,
  isJunkHomeTrack,
  isVideoThumbnailUrl,
} from '../utils/officialArtwork';
import {
  buildArtistMixSubtitle,
  buildLocalArtistMixSeed,
  buildTasteDiscoveryQueries,
  buildTasteProfile,
  extractRelatedArtistNames,
  formatPlaylistSpotlightSubtitle,
  getPersonalizedArtists,
  getTasteRecommendations,
  scoreTrackForTaste,
} from '../utils/taste';
import { Artwork } from './Artwork';
import { ArtistLinks } from './ArtistLinks';
import { isArtistBlocked, type VibeBoostEntry } from '../utils/playbackTools';
import { getPlaylistOfflineSummary } from '../utils/offline';

const POPULAR_ARTISTS = [
  'The Weeknd',
  'Daft Punk',
  'Tame Impala',
  'SZA',
  'Billie Eilish',
  'Frank Ocean',
  'Fred again..',
  'Drake',
];

export interface AutoMatchProgress {
  running: boolean;
  done: number;
  total: number;
}

interface HomeViewProps {
  tracks: Track[];
  playlists: Playlist[];
  recentIds: string[];
  likedTrackIds?: Set<string>;
  followedArtists?: string[];
  playCounts?: Record<string, number>;
  blockedTrackIds?: Set<string>;
  blockedArtistKeys?: Set<string>;
  vibeBoosts?: VibeBoostEntry[];
  onMoreLikeThis?: (track: Track) => void;
  currentTrackId: string | null;
  isPlaying: boolean;
  liveStatus?: 'loading' | 'online' | 'offline';
  autoMatchProgress?: AutoMatchProgress;
  onAutoMatchAll?: () => void;
  onAddOnlineTracks?: (newTracks: Track[]) => void;
  onPlayTrack: (track: Track, contextTracks: Track[], contextLabel?: string) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[]) => void;
  onNavigate: (route: NavRoute) => void;
  onOpenSpotify: (track: Track) => void;
  onOpenAlbumForTrack?: (track: Track) => void;
}

const MIX_CARD_PALETTES = [
  {
    gradient: 'linear-gradient(155deg, #741129 0%, #340814 60%, #16060c 100%)',
    ring: '#2c0913',
    mark: '#F06078',
  }, // Crimson velvet
  {
    gradient: 'linear-gradient(155deg, #5c1e34 0%, #270d19 60%, #12080e 100%)',
    ring: '#220c16',
    mark: '#F48CA1',
  }, // Obsidian rose
  {
    gradient: 'linear-gradient(155deg, #6e2318 0%, #2d0f0b 60%, #140708 100%)',
    ring: '#270d0a',
    mark: '#F87D66',
  }, // Ember coral
  {
    gradient: 'linear-gradient(155deg, #421839 0%, #1e0c1f 60%, #100812 100%)',
    ring: '#1b0c1c',
    mark: '#E58BB9',
  }, // Deep plum
  {
    gradient: 'linear-gradient(155deg, #4e1523 0%, #220b14 60%, #11080c 100%)',
    ring: '#1d0a11',
    mark: '#F06078',
  }, // Wine slate
  {
    gradient: 'linear-gradient(155deg, #561a20 0%, #260d12 60%, #12080c 100%)',
    ring: '#210c10',
    mark: '#F47C86',
  }, // Burgundy dusk
] as const;

function VesperMixMark({ color }: { color: string }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M3.5 5.5L10.3 19H13.7L20.5 5.5H17.4L12 16.2L6.6 5.5H3.5Z"
        fill={color}
      />
      <path
        d="M8.6 5.5L12 12.2L15.4 5.5H13.1L12 7.8L10.9 5.5H8.6Z"
        fill={color}
        fillOpacity="0.6"
      />
    </svg>
  );
}

interface MixCardData {
  relatedArtists: string[];
  tracks: Track[];
}

function getArtistInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => /[a-z0-9]/i.test(part));
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export function HomeView({
  tracks,
  playlists,
  recentIds,
  likedTrackIds = new Set(),
  followedArtists = [],
  playCounts = {},
  blockedTrackIds,
  blockedArtistKeys,
  vibeBoosts = [],
  onMoreLikeThis,
  currentTrackId,
  isPlaying,
  liveStatus = 'loading',
  autoMatchProgress,
  onAutoMatchAll,
  onAddOnlineTracks,
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onNavigate,
  onOpenAlbumForTrack,
}: HomeViewProps) {
  const openArtist = useCallback(
    (artistName: string) => onNavigate({ view: 'artist', artistName }),
    [onNavigate]
  );
  const [selectedMood, setSelectedMood] = useState<MoodId>('all');
  const [artistImages, setArtistImages] = useState<Record<string, string>>({});
  const [failedArtistImages, setFailedArtistImages] = useState<Record<string, boolean>>({});
  const [tasteOnlineTracks, setTasteOnlineTracks] = useState<Track[]>([]);
  const [tasteLoading, setTasteLoading] = useState(false);
  const [heroPlaylistIdx, setHeroPlaylistIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [mixData, setMixData] = useState<Record<string, MixCardData>>({});
  const [loadingMixArtist, setLoadingMixArtist] = useState<string | null>(null);
  const mixDataRef = useRef<Record<string, MixCardData>>(mixData);
  mixDataRef.current = mixData;
  const artistImagesRef = useRef<Record<string, string>>(artistImages);
  artistImagesRef.current = artistImages;
  const failedArtistImagesRef = useRef<Record<string, boolean>>(failedArtistImages);
  failedArtistImagesRef.current = failedArtistImages;
  const fetchedSignatureRef = useRef<string>('');
  const mixFetchedRef = useRef<Set<string>>(new Set());
  const portraitAttemptedRef = useRef<Set<string>>(new Set());
  const mixRailRef = useRef<HTMLDivElement>(null);

  const scrollMixRail = (direction: -1 | 1) => {
    const el = mixRailRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * 392, behavior: 'smooth' });
  };

  const showcasePlaylists = useMemo(
    () => getUserShowcasePlaylists(playlists),
    [playlists]
  );

  useEffect(() => {
    if (showcasePlaylists.length === 0) {
      setHeroPlaylistIdx(0);
      return;
    }
    setHeroPlaylistIdx((prev) => (prev >= showcasePlaylists.length ? 0 : prev));
  }, [showcasePlaylists.length]);

  useEffect(() => {
    // Only auto-cycle when the user has MORE than one playlist
    if (showcasePlaylists.length <= 1 || heroPaused) return;
    const id = window.setInterval(() => {
      setHeroPlaylistIdx((prev) => (prev + 1) % showcasePlaylists.length);
    }, 6000);
    return () => window.clearInterval(id);
  }, [showcasePlaylists.length, heroPaused]);

  const tasteProfile = useMemo(
    () =>
      buildTasteProfile(
        tracks,
        likedTrackIds,
        recentIds,
        followedArtists,
        playlists,
        playCounts,
        vibeBoosts,
        blockedArtistKeys ?? new Set()
      ),
    [tracks, likedTrackIds, recentIds, followedArtists, playlists, playCounts, vibeBoosts, blockedArtistKeys]
  );

  const personalizedArtists = useMemo(() => {
    const allowedFallbacks = blockedArtistKeys
      ? POPULAR_ARTISTS.filter((a) => !isArtistBlocked(a, blockedArtistKeys))
      : POPULAR_ARTISTS;
    return getPersonalizedArtists(tasteProfile, allowedFallbacks, 6).filter(
      (a) => !(blockedArtistKeys && isArtistBlocked(a, blockedArtistKeys))
    );
  }, [tasteProfile, blockedArtistKeys]);

  useEffect(() => {
    const controller = new AbortController();
    const activePortraits = new Set<string>();
    personalizedArtists.forEach((name) => {
      if (
        artistImagesRef.current[name] ||
        failedArtistImagesRef.current[name] ||
        portraitAttemptedRef.current.has(name)
      ) {
        return;
      }
      portraitAttemptedRef.current.add(name);
      activePortraits.add(name);
      const norm = normalizeText(name);
      // 1. Official Deezer artist portrait (highest hit rate for real global artists)
      fetchArtistPortrait(name)
        .then((deezerUrl) => {
          if (controller.signal.aborted) {
            portraitAttemptedRef.current.delete(name);
            return;
          }
          if (deezerUrl) {
            activePortraits.delete(name);
            setArtistImages((prev) => (prev[name] === deezerUrl ? prev : { ...prev, [name]: deezerUrl }));
            return;
          }
          // 2. Fallback to TheAudioDB
          return theAudioDbService.fetchArtistProfile(name, controller.signal).then(({ artist }) => {
            if (controller.signal.aborted) {
              portraitAttemptedRef.current.delete(name);
              return;
            }
            activePortraits.delete(name);
            const url = artist?.thumbUrl || artist?.fanartUrl;
            if (url) {
              setArtistImages((prev) => (prev[name] === url ? prev : { ...prev, [name]: url }));
              return;
            }
            // 3. Fallback to official square cover from one of the artist's own tracks
            const trackMatch = tracks.find(
              (t) =>
                t.artwork?.imageUrl &&
                !isVideoThumbnailUrl(t.artwork.imageUrl) &&
                !isDemoSeedTrack(t) &&
                normalizeText(formatDisplayArtist(t.artist)).includes(norm)
            );
            if (trackMatch?.artwork?.imageUrl) {
              setArtistImages((prev) =>
                prev[name] === trackMatch.artwork.imageUrl
                  ? prev
                  : { ...prev, [name]: trackMatch.artwork.imageUrl! }
              );
            }
          });
        })
        .catch(() => {
          activePortraits.delete(name);
          portraitAttemptedRef.current.delete(name);
        });
    });
    return () => {
      controller.abort();
      activePortraits.forEach((n) => portraitAttemptedRef.current.delete(n));
    };
  }, [personalizedArtists, tracks]);

  const trackFallbackArtMap = useMemo(() => {
    const map = new Map<string, string>();
    const addFromList = (list: Track[]) => {
      for (const t of list) {
        if (!t.artwork?.imageUrl || isDemoSeedTrack(t)) continue;
        const primaryArtist = normalizeText(
          splitArtistCredits(formatDisplayArtist(t.artist))[0] || t.artist
        );
        if (!primaryArtist) continue;
        const existing = map.get(primaryArtist);
        // Prefer official square cover over video thumbnail
        if (!existing || (isVideoThumbnailUrl(existing) && !isVideoThumbnailUrl(t.artwork.imageUrl))) {
          map.set(primaryArtist, t.artwork.imageUrl);
        }
      }
    };
    addFromList(tracks);
    Object.values(mixData).forEach((entry) => addFromList(entry.tracks));
    return map;
  }, [tracks, mixData]);

  const getResolvedArtistImage = useCallback(
    (name?: string): string | undefined => {
      if (!name) return undefined;
      if (!failedArtistImages[name] && artistImages[name]) return artistImages[name];
      const norm = normalizeText(formatDisplayArtist(name));
      return trackFallbackArtMap.get(norm);
    },
    [artistImages, failedArtistImages, trackFallbackArtMap]
  );

  const filterMixPool = useCallback(
    (list: Track[]) =>
      list.filter(
        (t) =>
          !blockedTrackIds?.has(t.id) &&
          !(blockedArtistKeys && isArtistBlocked(t.artist, blockedArtistKeys))
      ),
    [blockedTrackIds, blockedArtistKeys]
  );

  // Fetch real related artists & playable mixes for the personalized "Mixes For You" cards
  useEffect(() => {
    const controller = new AbortController();
    const activeMixFetches = new Set<string>();
    const activeEnsurePortraits = new Set<string>();

    const ensurePortrait = (artistName: string) => {
      if (!artistName || artistImagesRef.current[artistName] || portraitAttemptedRef.current.has(artistName)) return;
      portraitAttemptedRef.current.add(artistName);
      activeEnsurePortraits.add(artistName);
      fetchArtistPortrait(artistName)
        .then((url) => {
          if (controller.signal.aborted) {
            portraitAttemptedRef.current.delete(artistName);
            return;
          }
          if (url) {
            activeEnsurePortraits.delete(artistName);
            setArtistImages((prev) => (prev[artistName] ? prev : { ...prev, [artistName]: url }));
            return;
          }
          return theAudioDbService.fetchArtistProfile(artistName, controller.signal).then(({ artist }) => {
            if (controller.signal.aborted) {
              portraitAttemptedRef.current.delete(artistName);
              return;
            }
            activeEnsurePortraits.delete(artistName);
            const adbUrl = artist?.thumbUrl || artist?.fanartUrl;
            if (adbUrl) {
              setArtistImages((prev) => (prev[artistName] ? prev : { ...prev, [artistName]: adbUrl }));
            }
          });
        })
        .catch(() => {
          activeEnsurePortraits.delete(artistName);
          portraitAttemptedRef.current.delete(artistName);
        });
    };

    const mergeRelatedNames = (seedArtist: string, fromTracks: string[], fromRelated: string[]): string[] => {
      const seen = new Set<string>([normalizeText(seedArtist)]);
      const out: string[] = [];
      for (const rawName of [...fromTracks, ...fromRelated]) {
        const clean = rawName.trim();
        const key = normalizeText(clean);
        if (!clean || !key || seen.has(key) || matchesArtistName(clean, seedArtist)) continue;
        seen.add(key);
        out.push(clean);
        if (out.length >= 3) break;
      }
      return out;
    };

    // Seed immediately from playlists & catalog co-occurrence so subtitles start populated where local matches exist
    const immediateSeeds: Record<string, MixCardData> = {};
    personalizedArtists.forEach((artist) => {
      if (mixDataRef.current[artist]?.relatedArtists?.length) return;
      const localSeed = buildLocalArtistMixSeed(
        artist,
        tracks,
        playlists,
        blockedTrackIds,
        blockedArtistKeys,
        12
      );
      if (localSeed.tracks.length > 0 || localSeed.relatedArtists.length > 0) {
        immediateSeeds[artist] = {
          relatedArtists: localSeed.relatedArtists,
          tracks: localSeed.tracks,
        };
        localSeed.relatedArtists.slice(0, 2).forEach(ensurePortrait);
      }
    });
    if (Object.keys(immediateSeeds).length > 0) {
      setMixData((prev) => ({ ...immediateSeeds, ...prev }));
    }

    const toFetch = personalizedArtists.filter((name) => !mixFetchedRef.current.has(name));
    if (toFetch.length === 0) {
      return () => {
        controller.abort();
        activeEnsurePortraits.forEach((n) => portraitAttemptedRef.current.delete(n));
      };
    }

    const run = async () => {
      // Process 3 artists at a time so Mixes For You populates quickly without flooding the proxy
      for (let i = 0; i < toFetch.length; i += 3) {
        if (controller.signal.aborted) return;
        const batch = toFetch.slice(i, i + 3);
        batch.forEach((name) => {
          mixFetchedRef.current.add(name);
          activeMixFetches.add(name);
        });
        await Promise.all(
          batch.map(async (artist) => {
            try {
              const [res, dzRel] = await Promise.all([
                youtubeService
                  .fetchSimilarTracks({ artist, limit: 12 }, controller.signal)
                  .catch(() => ({ tracks: [] as Track[] })),
                deezerService
                  .fetchRelatedMix(artist, 5, controller.signal)
                  .catch(() => ({ relatedArtists: [], tracks: [] as Track[], online: false })),
              ]);
              if (controller.signal.aborted) {
                mixFetchedRef.current.delete(artist);
                return;
              }
              activeMixFetches.delete(artist);

              let merged = filterMixPool(
                res.tracks.filter((t) => t.playable && t.source !== 'radio' && !t.isLive)
              );

              let relatedFromTracks = extractRelatedArtistNames(artist, merged, 3);
              const relatedFromDeezer = dzRel.relatedArtists.map((r) => r.name);

              if (dzRel.relatedArtists.length > 0) {
                const portraitUpdates: Record<string, string> = {};
                dzRel.relatedArtists.forEach((rel) => {
                  if (rel.name && rel.pictureUrl && !artistImagesRef.current[rel.name]) {
                    portraitUpdates[rel.name] = rel.pictureUrl;
                  }
                });
                if (Object.keys(portraitUpdates).length > 0) {
                  setArtistImages((prev) => ({ ...portraitUpdates, ...prev }));
                }
              }

              if (dzRel.tracks.length > 0 && (relatedFromTracks.length < 3 || merged.length < 6)) {
                const seenIds = new Set(merged.map((t) => t.id));
                const extra = filterMixPool(dzRel.tracks).filter((t) => !seenIds.has(t.id));
                merged = [...merged, ...extra].slice(0, 14);
                relatedFromTracks = extractRelatedArtistNames(artist, merged, 3);
              }

              if (relatedFromTracks.length < 2) {
                const localSeed = buildLocalArtistMixSeed(
                  artist,
                  tracks,
                  playlists,
                  blockedTrackIds,
                  blockedArtistKeys,
                  12
                );
                const seenIds = new Set(merged.map((t) => t.id));
                merged = [...merged, ...localSeed.tracks.filter((t) => !seenIds.has(t.id))].slice(0, 14);
                relatedFromTracks = extractRelatedArtistNames(artist, merged, 3);
              }

              const relatedArtists = mergeRelatedNames(artist, relatedFromTracks, relatedFromDeezer);

              if (merged.length > 0 || relatedArtists.length > 0) {
                setMixData((prev) => ({
                  ...prev,
                  [artist]: { relatedArtists, tracks: merged },
                }));
                relatedArtists.slice(0, 2).forEach(ensurePortrait);
              }
            } catch {
              activeMixFetches.delete(artist);
              mixFetchedRef.current.delete(artist);
            }
          })
        );
      }
    };

    void run();
    return () => {
      controller.abort();
      activeMixFetches.forEach((n) => mixFetchedRef.current.delete(n));
      activeEnsurePortraits.forEach((n) => portraitAttemptedRef.current.delete(n));
    };
  }, [personalizedArtists, tracks, playlists, blockedTrackIds, blockedArtistKeys, filterMixPool]);

  const loadArtistMixTracks = useCallback(
    async (artist: string): Promise<{ relatedArtists: string[]; mixTracks: Track[] }> => {
      const existing = filterMixPool(mixData[artist]?.tracks ?? []);
      if (existing.length >= 4 && (mixData[artist]?.relatedArtists.length ?? 0) > 0) {
        return {
          relatedArtists: mixData[artist]?.relatedArtists ?? extractRelatedArtistNames(artist, existing, 3),
          mixTracks: existing,
        };
      }

      const [res, dzRel] = await Promise.all([
        youtubeService.fetchSimilarTracks({ artist, limit: 16 }).catch(() => ({ tracks: [] as Track[] })),
        deezerService.fetchRelatedMix(artist, 5).catch(() => ({ relatedArtists: [], tracks: [] as Track[], online: false })),
      ]);
      let mixTracks = filterMixPool(
        res.tracks.filter((t) => t.playable && t.source !== 'radio' && !t.isLive)
      );
      if (dzRel.tracks.length > 0) {
        const seen = new Set(mixTracks.map((t) => t.id));
        mixTracks = [...mixTracks, ...filterMixPool(dzRel.tracks).filter((t) => !seen.has(t.id))].slice(0, 16);
      }
      if (mixTracks.length === 0) {
        const fallback = await onlineStreamingService.searchWithFallback(artist, 12).catch(() => ({ tracks: [] as Track[] }));
        mixTracks = filterMixPool(
          fallback.tracks.filter((t) => t.playable && t.source !== 'radio' && !t.isLive)
        );
      }
      const localSeed = buildLocalArtistMixSeed(
        artist,
        tracks,
        playlists,
        blockedTrackIds,
        blockedArtistKeys,
        14
      );
      if (mixTracks.length < 4 || extractRelatedArtistNames(artist, mixTracks, 3).length < 2) {
        const seenIds = new Set(mixTracks.map((t) => t.id));
        mixTracks = [...mixTracks, ...localSeed.tracks.filter((t) => !seenIds.has(t.id))].slice(0, 16);
      }
      const fromTracks = extractRelatedArtistNames(artist, mixTracks, 3);
      const seenRel = new Set<string>([normalizeText(artist)]);
      const relatedArtists: string[] = [];
      for (const candidate of [...fromTracks, ...dzRel.relatedArtists.map((r) => r.name)]) {
        const key = normalizeText(candidate);
        if (!key || seenRel.has(key) || matchesArtistName(candidate, artist)) continue;
        seenRel.add(key);
        relatedArtists.push(candidate);
        if (relatedArtists.length >= 3) break;
      }
      if (mixTracks.length > 0 || relatedArtists.length > 0) {
        setMixData((prev) => ({
          ...prev,
          [artist]: { relatedArtists, tracks: mixTracks },
        }));
      }
      return { relatedArtists, mixTracks };
    },
    [mixData, filterMixPool, tracks, playlists, blockedTrackIds, blockedArtistKeys]
  );

  const handlePlayArtistMix = useCallback(
    async (artist: string) => {
      const existing = filterMixPool(mixData[artist]?.tracks ?? []);
      if (existing.length > 0 && currentTrackId && existing.some((t) => t.id === currentTrackId) && isPlaying) {
        onTogglePlay();
        return;
      }

      if (existing.length > 0) {
        onAddOnlineTracks?.(existing);
        onPlayTrack(existing[0], existing, `${artist} Mix`);
        return;
      }

      setLoadingMixArtist(artist);
      try {
        const { mixTracks } = await loadArtistMixTracks(artist);
        if (mixTracks.length > 0) {
          onAddOnlineTracks?.(mixTracks);
          onPlayTrack(mixTracks[0], mixTracks, `${artist} Mix`);
        }
      } finally {
        setLoadingMixArtist((prev) => (prev === artist ? null : prev));
      }
    },
    [mixData, filterMixPool, currentTrackId, isPlaying, onTogglePlay, onAddOnlineTracks, onPlayTrack, loadArtistMixTracks]
  );

  const handleOpenArtistMix = useCallback(
    async (artist: string) => {
      setLoadingMixArtist(artist);
      try {
        const { relatedArtists, mixTracks } = await loadArtistMixTracks(artist);
        if (mixTracks.length > 0) {
          onAddOnlineTracks?.(mixTracks);
        }
        const cover =
          getResolvedArtistImage(artist) ??
          mixTracks.find((t) => t.artwork?.imageUrl && !isVideoThumbnailUrl(t.artwork.imageUrl))?.artwork.imageUrl ??
          mixTracks[0]?.artwork.imageUrl;
        const slug = normalizeText(artist).replace(/\s+/g, '-') || 'artist';
        const mixPlaylist: Playlist = {
          id: `mix-${slug}`,
          name: `${artist} Mix`,
          description:
            relatedArtists.length > 0
              ? `With ${relatedArtists.slice(0, 3).join(', ')} and similar artists`
              : `Non-stop tracks inspired by ${artist}`,
          trackIds: mixTracks.map((t) => t.id),
          createdAt: new Date().toISOString().slice(0, 10),
          updatedAt: 'Mix',
          origin: 'curated',
          artwork: {
            imageUrl: cover,
            palette: ['#180a10', '#380e1d', '#F06078'],
            motif: 'waves',
            monogram: getArtistInitials(artist),
          },
        };
        onNavigate({ view: 'mix', playlist: mixPlaylist, tracks: mixTracks });
      } finally {
        setLoadingMixArtist((prev) => (prev === artist ? null : prev));
      }
    },
    [loadArtistMixTracks, onAddOnlineTracks, getResolvedArtistImage, onNavigate]
  );

  const fetchTasteDiscoveries = useCallback(
    async (force = false) => {
      if (!tasteProfile.hasSignal) return;
      if (!force && fetchedSignatureRef.current === tasteProfile.signature) return;
      fetchedSignatureRef.current = tasteProfile.signature;
      setTasteLoading(true);
      try {
        const queries = buildTasteDiscoveryQueries(tasteProfile, 2);
        const gathered: Track[] = [];
        const tasks = queries.map((q) =>
          onlineStreamingService
            .searchWithFallback(q, 8)
            .then((res) => res.tracks.filter((t) => t.playable && t.source !== 'radio' && !t.isLive))
            .catch(() => [])
        );

        const settled = await Promise.all(tasks);
        for (const list of settled) {
          gathered.push(...list);
        }

        const deduped: Track[] = [];
        const seen = new Set<string>();
        for (const t of gathered) {
          if (seen.has(t.id)) continue;
          seen.add(t.id);
          deduped.push(t);
        }

        if (deduped.length > 0) {
          setTasteOnlineTracks(deduped);
          onAddOnlineTracks?.(deduped);
        }
      } finally {
        setTasteLoading(false);
      }
    },
    [tasteProfile, recentIds, onAddOnlineTracks]
  );

  useEffect(() => {
    if (!tasteProfile.hasSignal) return;
    void fetchTasteDiscoveries(false);
  }, [tasteProfile.hasSignal, tasteProfile.signature, fetchTasteDiscoveries]);

  // Unified candidate pool merging persisted catalog + freshly discovered taste tracks
  const mergedTracks = useMemo(() => {
    if (tasteOnlineTracks.length === 0) return tracks;
    const seen = new Set(tracks.map((t) => t.id));
    const additions = tasteOnlineTracks.filter((t) => !seen.has(t.id));
    return additions.length > 0 ? [...tracks, ...additions] : tracks;
  }, [tracks, tasteOnlineTracks]);

  // Hide fictional demo tracks once the user has real music so Home feels authentic
  const useRealOnly = useMemo(
    () => hasRealUserMusic(mergedTracks, likedTrackIds, recentIds),
    [mergedTracks, likedTrackIds, recentIds]
  );

  const cleanTracks = useMemo(
    () =>
      mergedTracks.filter(
        (t) =>
          t.source !== 'radio' &&
          !isJunkHomeTrack(t) &&
          !blockedTrackIds?.has(t.id) &&
          !(blockedArtistKeys && isArtistBlocked(t.artist, blockedArtistKeys)) &&
          (!useRealOnly || !isDemoSeedTrack(t))
      ),
    [mergedTracks, useRealOnly, blockedTrackIds, blockedArtistKeys]
  );

  // Unified prioritized playable pool (never exposing provider names on Home)
  const playableCatalog = useMemo(() => {
    const pool = cleanTracks.length > 0 ? cleanTracks : mergedTracks;
    const ytFull = pool.filter((t) => t.playable && t.source === 'youtube' && Boolean(t.youtubeVideoId));
    const fullStreams = pool.filter(
      (t) =>
        t.playable &&
        (t.source === 'audius' || t.source === 'jamendo' || t.source === 'openverse' || t.source === 'ccmixter' || t.source === 'archive') &&
        Boolean(t.streamUrl)
    );
    const localPlayable = pool.filter((t) => t.playable && t.source === 'local');
    const previews = pool.filter((t) => t.playable && Boolean(t.streamUrl) && (t.isPreview || t.source === 'deezer'));
    const combined = [...ytFull, ...fullStreams, ...localPlayable, ...previews];
    const ranked = tasteProfile.hasSignal
      ? [...combined].sort(
          (a, b) =>
            scoreTrackForTaste(b, tasteProfile, likedTrackIds, recentIds, playCounts) -
            scoreTrackForTaste(a, tasteProfile, likedTrackIds, recentIds, playCounts)
        )
      : combined;

    // Deduplicate core song keys so remixes/duplicates never pile up on Home
    const out: Track[] = [];
    const seenCore = new Set<string>();
    for (const t of ranked) {
      const ck = getCoreTrackKey(t);
      if (ck !== '::' && seenCore.has(ck)) continue;
      if (ck !== '::') seenCore.add(ck);
      out.push(t);
    }
    return out;
  }, [cleanTracks, mergedTracks, tasteProfile, likedTrackIds, recentIds, playCounts]);

  const heroTrack = useMemo(() => {
    const cleanHeroPool = playableCatalog.filter(
      (t) => Boolean(t.artwork.imageUrl) && !isJunkHomeTrack(t) && formatDisplayTitle(t.title, t.artist).length <= 48
    );
    if (tasteProfile.hasSignal) {
      return (
        cleanHeroPool.find((t) => !t.isPreview) ??
        cleanHeroPool[0] ??
        playableCatalog.find((t) => Boolean(t.artwork.imageUrl) && !t.isPreview) ??
        playableCatalog[0] ??
        tracks.find((t) => t.playable && !isJunkHomeTrack(t)) ??
        tracks[0]
      );
    }
    return cleanHeroPool[0] ?? playableCatalog[0] ?? tracks.find((t) => t.playable && !isJunkHomeTrack(t)) ?? tracks[0];
  }, [playableCatalog, tracks, tasteProfile.hasSignal]);

  const heroActive = currentTrackId === heroTrack?.id && isPlaying;
  const heroImageUrl = heroTrack?.artwork.imageUrl ? heroTrack.artwork.imageUrl : HERO_BANNER_IMAGE;

  const trackById = useMemo(() => new Map(mergedTracks.map((t) => [t.id, t])), [mergedTracks]);

  const recentTracks = useMemo(
    () =>
      recentIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t && t.playable && !isJunkHomeTrack(t) && (!useRealOnly || !isDemoSeedTrack(t))))
        .slice(0, 6),
    [recentIds, trackById, useRealOnly]
  );

  // Personalized discovery shelf matching what the user listens to (excluding hero & last 3 played)
  const forYourTasteTracks = useMemo(
    () =>
      getTasteRecommendations(
        mergedTracks,
        tasteProfile,
        likedTrackIds,
        recentIds,
        [...(heroTrack ? [heroTrack.id] : []), ...recentIds.slice(0, 3)],
        8,
        playCounts
      ),
    [mergedTracks, tasteProfile, likedTrackIds, recentIds, heroTrack, playCounts]
  );

  const dailyMixes = useMemo(
    () => buildDailyMixes(mergedTracks, likedTrackIds, tasteProfile, recentIds, playCounts),
    [mergedTracks, likedTrackIds, tasteProfile, recentIds, playCounts]
  );

  // Unified "Trending Now" shelf blending top taste-aligned full tracks & global releases
  const trendingTracks = useMemo(() => {
    const exclude = new Set<string>([
      ...(heroTrack ? [heroTrack.id] : []),
      ...forYourTasteTracks.map((t) => t.id),
    ]);
    const excludeCores = new Set<string>(forYourTasteTracks.map(getCoreTrackKey));
    const out: Track[] = [];
    for (const t of playableCatalog) {
      if (exclude.has(t.id)) continue;
      const ck = getCoreTrackKey(t);
      if (ck !== '::' && excludeCores.has(ck)) continue;
      exclude.add(t.id);
      if (ck !== '::') excludeCores.add(ck);
      out.push(t);
      if (out.length >= 8) break;
    }
    return out;
  }, [playableCatalog, heroTrack, forYourTasteTracks]);

  const moodTracks = useMemo(() => {
    const pool = cleanTracks.length > 0 ? cleanTracks : mergedTracks;
    const filtered = filterTracksByMood(pool, selectedMood);
    const ranked = tasteProfile.hasSignal
      ? [...filtered].sort(
          (a, b) =>
            scoreTrackForTaste(b, tasteProfile, likedTrackIds, recentIds, playCounts) -
            scoreTrackForTaste(a, tasteProfile, likedTrackIds, recentIds, playCounts)
        )
      : filtered;
    const out: Track[] = [];
    const deferred: Track[] = [];
    const seenCore = new Set<string>();
    const artistCounts = new Map<string, number>();
    for (const t of ranked) {
      const ck = getCoreTrackKey(t);
      if (ck !== '::' && seenCore.has(ck)) continue;
      if (ck !== '::') seenCore.add(ck);
      const primaryArtist = normalizeText(
        splitArtistCredits(formatDisplayArtist(t.artist))[0] || t.artist
      );
      const count = artistCounts.get(primaryArtist) ?? 0;
      if (count >= 1) {
        deferred.push(t);
        continue;
      }
      artistCounts.set(primaryArtist, count + 1);
      out.push(t);
      if (out.length >= 8) return out;
    }
    for (const t of deferred) {
      out.push(t);
      if (out.length >= 8) break;
    }
    return out;
  }, [cleanTracks, mergedTracks, selectedMood, tasteProfile, likedTrackIds, recentIds, playCounts]);

  const unmatchedTracks = useMemo(
    () => tracks.filter((t) => !t.playable && t.source === 'imported'),
    [tracks]
  );

  const matchingBusy = Boolean(autoMatchProgress?.running);

  const activeSpotlightPlaylist =
    showcasePlaylists.length > 0
      ? showcasePlaylists[heroPlaylistIdx % showcasePlaylists.length]
      : null;

  const activeSpotlightTracks = useMemo(() => {
    if (!activeSpotlightPlaylist) return [];
    return activeSpotlightPlaylist.trackIds
      .map((id) => trackById.get(id))
      .filter((t): t is Track => Boolean(t));
  }, [activeSpotlightPlaylist, trackById]);

  const activeSpotlightPlayable = useMemo(
    () => activeSpotlightTracks.filter((t) => t.playable),
    [activeSpotlightTracks]
  );

  const activeSpotlightCoverUrl = useMemo(() => {
    if (!activeSpotlightPlaylist) return null;
    if (activeSpotlightPlaylist.artwork?.imageUrl) return activeSpotlightPlaylist.artwork.imageUrl;
    const official = activeSpotlightTracks.find(
      (t) => t.artwork?.imageUrl && !isVideoThumbnailUrl(t.artwork.imageUrl)
    );
    return official?.artwork?.imageUrl ?? activeSpotlightTracks.find((t) => t.artwork?.imageUrl)?.artwork?.imageUrl ?? null;
  }, [activeSpotlightPlaylist, activeSpotlightTracks]);

  const activeSpotlightDurationSec = useMemo(
    () => activeSpotlightTracks.reduce((sum, t) => sum + (t.durationSec || 0), 0),
    [activeSpotlightTracks]
  );

  const activeSpotlightPlaying =
    Boolean(activeSpotlightPlayable.length > 0 && currentTrackId && activeSpotlightPlayable.some((t) => t.id === currentTrackId) && isPlaying);

  const activeSpotlightSubtitle = useMemo(() => {
    if (!activeSpotlightPlaylist) return '';
    return formatPlaylistSpotlightSubtitle(
      activeSpotlightPlaylist,
      activeSpotlightTracks.length,
      activeSpotlightPlayable.length
    );
  }, [activeSpotlightPlaylist, activeSpotlightTracks.length, activeSpotlightPlayable.length]);

  const activeSpotlightOffline = useMemo(() => {
    if (!activeSpotlightPlaylist) return null;
    return getPlaylistOfflineSummary(activeSpotlightPlaylist.trackIds, trackById);
  }, [activeSpotlightPlaylist, trackById]);

  return (
    <div className="vesper-view-enter mx-auto max-w-[1220px] min-w-0 space-y-9 overflow-x-clip px-5 pb-10 xl:px-6">
      {/* 1. Atmospheric Stage Hero (Unboxed, integrated into canvas; 1 playlist = clean static, 2+ = corner switcher) */}
      {activeSpotlightPlaylist ? (
        <section
          aria-label="Your playlists spotlight"
          onClick={() => onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id })}
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          onFocusCapture={() => setHeroPaused(true)}
          onBlurCapture={() => setHeroPaused(false)}
          className="group relative -mx-5 cursor-pointer overflow-hidden px-5 pt-7 pb-8 sm:pt-8 sm:pb-9 xl:-mx-6 xl:px-6"
        >
          {/* Soft atmospheric wash from playlist cover bleeding cleanly into #070709 */}
          <img
            key={activeSpotlightPlaylist.id}
            src={activeSpotlightCoverUrl || HERO_BANNER_IMAGE}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover object-center opacity-25 blur-3xl saturate-150 transition-opacity duration-700"
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 70% 80% at 18% 25%, rgba(var(--vesper-ambient-rgb, 208, 24, 64), 0.22) 0%, transparent 65%), linear-gradient(180deg, rgba(7,7,9,0.28) 0%, rgba(7,7,9,0.62) 60%, #070709 100%)',
            }}
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-white/[0.08] to-transparent"
            aria-hidden="true"
          />

          {/* Discrete corner switcher only when 2+ playlists exist */}
          {showcasePlaylists.length > 1 && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative z-20 mb-4 flex items-center justify-end gap-2 sm:absolute sm:top-6 sm:right-5 sm:mb-0 xl:right-6"
            >
              <span className="font-mono text-[11px] text-[#B8B8C0]/75 tabular-nums">
                {heroPlaylistIdx + 1} / {showcasePlaylists.length}
              </span>
              <div className="flex items-center gap-1" role="group" aria-label="Switch featured playlist">
                <button
                  type="button"
                  aria-label="Previous playlist"
                  onClick={(e) => {
                    e.stopPropagation();
                    setHeroPlaylistIdx(
                      (prev) => (prev - 1 + showcasePlaylists.length) % showcasePlaylists.length
                    );
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.07] text-[#FCFCFC]/85 transition-colors hover:bg-white/[0.14] hover:text-[#FCFCFC]"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Next playlist"
                  onClick={(e) => {
                    e.stopPropagation();
                    setHeroPlaylistIdx((prev) => (prev + 1) % showcasePlaylists.length);
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.07] text-[#FCFCFC]/85 transition-colors hover:bg-white/[0.14] hover:text-[#FCFCFC]"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          <div
            key={`slide-${activeSpotlightPlaylist.id}`}
            className="vesper-view-enter relative z-10 flex flex-col gap-5 sm:flex-row sm:items-end sm:gap-7"
          >
            {/* Left-anchored album sleeve framing (keeps light or detailed covers looking deliberate and grounded) */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id });
              }}
              aria-label={`Open ${activeSpotlightPlaylist.name}`}
              className="group/cover relative h-[136px] w-[136px] shrink-0 overflow-hidden rounded-xl bg-[#111116] ring-1 ring-white/[0.12] shadow-[0_22px_48px_-14px_rgba(0,0,0,0.9)] transition-transform duration-300 hover:scale-[1.02] sm:h-[164px] sm:w-[164px] lg:h-[176px] lg:w-[176px]"
            >
              <Artwork
                artwork={
                  activeSpotlightCoverUrl
                    ? { ...activeSpotlightPlaylist.artwork, imageUrl: activeSpotlightCoverUrl }
                    : activeSpotlightPlaylist.artwork
                }
                alt={activeSpotlightPlaylist.name}
                sizeClass="h-full w-full"
                roundedClass="rounded-xl"
                priority
                targetPx={544}
              />
            </button>

            <div className="min-w-0 flex-1 sm:pb-1">
              <p className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-medium text-[#B8B8C0]">
                <span className="text-[#F06078]">
                  {activeSpotlightPlaylist.origin === 'spotify_link'
                    ? 'Spotify Import'
                    : activeSpotlightPlaylist.origin === 'exportify'
                    ? 'Imported Playlist'
                    : 'Your Playlist'}
                </span>
                <span className="text-[#565660]" aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {activeSpotlightPlaylist.trackIds.length}{' '}
                  {activeSpotlightPlaylist.trackIds.length === 1 ? 'song' : 'songs'}
                </span>
                {activeSpotlightDurationSec > 0 && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span className="font-mono text-[12px] tabular-nums">{formatTime(activeSpotlightDurationSec)}</span>
                  </>
                )}
                {activeSpotlightOffline?.status === 'full' && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-medium text-[#70d69c]">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Offline</span>
                    </span>
                  </>
                )}
                {activeSpotlightOffline?.status === 'partial' && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span className="text-[#70d69c] tabular-nums">
                      {activeSpotlightOffline.availableOfflineCount}/{activeSpotlightOffline.totalCount} offline
                    </span>
                  </>
                )}
              </p>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id });
                }}
                className="block max-w-full text-left focus-visible:outline-2 focus-visible:outline-[#F06078]"
              >
                <h1 className="line-clamp-2 max-w-[20ch] text-balance font-display text-[clamp(1.75rem,3vw,2.65rem)] leading-[1.06] font-bold tracking-[-0.03em] text-[#FCFCFC] transition-colors group-hover:text-[#F06078]">
                  {activeSpotlightPlaylist.name}
                </h1>
              </button>

              {activeSpotlightTracks.length > 0 ? (
                <p className="mt-2 line-clamp-1 max-w-[58ch] text-[13.5px] text-[#9c9ca8]">
                  <span className="text-[#c8c8d2]">
                    {activeSpotlightTracks.slice(0, 3).map((t, sIdx) => (
                      <span key={t.id}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPlayTrack(
                              t,
                              activeSpotlightPlayable.length > 0 ? activeSpotlightPlayable : activeSpotlightTracks,
                              activeSpotlightPlaylist.name
                            );
                          }}
                          className="transition-colors hover:text-[#F06078] hover:underline"
                        >
                          {formatDisplayTitle(t.title, t.artist)}
                        </button>
                        {sIdx < Math.min(activeSpotlightTracks.length, 3) - 1 && (
                          <span className="text-[#6d6d7a]"> · </span>
                        )}
                      </span>
                    ))}
                  </span>
                  {activeSpotlightTracks.length > 3 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id });
                      }}
                      className="ml-1.5 text-[#7a7a88] transition-colors hover:text-[#FCFCFC] hover:underline"
                    >
                      +{activeSpotlightTracks.length - 3} more inside
                    </button>
                  )}
                </p>
              ) : (
                activeSpotlightSubtitle && (
                  <p className="mt-2 line-clamp-1 max-w-[52ch] text-[14px] text-[#9c9ca8]">
                    {activeSpotlightSubtitle}
                  </p>
                )
              )}

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={activeSpotlightTracks.length === 0}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (activeSpotlightTracks.length === 0) {
                      onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id });
                      return;
                    }
                    if (activeSpotlightPlaying) {
                      onTogglePlay();
                      return;
                    }
                    const first = activeSpotlightPlayable[0] ?? activeSpotlightTracks[0];
                    const queue = activeSpotlightPlayable.length > 0 ? activeSpotlightPlayable : activeSpotlightTracks;
                    onPlayTrack(first, queue, activeSpotlightPlaylist.name);
                  }}
                  className="vesper-crimson-glow inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-[#D01840] px-6 text-[13.5px] font-semibold text-[#FCFCFC] transition-all duration-150 hover:bg-[#F06078] hover:text-[#070709] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                >
                  {activeSpotlightPlaying ? (
                    <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                  )}
                  <span>{activeSpotlightPlaying ? 'Pause' : 'Play Now'}</span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (activeSpotlightPlayable.length > 1) {
                      onSmartShufflePlay(activeSpotlightPlayable);
                    } else if (activeSpotlightTracks.length > 0) {
                      const first = activeSpotlightPlayable[0] ?? activeSpotlightTracks[0];
                      onPlayTrack(first, activeSpotlightTracks, activeSpotlightPlaylist.name);
                    } else {
                      onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id });
                    }
                  }}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-white/[0.08] px-4.5 text-[13.5px] font-medium text-[#FCFCFC] backdrop-blur-md transition-colors hover:bg-white/[0.14] whitespace-nowrap"
                >
                  <Shuffle className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
                  <span>Shuffle</span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id });
                  }}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.05] hover:text-[#FCFCFC] whitespace-nowrap"
                >
                  <span>View playlist</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </section>
      ) : heroTrack ? (
        <section
          aria-label="Featured track"
          className="group relative -mx-5 overflow-hidden px-5 pt-7 pb-8 sm:pt-8 sm:pb-9 xl:-mx-6 xl:px-6"
        >
          <img
            src={heroImageUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover object-center opacity-28 blur-3xl saturate-150 transition-transform duration-700 ease-out"
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 70% 80% at 18% 25%, rgba(var(--vesper-ambient-rgb, 208, 24, 64), 0.24) 0%, transparent 65%), linear-gradient(180deg, rgba(7,7,9,0.28) 0%, rgba(7,7,9,0.65) 62%, #070709 100%)',
            }}
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-white/[0.08] to-transparent"
            aria-hidden="true"
          />

          <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-end sm:gap-7">
            <div className="h-[136px] w-[136px] shrink-0 overflow-hidden rounded-xl bg-[#111116] ring-1 ring-white/[0.12] shadow-[0_22px_48px_-14px_rgba(0,0,0,0.9)] sm:h-[164px] sm:w-[164px] lg:h-[176px] lg:w-[176px]">
              <Artwork
                artwork={heroTrack.artwork}
                alt={heroTrack.artwork.imageUrl ? `${heroTrack.title} cover art` : heroTrack.title}
                sizeClass="h-full w-full"
                roundedClass="rounded-xl"
                priority
                targetPx={544}
                fallbackImageUrl={heroImageUrl}
              />
            </div>

            <div className="min-w-0 flex-1 sm:pb-1">
              <p className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-medium text-[#B8B8C0]">
                <span className="text-[#F06078]">Featured</span>
                {heroTrack.year && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span className="font-mono text-[12px] tabular-nums">{heroTrack.year}</span>
                  </>
                )}
                {heroTrack.genre && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span>{heroTrack.genre}</span>
                  </>
                )}
                {liveStatus === 'loading' && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span className="text-[#80808a]">Updating…</span>
                  </>
                )}
                {liveStatus === 'offline' && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span className="text-[#70d69c]">Offline library</span>
                  </>
                )}
              </p>

              <h1 className="line-clamp-2 max-w-[18ch] text-balance font-display text-[clamp(1.75rem,3vw,2.65rem)] leading-[1.06] font-bold tracking-[-0.03em] text-[#FCFCFC]">
                {formatDisplayTitle(heroTrack.title, heroTrack.artist)}
              </h1>
              <p className="mt-2 truncate text-[14.5px] text-[#B8B8C0]">
                <ArtistLinks artist={heroTrack.artist} onOpenArtist={openArtist} />
                {heroTrack.album && !/^youtube music$/i.test(heroTrack.album) ? (
                  <>
                    <span className="text-[#787884]"> · </span>
                    {onOpenAlbumForTrack ? (
                      <button
                        type="button"
                        onClick={() => onOpenAlbumForTrack(heroTrack)}
                        className="text-[#9898a6] transition-colors hover:text-[#FCFCFC] hover:underline"
                      >
                        {heroTrack.album}
                      </button>
                    ) : (
                      <span className="text-[#787884]">{heroTrack.album}</span>
                    )}
                  </>
                ) : null}
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    currentTrackId === heroTrack.id
                      ? onTogglePlay()
                      : onPlayTrack(heroTrack, playableCatalog)
                  }
                  className="vesper-crimson-glow inline-flex h-10 items-center gap-2 rounded-full bg-[#D01840] px-6 text-[13.5px] font-semibold text-[#FCFCFC] transition-all duration-150 hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap"
                >
                  {heroActive ? (
                    <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                  )}
                  <span>{heroActive ? 'Pause' : 'Play Now'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onSmartShufflePlay(playableCatalog)}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-white/[0.08] px-4.5 text-[13.5px] font-medium text-[#FCFCFC] backdrop-blur-md transition-colors hover:bg-white/[0.14] whitespace-nowrap"
                >
                  <Shuffle className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
                  <span>Shuffle</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {/* 2. Jump Back In (Recently Played compact strip) */}
      {recentTracks.length > 0 && (
        <section aria-labelledby="heading-recently-played">
          <div className="mb-3.5 flex items-baseline justify-between">
            <h2 id="heading-recently-played" className="font-display text-[19px] font-bold tracking-tight text-[#FCFCFC]">
              Recently Played
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'library', sourceFilter: 'recent' })}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#8a8a96] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <span>See all</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {recentTracks.map((track) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              return (
                <div
                  key={track.id}
                  className={`group flex items-center gap-3 overflow-hidden rounded-lg pr-3 transition-colors duration-150 ${
                    isCurrent
                      ? 'bg-[#221218]'
                      : 'bg-white/[0.04] hover:bg-white/[0.08]'
                  }`}
                >
                  <div className="relative h-13 w-13 shrink-0 overflow-hidden bg-[#14141a]">
                    <Artwork
                      artwork={track.artwork}
                      alt={track.title}
                      sizeClass="w-13 h-13"
                      roundedClass="rounded-none"
                    />
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, recentTracks))}
                      aria-label={active ? `Pause ${track.title}` : `Play ${track.title}`}
                      className={`absolute inset-0 flex items-center justify-center bg-black/55 text-[#FCFCFC] transition-opacity ${
                        active
                          ? 'opacity-100'
                          : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                      }`}
                    >
                      {active ? (
                        <Pause className="h-4 w-4 fill-current text-[#F06078]" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <div className="min-w-0 flex-1 py-1">
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, recentTracks))}
                      className={`block w-full truncate text-left text-[13.5px] font-semibold transition-colors ${
                        isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                      }`}
                    >
                      {formatDisplayTitle(track.title, track.artist)}
                    </button>
                    <div className="block max-w-full truncate text-left text-[12px] text-[#858592]">
                      <ArtistLinks artist={track.artist} onOpenArtist={openArtist} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Picked For You (Single clean row of borderless editorial covers) */}
      {forYourTasteTracks.length > 0 && (
        <section aria-labelledby="heading-for-your-taste">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div className="min-w-0">
              <h2 id="heading-for-your-taste" className="font-display text-[20px] font-bold tracking-tight text-[#FCFCFC]">
                Picked For You
              </h2>
              <p className="mt-0.5 truncate text-[12.5px] text-[#7c7c88]">
                {tasteProfile.topArtists.length > 0 ? (
                  <>
                    <span>Based on </span>
                    {tasteProfile.topArtists.slice(0, 3).map((artist, aIdx, arr) => (
                      <span key={`taste-seed-${artist}`}>
                        <button
                          type="button"
                          onClick={() => openArtist(artist)}
                          className="transition-colors hover:text-[#F06078] hover:underline"
                        >
                          {artist}
                        </button>
                        {aIdx < arr.length - 2 && <span>, </span>}
                        {aIdx === arr.length - 2 && <span> &amp; </span>}
                      </span>
                    ))}
                  </>
                ) : (
                  tasteProfile.summaryLabel
                )}
              </p>
            </div>
            <div className="flex items-center gap-3.5">
              {tasteProfile.hasSignal && (
                <button
                  type="button"
                  disabled={tasteLoading}
                  onClick={() => void fetchTasteDiscoveries(true)}
                  className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#8a8a96] transition-colors hover:text-[#FCFCFC] disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${tasteLoading ? 'animate-spin text-[#F06078]' : ''}`} aria-hidden="true" />
                  <span>{tasteLoading ? 'Tuning…' : 'Refresh'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate({ view: 'explore' })}
                className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#8a8a96] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <span>See all</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-5 lg:grid-cols-4">
            {forYourTasteTracks.slice(0, 4).map((track) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              const displayTitle = formatDisplayTitle(track.title, track.artist);
              const displayArtist = formatDisplayArtist(track.artist);
              return (
                <div key={track.id} className="vesper-card-lift group flex min-w-0 flex-col">
                  <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-[#111116] ring-1 ring-white/[0.06] shadow-[0_14px_30px_-14px_rgba(0,0,0,0.85)]">
                    <button
                      type="button"
                      onClick={() =>
                        isCurrent ? onTogglePlay() : onPlayTrack(track, forYourTasteTracks, 'Picked For You')
                      }
                      aria-label={active ? `Pause ${displayTitle}` : `Play ${displayTitle}`}
                      className="block h-full w-full cursor-pointer transition-transform duration-300 group-hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F06078]"
                    >
                      <Artwork
                        artwork={track.artwork}
                        alt={displayTitle}
                        sizeClass="w-full h-full"
                        roundedClass="rounded-xl"
                      />
                    </button>
                    {onMoreLikeThis && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onMoreLikeThis(track);
                        }}
                        title="More like this vibe"
                        aria-label={`Play and show more songs like ${displayTitle}`}
                        className="absolute top-2.5 right-2.5 flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/65 text-[#FCFCFC] opacity-0 backdrop-blur-sm transition-all duration-150 group-hover:opacity-100 focus-visible:opacity-100 hover:border-[#F06078]/60 hover:bg-[#D01840]"
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isCurrent) onTogglePlay();
                        else onPlayTrack(track, forYourTasteTracks, 'Picked For You');
                      }}
                      aria-label={active ? `Pause ${displayTitle}` : `Play ${displayTitle}`}
                      className={`vesper-crimson-glow absolute right-3 bottom-3 flex h-10 w-10 items-center justify-center rounded-full transition-all duration-150 ${
                        active
                          ? 'bg-[#D01840] text-[#FCFCFC] opacity-100'
                          : 'translate-y-1 bg-[#D01840] text-[#FCFCFC] opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]'
                      }`}
                    >
                      {active ? (
                        <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      isCurrent ? onTogglePlay() : onPlayTrack(track, forYourTasteTracks, 'Picked For You')
                    }
                    className={`mt-2.5 truncate text-left font-display text-[14px] font-semibold transition-colors hover:text-[#F06078] ${
                      isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                    }`}
                  >
                    {displayTitle}
                  </button>
                  <div className="mt-0.5 truncate text-left text-[12.5px] text-[#7e7e8a]">
                    <ArtistLinks artist={track.artist} onOpenArtist={openArtist} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. Mixes For You (Clean duotone horizontal artist mix rail) */}
      {personalizedArtists.length > 0 && (
        <section aria-labelledby="heading-mixes-for-you">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div className="min-w-0">
              <h2
                id="heading-mixes-for-you"
                className="font-display text-[20px] font-bold tracking-tight text-[#FCFCFC]"
              >
                Mixes For You
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[#7c7c88]">
                {tasteProfile.hasSignal
                  ? 'Non-stop music tuned to your favorite songs and artists'
                  : 'Curated artist mixes to start listening'}
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              <div className="hidden items-center gap-1 sm:flex">
                <button
                  type="button"
                  onClick={() => scrollMixRail(-1)}
                  aria-label="Scroll mixes left"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-[#8a8a96] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollMixRail(1)}
                  aria-label="Scroll mixes right"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-[#8a8a96] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => onNavigate({ view: 'explore' })}
                className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#8a8a96] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <span>See all</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div ref={mixRailRef} className="no-scrollbar flex gap-4 overflow-x-auto pb-1">
            {personalizedArtists.slice(0, 6).map((artist, idx) => {
              const palette = MIX_CARD_PALETTES[idx % MIX_CARD_PALETTES.length];
              const entry = mixData[artist];
              const related = entry?.relatedArtists ?? [];
              const mixTracks = entry?.tracks ?? [];
              const isMixLoading = loadingMixArtist === artist;
              const isMixPlaying =
                mixTracks.length > 0 &&
                Boolean(currentTrackId) &&
                mixTracks.some((t) => t.id === currentTrackId) &&
                isPlaying;

              const leftArtist = related[0] ?? personalizedArtists[(idx + 1) % personalizedArtists.length];
              const rightArtist = related[1] ?? personalizedArtists[(idx + 2) % personalizedArtists.length];

              const centerImg = getResolvedArtistImage(artist);
              const leftImg = getResolvedArtistImage(leftArtist);
              const rightImg = getResolvedArtistImage(rightArtist);

              const subtitle =
                buildArtistMixSubtitle(artist, related) ||
                (tasteProfile.topGenres[idx % Math.max(1, tasteProfile.topGenres.length)]
                  ? `${tasteProfile.topGenres[idx % tasteProfile.topGenres.length]} & similar`
                  : 'Similar tracks & vibes');

              return (
                <div key={`mix-${artist}`} className="group flex w-[176px] shrink-0 flex-col sm:w-[186px]">
                  <div
                    className="vesper-card-lift relative flex aspect-square w-full flex-col justify-between overflow-hidden rounded-xl ring-1 ring-white/[0.08] p-3 text-left text-[#FCFCFC] select-none transition-all hover:ring-[#F06078]/40"
                    style={{ background: palette.gradient }}
                  >
                    <button
                      type="button"
                      aria-label={`Open ${artist} Mix`}
                      onClick={() => void handleOpenArtistMix(artist)}
                      className="absolute inset-0 z-0 cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                    />

                    <span className="pointer-events-none relative z-10 flex w-full items-center justify-between">
                      <VesperMixMark color={palette.mark} />
                      <span className="text-[10px] font-bold tracking-[0.16em] text-[#FCFCFC]/75 uppercase">
                        MIX
                      </span>
                    </span>

                    <div className="pointer-events-none relative z-10 flex w-full flex-1 items-center justify-center py-1">
                      <span
                        className="pointer-events-none absolute h-20 w-20 rounded-full opacity-25 blur-xl"
                        style={{ backgroundColor: palette.mark }}
                        aria-hidden="true"
                      />

                      {leftArtist ? (
                        <button
                          type="button"
                          onClick={() => openArtist(leftArtist)}
                          aria-label={`Open artist ${leftArtist}`}
                          title={leftArtist}
                          className="pointer-events-auto relative z-20 -mr-4 h-12 w-12 shrink-0 cursor-pointer overflow-hidden rounded-full bg-[#16161d] shadow-md transition-transform duration-300 group-hover:-translate-x-1 hover:scale-105 focus-visible:outline-2 focus-visible:outline-[#F06078]"
                          style={{ boxShadow: `0 0 0 2px ${palette.ring}` }}
                        >
                          {leftImg ? (
                            <img
                              src={leftImg}
                              alt={leftArtist}
                              loading="lazy"
                              onError={() =>
                                setFailedArtistImages((prev) => ({ ...prev, [leftArtist]: true }))
                              }
                              className="h-full w-full object-cover object-top"
                            />
                          ) : (
                            <span className="flex h-full w-full items-center justify-center bg-[#181820] text-[10.5px] font-bold text-[#FCFCFC]/85">
                              {getArtistInitials(leftArtist)}
                            </span>
                          )}
                        </button>
                      ) : null}

                      <span
                        className="relative z-10 h-[82px] w-[82px] shrink-0 overflow-hidden rounded-full bg-[#14141a] transition-transform duration-300 group-hover:scale-105"
                        style={{ boxShadow: `0 0 0 2.5px ${palette.ring}, 0 12px 26px rgba(0,0,0,0.55)` }}
                      >
                        {centerImg ? (
                          <img
                            src={centerImg}
                            alt={artist}
                            loading="lazy"
                            onError={() =>
                              setFailedArtistImages((prev) => ({ ...prev, [artist]: true }))
                            }
                            className="h-full w-full object-cover object-top"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center bg-[#14141a] font-display text-[18px] font-bold text-[#FCFCFC]">
                            {getArtistInitials(artist)}
                          </span>
                        )}
                      </span>

                      {rightArtist ? (
                        <button
                          type="button"
                          onClick={() => openArtist(rightArtist)}
                          aria-label={`Open artist ${rightArtist}`}
                          title={rightArtist}
                          className="pointer-events-auto relative z-20 -ml-4 h-12 w-12 shrink-0 cursor-pointer overflow-hidden rounded-full bg-[#16161d] shadow-md transition-transform duration-300 group-hover:translate-x-1 hover:scale-105 focus-visible:outline-2 focus-visible:outline-[#F06078]"
                          style={{ boxShadow: `0 0 0 2px ${palette.ring}` }}
                        >
                          {rightImg ? (
                            <img
                              src={rightImg}
                              alt={rightArtist}
                              loading="lazy"
                              onError={() =>
                                setFailedArtistImages((prev) => ({ ...prev, [rightArtist]: true }))
                              }
                              className="h-full w-full object-cover object-top"
                            />
                          ) : (
                            <span className="flex h-full w-full items-center justify-center bg-[#181820] text-[10.5px] font-bold text-[#FCFCFC]/85">
                              {getArtistInitials(rightArtist)}
                            </span>
                          )}
                        </button>
                      ) : null}
                    </div>

                    <div className="pointer-events-none relative z-20 flex w-full items-end justify-between gap-2 pr-10">
                      <button
                        type="button"
                        onClick={() => openArtist(artist)}
                        title={`Open artist ${artist}`}
                        className="pointer-events-auto max-w-full cursor-pointer truncate text-left font-display text-[18px] leading-[1.1] font-bold tracking-tight text-[#FCFCFC] transition-colors hover:text-[#F06078] hover:underline"
                      >
                        {artist}
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handlePlayArtistMix(artist)}
                      aria-label={isMixPlaying ? `Pause ${artist} Mix` : `Play ${artist} Mix`}
                      className={`vesper-crimson-glow absolute right-2.5 bottom-2.5 z-20 flex h-9 w-9 items-center justify-center rounded-full transition-all duration-150 ${
                        isMixPlaying || isMixLoading
                          ? 'translate-y-0 bg-[#D01840] text-[#FCFCFC] opacity-100'
                          : 'translate-y-1 bg-[#D01840] text-[#FCFCFC] opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:translate-y-0 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]'
                      }`}
                    >
                      {isMixLoading ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : isMixPlaying ? (
                        <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  <div className="mt-2 line-clamp-2 text-left text-[12px] leading-snug text-[#8c8c96]">
                    {related.length > 0 ? (
                      <>
                        <span>With </span>
                        {related.slice(0, 3).map((relName, relIdx) => (
                          <span key={`${artist}-${relName}`}>
                            <button
                              type="button"
                              onClick={() => openArtist(relName)}
                              className="cursor-pointer transition-colors hover:text-[#F06078] hover:underline"
                            >
                              {relName}
                            </button>
                            {relIdx < Math.min(related.length, 3) - 1 && <span>, </span>}
                          </span>
                        ))}
                        {related.length >= 3 && (
                          <>
                            <span> </span>
                            <button
                              type="button"
                              onClick={() => void handleOpenArtistMix(artist)}
                              className="cursor-pointer transition-colors hover:text-[#D8D8E0] hover:underline"
                            >
                              and more
                            </button>
                          </>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleOpenArtistMix(artist)}
                        className="cursor-pointer text-left transition-colors hover:text-[#D8D8E0] hover:underline"
                      >
                        {subtitle}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 5. Trending Now (Clean 2-column compact numbered rows to break card-grid fatigue) */}
      {trendingTracks.length > 0 && (
        <section aria-labelledby="heading-trending-now">
          <div className="mb-3.5 flex items-baseline justify-between">
            <h2 id="heading-trending-now" className="font-display text-[20px] font-bold tracking-tight text-[#FCFCFC]">
              Trending Now
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'explore' })}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#8a8a96] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <span>Explore all</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-x-6 gap-y-0.5 lg:grid-cols-2">
            {trendingTracks.slice(0, 6).map((track, idx) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              const displayTitle = formatDisplayTitle(track.title, track.artist);
              const displayArtist = formatDisplayArtist(track.artist);
              return (
                <div
                  key={track.id}
                  className={`group flex items-center gap-3 rounded-lg px-2 py-2 transition-colors ${
                    isCurrent ? 'bg-[#1f1217]' : 'hover:bg-white/[0.045]'
                  }`}
                >
                  <span
                    className={`w-5 shrink-0 text-center font-mono text-[12px] tabular-nums ${
                      idx < 3 ? 'font-semibold text-[#F06078]' : 'text-[#6c6c78]'
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md bg-[#121218]">
                    <Artwork
                      artwork={track.artwork}
                      alt={displayTitle}
                      sizeClass="w-11 h-11"
                      roundedClass="rounded-md"
                    />
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, trendingTracks, 'Trending Now'))}
                      aria-label={active ? `Pause ${displayTitle}` : `Play ${displayTitle}`}
                      className={`absolute inset-0 flex items-center justify-center bg-black/55 text-[#FCFCFC] transition-opacity ${
                        active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                      }`}
                    >
                      {active ? (
                        <Pause className="h-3.5 w-3.5 fill-current text-[#F06078]" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, trendingTracks, 'Trending Now'))}
                      className={`block w-full truncate text-left text-[13.5px] font-semibold transition-colors hover:text-[#F06078] ${
                        isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                      }`}
                    >
                      {displayTitle}
                    </button>
                    <div className="block max-w-full truncate text-left text-[12px] text-[#7e7e8a]">
                      <ArtistLinks artist={track.artist} onOpenArtist={openArtist} />
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[11.5px] text-[#6e6e7a] tabular-nums">
                    {track.isPreview ? '0:30' : formatTime(track.durationSec)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 6. Made For You (Borderless Daily Mix sleeves) */}
      {dailyMixes.length > 0 && (
        <section aria-labelledby="heading-made-for-you">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 id="heading-made-for-you" className="font-display text-[20px] font-bold tracking-tight text-[#FCFCFC]">
              Made For You
            </h2>
            {playlists.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate({ view: 'playlist', playlistId: playlists[0].id })}
                className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#8a8a96] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <span className="max-w-[180px] truncate">{playlists[0].name}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-5 lg:grid-cols-4">
            {dailyMixes.slice(0, 4).map((mix) => {
              const isMixCurrent = mix.tracks.some((t) => t.id === currentTrackId);
              const active = isMixCurrent && isPlaying;
              const collage = mix.collageUrls ?? [];
              const openDailyMix = () => {
                const dailyPlaylist: Playlist = {
                  id: `mix-daily-${mix.id}`,
                  name: mix.title,
                  description: mix.subtitle,
                  trackIds: mix.tracks.map((t) => t.id),
                  createdAt: new Date().toISOString().slice(0, 10),
                  updatedAt: 'For You',
                  origin: 'curated',
                  artwork: collage[0]
                    ? { ...mix.artwork, imageUrl: collage[0] }
                    : mix.artwork,
                };
                onNavigate({ view: 'mix', playlist: dailyPlaylist, tracks: mix.tracks });
              };
              return (
                <div key={mix.id} className="vesper-card-lift group flex min-w-0 flex-col">
                  <div
                    className="relative aspect-square w-full overflow-hidden rounded-xl bg-[#111116] ring-1 ring-white/[0.06] shadow-[0_14px_30px_-14px_rgba(0,0,0,0.85)]"
                  >
                    <button
                      type="button"
                      onClick={openDailyMix}
                      aria-label={`Open ${mix.title}`}
                      className="absolute inset-0 z-0 cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                    />
                    <div className="pointer-events-none relative z-10 h-full w-full">
                      {collage.length >= 4 ? (
                        <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-px bg-[#070709] transition-transform duration-300 group-hover:scale-[1.03]">
                          {collage.slice(0, 4).map((url, tileIdx) => (
                            <Artwork
                              key={`${mix.id}-tile-${tileIdx}`}
                              artwork={{
                                imageUrl: url,
                                palette: mix.artwork.palette,
                                motif: mix.artwork.motif,
                                monogram: mix.artwork.monogram,
                              }}
                              alt={`${mix.title} cover ${tileIdx + 1}`}
                              sizeClass="w-full h-full"
                              roundedClass="rounded-none"
                              targetPx={300}
                            />
                          ))}
                        </div>
                      ) : (
                        <div className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]">
                          <Artwork
                            artwork={mix.artwork}
                            alt={mix.title}
                            sizeClass="w-full h-full"
                            roundedClass="rounded-xl"
                          />
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (active) onTogglePlay();
                        else onPlayTrack(mix.tracks[0], mix.tracks, mix.title);
                      }}
                      aria-label={active ? `Pause ${mix.title}` : `Play ${mix.title}`}
                      className={`vesper-crimson-glow absolute right-3 bottom-3 z-20 flex h-10 w-10 items-center justify-center rounded-full transition-all duration-150 ${
                        active
                          ? 'bg-[#D01840] text-[#FCFCFC] opacity-100'
                          : 'translate-y-1 bg-[#D01840] text-[#FCFCFC] opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]'
                      }`}
                    >
                      {active ? (
                        <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={openDailyMix}
                    className="mt-2.5 truncate text-left font-display text-[14.5px] font-semibold text-[#FCFCFC] hover:text-[#F06078]"
                  >
                    {mix.title}
                  </button>
                  <div className="mt-0.5 line-clamp-1 text-left text-[12px] leading-snug text-[#7e7e8a]">
                    {(() => {
                      const chunks = mix.subtitle
                        .split(/\s*,\s*/)
                        .map((s) => s.trim())
                        .filter(Boolean);
                      const hasArtistChunk = chunks.some((part) =>
                        mix.tracks.some((t) => matchesArtistName(t.artist, part))
                      );
                      if (!hasArtistChunk) {
                        return (
                          <button
                            type="button"
                            onClick={openDailyMix}
                            className="cursor-pointer truncate text-left transition-colors hover:text-[#D8D8E0] hover:underline"
                          >
                            {mix.subtitle}
                          </button>
                        );
                      }
                      return chunks.map((part, pIdx) => {
                        const isArtistPart = mix.tracks.some((t) => matchesArtistName(t.artist, part));
                        return (
                          <span key={`${mix.id}-sub-${pIdx}`}>
                            {isArtistPart ? (
                              <button
                                type="button"
                                onClick={() => openArtist(part)}
                                className="cursor-pointer transition-colors hover:text-[#F06078] hover:underline"
                              >
                                {part}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={openDailyMix}
                                className="cursor-pointer transition-colors hover:text-[#D8D8E0] hover:underline"
                              >
                                {part}
                              </button>
                            )}
                            {pIdx < chunks.length - 1 && <span>, </span>}
                          </span>
                        );
                      });
                    })()}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 7. Browse by Mood */}
      <section aria-labelledby="heading-mood-browse">
        <div className="mb-3.5 flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.06]">
          <h2 id="heading-mood-browse" className="pb-2.5 font-display text-[20px] font-bold tracking-tight text-[#FCFCFC]">
            Moods
          </h2>
          <div className="no-scrollbar flex items-center gap-5 overflow-x-auto" role="tablist" aria-label="Filter tracks by mood">
            {MOOD_TABS.map((mood) => {
              const active = selectedMood === mood.id;
              return (
                <button
                  key={mood.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedMood(mood.id)}
                  className={`relative shrink-0 pb-2.5 text-[13px] font-medium transition-colors whitespace-nowrap ${
                    active ? 'text-[#FCFCFC]' : 'text-[#80808a] hover:text-[#FCFCFC]'
                  }`}
                >
                  {mood.label}
                  {active && (
                    <span
                      className="absolute right-0 bottom-[-1px] left-0 h-[2px] rounded-full bg-[#D01840]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-x-4 gap-y-0.5 sm:grid-cols-2 lg:grid-cols-4">
          {moodTracks.map((track) => {
            const isCurrent = currentTrackId === track.id;
            const active = isCurrent && isPlaying;
            return (
              <div
                key={track.id}
                className={`group flex items-center gap-3 rounded-lg p-2 transition-colors ${
                  isCurrent ? 'bg-[#1f1217]' : 'hover:bg-white/[0.045]'
                }`}
              >
                <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md">
                  <Artwork
                    artwork={track.artwork}
                    alt={track.title}
                    sizeClass="w-10 h-10"
                    roundedClass="rounded-md"
                  />
                  <button
                    type="button"
                    onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, moodTracks))}
                    aria-label={active ? `Pause ${track.title}` : `Play ${track.title}`}
                    className={`absolute inset-0 flex items-center justify-center bg-black/55 text-[#FCFCFC] transition-opacity ${
                      active
                        ? 'opacity-100'
                        : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                    }`}
                  >
                    {active ? (
                      <Pause className="h-3.5 w-3.5 fill-current text-[#F06078]" aria-hidden="true" />
                    ) : (
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, moodTracks))}
                    className={`block w-full truncate text-left text-[13px] font-medium ${
                      isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                    }`}
                  >
                    {formatDisplayTitle(track.title, track.artist)}
                  </button>
                  <div className="block max-w-full truncate text-left text-[11.5px] text-[#7e7e8a]">
                    <ArtistLinks artist={track.artist} onOpenArtist={openArtist} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 8. Personalized Artists (Borderless circular portraits directly on canvas) */}
      <section aria-labelledby="heading-home-artists">
        <h2 id="heading-home-artists" className="mb-4 font-display text-[20px] font-bold tracking-tight text-[#FCFCFC]">
          {tasteProfile.hasSignal ? 'Your Artists' : 'Popular Artists'}
        </h2>
        <div className="grid grid-cols-3 gap-4 sm:grid-cols-6">
          {personalizedArtists.map((name, idx) => {
            const hues = [
              'from-[#3a1220] to-[#170c12]',
              'from-[#241432] to-[#100c18]',
              'from-[#1c2330] to-[#0e1118]',
              'from-[#381818] to-[#160e0e]',
            ];
            const imageUrl = getResolvedArtistImage(name);
            return (
              <button
                key={name}
                type="button"
                onClick={() => onNavigate({ view: 'artist', artistName: name })}
                className="group flex flex-col items-center text-center"
              >
                <div className="relative aspect-square w-full max-w-[136px] overflow-hidden rounded-full bg-[#14141b] ring-1 ring-white/[0.08] shadow-[0_12px_28px_-10px_rgba(0,0,0,0.75)] transition-transform duration-200 group-hover:scale-[1.04] group-hover:ring-[#F06078]/40">
                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt={name}
                      loading="lazy"
                      onError={() =>
                        setFailedArtistImages((prev) => ({ ...prev, [name]: true }))
                      }
                      className="h-full w-full object-cover object-top"
                    />
                  ) : (
                    <span
                      className={`flex h-full w-full items-center justify-center bg-gradient-to-br ${hues[idx % hues.length]} font-display text-[20px] font-semibold tracking-wide text-[#FCFCFC] group-hover:text-[#F06078]`}
                      aria-hidden="true"
                    >
                      {getArtistInitials(name)}
                    </span>
                  )}
                </div>
                <span className="mt-2.5 w-full truncate text-[13px] font-medium text-[#D0D0D8] transition-colors group-hover:text-[#FCFCFC]">
                  {name}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Quiet single-line Unmatched banner (only when unmatched tracks exist) */}
      {unmatchedTracks.length > 0 && (
        <section
          aria-label="Unmatched tracks"
          className="flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.06] pt-6"
        >
          <div className="min-w-0">
            <p className="text-[14px] font-medium text-[#FCFCFC]">
              {unmatchedTracks.length} imported {unmatchedTracks.length === 1 ? 'track needs' : 'tracks need'} a playable match
            </p>
            <p className="mt-0.5 text-[12.5px] text-[#7e7e88]">
              Match them automatically against playable streams or review them manually in Library.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            {onAutoMatchAll && (
              <button
                type="button"
                disabled={matchingBusy}
                onClick={onAutoMatchAll}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-60 whitespace-nowrap"
              >
                {matchingBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {matchingBusy
                    ? `Matching ${autoMatchProgress?.done ?? 0}/${autoMatchProgress?.total ?? unmatchedTracks.length}…`
                    : 'Auto-Match All'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate({ view: 'library', sourceFilter: 'unmatched' })}
              className="inline-flex h-9 items-center rounded-full bg-white/[0.07] px-4 text-[12.5px] font-medium text-[#D8D8E0] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC] whitespace-nowrap"
            >
              Review
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
