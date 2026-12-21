import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Flame,
  Heart,
  ListPlus,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Shuffle,
  Sparkles,
} from 'lucide-react';
import type { AlbumSummary, NavRoute, Playlist, Track } from '../types/music';
import { formatCount, formatDisplayArtist, formatDisplayTitle, formatTime, normalizeText } from '../utils/formatters';
import { onlineStreamingService } from '../services/onlineStreamingService';
import { listenBrainzService } from '../services/listenBrainzService';
import { filterTracksByMood, MOOD_TABS, type MoodId } from '../utils/mixGenerator';
import {
  buildTasteDiscoveryQueries,
  buildTasteProfile,
  getTasteMatchReason,
  getTasteRecommendations,
  scoreTrackForTaste,
} from '../utils/taste';
import { ArtistLinks } from './ArtistLinks';
import { Artwork } from './Artwork';
import { SourceTag } from './SourceTag';
import { TrackTable } from './TrackTable';

type ExploreTab = 'for-you' | 'charts' | 'moods' | 'releases';

const MOOD_CARD_STYLES: Array<{ gradient: string; glow: string }> = [
  { gradient: 'from-[#6e1233] via-[#3d0d22] to-[#160b12]', glow: 'rgba(240, 96, 120, 0.28)' },
  { gradient: 'from-[#1f3a54] via-[#132234] to-[#0b1017]', glow: 'rgba(110, 175, 255, 0.22)' },
  { gradient: 'from-[#531a52] via-[#2e1032] to-[#120b15]', glow: 'rgba(205, 118, 255, 0.22)' },
  { gradient: 'from-[#5a241b] via-[#321411] to-[#140d0c]', glow: 'rgba(255, 138, 86, 0.24)' },
  { gradient: 'from-[#14443f] via-[#0e2826] to-[#0a1313]', glow: 'rgba(112, 214, 156, 0.22)' },
];

interface ExploreViewProps {
  tracks: Track[];
  playlists: Playlist[];
  recentIds?: string[];
  followedArtists?: string[];
  playCounts?: Record<string, number>;
  currentTrackId: string | null;
  isPlaying: boolean;
  likedTrackIds: Set<string>;
  initialOnlineQuery?: string;
  onPlayTrack: (track: Track, contextTracks?: Track[], contextLabel?: string) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[]) => void;
  onToggleLike: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onAddOnlineTracks?: (newTracks: Track[]) => void;
  onOpenSpotify: (track: Track) => void;
  onLinkTrack?: (track: Track) => void;
  onOpenAlbum?: (album: AlbumSummary) => void;
  onOpenAlbumForTrack?: (track: Track) => void;
  onNavigate: (route: NavRoute) => void;
  onSaveTrackOffline?: (track: Track) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onDownloadTrackFile?: (track: Track) => void;
  downloadingTrackId?: string | null;
}

