import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Shuffle,
  Sparkles,
  X,
} from 'lucide-react';
import { HERO_BANNER_IMAGE } from '../data/mockCatalog';
import type { NavRoute, Playlist, Track } from '../types/music';
import { theAudioDbService } from '../services/theAudioDbService';
import { onlineStreamingService } from '../services/onlineStreamingService';
import { youtubeService } from '../services/youtubeService';
import { buildDailyMixes, filterTracksByMood, MOOD_TABS, type MoodId } from '../utils/mixGenerator';
import { formatDisplayArtist, formatDisplayTitle, formatTime, normalizeText } from '../utils/formatters';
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
  buildTasteDiscoveryQueries,
  buildTasteProfile,
  extractRelatedArtistNames,
  formatPlaylistSpotlightSubtitle,
  getPersonalizedArtists,
  getTasteRecommendations,
  scoreTrackForTaste,
} from '../utils/taste';
import { Artwork } from './Artwork';
import { isArtistBlocked, type VibeBoostEntry } from '../utils/playbackTools';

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
  onRemoveRecentTrack?: (trackId: string) => void;
  onClearRecentTracks?: () => void;
  onDismissHomeTrack?: (track: Track) => void;
  onDeletePlaylist?: (playlistId: string) => void;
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
  onRemoveRecentTrack,
  onClearRecentTracks,
  onDismissHomeTrack,
  onDeletePlaylist,
}: HomeViewProps) {
  const [selectedMood, setSelectedMood] = useState<MoodId>('all');
  const [artistImages, setArtistImages] = useState<Record<string, string>>({});
  const [failedArtistImages, setFailedArtistImages] = useState<Record<string, boolean>>({});
  const [tasteOnlineTracks, setTasteOnlineTracks] = useState<Track[]>([]);
  const [tasteLoading, setTasteLoading] = useState(false);
  const [heroPlaylistIdx, setHeroPlaylistIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [mixData, setMixData] = useState<Record<string, MixCardData>>({});
  const [loadingMixArtist, setLoadingMixArtist] = useState<string | null>(null);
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
    personalizedArtists.forEach((name) => {
      if (artistImages[name] || failedArtistImages[name]) return;
      const norm = normalizeText(name);
      // 1. Official Deezer artist portrait (highest hit rate for real global artists)
      fetchArtistPortrait(name)
        .then((deezerUrl) => {
          if (controller.signal.aborted) return;
          if (deezerUrl) {
            setArtistImages((prev) => (prev[name] === deezerUrl ? prev : { ...prev, [name]: deezerUrl }));
            return;
          }
          // 2. Fallback to TheAudioDB
          return theAudioDbService.fetchArtistProfile(name, controller.signal).then(({ artist }) => {
            if (controller.signal.aborted) return;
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
          // Keep subtle initials fallback if no portrait exists
        });
    });
    return () => controller.abort();
  }, [personalizedArtists, artistImages, failedArtistImages, tracks]);

  // Fetch real related artists & playable mixes for the personalized "Mixes For You" cards
  useEffect(() => {
    const controller = new AbortController();
    const toFetch = personalizedArtists.filter((name) => !mixFetchedRef.current.has(name));
    if (toFetch.length === 0) return () => controller.abort();

    const ensurePortrait = (artistName: string) => {
      if (!artistName || portraitAttemptedRef.current.has(artistName)) return;
      portraitAttemptedRef.current.add(artistName);
      fetchArtistPortrait(artistName)
        .then((url) => {
          if (controller.signal.aborted || !url) return;
          setArtistImages((prev) => (prev[artistName] ? prev : { ...prev, [artistName]: url }));
        })
        .catch(() => {
          // Keep clean initials fallback
        });
    };

    const run = async () => {
      // Process 3 artists at a time so Mixes For You populates quickly without flooding the proxy
      for (let i = 0; i < toFetch.length; i += 3) {
        if (controller.signal.aborted) return;
        const batch = toFetch.slice(i, i + 3);
        batch.forEach((name) => mixFetchedRef.current.add(name));
        await Promise.all(
          batch.map(async (artist) => {
            try {
              const res = await youtubeService.fetchSimilarTracks(
                { artist, limit: 12 },
                controller.signal
              );
              if (controller.signal.aborted) return;
              const playable = res.tracks.filter((t) => t.playable && t.source !== 'radio' && !t.isLive);
              const relatedArtists = extractRelatedArtistNames(artist, playable, 3);
              setMixData((prev) => ({
                ...prev,
                [artist]: { relatedArtists, tracks: playable },
              }));
              relatedArtists.slice(0, 2).forEach(ensurePortrait);
            } catch {
              // Silent fallback; click still fetches live on demand
            }
          })
        );
      }
    };

    void run();
    return () => controller.abort();
  }, [personalizedArtists]);

  const handlePlayArtistMix = useCallback(
    async (artist: string) => {
      const existing = (mixData[artist]?.tracks ?? []).filter(
        (t) =>
          !blockedTrackIds?.has(t.id) &&
          !(blockedArtistKeys && isArtistBlocked(t.artist, blockedArtistKeys))
      );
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
        const res = await youtubeService.fetchSimilarTracks({ artist, limit: 16 });
        let mixTracks = res.tracks.filter(
          (t) =>
            t.playable &&
            t.source !== 'radio' &&
            !t.isLive &&
            !blockedTrackIds?.has(t.id) &&
            !(blockedArtistKeys && isArtistBlocked(t.artist, blockedArtistKeys))
        );
        if (mixTracks.length === 0) {
          const fallback = await onlineStreamingService.searchWithFallback(artist, 12);
          mixTracks = fallback.tracks.filter(
            (t) =>
              t.playable &&
              t.source !== 'radio' &&
              !t.isLive &&
              !blockedTrackIds?.has(t.id) &&
              !(blockedArtistKeys && isArtistBlocked(t.artist, blockedArtistKeys))
          );
        }
        if (mixTracks.length > 0) {
          const relatedArtists = extractRelatedArtistNames(artist, mixTracks, 3);
          setMixData((prev) => ({
            ...prev,
            [artist]: { relatedArtists, tracks: mixTracks },
          }));
          onAddOnlineTracks?.(mixTracks);
          onPlayTrack(mixTracks[0], mixTracks, `${artist} Mix`);
        }
      } finally {
        setLoadingMixArtist((prev) => (prev === artist ? null : prev));
      }
    },
    [mixData, blockedTrackIds, blockedArtistKeys, currentTrackId, isPlaying, onTogglePlay, onAddOnlineTracks, onPlayTrack]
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
        formatDisplayArtist(t.artist).split(/\s*(?:,|\bfeat\.?|\bft\.?)\s*/i)[0] || t.artist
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

  return (
    <div className="vesper-view-enter mx-auto max-w-[1220px] min-w-0 space-y-6 overflow-x-clip px-5 py-5 pb-6 xl:px-6">
      {/* 1. Compact Flat Obsidian Hero Banner */}
      {activeSpotlightPlaylist ? (
        <section
          aria-label="Your playlists spotlight"
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          onFocusCapture={() => setHeroPaused(true)}
          onBlurCapture={() => setHeroPaused(false)}
          className="relative overflow-hidden rounded-2xl border border-white/[0.07] bg-[#0e0e13] px-5 py-4"
        >
          <div
            key={`slide-${activeSpotlightPlaylist.id}`}
            className="vesper-view-enter flex flex-wrap items-center justify-between gap-4"
          >
            <div className="flex min-w-0 flex-1 items-center gap-4">
              <button
                type="button"
                onClick={() => onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id })}
                aria-label={`Open ${activeSpotlightPlaylist.name}`}
                className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#14141b] shadow-md transition-transform duration-150 hover:scale-[1.03] sm:h-24 sm:w-24"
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
                />
              </button>

              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] font-medium text-[#9898a2]">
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
                      <span className="tabular-nums">{formatTime(activeSpotlightDurationSec)}</span>
                    </>
                  )}
                </p>

                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id })}
                  className="mt-0.5 block max-w-full text-left focus-visible:outline-2 focus-visible:outline-[#F06078]"
                >
                  <h1 className="truncate font-display text-[21px] leading-tight font-bold tracking-tight text-[#FCFCFC] transition-colors hover:text-[#F06078] sm:text-[24px]">
                    {activeSpotlightPlaylist.name}
                  </h1>
                </button>

                {activeSpotlightSubtitle && (
                  <p className="mt-0.5 truncate text-[12.5px] text-[#8a8a94]">
                    {activeSpotlightSubtitle}
                  </p>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={activeSpotlightTracks.length === 0}
                    onClick={() => {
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
                    className="vesper-crimson-glow inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-all duration-150 hover:bg-[#F06078] hover:text-[#070709] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                  >
                    {activeSpotlightPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    )}
                    <span>{activeSpotlightPlaying ? 'Pause' : 'Play Now'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (activeSpotlightPlayable.length > 1) {
                        onSmartShufflePlay(activeSpotlightPlayable);
                      } else if (activeSpotlightTracks.length > 0) {
                        const first = activeSpotlightPlayable[0] ?? activeSpotlightTracks[0];
                        onPlayTrack(first, activeSpotlightTracks, activeSpotlightPlaylist.name);
                      } else {
                        onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id });
                      }
                    }}
                    className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[#1a1a22] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#272731] whitespace-nowrap"
                  >
                    <Shuffle className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                    <span>Shuffle</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id })}
                    className="inline-flex h-8.5 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
                  >
                    <span>Open</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>

            {showcasePlaylists.length > 1 && (
              <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-center">
                <button
                  type="button"
                  aria-label="Previous playlist"
                  onClick={() =>
                    setHeroPlaylistIdx(
                      (prev) => (prev - 1 + showcasePlaylists.length) % showcasePlaylists.length
                    )
                  }
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.08] bg-[#16161d] text-[#FCFCFC]/90 transition-colors hover:bg-[#23232c] hover:text-[#FCFCFC]"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <span className="min-w-[36px] text-center font-mono text-[11.5px] font-medium text-[#9898a2] tabular-nums">
                  {heroPlaylistIdx + 1}/{showcasePlaylists.length}
                </span>
                <button
                  type="button"
                  aria-label="Next playlist"
                  onClick={() =>
                    setHeroPlaylistIdx((prev) => (prev + 1) % showcasePlaylists.length)
                  }
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.08] bg-[#16161d] text-[#FCFCFC]/90 transition-colors hover:bg-[#23232c] hover:text-[#FCFCFC]"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </section>
      ) : heroTrack ? (
        <section
          aria-label="Featured track"
          className="relative overflow-hidden rounded-2xl border border-white/[0.07] bg-[#0e0e13] px-5 py-4"
        >
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() =>
                currentTrackId === heroTrack.id
                  ? onTogglePlay()
                  : onPlayTrack(heroTrack, playableCatalog)
              }
              aria-label={heroActive ? `Pause ${heroTrack.title}` : `Play ${heroTrack.title}`}
              className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#14141b] shadow-md transition-transform duration-150 hover:scale-[1.03] sm:h-24 sm:w-24"
            >
              <img
                src={heroImageUrl}
                alt={heroTrack.artwork.imageUrl ? `${heroTrack.title} cover art` : 'Featured track cover'}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </button>

            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] font-medium text-[#9898a2]">
                <span className="text-[#F06078]">Featured</span>
                {heroTrack.year && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span className="tabular-nums">{heroTrack.year}</span>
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
                    <span className="text-[#80808a]">Refreshing…</span>
                  </>
                )}
                {liveStatus === 'offline' && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span className="text-[#80808a]">Offline library</span>
                  </>
                )}
              </p>

              <h1 className="mt-0.5 truncate font-display text-[21px] leading-tight font-bold tracking-tight text-[#FCFCFC] sm:text-[24px]">
                {formatDisplayTitle(heroTrack.title, heroTrack.artist)}
              </h1>
              <p className="mt-0.5 truncate text-[12.5px] text-[#8a8a94]">
                {formatDisplayArtist(heroTrack.artist)}
                {heroTrack.album && !/^youtube music$/i.test(heroTrack.album) ? ` · ${heroTrack.album}` : ''}
              </p>

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    currentTrackId === heroTrack.id
                      ? onTogglePlay()
                      : onPlayTrack(heroTrack, playableCatalog)
                  }
                  className="vesper-crimson-glow inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-all duration-150 hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap"
                >
                  {heroActive ? (
                    <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  )}
                  <span>{heroActive ? 'Pause' : 'Play Now'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onSmartShufflePlay(playableCatalog)}
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[#1a1a22] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#272731] whitespace-nowrap"
                >
                  <Shuffle className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                  <span>Shuffle</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {/* 2. Recently Played */}
      {recentTracks.length > 0 && (
        <section aria-labelledby="heading-recently-played">
          <div className="mb-3 flex items-end justify-between gap-2">
            <h2 id="heading-recently-played" className="font-display text-[19px] font-semibold tracking-tight text-[#FCFCFC]">
              Recently Played
            </h2>
            <div className="flex items-center gap-3">
              {onClearRecentTracks && (
                <button
                  type="button"
                  onClick={onClearRecentTracks}
                  className="text-[12px] font-medium text-[#80808a] transition-colors hover:text-[#F06078] whitespace-nowrap"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate({ view: 'library', sourceFilter: 'recent' })}
                className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#9898a2] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <span>See all</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {recentTracks.map((track) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              const displayTitle = formatDisplayTitle(track.title, track.artist);
              return (
                <div
                  key={track.id}
                  className={`group flex items-center gap-2.5 overflow-hidden rounded-xl pr-2 transition-colors duration-150 ${
                    isCurrent
                      ? 'bg-[#1f1318]'
                      : 'bg-[#111116] hover:bg-[#191921]'
                  }`}
                >
                  <div className="relative h-12 w-12 shrink-0 overflow-hidden bg-[#181820]">
                    <Artwork
                      artwork={track.artwork}
                      alt={displayTitle}
                      sizeClass="w-12 h-12"
                      roundedClass="rounded-none"
                    />
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, recentTracks))}
                      aria-label={active ? `Pause ${displayTitle}` : `Play ${displayTitle}`}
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
                      className={`block w-full truncate text-left text-[13px] font-semibold transition-colors ${
                        isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                      }`}
                    >
                      {displayTitle}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                      className="block max-w-full truncate text-left text-[11.5px] text-[#7e7e88] hover:text-[#B8B8C0]"
                    >
                      {formatDisplayArtist(track.artist)}
                    </button>
                  </div>
                  {onRemoveRecentTrack && (
                    <button
                      type="button"
                      onClick={() => onRemoveRecentTrack(track.id)}
                      aria-label={`Remove ${displayTitle} from recently played`}
                      title="Remove from recently played"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#707078] opacity-0 transition-all group-hover:opacity-100 group-focus-within:opacity-100 hover:bg-white/10 hover:text-[#FCFCFC] focus-visible:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 2.1. Your Playlists (Quick clickable shelf) */}
      {playlists.length > 0 && (
        <section aria-labelledby="heading-your-playlists">
          <div className="mb-3 flex items-end justify-between gap-2">
            <h2 id="heading-your-playlists" className="font-display text-[19px] font-semibold tracking-tight text-[#FCFCFC]">
              Your Playlists
            </h2>
            <span className="font-mono text-[12px] text-[#7e7e88] tabular-nums">
              {playlists.length} {playlists.length === 1 ? 'playlist' : 'playlists'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {playlists.slice(0, 6).map((pl) => {
              const plTracks = pl.trackIds
                .map((id) => trackById.get(id))
                .filter((t): t is Track => Boolean(t && t.playable));
              const first = plTracks[0];
              const plActive = Boolean(first && currentTrackId && plTracks.some((t) => t.id === currentTrackId) && isPlaying);
              const plCover =
                pl.artwork?.imageUrl ??
                plTracks.find((t) => t.artwork?.imageUrl && !isVideoThumbnailUrl(t.artwork.imageUrl))?.artwork?.imageUrl ??
                plTracks.find((t) => t.artwork?.imageUrl)?.artwork?.imageUrl;

              return (
                <div
                  key={pl.id}
                  className="vesper-card-lift group relative flex min-w-0 flex-col rounded-xl bg-[#0e0e13] p-2 transition-colors hover:bg-[#17171f]"
                >
                  <button
                    type="button"
                    onClick={() => onNavigate({ view: 'playlist', playlistId: pl.id })}
                    aria-label={`Open playlist ${pl.name}`}
                    className="flex min-w-0 flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F06078]"
                  >
                    <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#16161c]">
                      <Artwork
                        artwork={plCover ? { ...pl.artwork, imageUrl: plCover } : pl.artwork}
                        alt={pl.name}
                        sizeClass="w-full h-full"
                        roundedClass="rounded-lg"
                      />
                    </div>
                    <span className="mt-2 truncate font-display text-[13px] font-semibold text-[#FCFCFC] transition-colors group-hover:text-[#F06078]">
                      {pl.name}
                    </span>
                    <span className="mt-0.5 truncate text-[11.5px] text-[#7e7e88] tabular-nums">
                      {pl.trackIds.length} {pl.trackIds.length === 1 ? 'song' : 'songs'}
                    </span>
                  </button>

                  {onDeletePlaylist && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeletePlaylist(pl.id);
                      }}
                      aria-label={`Remove playlist ${pl.name}`}
                      title="Remove playlist"
                      className="absolute top-3.5 left-3.5 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/70 text-[#FCFCFC] opacity-0 backdrop-blur-sm transition-all group-hover:opacity-100 group-focus-within:opacity-100 hover:border-[#F85038]/60 hover:bg-[#D01840] focus-visible:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}

                  {first && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (plActive) onTogglePlay();
                        else onPlayTrack(first, plTracks, pl.name);
                      }}
                      aria-label={plActive ? `Pause ${pl.name}` : `Play ${pl.name}`}
                      className={`vesper-crimson-glow absolute right-3.5 bottom-[54px] z-10 flex h-8 w-8 items-center justify-center rounded-full transition-all duration-150 ${
                        plActive
                          ? 'bg-[#D01840] text-[#FCFCFC] opacity-100'
                          : 'translate-y-1 bg-[#D01840] text-[#FCFCFC] opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]'
                      }`}
                    >
                      {plActive ? (
                        <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 2.2. Mixes For You (Spotify-inspired duotone artist mixes powered by real related songs) */}
      {personalizedArtists.length > 0 && (
        <section aria-labelledby="heading-mixes-for-you">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div className="min-w-0">
              <p className="mb-0.5 text-[12px] font-medium text-[#80808a]">
                {tasteProfile.hasSignal
                  ? 'Non-stop music tuned to your favorite songs and artists'
                  : 'Curated artist mixes to start listening'}
              </p>
              <h2
                id="heading-mixes-for-you"
                className="font-display text-[22px] font-bold tracking-tight text-[#FCFCFC]"
              >
                Mixes For You
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <div className="hidden items-center gap-1 sm:flex">
                <button
                  type="button"
                  onClick={() => scrollMixRail(-1)}
                  aria-label="Scroll mixes left"
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.08] bg-[#131319] text-[#B8B8C0] transition-colors hover:bg-[#1e1e26] hover:text-[#FCFCFC]"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollMixRail(1)}
                  aria-label="Scroll mixes right"
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.08] bg-[#131319] text-[#B8B8C0] transition-colors hover:bg-[#1e1e26] hover:text-[#FCFCFC]"
                >
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => onNavigate({ view: 'explore' })}
                className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#9898a2] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <span>See all</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div ref={mixRailRef} className="no-scrollbar flex gap-3.5 overflow-x-auto pb-1">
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

              const centerImg = !failedArtistImages[artist] ? artistImages[artist] : undefined;
              const leftImg = leftArtist && !failedArtistImages[leftArtist] ? artistImages[leftArtist] : undefined;
              const rightImg = rightArtist && !failedArtistImages[rightArtist] ? artistImages[rightArtist] : undefined;

              const subtitle =
                buildArtistMixSubtitle(artist, related) ||
                (tasteProfile.topGenres[idx % Math.max(1, tasteProfile.topGenres.length)]
                  ? `${tasteProfile.topGenres[idx % tasteProfile.topGenres.length]} & similar`
                  : 'Similar tracks & vibes');

              return (
                <div key={`mix-${artist}`} className="group flex w-[152px] shrink-0 flex-col sm:w-[160px]">
                  <button
                    type="button"
                    aria-label={isMixPlaying ? `Pause ${artist} Mix` : `Play ${artist} Mix`}
                    onClick={() => void handlePlayArtistMix(artist)}
                    className="vesper-card-lift relative flex aspect-square w-full cursor-pointer flex-col justify-between overflow-hidden rounded-xl border border-white/[0.08] p-2.5 text-left text-[#FCFCFC] select-none transition-colors hover:border-[#F06078]/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F06078]"
                    style={{ background: palette.gradient }}
                  >
                    {/* Card top brand + MIX label */}
                    <span className="relative z-10 flex w-full items-center justify-between">
                      <VesperMixMark color={palette.mark} />
                      <span className="text-[10px] font-bold tracking-[0.16em] text-[#FCFCFC]/75 uppercase">
                        MIX
                      </span>
                    </span>

                    {/* 3 overlapping circular portraits */}
                    <span className="relative flex w-full flex-1 items-center justify-center py-0.5">
                      {/* Soft ambient bloom behind center portrait */}
                      <span
                        className="pointer-events-none absolute h-16 w-16 rounded-full opacity-25 blur-xl"
                        style={{ backgroundColor: palette.mark }}
                        aria-hidden="true"
                      />

                      {/* Left flanking portrait */}
                      <span
                        className="relative -mr-3.5 h-11 w-11 shrink-0 overflow-hidden rounded-full bg-[#16161d] shadow-md transition-transform duration-300 group-hover:-translate-x-1"
                        style={{ boxShadow: `0 0 0 2px ${palette.ring}` }}
                      >
                        {leftImg ? (
                          <img
                            src={leftImg}
                            alt={leftArtist || ''}
                            loading="lazy"
                            onError={() =>
                              leftArtist && setFailedArtistImages((prev) => ({ ...prev, [leftArtist]: true }))
                            }
                            className="h-full w-full object-cover object-top"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center bg-[#181820] text-[10px] font-bold text-[#FCFCFC]/85">
                            {leftArtist ? getArtistInitials(leftArtist) : ''}
                          </span>
                        )}
                      </span>

                      {/* Center seed artist portrait */}
                      <span
                        className="relative z-10 h-[72px] w-[72px] shrink-0 overflow-hidden rounded-full bg-[#14141a] transition-transform duration-300 group-hover:scale-105"
                        style={{ boxShadow: `0 0 0 2.5px ${palette.ring}, 0 10px 22px rgba(0,0,0,0.55)` }}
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
                          <span className="flex h-full w-full items-center justify-center bg-[#14141a] font-display text-[16px] font-bold text-[#FCFCFC]">
                            {getArtistInitials(artist)}
                          </span>
                        )}
                      </span>

                      {/* Right flanking portrait */}
                      <span
                        className="relative -ml-3.5 h-11 w-11 shrink-0 overflow-hidden rounded-full bg-[#16161d] shadow-md transition-transform duration-300 group-hover:translate-x-1"
                        style={{ boxShadow: `0 0 0 2px ${palette.ring}` }}
                      >
                        {rightImg ? (
                          <img
                            src={rightImg}
                            alt={rightArtist || ''}
                            loading="lazy"
                            onError={() =>
                              rightArtist && setFailedArtistImages((prev) => ({ ...prev, [rightArtist]: true }))
                            }
                            className="h-full w-full object-cover object-top"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center bg-[#181820] text-[10px] font-bold text-[#FCFCFC]/85">
                            {rightArtist ? getArtistInitials(rightArtist) : ''}
                          </span>
                        )}
                      </span>
                    </span>

                    {/* Bottom bold artist title */}
                    <span className="relative z-10 flex w-full items-end justify-between gap-2">
                      <span className="truncate font-display text-[16px] leading-[1.1] font-bold tracking-tight text-[#FCFCFC]">
                        {artist}
                      </span>
                    </span>

                    {/* Floating hover/active play control */}
                    <span
                      className={`vesper-crimson-glow absolute right-2.5 bottom-2.5 z-20 flex h-9 w-9 items-center justify-center rounded-full transition-all duration-150 ${
                        isMixPlaying || isMixLoading
                          ? 'translate-y-0 bg-[#D01840] text-[#FCFCFC] opacity-100'
                          : 'translate-y-1 bg-[#D01840] text-[#FCFCFC] opacity-0 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]'
                      }`}
                      aria-hidden="true"
                    >
                      {isMixLoading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : isMixPlaying ? (
                        <Pause className="h-4 w-4 fill-current" />
                      ) : (
                        <Play className="ml-0.5 h-4 w-4 fill-current" />
                      )}
                    </span>
                  </button>

                  {/* Clickable related artist names beneath card */}
                  <div className="mt-2 line-clamp-2 text-left text-[12px] leading-snug text-[#8c8c96]">
                    {related.length > 0 ? (
                      <>
                        <span>With </span>
                        {related.slice(0, 3).map((relName, relIdx) => (
                          <span key={`${artist}-${relName}`}>
                            <button
                              type="button"
                              onClick={() => onNavigate({ view: 'artist', artistName: relName })}
                              className="transition-colors hover:text-[#F06078] hover:underline"
                            >
                              {relName}
                            </button>
                            {relIdx < Math.min(related.length, 3) - 1 && <span>, </span>}
                          </span>
                        ))}
                        {related.length >= 3 && <span> and more</span>}
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onNavigate({ view: 'artist', artistName: artist })}
                        className="transition-colors hover:text-[#D8D8E0] hover:underline"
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

      {/* 2.5. Picked For Your Taste (live matching + local taste ranker) */}
      {forYourTasteTracks.length > 0 && (
        <section aria-labelledby="heading-for-your-taste">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div className="min-w-0">
              <h2 id="heading-for-your-taste" className="font-display text-[20px] font-semibold tracking-tight text-[#FCFCFC]">
                Picked For You
              </h2>
              <p className="mt-0.5 truncate text-[12.5px] text-[#7e7e88]">
                {tasteProfile.summaryLabel}
              </p>
            </div>
            <div className="flex items-center gap-3">
              {tasteProfile.hasSignal && (
                <button
                  type="button"
                  disabled={tasteLoading}
                  onClick={() => void fetchTasteDiscoveries(true)}
                  className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#9898a2] transition-colors hover:text-[#FCFCFC] disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${tasteLoading ? 'animate-spin text-[#F06078]' : ''}`} aria-hidden="true" />
                  <span>{tasteLoading ? 'Tuning…' : 'Refresh'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate({ view: 'explore' })}
                className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#9898a2] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <span>See more</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {forYourTasteTracks.slice(0, 6).map((track) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              const displayTitle = formatDisplayTitle(track.title, track.artist);
              const displayArtist = formatDisplayArtist(track.artist);
              return (
                <div
                  key={track.id}
                  className="vesper-card-lift group flex min-w-0 flex-col rounded-xl bg-[#0e0e13] p-2 transition-colors hover:bg-[#17171f]"
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#16161c]">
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
                        roundedClass="rounded-lg"
                      />
                    </button>
                    {onDismissHomeTrack && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDismissHomeTrack(track);
                        }}
                        title="Remove from Home"
                        aria-label={`Remove ${displayTitle}`}
                        className="absolute top-2 left-2 flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/70 text-[#FCFCFC] opacity-0 backdrop-blur-sm transition-all duration-150 group-hover:opacity-100 group-focus-within:opacity-100 hover:border-[#F85038]/60 hover:bg-[#D01840] focus-visible:opacity-100"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                    {onMoreLikeThis && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onMoreLikeThis(track);
                        }}
                        title="More like this vibe"
                        aria-label={`Play and show more songs like ${displayTitle}`}
                        className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/65 text-[#FCFCFC] opacity-0 backdrop-blur-sm transition-all duration-150 group-hover:opacity-100 focus-visible:opacity-100 hover:border-[#F06078]/60 hover:bg-[#D01840]"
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
                      className={`vesper-crimson-glow absolute right-2 bottom-2 flex h-8 w-8 items-center justify-center rounded-full transition-all duration-150 ${
                        active
                          ? 'bg-[#D01840] text-[#FCFCFC] opacity-100'
                          : 'translate-y-1 bg-[#D01840] text-[#FCFCFC] opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]'
                      }`}
                    >
                      {active ? (
                        <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      isCurrent ? onTogglePlay() : onPlayTrack(track, forYourTasteTracks, 'Picked For You')
                    }
                    className={`mt-2 truncate text-left font-display text-[13px] font-semibold transition-colors hover:text-[#F06078] ${
                      isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                    }`}
                  >
                    {displayTitle}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                    className="mt-0.5 truncate text-left text-[11.5px] text-[#7e7e88] hover:text-[#B8B8C0]"
                  >
                    {displayArtist}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Made For You (Daily Mixes) */}
      {dailyMixes.length > 0 && (
        <section aria-labelledby="heading-made-for-you">
          <div className="mb-3.5 flex items-end justify-between">
            <h2 id="heading-made-for-you" className="font-display text-[19px] font-semibold tracking-tight text-[#FCFCFC]">
              Made For You
            </h2>
            {playlists.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate({ view: 'playlist', playlistId: playlists[0].id })}
                className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#9898a2] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <span className="max-w-[180px] truncate">{playlists[0].name}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {dailyMixes.map((mix) => {
              const isMixCurrent = mix.tracks.some((t) => t.id === currentTrackId);
              const active = isMixCurrent && isPlaying;
              const collage = mix.collageUrls ?? [];
              return (
                <div
                  key={mix.id}
                  className="vesper-card-lift group flex min-w-0 flex-col rounded-xl bg-[#0e0e13] p-2 transition-colors hover:bg-[#17171f]"
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#14141a]">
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
                          roundedClass="rounded-lg"
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (active) onTogglePlay();
                        else onPlayTrack(mix.tracks[0], mix.tracks);
                      }}
                      aria-label={active ? `Pause ${mix.title}` : `Play ${mix.title}`}
                      className={`vesper-crimson-glow absolute right-2 bottom-2 flex h-8 w-8 items-center justify-center rounded-full transition-all duration-150 ${
                        active
                          ? 'bg-[#D01840] text-[#FCFCFC] opacity-100'
                          : 'translate-y-1 bg-[#D01840] text-[#FCFCFC] opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]'
                      }`}
                    >
                      {active ? (
                        <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPlayTrack(mix.tracks[0], mix.tracks)}
                    className="mt-2 truncate text-left font-display text-[13px] font-semibold text-[#FCFCFC] hover:text-[#F06078]"
                  >
                    {mix.title}
                  </button>
                  <p className="mt-0.5 line-clamp-1 text-[11.5px] leading-snug text-[#7e7e88]">
                    {mix.subtitle}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. Trending Now (Single Unified Shelf) */}
      {trendingTracks.length > 0 && (
        <section aria-labelledby="heading-trending-now">
          <div className="mb-3.5 flex items-end justify-between">
            <h2 id="heading-trending-now" className="font-display text-[19px] font-semibold tracking-tight text-[#FCFCFC]">
              Trending Now
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'explore' })}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#9898a2] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <span>Explore all</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {trendingTracks.slice(0, 6).map((track) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              const displayTitle = formatDisplayTitle(track.title, track.artist);
              return (
                <div
                  key={track.id}
                  className="vesper-card-lift group flex min-w-0 flex-col rounded-xl bg-[#0e0e13] p-2 transition-colors hover:bg-[#17171f]"
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#16161c]">
                    <div className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]">
                      <Artwork
                        artwork={track.artwork}
                        alt={displayTitle}
                        sizeClass="w-full h-full"
                        roundedClass="rounded-lg"
                      />
                    </div>
                    {onDismissHomeTrack && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDismissHomeTrack(track);
                        }}
                        title="Remove from Home"
                        aria-label={`Remove ${displayTitle}`}
                        className="absolute top-2 left-2 flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/70 text-[#FCFCFC] opacity-0 backdrop-blur-sm transition-all duration-150 group-hover:opacity-100 group-focus-within:opacity-100 hover:border-[#F85038]/60 hover:bg-[#D01840] focus-visible:opacity-100"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, trendingTracks))}
                      aria-label={active ? `Pause ${displayTitle}` : `Play ${displayTitle}`}
                      className={`vesper-crimson-glow absolute right-2 bottom-2 flex h-8 w-8 items-center justify-center rounded-full transition-all duration-150 ${
                        active
                          ? 'bg-[#D01840] text-[#FCFCFC] opacity-100'
                          : 'translate-y-1 bg-[#D01840] text-[#FCFCFC] opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]'
                      }`}
                    >
                      {active ? (
                        <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, trendingTracks))}
                    className={`mt-2 truncate text-left font-display text-[13px] font-semibold transition-colors hover:text-[#F06078] ${
                      isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                    }`}
                  >
                    {displayTitle}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                    className="mt-0.5 truncate text-left text-[11.5px] text-[#7e7e88] hover:text-[#B8B8C0]"
                  >
                    {formatDisplayArtist(track.artist)}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 5. Browse by Mood & Popular Artists */}
      <section aria-labelledby="heading-mood-browse" className="space-y-5">
        <div>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.06]">
            <h2 id="heading-mood-browse" className="pb-2.5 font-display text-[20px] font-semibold tracking-tight text-[#FCFCFC]">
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

          <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-4">
            {moodTracks.map((track) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              return (
                <div
                  key={track.id}
                  className={`group flex items-center gap-3 rounded-lg p-2 transition-colors ${
                    isCurrent ? 'bg-[#1f1318]' : 'hover:bg-[#14141b]'
                  }`}
                >
                  <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md">
                    <Artwork
                      artwork={track.artwork}
                      alt={track.title}
                      sizeClass="w-11 h-11"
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
                    <button
                      type="button"
                      onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                      className="block max-w-full truncate text-left text-[11.5px] text-[#7e7e88] hover:text-[#B8B8C0]"
                    >
                      {formatDisplayArtist(track.artist)}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Personalized Artists row */}
        <div>
          <h2 className="mb-3 font-display text-[20px] font-semibold tracking-tight text-[#FCFCFC]">
            {tasteProfile.hasSignal ? 'Your Artists' : 'Popular Artists'}
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {personalizedArtists.map((name, idx) => {
              const hues = [
                'from-[#3a1220] to-[#170c12]',
                'from-[#241432] to-[#100c18]',
                'from-[#1c2330] to-[#0e1118]',
                'from-[#381818] to-[#160e0e]',
              ];
              const imageUrl = !failedArtistImages[name] ? artistImages[name] : undefined;
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => onNavigate({ view: 'artist', artistName: name })}
                  className="group flex flex-col items-center rounded-xl bg-[#0e0e13] p-2.5 text-center transition-colors hover:bg-[#17171f]"
                >
                  <div className="relative aspect-square w-full max-w-[132px] overflow-hidden rounded-full bg-[#16161d] shadow-[0_8px_22px_rgba(0,0,0,0.5)] transition-transform duration-200 group-hover:scale-[1.04]">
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
                  <span className="mt-2.5 w-full truncate text-[13px] font-medium text-[#D8D8E0] group-hover:text-[#FCFCFC]">
                    {name}
                  </span>
                </button>
              );
            })}
          </div>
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
              className="inline-flex h-9 items-center rounded-full bg-[#16161d] px-4 text-[12.5px] font-medium text-[#D8D8E0] transition-colors hover:bg-[#23232c] hover:text-[#FCFCFC] whitespace-nowrap"
            >
              Review
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
