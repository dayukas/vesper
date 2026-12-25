import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  FileUp,
  FolderOpen,
  FolderPlus,
  Globe,
  Heart,
  Link2,
  Loader2,
  Play,
  Plus,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { AutoMatchProgress } from './HomeView';
import type {
  AppSettings,
  LibrarySourceFilter,
  Playlist,
  SortDirection,
  SortField,
  Track,
} from '../types/music';
import { formatTotalDuration, normalizeText } from '../utils/formatters';
import {
  isSecondaryLibraryFilter,
  normalizeLibraryTab,
  type LibraryPrimaryTab,
} from '../utils/libraryManage';
import { formatBytes, isTrackAvailableOffline } from '../utils/offline';
import { filterHiddenTracks } from '../utils/playbackTools';
import { OfflineLibrarySection, type FailedDownloadItem } from './OfflineLibrarySection';
import { ResilientCoverImg } from './ResilientCoverImg';
import { TrackTable } from './TrackTable';

interface LibraryViewProps {
  tracks: Track[];
  recentIds?: string[];
  playlists: Playlist[];
  likedTrackIds: Set<string>;
  sourceFilter: LibrarySourceFilter;
  currentTrackId: string | null;
  isPlaying: boolean;
  autoMatchProgress?: AutoMatchProgress;
  onAutoMatchAll?: () => void;
  onSourceFilterChange: (filter: LibrarySourceFilter) => void;
  onPlayTrack: (track: Track, contextTracks: Track[], contextLabel?: string) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[]) => void;
  onToggleLike: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onOpenSpotify: (track: Track) => void;
  onLinkTrack: (track: Track) => void;
  onShareTrack?: (track: Track) => void;
  onOpenImportCsv: () => void;
  onOpenPasteSpotifyLink: () => void;
  onOpenAddLocal: () => void;
  onOpenAddFolder?: () => void;
  onOpenAddAudioUrl?: () => void;
  onSaveTrackOffline?: (track: Track, options?: { forceUpgrade?: boolean }) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onClearOfflineTracks?: () => void;
  onRemoveRecentTrack?: (trackId: string) => void;
  onClearRecentTracks?: () => void;
  onClearFavorites?: () => void;
  onRemoveUnmatchedTrack?: (trackId: string) => void;
  onClearUnmatchedTracks?: () => void;
  onDownloadTrackFile?: (track: Track) => void;
  onChooseDownloadSource?: (track: Track, mode?: 'offline' | 'file') => void;
  downloadingTrackId?: string | null;
  activeDownloadIds?: Set<string>;
  failedDownloads?: FailedDownloadItem[];
  upgradingPreviews?: boolean;
  effectiveOffline?: boolean;
  playlistDownloadProgress?: import('../utils/offline').PlaylistDownloadProgress;
  onCancelPlaylistDownload?: () => void;
  onRetryFailedDownload?: (item: FailedDownloadItem) => void;
  onRetryAllFailedDownloads?: () => void;
  onDismissFailedDownload?: (trackId: string) => void;
  onClearFailedDownloads?: () => void;
  onUpgradeAllPreviews?: () => void;
  settings?: AppSettings;
  onUpdateSettings?: (patch: Partial<AppSettings>) => void;
  onOpenPlaylist?: (playlistId: string) => void;
  onOpenArtist?: (artistName: string) => void;
  blockedTrackIds?: ReadonlySet<string>;
  blockedTrackKeys?: ReadonlySet<string>;
  blockedArtistKeys?: ReadonlySet<string>;
}

const SECONDARY_FILTER_LABELS: Record<string, string> = {
  youtube: 'YouTube Music',
  audius: 'Audius',
  jamendo: 'Jamendo',
  openverse: 'Openverse',
  ccmixter: 'ccMixter',
  archive: 'Internet Archive',
  deezer: 'Deezer',
  preview: '30s Previews',
  local: 'Local Files',
  imported: 'Imported',
};