export function ExploreView({
  tracks,
  playlists,
  recentIds = [],
  followedArtists = [],
  playCounts = {},
  currentTrackId,
  isPlaying,
  likedTrackIds,
  initialOnlineQuery = '',
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onToggleLike,
  onPlayNext,
  onAddToPlaylist,
  onAddOnlineTracks,
  onOpenSpotify,
  onLinkTrack,
  onOpenAlbum,
  onOpenAlbumForTrack,
  onNavigate,
  onSaveTrackOffline,
  onRemoveOfflineTrack,
  onDownloadTrackFile,
  downloadingTrackId = null,
}: ExploreViewProps) {
  const [activeTab, setActiveTab] = useState<ExploreTab>('for-you');
  const [tasteOnlineTracks, setTasteOnlineTracks] = useState<Track[]>([]);
  const [tasteLoading, setTasteLoading] = useState(false);
  const tasteSigFetchedRef = useRef<string>('');

  // Charts state
  const [chartTracks, setChartTracks] = useState<Track[]>([]);
  const [chartPlaylists, setChartPlaylists] = useState<Playlist[]>([]);
  const [chartLoading, setChartLoading] = useState(false);

  // Moods state
  const [selectedMood, setSelectedMood] = useState<MoodId>('all');

  // Fresh Releases state
  const [freshReleases, setFreshReleases] = useState<AlbumSummary[]>([]);
  const [releasesLoading, setReleasesLoading] = useState(false);
  const [releasesLoaded, setReleasesLoaded] = useState(false);

  const loadCharts = async () => {
    setChartLoading(true);
    const query = initialOnlineQuery.trim();
    const res = query
      ? await onlineStreamingService.searchWithFallback(query, 20)
      : await onlineStreamingService.fetchTrendingWithFallback(20);
    setChartLoading(false);

    if (res.tracks.length > 0) {
      setChartTracks(res.tracks);
      onAddOnlineTracks?.(res.tracks);
    }
    if ('playlists' in res && Array.isArray(res.playlists)) {
      setChartPlaylists(res.playlists);
    }
  };

  const loadFreshReleases = async () => {
    setReleasesLoading(true);
    const res = await listenBrainzService.fetchFreshReleases(20);
    setReleasesLoading(false);
    setReleasesLoaded(true);
    if (res.albums.length > 0) {
      setFreshReleases(res.albums);
    }
  };

  useEffect(() => {
    void loadCharts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialOnlineQuery]);

  useEffect(() => {
    if (activeTab === 'releases' && !releasesLoaded && !releasesLoading) {
      void loadFreshReleases();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // Unified ranked chart list deduplicated by (title, artist), keeping full streams on overlap
  const rankedCharts = useMemo(() => {
    const source = chartTracks.length > 0 ? chartTracks : tracks.filter((t) => t.playable && t.source !== 'radio');
    const bestIdx = new Map<string, number>();
    const list: Track[] = [];
    for (const t of source) {
      if (!t.playable || t.source === 'radio') continue;
      const key = `${normalizeText(t.title)}::${normalizeText(t.artist)}`;
      const existingIdx = bestIdx.get(key);
      if (existingIdx === undefined) {
        bestIdx.set(key, list.length);
        list.push(t);
      } else {
        const existing = list[existingIdx];
        if (existing.isPreview && !t.isPreview) {
          list[existingIdx] = {
            ...t,
            artwork: t.artwork?.imageUrl ? t.artwork : existing.artwork,
            isrc: t.isrc || existing.isrc,
            fullDurationSec: t.fullDurationSec || existing.fullDurationSec,
            plays: Math.max(t.plays || 0, existing.plays || 0),
          };
        }
      }
    }
    return list.slice(0, 20);
  }, [chartTracks, tracks]);

  const tasteProfile = useMemo(
    () => buildTasteProfile(tracks, likedTrackIds, recentIds, followedArtists, playlists, playCounts),
    [tracks, likedTrackIds, recentIds, followedArtists, playlists, playCounts]
  );

  const loadForYou = async (force = false) => {
    if (!tasteProfile.hasSignal) return;
    if (!force && tasteSigFetchedRef.current === tasteProfile.signature) return;
    tasteSigFetchedRef.current = tasteProfile.signature;
    setTasteLoading(true);
    try {
      const queries = buildTasteDiscoveryQueries(tasteProfile, 2);
      const tasks = queries.map((q) =>
        onlineStreamingService
          .searchWithFallback(q, 10)
          .then((res) => res.tracks.filter((t) => t.playable && t.source !== 'radio' && !t.isLive))
          .catch(() => [])
      );

      const settled = await Promise.all(tasks);
      const seen = new Set<string>();
      const out: Track[] = [];
      for (const list of settled) {
        for (const t of list) {
          if (seen.has(t.id)) continue;
          seen.add(t.id);
          out.push(t);
        }
      }
      if (out.length > 0) {
        setTasteOnlineTracks(out);
        onAddOnlineTracks?.(out);
      }
    } finally {
      setTasteLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'for-you' && tasteProfile.hasSignal) {
      void loadForYou(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, tasteProfile.signature, tasteProfile.hasSignal]);

  const forYouTracks = useMemo(() => {
    const merged = [...tracks];
    const seen = new Set(merged.map((t) => t.id));
    for (const t of tasteOnlineTracks) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        merged.push(t);
      }
    }
    return getTasteRecommendations(
      merged,
      tasteProfile,
      likedTrackIds,
      recentIds,
      recentIds.slice(0, 3),
      20,
      playCounts
    );
  }, [tracks, tasteOnlineTracks, tasteProfile, likedTrackIds, recentIds, playCounts]);

  const moodTracks = useMemo(() => {
    const filtered = filterTracksByMood(tracks, selectedMood);
    const ranked = tasteProfile.hasSignal
      ? [...filtered].sort(
          (a, b) =>
            scoreTrackForTaste(b, tasteProfile, likedTrackIds, recentIds, playCounts) -
            scoreTrackForTaste(a, tasteProfile, likedTrackIds, recentIds, playCounts)
        )
      : filtered;
    return ranked.slice(0, 24);
  }, [tracks, selectedMood, tasteProfile, likedTrackIds, recentIds, playCounts]);

  const moodCounts = useMemo(() => {
    const map: Record<MoodId, number> = {
      all: 0,
      focus: 0,
      'late-night': 0,
      energy: 0,
      chill: 0,
    };
    for (const m of MOOD_TABS) {
      map[m.id] = filterTracksByMood(tracks, m.id).length;
    }
    return map;
  }, [tracks]);

  const tabs: Array<{ id: ExploreTab; label: string }> = [
    { id: 'for-you', label: 'For You' },
    { id: 'charts', label: 'Charts' },
    { id: 'moods', label: 'Moods' },
    { id: 'releases', label: 'Fresh Releases' },
  ];

  const handleOpenAlbum = (album: AlbumSummary) => {
    if (onOpenAlbum) onOpenAlbum(album);
    else onNavigate({ view: 'album', album });
  };
  const openArtist = (artistName: string) => onNavigate({ view: 'artist', artistName });

  const topForYou = forYouTracks[0];
  const topChart = rankedCharts[0];
  const stageBackdropUrl =
    activeTab === 'charts'
      ? topChart?.artwork?.imageUrl
      : activeTab === 'for-you'
      ? topForYou?.artwork?.imageUrl
      : activeTab === 'releases'
      ? freshReleases[0]?.coverUrl
      : moodTracks[0]?.artwork?.imageUrl;

  return (
    <div className="vesper-view-enter mx-auto max-w-[1220px] space-y-6 px-5 pb-14 xl:px-6">
      {/* Edge-to-Edge Atmospheric Stage Header */}
      <header className="relative -mx-5 overflow-hidden px-5 pt-7 pb-6 xl:-mx-6 xl:px-6">
        {stageBackdropUrl && (
          <img
            src={stageBackdropUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover object-center opacity-18 blur-3xl saturate-150 transition-opacity duration-700"
          />
        )}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 68% 95% at 15% 15%, rgba(var(--vesper-ambient-rgb, 208, 24, 64), 0.18) 0%, transparent 65%), linear-gradient(180deg, rgba(16,10,16,0.35) 0%, rgba(7,7,9,0.72) 68%, #070709 100%)',
          }}
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-white/[0.08] to-transparent"
          aria-hidden="true"
        />

        <div className="relative z-10 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="mb-1.5 text-[11.5px] font-semibold tracking-[0.14em] text-[#F06078] uppercase">
              Discovery
            </p>
            <h1 className="font-display text-[clamp(1.7rem,2.7vw,2.25rem)] leading-[1.06] font-bold tracking-[-0.03em] text-[#FCFCFC]">
              Explore
            </h1>
            <p className="mt-1.5 text-[13.5px] text-[#9696a4]">
              {activeTab === 'for-you'
                ? tasteProfile.summaryLabel
                : activeTab === 'charts'
                ? 'Global top tracks and trending playlists right now.'
                : activeTab === 'moods'
                ? 'Curated atmospheres tuned to your listening history.'
                : 'Recent albums and singles curated via ListenBrainz.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'for-you' && (
              <>
                <button
                  type="button"
                  disabled={tasteLoading || !tasteProfile.hasSignal}
                  onClick={() => void loadForYou(true)}
                  className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-[12.5px] font-medium text-[#E0E0E8] backdrop-blur-md transition-colors hover:bg-white/[0.13] hover:text-[#FCFCFC] disabled:opacity-45 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${tasteLoading ? 'animate-spin text-[#F06078]' : ''}`} aria-hidden="true" />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  disabled={forYouTracks.length === 0}
                  onClick={() => onSmartShufflePlay(forYouTracks)}
                  className={`inline-flex h-9.5 items-center gap-1.5 rounded-full px-4.5 text-[12.5px] font-semibold transition-colors disabled:opacity-40 whitespace-nowrap ${
                    topForYou
                      ? 'bg-white/[0.09] text-[#FCFCFC] hover:bg-white/[0.15]'
                      : 'vesper-crimson-glow bg-[#D01840] text-[#FCFCFC] hover:bg-[#F06078] hover:text-[#070709]'
                  }`}
                >
                  <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Shuffle For You</span>
                </button>
              </>
            )}

            {activeTab === 'charts' && (
              <>
                <button
                  type="button"
                  disabled={chartLoading}
                  onClick={() => void loadCharts()}
                  className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-[12.5px] font-medium text-[#E0E0E8] backdrop-blur-md transition-colors hover:bg-white/[0.13] hover:text-[#FCFCFC] disabled:opacity-45 whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${chartLoading ? 'animate-spin text-[#F06078]' : ''}`} aria-hidden="true" />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  disabled={rankedCharts.length === 0}
                  onClick={() => onSmartShufflePlay(rankedCharts)}
                  className={`inline-flex h-9.5 items-center gap-1.5 rounded-full px-4.5 text-[12.5px] font-semibold transition-colors disabled:opacity-40 whitespace-nowrap ${
                    topChart
                      ? 'bg-white/[0.09] text-[#FCFCFC] hover:bg-white/[0.15]'
                      : 'vesper-crimson-glow bg-[#D01840] text-[#FCFCFC] hover:bg-[#F06078] hover:text-[#070709]'
                  }`}
                >
                  <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Shuffle Chart</span>
                </button>
              </>
            )}

            {activeTab === 'moods' && moodTracks.length > 0 && (
              <button
                type="button"
                onClick={() => onSmartShufflePlay(moodTracks)}
                className="vesper-crimson-glow inline-flex h-9.5 items-center gap-1.5 rounded-full bg-[#D01840] px-4.5 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap"
              >
                <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Shuffle Mood</span>
              </button>
            )}

            {activeTab === 'releases' && (
              <button
                type="button"
                disabled={releasesLoading}
                onClick={() => void loadFreshReleases()}
                className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-[12.5px] font-medium text-[#E0E0E8] backdrop-blur-md transition-colors hover:bg-white/[0.13] hover:text-[#FCFCFC] disabled:opacity-45 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${releasesLoading ? 'animate-spin text-[#F06078]' : ''}`} aria-hidden="true" />
                <span>Refresh</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Single Underline Tab Bar */}
      <nav
        aria-label="Explore sections"
        className="no-scrollbar flex items-center gap-7 overflow-x-auto border-b border-white/[0.06]"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative shrink-0 pb-3 text-[14px] font-medium transition-colors whitespace-nowrap ${
                active ? 'text-[#FCFCFC]' : 'text-[#808088] hover:text-[#d0d0d8]'
              }`}
            >
              <span>{tab.label}</span>
              {active && (
                <span className="absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-[#D01840]" />
              )}
            </button>
          );
        })}
      </nav>

      {/* 0. FOR YOU TAB (taste-matched discoveries) */}
      {activeTab === 'for-you' && (
        <section aria-labelledby="for-you-heading" className="space-y-6">
          {/* Unboxed Featured Taste Pick */}
          {topForYou && (
            <div className="flex flex-col gap-4 border-b border-white/[0.06] pb-6 sm:flex-row sm:items-center sm:gap-6">
              <button
                type="button"
                onClick={() =>
                  currentTrackId === topForYou.id
                    ? onTogglePlay()
                    : onPlayTrack(topForYou, forYouTracks, 'Matched To Your Taste')
                }
                aria-label={
                  currentTrackId === topForYou.id && isPlaying
                    ? `Pause ${topForYou.title}`
                    : `Play ${topForYou.title}`
                }
                className="group/art relative h-[112px] w-[112px] shrink-0 overflow-hidden rounded-xl bg-[#111116] ring-1 ring-white/[0.1] shadow-[0_18px_36px_-14px_rgba(0,0,0,0.85)]"
              >
                <Artwork
                  artwork={topForYou.artwork}
                  alt={topForYou.title}
                  sizeClass="h-full w-full"
                  roundedClass="rounded-xl"
                  priority
                  targetPx={320}
                />
                <span
                  className={`absolute inset-0 flex items-center justify-center bg-black/45 text-[#FCFCFC] transition-opacity ${
                    currentTrackId === topForYou.id && isPlaying
                      ? 'opacity-100'
                      : 'opacity-0 group-hover/art:opacity-100'
                  }`}
                >
                  {currentTrackId === topForYou.id && isPlaying ? (
                    <Pause className="h-6 w-6 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="ml-0.5 h-6 w-6 fill-current" aria-hidden="true" />
                  )}
                </span>
              </button>

              <div className="min-w-0 flex-1">
                <p className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold tracking-wider text-[#F06078] uppercase">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Top Match For You</span>
                </p>
                <h2 className="mt-1 truncate font-display text-[22px] font-bold tracking-tight text-[#FCFCFC]">
                  {formatDisplayTitle(topForYou.title, topForYou.artist)}
                </h2>
                <div className="mt-0.5 truncate text-[13.5px] text-[#9c9ca8]">
                  <ArtistLinks artist={topForYou.artist} onOpenArtist={openArtist} />
                  {tasteProfile.hasSignal &&
                  (() => {
                    const reason = getTasteMatchReason(topForYou, tasteProfile);
                    return reason && reason.toLowerCase() !== formatDisplayArtist(topForYou.artist).toLowerCase() ? (
                      <span className="text-[#727280]"> · {reason}</span>
                    ) : null;
                  })()}
                </div>
                <div className="mt-3.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      currentTrackId === topForYou.id
                        ? onTogglePlay()
                        : onPlayTrack(topForYou, forYouTracks, 'Matched To Your Taste')
                    }
                    className="vesper-crimson-glow inline-flex h-9 items-center gap-1.5 rounded-full bg-[#D01840] px-4.5 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
                  >
                    {currentTrackId === topForYou.id && isPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    )}
                    <span>{currentTrackId === topForYou.id && isPlaying ? 'Pause' : 'Play Now'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleLike(topForYou.id)}
                    aria-label={likedTrackIds.has(topForYou.id) ? `Unlike ${topForYou.title}` : `Like ${topForYou.title}`}
                    aria-pressed={likedTrackIds.has(topForYou.id)}
                    className={`flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.07] transition-colors hover:bg-white/[0.14] ${
                      likedTrackIds.has(topForYou.id) ? 'text-[#F06078]' : 'text-[#C8C8D4] hover:text-[#FCFCFC]'
                    }`}
                  >
                    <Heart className={`h-4 w-4 ${likedTrackIds.has(topForYou.id) ? 'fill-current' : ''}`} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayNext(topForYou.id)}
                    aria-label={`Play ${topForYou.title} next`}
                    title="Play next"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.07] text-[#C8C8D4] transition-colors hover:bg-white/[0.14] hover:text-[#FCFCFC]"
                  >
                    <ListPlus className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span className="ml-1 font-mono text-[12px] text-[#70707c] tabular-nums">
                    {topForYou.isPreview ? '0:30' : formatTime(topForYou.durationSec)}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="for-you-heading" className="font-display text-[20px] font-semibold text-[#FCFCFC]">
              Matched To Your Taste
            </h2>
            {tasteLoading && (
              <span className="inline-flex items-center gap-1.5 text-[12px] text-[#9b9ba6]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                Finding similar music…
              </span>
            )}
          </div>

          {forYouTracks.length === 0 ? (
            <p className="py-14 text-center text-[13.5px] text-[#808088]">
              Play, like, or import a few songs and Vesper will tailor this feed to your taste.
            </p>
          ) : forYouTracks.length === 1 ? null : (
            <div className="divide-y divide-white/[0.035]">
              {forYouTracks.slice(1).map((track, idx) => {
                const rank = idx + 2;
                const isCurrent = track.id === currentTrackId;
                const liked = likedTrackIds.has(track.id);
                const displayTitle = formatDisplayTitle(track.title, track.artist);
                const displayArtist = formatDisplayArtist(track.artist);
                const rawReason = tasteProfile.hasSignal ? getTasteMatchReason(track, tasteProfile) : '';
                const reason =
                  rawReason && normalizeText(rawReason) !== normalizeText(displayArtist) ? rawReason : '';
                return (
                  <div
                    key={track.id}
                    className={`group relative flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors sm:gap-3.5 sm:px-3 ${
                      isCurrent ? 'bg-[#1d1217]' : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (isCurrent) onTogglePlay();
                        else onPlayTrack(track, forYouTracks, 'Matched To Your Taste');
                      }}
                      aria-label={
                        isCurrent && isPlaying ? `Pause ${displayTitle}` : `Play ${displayTitle}`
                      }
                      className="absolute inset-0 z-0 cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                    />
                    <span className="pointer-events-none relative z-10 w-6 shrink-0 text-center font-mono text-[12px] text-[#707078] tabular-nums">
                      {rank}
                    </span>
                    <div className="pointer-events-none relative z-10 h-11 w-11 shrink-0 overflow-hidden rounded-md">
                      <Artwork
                        artwork={track.artwork}
                        alt={displayTitle}
                        sizeClass="w-11 h-11"
                        roundedClass="rounded-md"
                      />
                      <span
                        className={`absolute inset-0 flex items-center justify-center bg-black/55 text-[#FCFCFC] transition-opacity ${
                          isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {isCurrent && isPlaying ? (
                          <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                        ) : (
                          <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                        )}
                      </span>
                    </div>
                    <div className="pointer-events-none relative z-10 min-w-0 flex-1">
                      <p
                        className={`truncate text-[14px] font-medium ${
                          isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                        }`}
                      >
                        {displayTitle}
                      </p>
                      <div className="flex items-center gap-1.5 truncate text-[12px] text-[#858590]">
                        <span className="pointer-events-auto relative z-20 truncate">
                          <ArtistLinks artist={track.artist} onOpenArtist={openArtist} />
                        </span>
                        {reason && (
                          <>
                            <span aria-hidden="true" className="hidden text-[#565660] sm:inline">·</span>
                            <span className="hidden truncate text-[#6a6a76] sm:inline">{reason}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="relative z-20 flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => onToggleLike(track.id)}
                        aria-label={liked ? `Unlike ${displayTitle}` : `Like ${displayTitle}`}
                        aria-pressed={liked}
                        className={`rounded-full p-1.5 transition-colors ${
                          liked
                            ? 'text-[#F06078]'
                            : 'text-[#70707c] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-white/[0.08] hover:text-[#FCFCFC]'
                        }`}
                      >
                        <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-current' : ''}`} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onPlayNext(track.id)}
                        title="Play next"
                        aria-label={`Play ${displayTitle} next`}
                        className="hidden rounded-full p-1.5 text-[#70707c] opacity-0 transition-colors group-hover:opacity-100 focus-visible:opacity-100 hover:bg-white/[0.08] hover:text-[#FCFCFC] sm:inline-flex"
                      >
                        <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <span className="pointer-events-none relative z-10 w-10 text-right font-mono text-[12px] text-[#808088] tabular-nums">
                      {track.isPreview ? '0:30' : formatTime(track.durationSec)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 1. CHARTS TAB */}
      {activeTab === 'charts' && (
        <div className="space-y-8">
          {topChart && (
            <div className="flex flex-col gap-4 border-b border-white/[0.06] pb-6 sm:flex-row sm:items-center sm:gap-6">
              <button
                type="button"
                onClick={() =>
                  currentTrackId === topChart.id
                    ? onTogglePlay()
                    : onPlayTrack(topChart, rankedCharts, 'Top Charts')
                }
                aria-label={
                  currentTrackId === topChart.id && isPlaying
                    ? `Pause ${topChart.title}`
                    : `Play ${topChart.title}`
                }
                className="group/art relative h-[112px] w-[112px] shrink-0 overflow-hidden rounded-xl bg-[#111116] ring-1 ring-white/[0.1] shadow-[0_18px_36px_-14px_rgba(0,0,0,0.85)]"
              >
                <Artwork
                  artwork={topChart.artwork}
                  alt={topChart.title}
                  sizeClass="h-full w-full"
                  roundedClass="rounded-xl"
                  priority
                  targetPx={320}
                />
                <span
                  className={`absolute inset-0 flex items-center justify-center bg-black/45 text-[#FCFCFC] transition-opacity ${
                    currentTrackId === topChart.id && isPlaying
                      ? 'opacity-100'
                      : 'opacity-0 group-hover/art:opacity-100'
                  }`}
                >
                  {currentTrackId === topChart.id && isPlaying ? (
                    <Pause className="h-6 w-6 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="ml-0.5 h-6 w-6 fill-current" aria-hidden="true" />
                  )}
                </span>
              </button>

              <div className="min-w-0 flex-1">
                <p className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold tracking-wider text-[#F06078] uppercase">
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>#1 On Global Charts</span>
                </p>
                <h2 className="mt-1 truncate font-display text-[22px] font-bold tracking-tight text-[#FCFCFC]">
                  {formatDisplayTitle(topChart.title, topChart.artist)}
                </h2>
                <div className="mt-0.5 truncate text-[13.5px] text-[#9c9ca8]">
                  <ArtistLinks artist={topChart.artist} onOpenArtist={openArtist} />
                  {topChart.plays > 0 && (
                    <span className="font-mono text-[12px] text-[#727280] tabular-nums">
                      {' '}
                      · {formatCount(topChart.plays)} plays
                    </span>
                  )}
                </div>
                <div className="mt-3.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      currentTrackId === topChart.id
                        ? onTogglePlay()
                        : onPlayTrack(topChart, rankedCharts, 'Top Charts')
                    }
                    className="vesper-crimson-glow inline-flex h-9 items-center gap-1.5 rounded-full bg-[#D01840] px-4.5 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
                  >
                    {currentTrackId === topChart.id && isPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    )}
                    <span>{currentTrackId === topChart.id && isPlaying ? 'Pause' : 'Play #1'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleLike(topChart.id)}
                    aria-label={likedTrackIds.has(topChart.id) ? `Unlike ${topChart.title}` : `Like ${topChart.title}`}
                    aria-pressed={likedTrackIds.has(topChart.id)}
                    className={`flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.07] transition-colors hover:bg-white/[0.14] ${
                      likedTrackIds.has(topChart.id) ? 'text-[#F06078]' : 'text-[#C8C8D4] hover:text-[#FCFCFC]'
                    }`}
                  >
                    <Heart className={`h-4 w-4 ${likedTrackIds.has(topChart.id) ? 'fill-current' : ''}`} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayNext(topChart.id)}
                    aria-label={`Play ${topChart.title} next`}
                    title="Play next"
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.07] text-[#C8C8D4] transition-colors hover:bg-white/[0.14] hover:text-[#FCFCFC]"
                  >
                    <ListPlus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          )}

          <section aria-labelledby="charts-top-heading">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 id="charts-top-heading" className="font-display text-[20px] font-semibold text-[#FCFCFC]">
                Top Tracks Right Now
              </h2>
              {chartLoading && (
                <span className="inline-flex items-center gap-1.5 text-[12px] text-[#9b9ba6]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                  Updating chart...
                </span>
              )}
            </div>

            {rankedCharts.length === 0 && !chartLoading ? (
              <p className="py-14 text-center text-[13.5px] text-[#808088]">
                No chart tracks available yet. Try Refresh or play from your library.
              </p>
            ) : rankedCharts.length <= 1 ? null : (
              <div className="divide-y divide-white/[0.035]">
                {rankedCharts.slice(1).map((track, idx) => {
                  const rank = idx + 2;
                  const isCurrent = track.id === currentTrackId;
                  const liked = likedTrackIds.has(track.id);
                  const displayTitle = formatDisplayTitle(track.title, track.artist);
                  return (
                    <div
                      key={track.id}
                      className={`group relative flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors sm:gap-3.5 sm:px-3 ${
                        isCurrent ? 'bg-[#1d1217]' : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (isCurrent) onTogglePlay();
                          else onPlayTrack(track, rankedCharts, 'Top Charts');
                        }}
                        aria-label={
                          isCurrent && isPlaying ? `Pause ${displayTitle}` : `Play ${displayTitle}`
                        }
                        className="absolute inset-0 z-0 cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                      />
                      <span
                        className={`pointer-events-none relative z-10 w-6 shrink-0 text-center font-mono text-[13px] font-semibold tabular-nums ${
                          rank <= 3 ? 'text-[#F06078]' : 'text-[#707078]'
                        }`}
                      >
                        {rank}
                      </span>

                      <div className="pointer-events-none relative z-10 h-11 w-11 shrink-0 overflow-hidden rounded-md">
                        <Artwork
                          artwork={track.artwork}
                          alt={displayTitle}
                          sizeClass="w-11 h-11"
                          roundedClass="rounded-md"
                        />
                        <span
                          className={`absolute inset-0 flex items-center justify-center bg-black/55 text-[#FCFCFC] transition-opacity ${
                            isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          {isCurrent && isPlaying ? (
                            <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                          ) : (
                            <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                          )}
                        </span>
                      </div>

                      <div className="pointer-events-none relative z-10 min-w-0 flex-1">
                        <p
                          className={`truncate text-[14px] font-medium ${
                            isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                          }`}
                        >
                          {displayTitle}
                        </p>
                        <div className="pointer-events-auto relative z-20 truncate text-[12px] text-[#858590]">
                          <ArtistLinks artist={track.artist} onOpenArtist={openArtist} />
                        </div>
                      </div>

                      <div className="pointer-events-none relative z-10 hidden items-center opacity-0 transition-opacity group-hover:opacity-100 lg:flex">
                        <SourceTag source={track.source} playable={track.playable} className="mr-2 text-[11px]" />
                      </div>

                      <div className="relative z-20 flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => onToggleLike(track.id)}
                          aria-label={liked ? `Unlike ${displayTitle}` : `Like ${displayTitle}`}
                          aria-pressed={liked}
                          className={`rounded-full p-1.5 transition-colors ${
                            liked
                              ? 'text-[#F06078]'
                              : 'text-[#70707c] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-white/[0.08] hover:text-[#FCFCFC]'
                          }`}
                        >
                          <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-current' : ''}`} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPlayNext(track.id)}
                          title="Play next"
                          aria-label={`Play ${displayTitle} next`}
                          className="hidden rounded-full p-1.5 text-[#70707c] opacity-0 transition-colors group-hover:opacity-100 focus-visible:opacity-100 hover:bg-white/[0.08] hover:text-[#FCFCFC] sm:inline-flex"
                        >
                          <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      <span className="pointer-events-none relative z-10 hidden w-14 text-right font-mono text-[11.5px] text-[#707078] tabular-nums md:inline">
                        {track.plays > 0 ? formatCount(track.plays) : ''}
                      </span>

                      <span className="pointer-events-none relative z-10 w-10 text-right font-mono text-[12px] text-[#808088] tabular-nums">
                        {track.isPreview ? '0:30' : formatTime(track.durationSec)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {chartPlaylists.length > 0 && (
            <section aria-labelledby="charts-playlists-heading">
              <h2 id="charts-playlists-heading" className="mb-4 font-display text-[20px] font-semibold text-[#FCFCFC]">
                Trending Playlists
              </h2>
              <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
                {chartPlaylists.slice(0, 4).map((pl) => {
                  const plTracks = pl.trackIds
                    .map((id) => tracks.find((t) => t.id === id))
                    .filter((t): t is Track => Boolean(t && t.playable));
                  const first = plTracks[0];
                  const active = first && currentTrackId === first.id && isPlaying;
                  const openChartPlaylist = () =>
                    onNavigate({ view: 'mix', playlist: pl, tracks: plTracks });
                  return (
                    <div
                      key={pl.id}
                      className="vesper-card-lift group flex flex-col"
                    >
                      <div
                        className="relative aspect-square w-full overflow-hidden rounded-xl ring-1 ring-white/[0.06] shadow-[0_14px_30px_-14px_rgba(0,0,0,0.85)]"
                      >
                        <button
                          type="button"
                          onClick={openChartPlaylist}
                          aria-label={`Open ${pl.name}`}
                          className="absolute inset-0 z-0 cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                        />
                        <div className="pointer-events-none relative z-10 h-full w-full">
                          <Artwork artwork={pl.artwork} alt={pl.name} sizeClass="w-full h-full" roundedClass="rounded-xl" />
                        </div>
                        {first && (
                          <button
                            type="button"
                            onClick={() => {
                              if (active) onTogglePlay();
                              else onPlayTrack(first, plTracks, pl.name);
                            }}
                            aria-label={active ? `Pause ${pl.name}` : `Play ${pl.name}`}
                            className="vesper-crimson-glow absolute right-3 bottom-3 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] opacity-0 transition-all group-hover:opacity-100 hover:bg-[#F06078] hover:text-[#070709]"
                          >
                            {active ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={openChartPlaylist}
                        className="mt-2.5 truncate text-left font-display text-[14.5px] font-semibold text-[#FCFCFC] hover:text-[#F06078]"
                      >
                        {pl.name}
                      </button>
                      <p className="mt-0.5 text-[12px] text-[#808088] tabular-nums">
                        {pl.trackIds.length} tracks
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {/* 2. MOODS TAB */}
      {activeTab === 'moods' && (
        <div className="space-y-7">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {MOOD_TABS.map((mood, idx) => {
              const active = selectedMood === mood.id;
              const style = MOOD_CARD_STYLES[idx % MOOD_CARD_STYLES.length];
              const count = moodCounts[mood.id] ?? 0;
              return (
                <button
                  key={mood.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedMood(mood.id)}
                  className={`group relative flex h-[92px] flex-col justify-between overflow-hidden rounded-xl bg-gradient-to-br ${
                    style.gradient
                  } p-4 text-left ring-1 transition-all duration-150 hover:scale-[1.018] ${
                    active
                      ? 'ring-2 ring-[#F06078]/85 shadow-[0_14px_28px_-14px_rgba(208,24,64,0.55)]'
                      : 'ring-white/[0.06] hover:ring-white/[0.16]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-6 -right-6 h-24 w-24 rounded-full blur-2xl transition-opacity duration-200 group-hover:opacity-100"
                    style={{
                      background: style.glow,
                      opacity: active ? 1 : 0.65,
                    }}
                  />
                  <span className="relative z-10 flex items-center justify-between">
                    <span className="font-mono text-[11px] text-white/65 tabular-nums">
                      {formatCount(count)} {count === 1 ? 'track' : 'tracks'}
                    </span>
                    {active && (
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-[#F06078]"
                        aria-hidden="true"
                      />
                    )}
                  </span>
                  <span className="relative z-10 font-display text-[17px] font-bold tracking-tight text-[#FCFCFC]">
                    {mood.label}
                  </span>
                </button>
              );
            })}
          </div>

          <section aria-label="Mood tracks">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="font-display text-[19px] font-semibold text-[#FCFCFC]">
                {MOOD_TABS.find((m) => m.id === selectedMood)?.label ?? 'All'} picks
              </h2>
              <span className="font-mono text-[12px] text-[#707078] tabular-nums">
                {formatCount(moodTracks.length)} tracks
              </span>
            </div>
            <TrackTable
              tracks={moodTracks}
              currentTrackId={currentTrackId}
              isPlaying={isPlaying}
              likedTrackIds={likedTrackIds}
              playlists={playlists}
              onPlayTrack={(track, list) =>
                onPlayTrack(track, list, `${MOOD_TABS.find((m) => m.id === selectedMood)?.label ?? 'Mood'} Mix`)
              }
              onTogglePlay={onTogglePlay}
              onToggleLike={onToggleLike}
              onPlayNext={onPlayNext}
              onAddToPlaylist={onAddToPlaylist}
              onOpenSpotify={onOpenSpotify}
              onLinkTrack={onLinkTrack}
              onSaveTrackOffline={onSaveTrackOffline}
              onRemoveOfflineTrack={onRemoveOfflineTrack}
              onDownloadTrackFile={onDownloadTrackFile}
              downloadingTrackId={downloadingTrackId}
              onOpenArtist={openArtist}
              onOpenAlbum={onOpenAlbumForTrack}
            />
          </section>
        </div>
      )}

      {/* 4. FRESH RELEASES TAB */}
      {activeTab === 'releases' && (
        <section aria-label="Fresh releases">
          {releasesLoading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-[13.5px] text-[#9b9ba6]">
              <Loader2 className="h-4 w-4 animate-spin text-[#F06078]" aria-hidden="true" />
              <span>Loading new releases...</span>
            </div>
          ) : freshReleases.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-14 text-center">
              <p className="text-[13.5px] text-[#808088]">
                No fresh releases loaded right now.
              </p>
              <button
                type="button"
                onClick={() => void loadFreshReleases()}
                className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-[12.5px] font-medium text-[#E0E0E8] transition-colors hover:bg-white/[0.14] hover:text-[#FCFCFC]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Try Again</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
              {freshReleases.map((alb) => (
                <div
                  key={alb.id}
                  className="vesper-card-lift group relative flex flex-col text-left"
                >
                  <button
                    type="button"
                    onClick={() => handleOpenAlbum(alb)}
                    aria-label={`Open release ${alb.title}`}
                    className="absolute inset-0 z-0 cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                  />
                  <div className="pointer-events-none relative z-10 aspect-square w-full overflow-hidden rounded-xl ring-1 ring-white/[0.06] shadow-[0_14px_30px_-14px_rgba(0,0,0,0.85)]">
                    <Artwork
                      artwork={{
                        imageUrl: alb.coverUrl,
                        palette: alb.palette,
                        motif: alb.motif,
                        monogram: alb.monogram,
                      }}
                      alt={alb.title}
                      sizeClass="w-full h-full"
                      roundedClass="rounded-xl"
                    />
                    <span className="absolute right-2.5 bottom-2.5 flex h-9 w-9 translate-y-1.5 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] opacity-0 shadow-lg transition-all duration-150 group-hover:translate-y-0 group-hover:opacity-100">
                      <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                    </span>
                  </div>
                  <span className="pointer-events-none relative z-10 mt-2.5 truncate font-display text-[14px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                    {alb.title}
                  </span>
                  <span className="pointer-events-none relative z-10 mt-0.5 truncate text-[12px] text-[#808088]">
                    <span className="pointer-events-auto relative z-20">
                      <ArtistLinks artist={alb.artist} onOpenArtist={openArtist} />
                    </span>
                    {alb.year ? ` · ${alb.year}` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
