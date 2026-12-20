import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Shuffle,
} from 'lucide-react';
import type { AlbumSummary, NavRoute, Playlist, Track } from '../types/music';
import { formatCount, formatTime, normalizeText } from '../utils/formatters';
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
import { Artwork } from './Artwork';
import { SourceTag } from './SourceTag';
import { TrackTable } from './TrackTable';

type ExploreTab = 'for-you' | 'charts' | 'moods' | 'releases';

const MOOD_CARD_GRADIENTS = [
  'from-[#6e1233] to-[#1a0d16]',
  'from-[#233247] to-[#0f131b]',
  'from-[#5a1a4e] to-[#150d1a]',
  'from-[#4f1d28] to-[#150f14]',
  'from-[#1a3c3c] to-[#0d1416]',
  'from-[#4b2d18] to-[#14100d]',
  'from-[#3d212e] to-[#140e12]',
  'from-[#6b2020] to-[#170f10]',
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
  onOpenPlaylist?: (playlist: Playlist) => void;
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
  onOpenPlaylist,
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

  return (
    <div className="vesper-view-enter mx-auto max-w-[1220px] space-y-7 px-5 py-6 pb-14 xl:px-6">
      {/* Clean Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-[30px] font-bold tracking-tight text-[#FCFCFC]">
            Explore
          </h1>
          <p className="mt-1 text-[13.5px] text-[#858590]">
            Global top hits, mood playlists, and new releases.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {activeTab === 'for-you' && (
            <>
              <button
                type="button"
                disabled={tasteLoading || !tasteProfile.hasSignal}
                onClick={() => void loadForYou(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#16161d] px-4 text-[12.5px] font-medium text-[#D8D8E0] transition-colors hover:bg-[#23232c] hover:text-[#FCFCFC] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${tasteLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                disabled={forYouTracks.length === 0}
                onClick={() => onSmartShufflePlay(forYouTracks)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e01e4a] disabled:opacity-40"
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
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#16161d] px-4 text-[12.5px] font-medium text-[#D8D8E0] transition-colors hover:bg-[#23232c] hover:text-[#FCFCFC] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${chartLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                disabled={rankedCharts.length === 0}
                onClick={() => onSmartShufflePlay(rankedCharts)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e01e4a] disabled:opacity-40"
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
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e01e4a]"
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Shuffle Mood</span>
            </button>
          )}
        </div>
      </div>

      {/* Single Underline Tab Bar */}
      <nav
        aria-label="Explore sections"
        className="flex items-center gap-7 overflow-x-auto border-b border-white/[0.06]"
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
        <section aria-labelledby="for-you-heading" className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 id="for-you-heading" className="font-display text-[20px] font-semibold text-[#FCFCFC]">
                Matched To Your Taste
              </h2>
              <p className="mt-0.5 text-[13px] text-[#858590]">
                {tasteProfile.summaryLabel}
              </p>
            </div>
            {tasteLoading && (
              <span className="inline-flex items-center gap-1.5 text-[12px] text-[#9b9ba6]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                Finding similar music…
              </span>
            )}
          </div>

          {forYouTracks.length === 0 ? (
            <p className="rounded-xl bg-[#0e0e13] px-6 py-12 text-center text-[13.5px] text-[#808088]">
              Play, like, or import a few songs and Vesper will tailor this feed to your taste.
            </p>
          ) : (
            <div className="space-y-0.5">
              {forYouTracks.map((track, idx) => {
                const isCurrent = track.id === currentTrackId;
                const liked = likedTrackIds.has(track.id);
                const reason = tasteProfile.hasSignal ? getTasteMatchReason(track, tasteProfile) : '';
                return (
                  <div
                    key={track.id}
                    onClick={() => {
                      if (isCurrent) onTogglePlay();
                      else onPlayTrack(track, forYouTracks, 'Matched To Your Taste');
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (isCurrent) onTogglePlay();
                        else onPlayTrack(track, forYouTracks, 'Matched To Your Taste');
                      }
                    }}
                    className={`group flex cursor-pointer items-center gap-3.5 rounded-lg px-3 py-2 transition-colors ${
                      isCurrent ? 'bg-[#1d1217]' : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className="w-6 shrink-0 text-center font-mono text-[12px] text-[#707078] tabular-nums">
                      {idx + 1}
                    </span>
                    <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md">
                      <Artwork
                        artwork={track.artwork}
                        alt={track.title}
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
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-[14px] font-medium ${
                          isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                        }`}
                      >
                        {track.title}
                      </p>
                      <div className="flex items-center gap-1.5 truncate text-[12px] text-[#858590]">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onNavigate({ view: 'artist', artistName: track.artist });
                          }}
                          className="truncate text-left hover:text-[#FCFCFC] hover:underline"
                        >
                          {track.artist}
                        </button>
                        {reason && reason !== track.artist && (
                          <>
                            <span aria-hidden="true" className="text-[#565660]">·</span>
                            <span className="hidden truncate text-[#6a6a76] sm:inline">{reason}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <span className="w-11 text-right font-mono text-[12px] text-[#808088] tabular-nums">
                      {track.isPreview ? '0:30' : formatTime(track.durationSec)}
                    </span>
                    {liked && (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#F06078]" title="Liked" />
                    )}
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
              <p className="rounded-xl bg-[#0e0e13] px-6 py-12 text-center text-[13.5px] text-[#808088]">
                No chart tracks available yet. Try Refresh or play from your library.
              </p>
            ) : (
              <div className="space-y-0.5">
                {rankedCharts.map((track, idx) => {
                  const isCurrent = track.id === currentTrackId;
                  const liked = likedTrackIds.has(track.id);
                  return (
                    <div
                      key={track.id}
                      onClick={() => {
                        if (isCurrent) onTogglePlay();
                        else onPlayTrack(track, rankedCharts, 'Top Charts');
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          if (isCurrent) onTogglePlay();
                          else onPlayTrack(track, rankedCharts, 'Top Charts');
                        }
                      }}
                      className={`group flex cursor-pointer items-center gap-3.5 rounded-lg px-3 py-2 transition-colors ${
                        isCurrent ? 'bg-[#1d1217]' : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <span
                        className={`w-7 shrink-0 text-center font-mono text-[13px] font-semibold tabular-nums ${
                          idx < 3 ? 'text-[#F06078]' : 'text-[#707078]'
                        }`}
                      >
                        {idx + 1}
                      </span>

                      <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md">
                        <Artwork
                          artwork={track.artwork}
                          alt={track.title}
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

                      <div className="min-w-0 flex-1">
                        <p
                          className={`truncate text-[14px] font-medium ${
                            isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                          }`}
                        >
                          {track.title}
                        </p>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onNavigate({ view: 'artist', artistName: track.artist });
                          }}
                          className="block max-w-full truncate text-left text-[12px] text-[#858590] hover:text-[#FCFCFC] hover:underline"
                        >
                          {track.artist}
                        </button>
                      </div>

                      <div className="hidden items-center opacity-0 transition-opacity group-hover:opacity-100 sm:flex">
                        <SourceTag source={track.source} playable={track.playable} className="mr-3 text-[11px]" />
                      </div>

                      <span className="hidden w-16 text-right font-mono text-[11.5px] text-[#707078] tabular-nums md:inline">
                        {track.plays > 0 ? formatCount(track.plays) : ''}
                      </span>

                      <span className="w-11 text-right font-mono text-[12px] text-[#808088] tabular-nums">
                        {track.isPreview ? '0:30' : formatTime(track.durationSec)}
                      </span>

                      {liked && (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#F06078]" title="Liked" />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {chartPlaylists.length > 0 && (
            <section aria-labelledby="charts-playlists-heading">
              <h2 id="charts-playlists-heading" className="mb-3.5 font-display text-[19px] font-semibold text-[#FCFCFC]">
                Trending Playlists
              </h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {chartPlaylists.slice(0, 6).map((pl) => {
                  const plTracks = pl.trackIds
                    .map((id) => tracks.find((t) => t.id === id))
                    .filter((t): t is Track => Boolean(t && t.playable));
                  const first = plTracks[0];
                  const active = first && currentTrackId === first.id && isPlaying;
                  const openPl = () => {
                    if (onOpenPlaylist) onOpenPlaylist(pl);
                    else onNavigate({ view: 'playlist', playlistId: pl.id });
                  };
                  return (
                    <div
                      key={pl.id}
                      className="vesper-card-lift group relative flex flex-col rounded-xl bg-[#0e0e13] p-2 transition-colors hover:bg-[#17171f]"
                    >
                      <button
                        type="button"
                        onClick={openPl}
                        aria-label={`Open playlist ${pl.name}`}
                        className="flex flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F06078]"
                      >
                        <div className="relative aspect-square w-full overflow-hidden rounded-lg">
                          <Artwork artwork={pl.artwork} alt={pl.name} sizeClass="w-full h-full" roundedClass="rounded-lg" />
                        </div>
                        <span className="mt-2 truncate font-display text-[13px] font-semibold text-[#FCFCFC] transition-colors group-hover:text-[#F06078]">
                          {pl.name}
                        </span>
                        <span className="mt-0.5 text-[11.5px] text-[#808088] tabular-nums">
                          {pl.trackIds.length} tracks
                        </span>
                      </button>
                      {first && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (active) onTogglePlay();
                            else onPlayTrack(first, plTracks, pl.name);
                          }}
                          aria-label={active ? `Pause ${pl.name}` : `Play ${pl.name}`}
                          className={`vesper-crimson-glow absolute right-3.5 bottom-[54px] z-10 flex h-8 w-8 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] transition-all duration-150 ${
                            active
                              ? 'opacity-100'
                              : 'translate-y-1 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#e01e4a]'
                          }`}
                        >
                          {active ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />}
                        </button>
                      )}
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
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {MOOD_TABS.map((mood, idx) => {
              const active = selectedMood === mood.id;
              return (
                <button
                  key={mood.id}
                  type="button"
                  onClick={() => setSelectedMood(mood.id)}
                  className={`relative flex h-[78px] items-end rounded-xl bg-gradient-to-br ${
                    MOOD_CARD_GRADIENTS[idx % MOOD_CARD_GRADIENTS.length]
                  } p-4 text-left transition-transform duration-150 hover:scale-[1.015] ${
                    active ? 'ring-2 ring-[#F06078]/80' : ''
                  }`}
                >
                  <span className="font-display text-[16px] font-bold tracking-tight text-[#FCFCFC]">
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
            <p className="rounded-xl bg-[#0e0e13] px-6 py-12 text-center text-[13.5px] text-[#808088]">
              No fresh releases loaded right now.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {freshReleases.map((alb) => (
                <button
                  key={alb.id}
                  type="button"
                  onClick={() => handleOpenAlbum(alb)}
                  className="vesper-card-lift group flex flex-col rounded-xl bg-[#0e0e13] p-2 text-left transition-colors hover:bg-[#17171f]"
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-lg">
                    <Artwork
                      artwork={{
                        imageUrl: alb.coverUrl,
                        palette: alb.palette,
                        motif: alb.motif,
                        monogram: alb.monogram,
                      }}
                      alt={alb.title}
                      sizeClass="w-full h-full"
                      roundedClass="rounded-lg"
                    />
                    <span className="absolute right-2 bottom-2 flex h-8 w-8 translate-y-1.5 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] opacity-0 shadow-lg transition-all duration-150 group-hover:translate-y-0 group-hover:opacity-100">
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    </span>
                  </div>
                  <span className="mt-2 truncate font-display text-[13px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                    {alb.title}
                  </span>
                  <span className="mt-0.5 truncate text-[11.5px] text-[#808088]">
                    {[alb.artist, alb.year].filter(Boolean).join(' · ')}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
