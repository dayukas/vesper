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
} from 'lucide-react';
import { HERO_BANNER_IMAGE } from '../data/mockCatalog';
import type { NavRoute, Playlist, Track } from '../types/music';
import { theAudioDbService } from '../services/theAudioDbService';
import { onlineStreamingService } from '../services/onlineStreamingService';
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
  buildTasteDiscoveryQueries,
  buildTasteProfile,
  getPersonalizedArtists,
  getTasteRecommendations,
  scoreTrackForTaste,
} from '../utils/taste';
import { Artwork } from './Artwork';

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
}: HomeViewProps) {
  const [selectedMood, setSelectedMood] = useState<MoodId>('all');
  const [artistImages, setArtistImages] = useState<Record<string, string>>({});
  const [failedArtistImages, setFailedArtistImages] = useState<Record<string, boolean>>({});
  const [tasteOnlineTracks, setTasteOnlineTracks] = useState<Track[]>([]);
  const [tasteLoading, setTasteLoading] = useState(false);
  const [heroPlaylistIdx, setHeroPlaylistIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const fetchedSignatureRef = useRef<string>('');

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
    () => buildTasteProfile(tracks, likedTrackIds, recentIds, followedArtists, playlists, playCounts),
    [tracks, likedTrackIds, recentIds, followedArtists, playlists, playCounts]
  );

  const personalizedArtists = useMemo(
    () => getPersonalizedArtists(tasteProfile, POPULAR_ARTISTS, 6),
    [tasteProfile]
  );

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
        (t) => t.source !== 'radio' && !isJunkHomeTrack(t) && (!useRealOnly || !isDemoSeedTrack(t))
      ),
    [mergedTracks, useRealOnly]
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
    const seenCore = new Set<string>();
    for (const t of ranked) {
      const ck = getCoreTrackKey(t);
      if (ck !== '::' && seenCore.has(ck)) continue;
      if (ck !== '::') seenCore.add(ck);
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

  return (
    <div className="vesper-view-enter mx-auto max-w-[1220px] min-w-0 space-y-10 overflow-x-clip px-5 py-6 pb-14 xl:px-6">
      {/* 1. Hero Banner: User Playlist Spotlight (1 playlist = static; multiple = cycle one by one) */}
      {activeSpotlightPlaylist ? (
        <section
          aria-label="Your playlists spotlight"
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          onFocusCapture={() => setHeroPaused(true)}
          onBlurCapture={() => setHeroPaused(false)}
          className="group relative min-h-[224px] overflow-hidden rounded-2xl bg-[#0e0e13] shadow-[0_24px_60px_-28px_rgba(0,0,0,0.95)]"
        >
          {/* Ambient blurred backdrop from playlist cover */}
          <img
            key={activeSpotlightPlaylist.id}
            src={activeSpotlightCoverUrl || HERO_BANNER_IMAGE}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full scale-105 object-cover object-center opacity-55 blur-[2px] transition-opacity duration-500"
          />
          <div
            className="vesper-hero-glow pointer-events-none absolute -top-24 right-10 h-64 w-64 rounded-full bg-[#D01840]/20 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(96deg, rgba(7,7,9,0.95) 0%, rgba(7,7,9,0.82) 52%, rgba(7,7,9,0.42) 86%, rgba(7,7,9,0.72) 100%)',
            }}
            aria-hidden="true"
          />

          <div
            key={`slide-${activeSpotlightPlaylist.id}`}
            className="vesper-view-enter relative z-10 flex h-full min-h-[224px] items-center justify-between gap-6 p-6 lg:p-7"
          >
            <div className="min-w-0 max-w-xl flex-1">
              <p className="mb-2 flex flex-wrap items-center gap-2 text-[12px] font-medium text-[#B8B8C0]">
                <span className="text-[#F06078]">
                  {activeSpotlightPlaylist.origin === 'spotify_link' || activeSpotlightPlaylist.origin === 'exportify'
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
                className="block max-w-full text-left focus-visible:outline-2 focus-visible:outline-[#F06078]"
              >
                <h1 className="line-clamp-2 max-w-[20ch] text-balance font-display text-[30px] leading-[1.08] font-bold tracking-tight text-[#FCFCFC] transition-colors hover:text-[#F06078] lg:text-[36px]">
                  {activeSpotlightPlaylist.name}
                </h1>
              </button>

              {activeSpotlightPlaylist.description && (
                <p className="mt-1.5 line-clamp-1 max-w-md text-[14px] text-[#B8B8C0]">
                  {activeSpotlightPlaylist.description}
                </p>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={activeSpotlightPlayable.length === 0}
                  onClick={() => {
                    if (activeSpotlightPlayable.length === 0) {
                      onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id });
                      return;
                    }
                    if (activeSpotlightPlaying) {
                      onTogglePlay();
                    } else {
                      onPlayTrack(
                        activeSpotlightPlayable[0],
                        activeSpotlightPlayable,
                        activeSpotlightPlaylist.name
                      );
                    }
                  }}
                  className="vesper-crimson-glow inline-flex h-10 items-center gap-2 rounded-full bg-[#D01840] px-5.5 text-[13.5px] font-semibold text-[#FCFCFC] transition-all duration-150 hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-50 whitespace-nowrap"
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
                  onClick={() =>
                    activeSpotlightPlayable.length > 0
                      ? onSmartShufflePlay(activeSpotlightPlayable)
                      : onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id })
                  }
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-[#1a1a22]/85 px-4.5 text-[13.5px] font-medium text-[#FCFCFC] backdrop-blur-md transition-colors hover:bg-[#272731] whitespace-nowrap"
                >
                  <Shuffle className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
                  <span>Shuffle</span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id })}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-[#B8B8C0] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
                >
                  <span>Open</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Framed playlist square cover on desktop */}
            <button
              type="button"
              onClick={() => onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id })}
              aria-label={`Open ${activeSpotlightPlaylist.name}`}
              className="hidden h-36 w-36 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-[#111116] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.85)] transition-transform duration-200 hover:scale-[1.03] sm:block lg:h-40 lg:w-40"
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
          </div>

          {/* Only render carousel controls when the user has 2+ playlists */}
          {showcasePlaylists.length > 1 && (
            <div className="relative z-20 flex items-center justify-between border-t border-white/[0.06] bg-black/25 px-6 py-2.5 backdrop-blur-sm lg:px-7">
              <div className="flex items-center gap-1.5" role="tablist" aria-label="Choose playlist">
                {showcasePlaylists.map((pl, idx) => {
                  const active = idx === heroPlaylistIdx;
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      aria-label={`Show playlist ${pl.name}`}
                      onClick={() => setHeroPlaylistIdx(idx)}
                      className={`h-1.5 rounded-full transition-all duration-200 ${
                        active
                          ? 'w-5 bg-[#F06078]'
                          : 'w-1.5 bg-white/30 hover:bg-white/60'
                      }`}
                    />
                  );
                })}
                <span className="ml-2 text-[11.5px] font-medium text-[#B8B8C0]/80 tabular-nums">
                  {heroPlaylistIdx + 1} / {showcasePlaylists.length}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous playlist"
                  onClick={() =>
                    setHeroPlaylistIdx(
                      (prev) => (prev - 1 + showcasePlaylists.length) % showcasePlaylists.length
                    )
                  }
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-[#FCFCFC]/90 transition-colors hover:bg-white/20 hover:text-[#FCFCFC]"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Next playlist"
                  onClick={() =>
                    setHeroPlaylistIdx((prev) => (prev + 1) % showcasePlaylists.length)
                  }
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-[#FCFCFC]/90 transition-colors hover:bg-white/20 hover:text-[#FCFCFC]"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </section>
      ) : heroTrack ? (
        <section
          aria-label="Featured track"
          className="group relative min-h-[212px] overflow-hidden rounded-2xl bg-[#0e0e13] shadow-[0_24px_60px_-28px_rgba(0,0,0,0.95)]"
        >
          <img
            src={heroImageUrl}
            alt={heroTrack.artwork.imageUrl ? `${heroTrack.title} cover art` : 'Dark obsidian studio console lit in deep crimson'}
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover object-center opacity-75 transition-transform duration-700 ease-out group-hover:scale-[1.03]"
          />
          <div
            className="vesper-hero-glow pointer-events-none absolute -top-24 right-10 h-64 w-64 rounded-full bg-[#D01840]/20 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(96deg, rgba(7,7,9,0.96) 0%, rgba(7,7,9,0.84) 48%, rgba(7,7,9,0.3) 82%, rgba(7,7,9,0.58) 100%)',
            }}
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full min-h-[212px] flex-col justify-end p-6 lg:p-7">
            <div className="max-w-xl">
              <p className="mb-2 flex flex-wrap items-center gap-2 text-[12px] font-medium text-[#B8B8C0]">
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

              <h1 className="line-clamp-2 max-w-[18ch] text-balance font-display text-[30px] leading-[1.08] font-bold tracking-tight text-[#FCFCFC] lg:text-[36px]">
                {formatDisplayTitle(heroTrack.title, heroTrack.artist)}
              </h1>
              <p className="mt-1.5 truncate text-[14.5px] text-[#B8B8C0]">
                {formatDisplayArtist(heroTrack.artist)}
                {heroTrack.album && !/^youtube music$/i.test(heroTrack.album) ? ` · ${heroTrack.album}` : ''}
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    currentTrackId === heroTrack.id
                      ? onTogglePlay()
                      : onPlayTrack(heroTrack, playableCatalog)
                  }
                  className="vesper-crimson-glow inline-flex h-10 items-center gap-2 rounded-full bg-[#D01840] px-5.5 text-[13.5px] font-semibold text-[#FCFCFC] transition-all duration-150 hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap"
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
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-[#1a1a22]/85 px-4.5 text-[13.5px] font-medium text-[#FCFCFC] backdrop-blur-md transition-colors hover:bg-[#272731] whitespace-nowrap"
                >
                  <Shuffle className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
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
          <div className="mb-3.5 flex items-end justify-between">
            <h2 id="heading-recently-played" className="font-display text-[20px] font-semibold tracking-tight text-[#FCFCFC]">
              Recently Played
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'library', sourceFilter: 'recent' })}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#9898a2] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <span>See all</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {recentTracks.map((track) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              return (
                <div
                  key={track.id}
                  className={`group flex items-center gap-3 overflow-hidden rounded-xl pr-3 transition-colors duration-150 ${
                    isCurrent
                      ? 'bg-[#1f1318]'
                      : 'bg-[#111116] hover:bg-[#191921]'
                  }`}
                >
                  <div className="relative h-14 w-14 shrink-0 overflow-hidden bg-[#181820]">
                    <Artwork
                      artwork={track.artwork}
                      alt={track.title}
                      sizeClass="w-14 h-14"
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
                  <div className="min-w-0 flex-1 py-1.5">
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, recentTracks))}
                      className={`block w-full truncate text-left text-[13.5px] font-semibold transition-colors ${
                        isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                      }`}
                    >
                      {formatDisplayTitle(track.title, track.artist)}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                      className="block max-w-full truncate text-left text-[12px] text-[#7e7e88] hover:text-[#B8B8C0]"
                    >
                      {formatDisplayArtist(track.artist)}
                    </button>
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

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {forYourTasteTracks.map((track) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              const displayTitle = formatDisplayTitle(track.title, track.artist);
              const displayArtist = formatDisplayArtist(track.artist);
              return (
                <div
                  key={track.id}
                  className="vesper-card-lift group flex min-w-0 flex-col rounded-xl bg-[#0e0e13] p-3 transition-colors hover:bg-[#17171f]"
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
                    <button
                      type="button"
                      onClick={() =>
                        isCurrent ? onTogglePlay() : onPlayTrack(track, forYourTasteTracks, 'Picked For You')
                      }
                      aria-label={active ? `Pause ${displayTitle}` : `Play ${displayTitle}`}
                      className={`vesper-crimson-glow absolute right-2.5 bottom-2.5 flex h-10 w-10 items-center justify-center rounded-full transition-all duration-150 ${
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
                    className={`mt-3 truncate text-left font-display text-[14px] font-semibold transition-colors hover:text-[#F06078] ${
                      isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                    }`}
                  >
                    {displayTitle}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                    className="mt-0.5 truncate text-left text-[12px] text-[#7e7e88] hover:text-[#B8B8C0]"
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
          <div className="mb-4 flex items-end justify-between">
            <h2 id="heading-made-for-you" className="font-display text-[20px] font-semibold tracking-tight text-[#FCFCFC]">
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

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {dailyMixes.map((mix) => {
              const isMixCurrent = mix.tracks.some((t) => t.id === currentTrackId);
              const active = isMixCurrent && isPlaying;
              const collage = mix.collageUrls ?? [];
              return (
                <div
                  key={mix.id}
                  className="vesper-card-lift group flex min-w-0 flex-col rounded-xl bg-[#0e0e13] p-3 transition-colors hover:bg-[#17171f]"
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
                      className={`vesper-crimson-glow absolute right-2.5 bottom-2.5 flex h-10 w-10 items-center justify-center rounded-full transition-all duration-150 ${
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
                    onClick={() => onPlayTrack(mix.tracks[0], mix.tracks)}
                    className="mt-3 truncate text-left font-display text-[14.5px] font-semibold text-[#FCFCFC] hover:text-[#F06078]"
                  >
                    {mix.title}
                  </button>
                  <p className="mt-0.5 line-clamp-1 text-[12px] leading-snug text-[#7e7e88]">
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
          <div className="mb-4 flex items-end justify-between">
            <h2 id="heading-trending-now" className="font-display text-[20px] font-semibold tracking-tight text-[#FCFCFC]">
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

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {trendingTracks.map((track) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              return (
                <div
                  key={track.id}
                  className="vesper-card-lift group flex min-w-0 flex-col rounded-xl bg-[#0e0e13] p-3 transition-colors hover:bg-[#17171f]"
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#16161c]">
                    <div className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]">
                      <Artwork
                        artwork={track.artwork}
                        alt={track.title}
                        sizeClass="w-full h-full"
                        roundedClass="rounded-lg"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, trendingTracks))}
                      aria-label={active ? `Pause ${track.title}` : `Play ${track.title}`}
                      className={`vesper-crimson-glow absolute right-2.5 bottom-2.5 flex h-10 w-10 items-center justify-center rounded-full transition-all duration-150 ${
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
                    onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, trendingTracks))}
                    className={`mt-3 truncate text-left font-display text-[14px] font-semibold transition-colors hover:text-[#F06078] ${
                      isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                    }`}
                  >
                    {formatDisplayTitle(track.title, track.artist)}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                    className="mt-0.5 truncate text-left text-[12px] text-[#7e7e88] hover:text-[#B8B8C0]"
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
      <section aria-labelledby="heading-mood-browse" className="space-y-8">
        <div>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.06]">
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
        <div className="pt-2">
          <h2 className="mb-4 font-display text-[20px] font-semibold tracking-tight text-[#FCFCFC]">
            {tasteProfile.hasSignal ? 'Your Artists' : 'Popular Artists'}
          </h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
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
                  className="group flex flex-col items-center rounded-xl p-3 text-center transition-colors hover:bg-[#14141b]"
                >
                  <div className="relative h-24 w-24 overflow-hidden rounded-full bg-[#16161d] shadow-[0_8px_22px_rgba(0,0,0,0.5)] transition-transform duration-200 group-hover:scale-105">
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
                        className={`flex h-full w-full items-center justify-center bg-gradient-to-br ${hues[idx % hues.length]} font-display text-[17px] font-semibold tracking-wide text-[#FCFCFC] group-hover:text-[#F06078]`}
                        aria-hidden="true"
                      >
                        {getArtistInitials(name)}
                      </span>
                    )}
                  </div>
                  <span className="mt-2.5 w-full truncate text-[12.5px] font-medium text-[#D8D8E0] group-hover:text-[#FCFCFC]">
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