export const LibraryView = memo(function LibraryView({
  tracks,
  recentIds = [],
  playlists,
  likedTrackIds,
  sourceFilter,
  currentTrackId,
  isPlaying,
  autoMatchProgress,
  onAutoMatchAll,
  onSourceFilterChange,
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onToggleLike,
  onPlayNext,
  onAddToPlaylist,
  onOpenSpotify,
  onLinkTrack,
  onShareTrack,
  onOpenImportCsv,
  onOpenPasteSpotifyLink,
  onOpenAddLocal,
  onOpenAddFolder,
  onOpenAddAudioUrl,
  onSaveTrackOffline,
  onRemoveOfflineTrack,
  onClearOfflineTracks,
  onRemoveRecentTrack,
  onClearRecentTracks,
  onClearFavorites,
  onRemoveUnmatchedTrack,
  onClearUnmatchedTracks,
  onDownloadTrackFile,
  onChooseDownloadSource,
  downloadingTrackId = null,
  activeDownloadIds,
  failedDownloads = [],
  upgradingPreviews = false,
  effectiveOffline = false,
  playlistDownloadProgress,
  onCancelPlaylistDownload,
  onRetryFailedDownload,
  onRetryAllFailedDownloads,
  onDismissFailedDownload,
  onClearFailedDownloads,
  onUpgradeAllPreviews,
  settings,
  onUpdateSettings,
  onOpenPlaylist,
  onOpenArtist,
  blockedTrackIds,
  blockedTrackKeys,
  blockedArtistKeys,
}: LibraryViewProps) {
  const [localFilter, setLocalFilter] = useState('');
  const [sortField, setSortField] = useState<SortField>('source');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const importMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!importMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (importMenuRef.current && !importMenuRef.current.contains(e.target as Node)) {
        setImportMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setImportMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [importMenuOpen]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const isSecondaryFilter = isSecondaryLibraryFilter(sourceFilter);
  const activeTab: LibraryPrimaryTab = normalizeLibraryTab(sourceFilter);

  const emptySet = useMemo(() => new Set<string>(), []);
  const activeBlockedTrackIds = blockedTrackIds ?? emptySet;
  const activeBlockedTrackKeys = blockedTrackKeys ?? emptySet;
  const activeBlockedArtistKeys = blockedArtistKeys ?? emptySet;

  const visibleTracks = useMemo(
    () =>
      filterHiddenTracks(
        tracks,
        activeBlockedTrackIds,
        activeBlockedArtistKeys,
        activeBlockedTrackKeys
      ),
    [tracks, activeBlockedTrackIds, activeBlockedArtistKeys, activeBlockedTrackKeys]
  );

  const trackById = useMemo(() => new Map(visibleTracks.map((t) => [t.id, t])), [visibleTracks]);

  const recentOrdered = useMemo(
    () =>
      recentIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t)),
    [recentIds, trackById]
  );

  const favoriteTracks = useMemo(
    () => visibleTracks.filter((t) => likedTrackIds.has(t.id)),
    [visibleTracks, likedTrackIds]
  );

  const offlineTracks = useMemo(
    () => visibleTracks.filter((t) => isTrackAvailableOffline(t)),
    [visibleTracks]
  );

  const savedOfflineTracks = useMemo(
    () => visibleTracks.filter((t) => Boolean(t.offlineCached)),
    [visibleTracks]
  );

  const savedOfflineBytes = useMemo(
    () => savedOfflineTracks.reduce((sum, t) => sum + (t.offlineSizeBytes ?? 0), 0),
    [savedOfflineTracks]
  );

  const unmatchedTracks = useMemo(
    () => visibleTracks.filter((t) => !t.playable && t.source === 'imported'),
    [visibleTracks]
  );

  const filteredTracks = useMemo(() => {
    const q = normalizeText(localFilter);
    const matchesQuery = (t: Track) =>
      !q || normalizeText(`${t.title} ${t.artist} ${t.album} ${t.genre}`).includes(q);

    if (isSecondaryFilter) {
      return visibleTracks.filter((t) => {
        if (sourceFilter === 'youtube' && t.source !== 'youtube') return false;
        if (sourceFilter === 'local' && t.source !== 'local') return false;
        if (sourceFilter === 'audius' && t.source !== 'audius') return false;
        if (sourceFilter === 'jamendo' && t.source !== 'jamendo') return false;
        if (sourceFilter === 'openverse' && t.source !== 'openverse') return false;
        if (sourceFilter === 'ccmixter' && t.source !== 'ccmixter') return false;
        if (sourceFilter === 'archive' && t.source !== 'archive') return false;
        if (sourceFilter === 'deezer' && t.source !== 'deezer') return false;
        if (sourceFilter === 'preview' && t.source !== 'preview') return false;
        if (sourceFilter === 'imported' && t.source !== 'imported') return false;
        return matchesQuery(t);
      });
    }

    if (activeTab === 'recent') {
      return recentOrdered.filter(matchesQuery);
    }

    const baseList =
      activeTab === 'liked'
        ? favoriteTracks
        : activeTab === 'offline'
        ? offlineTracks
        : unmatchedTracks;

    const list = baseList.filter(matchesQuery);

    const sourceRank: Record<Track['source'], number> = {
      youtube: 0,
      audius: 1,
      jamendo: 2,
      hearthis: 3,
      fma: 4,
      openverse: 5,
      ccmixter: 6,
      archive: 7,
      deezer: 8,
      preview: 9,
      radio: 10,
      local: 11,
      imported: 12,
    };
    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortField) {
        case 'title':
          return a.title.localeCompare(b.title) * mult;
        case 'artist':
          return a.artist.localeCompare(b.artist) * mult;
        case 'duration':
          return (a.durationSec - b.durationSec) * mult;
        case 'source': {
          const diff = (sourceRank[a.source] ?? 9) - (sourceRank[b.source] ?? 9);
          return diff !== 0 ? diff * mult : a.title.localeCompare(b.title);
        }
        case 'plays':
          return (a.plays - b.plays) * mult;
      }
    });
  }, [
    visibleTracks,
    recentOrdered,
    favoriteTracks,
    offlineTracks,
    unmatchedTracks,
    activeTab,
    isSecondaryFilter,
    sourceFilter,
    localFilter,
    sortField,
    sortDir,
  ]);

  const playableFiltered = useMemo(
    () => filteredTracks.filter((t) => t.playable),
    [filteredTracks]
  );

  const pageEyebrow = isSecondaryFilter
    ? 'Source'
    : activeTab === 'recent'
    ? 'History'
    : activeTab === 'liked'
    ? 'Collection'
    : activeTab === 'offline'
    ? 'Downloads'
    : 'Needs Match';

  const pageTitle = isSecondaryFilter
    ? SECONDARY_FILTER_LABELS[sourceFilter] ?? 'Library'
    : activeTab === 'recent'
    ? 'Recently Played'
    : activeTab === 'liked'
    ? 'Liked Songs'
    : activeTab === 'offline'
    ? 'Offline'
    : 'Unmatched';

  const ambientRgb = !isSecondaryFilter && activeTab === 'offline' ? '45, 212, 191' : '208, 24, 64';

  const matchingBusy = Boolean(autoMatchProgress?.running);

  const headerBackdropUrl = useMemo(() => {
    return filteredTracks.find((t) => t.artwork?.imageUrl)?.artwork?.imageUrl ?? null;
  }, [filteredTracks]);

  const directRemoveConfig = useMemo(() => {
    if (isSecondaryFilter) {
      return { handler: undefined, label: '' };
    }
    if (activeTab === 'recent' && onRemoveRecentTrack) {
      return { handler: onRemoveRecentTrack, label: 'Remove from Recent' };
    }
    if (activeTab === 'liked') {
      return { handler: onToggleLike, label: 'Remove from Liked Songs' };
    }
    if (activeTab === 'unmatched' && onRemoveUnmatchedTrack) {
      return { handler: onRemoveUnmatchedTrack, label: 'Remove from library' };
    }
    return { handler: undefined, label: '' };
  }, [
    isSecondaryFilter,
    activeTab,
    onRemoveRecentTrack,
    onToggleLike,
    onRemoveUnmatchedTrack,
  ]);

  const clearAllConfig = useMemo(() => {
    if (isSecondaryFilter) return null;
    if (activeTab === 'recent' && onClearRecentTracks && recentOrdered.length > 0) {
      return {
        label: `Remove All (${recentOrdered.length})`,
        ariaLabel: `Remove all ${recentOrdered.length} recent tracks`,
        onClick: onClearRecentTracks,
      };
    }
    if (activeTab === 'liked' && onClearFavorites && favoriteTracks.length > 0) {
      return {
        label: `Remove All (${favoriteTracks.length})`,
        ariaLabel: `Remove all ${favoriteTracks.length} liked songs`,
        onClick: onClearFavorites,
      };
    }
    if (activeTab === 'unmatched' && onClearUnmatchedTracks && unmatchedTracks.length > 0) {
      return {
        label: `Remove All (${unmatchedTracks.length})`,
        ariaLabel: `Remove all ${unmatchedTracks.length} unmatched tracks`,
        onClick: onClearUnmatchedTracks,
      };
    }
    return null;
  }, [
    isSecondaryFilter,
    activeTab,
    onClearRecentTracks,
    recentOrdered.length,
    onClearFavorites,
    favoriteTracks.length,
    onClearUnmatchedTracks,
    unmatchedTracks.length,
  ]);

  return (
    <div className="vesper-view-enter mx-auto max-w-[1220px] space-y-6 px-4 pb-12 sm:px-5 sm:pb-14 xl:px-6">
      {/* Edge-to-Edge Atmospheric Stage Header */}
      <header className="relative z-20 -mx-4 px-4 pt-6 pb-6 sm:-mx-5 sm:px-5 sm:pt-7 xl:-mx-6 xl:px-6">
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          {headerBackdropUrl && (
            <div className="absolute inset-0 opacity-[0.18]">
              <ResilientCoverImg
                src={headerBackdropUrl}
                alt=""
                decorative
                priority
                targetPx={160}
                className="h-full w-full scale-110 object-cover object-center blur-2xl transform-gpu"
              />
            </div>
          )}
          <div
            className="absolute inset-0"
            style={{
              background: `radial-gradient(ellipse 68% 95% at 15% 15%, rgba(${ambientRgb}, 0.2) 0%, transparent 65%), linear-gradient(180deg, rgba(16,10,16,0.32) 0%, rgba(7,7,9,0.72) 68%, #070709 100%)`,
            }}
          />
          <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-white/[0.08] to-transparent" />
        </div>

        <div className="relative z-10 flex flex-wrap items-end justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3.5 sm:gap-4">
            {!isSecondaryFilter && activeTab === 'liked' ? (
              <span
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#D01840] via-[#8E2468] to-[#4636B8] ring-1 ring-white/[0.14] shadow-[0_14px_30px_-10px_rgba(208,24,64,0.55)] sm:h-15 sm:w-15"
                aria-hidden="true"
              >
                <Heart className="h-6 w-6 fill-[#FCFCFC] text-[#FCFCFC] sm:h-7 sm:w-7" />
              </span>
            ) : !isSecondaryFilter && activeTab === 'offline' ? (
              <span
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#12707c] via-[#0c485c] to-[#082534] ring-1 ring-[#5eead4]/25 shadow-[0_14px_30px_-10px_rgba(20,184,166,0.45)] sm:h-15 sm:w-15"
                aria-hidden="true"
              >
                <Download className="h-6 w-6 text-[#5eead4] sm:h-7 sm:w-7" />
              </span>
            ) : null}
            <div className="min-w-0">
              <p
                className={`mb-1 text-[11px] font-semibold tracking-[0.14em] uppercase ${
                  !isSecondaryFilter && activeTab === 'offline'
                    ? 'text-[#5eead4]'
                    : 'text-[#F06078]'
                }`}
              >
                {pageEyebrow}
              </p>
              <h1 className="font-display text-[clamp(1.65rem,2.7vw,2.25rem)] leading-[1.06] font-bold tracking-[-0.03em] text-[#FCFCFC]">
                {pageTitle}
              </h1>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-[#9696a4] tabular-nums sm:text-[13.5px]">
              {activeTab === 'unmatched' && !isSecondaryFilter ? (
                <span className="whitespace-nowrap">
                  {filteredTracks.length} {filteredTracks.length === 1 ? 'track' : 'tracks'} waiting for a playable match
                </span>
              ) : (
                <>
                  <span className="whitespace-nowrap">
                    {filteredTracks.length} {filteredTracks.length === 1 ? 'track' : 'tracks'}
                  </span>
                  {filteredTracks.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="whitespace-nowrap">{formatTotalDuration(filteredTracks)}</span>
                    </>
                  )}
                  {activeTab === 'offline' && !isSecondaryFilter && savedOfflineBytes > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="whitespace-nowrap text-[#70d69c]">
                        {formatBytes(savedOfflineBytes)} saved
                      </span>
                    </>
                  )}
                </>
              )}
            </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Compact Add / Import Menu */}
            <div className="relative" ref={importMenuRef}>
              <button
                type="button"
                onClick={() => setImportMenuOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={importMenuOpen}
                className={`inline-flex h-9.5 shrink-0 items-center gap-1.5 rounded-full px-4 text-[12.5px] font-medium backdrop-blur-md transition-colors whitespace-nowrap ${
                  importMenuOpen
                    ? 'bg-white/[0.16] text-[#FCFCFC] ring-1 ring-white/[0.18]'
                    : 'bg-white/[0.08] text-[#E4E4EC] hover:bg-white/[0.14] hover:text-[#FCFCFC]'
                }`}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Music</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[#9a9aa8] transition-transform duration-150 ${importMenuOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {importMenuOpen && (
                <div
                  role="menu"
                  aria-label="Add or import music"
                  className="absolute top-[calc(100%+8px)] left-0 z-50 w-[272px] max-w-[calc(100vw-32px)] rounded-2xl border border-white/[0.11] bg-[#121217] p-1.5 shadow-[0_24px_56px_-12px_rgba(0,0,0,0.95)] sm:left-auto sm:right-0"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setImportMenuOpen(false);
                      onOpenAddLocal();
                    }}
                    className="flex w-full min-h-[44px] items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.08] sm:min-h-0"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.07] text-[#D8D8E4]" aria-hidden="true">
                      <FolderPlus className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12.5px] font-semibold text-[#FCFCFC]">Add Local Files</span>
                      <span className="block text-[11px] text-[#848494]">MP3, FLAC, WAV, M4A, OGG &amp; more</span>
                    </span>
                  </button>
                  {onOpenAddFolder && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setImportMenuOpen(false);
                        onOpenAddFolder();
                      }}
                      className="flex w-full min-h-[44px] items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.08] sm:min-h-0"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2dd4bf]/14 text-[#5eead4]" aria-hidden="true">
                        <FolderOpen className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12.5px] font-semibold text-[#FCFCFC]">Add Music Folder</span>
                        <span className="block text-[11px] text-[#848494]">Scan a folder &amp; subfolders</span>
                      </span>
                    </button>
                  )}
                  {onOpenAddAudioUrl && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setImportMenuOpen(false);
                        onOpenAddAudioUrl();
                      }}
                      className="flex w-full min-h-[44px] items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.08] sm:min-h-0"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.07] text-[#D8D8E4]" aria-hidden="true">
                        <Globe className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12.5px] font-semibold text-[#FCFCFC]">Add Audio URL</span>
                        <span className="block text-[11px] text-[#848494]">Direct HTTPS stream link</span>
                      </span>
                    </button>
                  )}
                  <div className="my-1 border-t border-white/[0.06]" aria-hidden="true" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setImportMenuOpen(false);
                      onOpenPasteSpotifyLink();
                    }}
                    className="flex w-full min-h-[44px] items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.08] sm:min-h-0"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#D01840]/18 text-[#F06078]" aria-hidden="true">
                      <Link2 className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12.5px] font-semibold text-[#FCFCFC]">Paste Spotify Link</span>
                      <span className="block text-[11px] text-[#848494]">Import playlist or tracks</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setImportMenuOpen(false);
                      onOpenImportCsv();
                    }}
                    className="flex w-full min-h-[44px] items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-white/[0.08] sm:min-h-0"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.07] text-[#D8D8E4]" aria-hidden="true">
                      <FileUp className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12.5px] font-semibold text-[#FCFCFC]">Import Exportify CSV</span>
                      <span className="block text-[11px] text-[#848494]">Match tracks from CSV</span>
                    </span>
                  </button>
                  <p className="mt-1 border-t border-white/[0.06] px-2.5 pt-2 pb-1 text-center text-[11px] text-[#727282]">
                    Or drag &amp; drop files anywhere
                  </p>
                </div>
              )}
            </div>

            {playableFiltered.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  playableFiltered[0] &&
                  onPlayTrack(
                    playableFiltered[0],
                    playableFiltered,
                    activeTab === 'offline' ? 'Offline Music' : activeTab === 'liked' ? 'Liked Songs' : activeTab === 'recent' ? 'Recently Played' : 'Your Library'
                  )
                }
                className="vesper-crimson-glow inline-flex h-9.5 shrink-0 items-center gap-2 rounded-full bg-[#D01840] px-4.5 text-[12.5px] font-semibold text-[#FCFCFC] transition-all hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap"
              >
                <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Play All</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Unified Search + Action Row */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="relative w-full sm:max-w-[340px]">
            <label htmlFor="library-filter-input" className="sr-only">
              Filter library
            </label>
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#707070]"
              aria-hidden="true"
            />
            <input
              id="library-filter-input"
              type="text"
              role="searchbox"
              value={localFilter}
              onChange={(e) => setLocalFilter(e.target.value)}
              placeholder={
                activeTab === 'recent'
                  ? 'Filter recent history...'
                  : activeTab === 'liked'
                  ? 'Filter liked songs...'
                  : activeTab === 'offline'
                  ? 'Filter offline music...'
                  : 'Filter unmatched tracks...'
              }
              className="h-9 w-full rounded-full border border-transparent bg-white/[0.05] pr-8 pl-9 text-[16px] text-[#FCFCFC] placeholder-[#7a7a88] transition-colors hover:bg-white/[0.075] focus:border-white/[0.16] focus:bg-white/[0.085] focus:outline-none sm:text-[12.5px]"
            />
            {localFilter && (
              <button
                type="button"
                onClick={() => setLocalFilter('')}
                aria-label="Clear library filter"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-0.5 text-[#787886] hover:text-[#FCFCFC]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {isSecondaryFilter && (
            <button
              type="button"
              onClick={() => onSourceFilterChange('offline')}
              className="inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.06] px-3 text-[12px] font-medium text-[#E0E0E8] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <span>{SECONDARY_FILTER_LABELS[sourceFilter] ?? sourceFilter}</span>
              <X className="h-3 w-3 text-[#9a9aa8]" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'unmatched' && !isSecondaryFilter && unmatchedTracks.length > 0 && onAutoMatchAll && (
            <button
              type="button"
              disabled={matchingBusy}
              onClick={onAutoMatchAll}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#D01840] px-3.5 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-60 whitespace-nowrap"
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

          {playableFiltered.length >= 2 && (
            <button
              type="button"
              onClick={() => onSmartShufflePlay(playableFiltered)}
              aria-label="Smart shuffle tracks"
              title="Smart Shuffle"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/[0.07] bg-white/[0.045] px-3.5 text-[12.5px] font-medium text-[#C8C8D2] transition-colors hover:border-white/[0.14] hover:bg-white/[0.09] hover:text-[#F06078] whitespace-nowrap"
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Shuffle</span>
            </button>
          )}

          {clearAllConfig && (
            <button
              type="button"
              onClick={clearAllConfig.onClick}
              aria-label={clearAllConfig.ariaLabel}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#D01840]/12 px-3.5 text-[12.5px] font-medium text-[#ff7b89] transition-colors hover:bg-[#D01840]/26 hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{clearAllConfig.label}</span>
            </button>
          )}
        </div>
      </div>

      {activeTab === 'offline' && !isSecondaryFilter ? (
        <OfflineLibrarySection
          tracks={tracks}
          playlists={playlists}
          likedTrackIds={likedTrackIds}
          currentTrackId={currentTrackId}
          isPlaying={isPlaying}
          query={localFilter}
          activeDownloadIds={activeDownloadIds ?? new Set(downloadingTrackId ? [downloadingTrackId] : [])}
          failedDownloads={failedDownloads}
          upgradingPreviews={upgradingPreviews}
          effectiveOffline={effectiveOffline}
          playlistDownloadProgress={playlistDownloadProgress}
          onCancelPlaylistDownload={onCancelPlaylistDownload}
          onPlayTrack={onPlayTrack}
          onTogglePlay={onTogglePlay}
          onToggleLike={onToggleLike}
          onPlayNext={onPlayNext}
          onAddToPlaylist={onAddToPlaylist}
          onOpenSpotify={onOpenSpotify}
          onLinkTrack={onLinkTrack}
          onShareTrack={onShareTrack}
          onOpenArtist={onOpenArtist}
          onOpenPlaylist={onOpenPlaylist}
          onSaveTrackOffline={onSaveTrackOffline}
          onRemoveOfflineTrack={onRemoveOfflineTrack}
          onDownloadTrackFile={onDownloadTrackFile}
          onChooseDownloadSource={onChooseDownloadSource}
          onRetryFailedDownload={onRetryFailedDownload}
          onRetryAllFailedDownloads={onRetryAllFailedDownloads}
          onDismissFailedDownload={onDismissFailedDownload}
          onClearFailedDownloads={onClearFailedDownloads}
          onUpgradeAllPreviews={onUpgradeAllPreviews}
          onClearOfflineTracks={onClearOfflineTracks}
          settings={settings}
          onUpdateSettings={onUpdateSettings}
        />
      ) : (
        <TrackTable
          tracks={filteredTracks}
          currentTrackId={currentTrackId}
          isPlaying={isPlaying}
          likedTrackIds={likedTrackIds}
          playlists={playlists}
          sortField={activeTab === 'recent' && !isSecondaryFilter ? undefined : sortField}
          sortDir={sortDir}
          onSort={activeTab === 'recent' && !isSecondaryFilter ? undefined : handleSort}
          onPlayTrack={(t, ctx) =>
            onPlayTrack(
              t,
              ctx,
              activeTab === 'liked'
                ? 'Liked Songs'
                : activeTab === 'recent'
                ? 'Recently Played'
                : 'Your Library'
            )
          }
          onTogglePlay={onTogglePlay}
          onToggleLike={onToggleLike}
          onPlayNext={onPlayNext}
          onAddToPlaylist={onAddToPlaylist}
          onOpenSpotify={onOpenSpotify}
          onLinkTrack={onLinkTrack}
          onShareTrack={onShareTrack}
          onSaveTrackOffline={onSaveTrackOffline}
          onRemoveOfflineTrack={onRemoveOfflineTrack}
          onDownloadTrackFile={onDownloadTrackFile}
          onChooseDownloadSource={onChooseDownloadSource}
          downloadingTrackId={downloadingTrackId}
          activeDownloadIds={activeDownloadIds}
          onOpenArtist={onOpenArtist}
          directOfflineRemove={false}
          onDirectRemoveTrack={directRemoveConfig.handler}
          directRemoveLabel={directRemoveConfig.label}
          emptyMessage={
            isSecondaryFilter
              ? 'No tracks match your current filter.'
              : activeTab === 'recent'
              ? 'No recently played songs yet. Play any track to start your listening history.'
              : activeTab === 'liked'
              ? 'No liked songs yet. Tap the heart on any song to save it here.'
              : 'All caught up — no unmatched tracks right now.'
          }
        />
      )}
    </div>
  );
});
