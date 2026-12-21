import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Disc3,
  Download,
  FileUp,
  FolderPlus,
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
  AlbumSummary,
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
import { buildLibraryAlbums } from '../services/musicService';
import { musicBrainzService } from '../services/musicBrainzService';
import { ArtistLinks } from './ArtistLinks';
import { Artwork } from './Artwork';
import { OfflineLibrarySection, type FailedDownloadItem } from './OfflineLibrarySection';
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
  onOpenAlbum: (album: AlbumSummary) => void;
  onPlayTrack: (track: Track, contextTracks: Track[], contextLabel?: string) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[]) => void;
  onToggleLike: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onOpenSpotify: (track: Track) => void;
  onLinkTrack: (track: Track) => void;
  onOpenImportCsv: () => void;
  onOpenPasteSpotifyLink: () => void;
  onOpenAddLocal: () => void;
  onSaveTrackOffline?: (track: Track, options?: { forceUpgrade?: boolean }) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onClearOfflineTracks?: () => void;
  onRemoveRecentTrack?: (trackId: string) => void;
  onClearRecentTracks?: () => void;
  onClearFavorites?: () => void;
  onRemoveUnmatchedTrack?: (trackId: string) => void;
  onClearUnmatchedTracks?: () => void;
  onDownloadTrackFile?: (track: Track) => void;
  downloadingTrackId?: string | null;
  activeDownloadIds?: Set<string>;
  failedDownloads?: FailedDownloadItem[];
  upgradingPreviews?: boolean;
  effectiveOffline?: boolean;
  onRetryFailedDownload?: (item: FailedDownloadItem) => void;
  onDismissFailedDownload?: (trackId: string) => void;
  onClearFailedDownloads?: () => void;
  onUpgradeAllPreviews?: () => void;
  onOpenPlaylist?: (playlistId: string) => void;
  onOpenArtist?: (artistName: string) => void;
  onOpenAlbumForTrack?: (track: Track) => void;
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

export function LibraryView({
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
  onOpenAlbum,
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onToggleLike,
  onPlayNext,
  onAddToPlaylist,
  onOpenSpotify,
  onLinkTrack,
  onOpenImportCsv,
  onOpenPasteSpotifyLink,
  onOpenAddLocal,
  onSaveTrackOffline,
  onRemoveOfflineTrack,
  onClearOfflineTracks,
  onRemoveRecentTrack,
  onClearRecentTracks,
  onClearFavorites,
  onRemoveUnmatchedTrack,
  onClearUnmatchedTracks,
  onDownloadTrackFile,
  downloadingTrackId = null,
  activeDownloadIds,
  failedDownloads = [],
  upgradingPreviews = false,
  effectiveOffline = false,
  onRetryFailedDownload,
  onDismissFailedDownload,
  onClearFailedDownloads,
  onUpgradeAllPreviews,
  onOpenPlaylist,
  onOpenArtist,
  onOpenAlbumForTrack,
}: LibraryViewProps) {
  const [localFilter, setLocalFilter] = useState('');
  const [sortField, setSortField] = useState<SortField>('source');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const importMenuRef = useRef<HTMLDivElement>(null);

  // Online MusicBrainz album search state (used when opening Albums from Sidebar)
  const [mbQuery, setMbQuery] = useState('');
  const [mbResults, setMbResults] = useState<AlbumSummary[]>([]);
  const [mbLoading, setMbLoading] = useState(false);
  const [mbSearched, setMbSearched] = useState(false);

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

  const isAlbumsView = sourceFilter === 'albums';
  const isSecondaryFilter = isSecondaryLibraryFilter(sourceFilter);
  const normalizedTab = normalizeLibraryTab(sourceFilter);
  const activeTab: LibraryPrimaryTab = normalizedTab === 'albums' ? 'recent' : normalizedTab;

  const localAlbums = useMemo(() => buildLibraryAlbums(tracks), [tracks]);
  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  const recentOrdered = useMemo(
    () =>
      recentIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t)),
    [recentIds, trackById]
  );

  const favoriteTracks = useMemo(
    () => tracks.filter((t) => likedTrackIds.has(t.id)),
    [tracks, likedTrackIds]
  );

  const offlineTracks = useMemo(
    () => tracks.filter((t) => isTrackAvailableOffline(t)),
    [tracks]
  );

  const savedOfflineTracks = useMemo(
    () => tracks.filter((t) => Boolean(t.offlineCached)),
    [tracks]
  );

  const savedOfflineBytes = useMemo(
    () => savedOfflineTracks.reduce((sum, t) => sum + (t.offlineSizeBytes ?? 0), 0),
    [savedOfflineTracks]
  );

  const unmatchedTracks = useMemo(
    () => tracks.filter((t) => !t.playable && t.source === 'imported'),
    [tracks]
  );

  const filteredTracks = useMemo(() => {
    const q = normalizeText(localFilter);
    const matchesQuery = (t: Track) =>
      !q || normalizeText(`${t.title} ${t.artist} ${t.album} ${t.genre}`).includes(q);

    if (isSecondaryFilter) {
      return tracks.filter((t) => {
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
      openverse: 3,
      ccmixter: 4,
      archive: 5,
      deezer: 6,
      preview: 7,
      radio: 8,
      local: 9,
      imported: 10,
    };
    const mult = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortField) {
        case 'title':
          return a.title.localeCompare(b.title) * mult;
        case 'artist':
          return a.artist.localeCompare(b.artist) * mult;
        case 'album':
          return a.album.localeCompare(b.album) * mult;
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
    tracks,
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

  const handleMbSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = mbQuery.trim();
    if (!q) return;
    setMbLoading(true);
    setMbSearched(true);
    const results = await musicBrainzService.searchAlbums(q, 12);
    setMbResults(results);
    setMbLoading(false);
  };

  const playableFiltered = useMemo(
    () => filteredTracks.filter((t) => t.playable),
    [filteredTracks]
  );

  const filteredLocalAlbums = useMemo(() => {
    const q = normalizeText(localFilter);
    if (!q) return localAlbums;
    return localAlbums.filter((a) =>
      normalizeText(`${a.title} ${a.artist} ${a.genre ?? ''}`).includes(q)
    );
  }, [localAlbums, localFilter]);

  const pageEyebrow = isAlbumsView
    ? 'Collection'
    : isSecondaryFilter
    ? 'Source'
    : activeTab === 'recent'
    ? 'History'
    : activeTab === 'liked'
    ? 'Collection'
    : activeTab === 'offline'
    ? 'Downloads'
    : 'Needs Match';

  const pageTitle = isAlbumsView
    ? 'Albums'
    : isSecondaryFilter
    ? SECONDARY_FILTER_LABELS[sourceFilter] ?? 'Library'
    : activeTab === 'recent'
    ? 'Recently Played'
    : activeTab === 'liked'
    ? 'Liked Songs'
    : activeTab === 'offline'
    ? 'Offline'
    : 'Unmatched';

  const ambientRgb = isAlbumsView
    ? '74, 222, 128'
    : !isSecondaryFilter && activeTab === 'offline'
    ? '45, 212, 191'
    : '208, 24, 64';

  const matchingBusy = Boolean(autoMatchProgress?.running);

  const headerBackdropUrl = useMemo(() => {
    const firstCover = filteredTracks.find((t) => t.artwork?.imageUrl)?.artwork?.imageUrl;
    return firstCover ?? localAlbums.find((a) => a.coverUrl)?.coverUrl ?? null;
  }, [filteredTracks, localAlbums]);

  const directRemoveConfig = useMemo(() => {
    if (isAlbumsView || isSecondaryFilter) {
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
    isAlbumsView,
    isSecondaryFilter,
    activeTab,
    onRemoveRecentTrack,
    onToggleLike,
    onRemoveUnmatchedTrack,
  ]);

  const clearAllConfig = useMemo(() => {
    if (isAlbumsView || isSecondaryFilter) return null;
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
    isAlbumsView,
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
    <div className="vesper-view-enter mx-auto max-w-[1220px] space-y-6 px-5 pb-14 xl:px-6">
      {/* Edge-to-Edge Atmospheric Stage Header */}
      <header className="relative -mx-5 overflow-hidden px-5 pt-7 pb-6 xl:-mx-6 xl:px-6">
        {headerBackdropUrl && (
          <img
            src={headerBackdropUrl}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover object-center opacity-16 blur-3xl saturate-150 transition-opacity duration-700"
          />
        )}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(ellipse 68% 95% at 15% 15%, rgba(${ambientRgb}, 0.16) 0%, transparent 65%), linear-gradient(180deg, rgba(16,10,16,0.35) 0%, rgba(7,7,9,0.72) 68%, #070709 100%)`,
          }}
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-white/[0.08] to-transparent"
          aria-hidden="true"
        />

        <div className="relative z-10 flex flex-wrap items-end justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            {isAlbumsView ? (
              <span
                className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0e4f42] to-[#0a2420] ring-1 ring-white/[0.08] shadow-lg sm:flex"
                aria-hidden="true"
              >
                <Disc3 className="h-7 w-7 text-[#4ade80]" />
              </span>
            ) : !isSecondaryFilter && activeTab === 'liked' ? (
              <span
                className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#D01840] via-[#8E2468] to-[#4636B8] ring-1 ring-white/[0.08] shadow-lg sm:flex"
                aria-hidden="true"
              >
                <Heart className="h-7 w-7 fill-[#FCFCFC] text-[#FCFCFC]" />
              </span>
            ) : !isSecondaryFilter && activeTab === 'offline' ? (
              <span
                className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0f5b66] via-[#0b3e4f] to-[#082230] ring-1 ring-white/[0.08] shadow-lg sm:flex"
                aria-hidden="true"
              >
                <Download className="h-7 w-7 text-[#5eead4]" />
              </span>
            ) : null}
            <div className="min-w-0">
              <p
                className={`mb-1 text-[11.5px] font-semibold tracking-[0.14em] uppercase ${
                  isAlbumsView
                    ? 'text-[#4ade80]'
                    : !isSecondaryFilter && activeTab === 'offline'
                    ? 'text-[#5eead4]'
                    : 'text-[#F06078]'
                }`}
              >
                {pageEyebrow}
              </p>
              <h1 className="font-display text-[clamp(1.7rem,2.7vw,2.25rem)] leading-[1.06] font-bold tracking-[-0.03em] text-[#FCFCFC]">
                {pageTitle}
              </h1>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13.5px] text-[#9696a4] tabular-nums">
              {isAlbumsView ? (
                <>
                  <span className="whitespace-nowrap">{localAlbums.length} library albums</span>
                  {mbResults.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="whitespace-nowrap">{mbResults.length} online results</span>
                    </>
                  )}
                </>
              ) : activeTab === 'unmatched' && !isSecondaryFilter ? (
                <>
                  <span className="whitespace-nowrap">
                    {filteredTracks.length} {filteredTracks.length === 1 ? 'track' : 'tracks'} waiting for a playable match
                  </span>
                </>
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
                className="inline-flex h-9.5 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-[12.5px] font-medium text-[#E0E0E8] backdrop-blur-md transition-colors hover:bg-white/[0.13] hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Music</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[#8a8a98] transition-transform ${importMenuOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {importMenuOpen && (
                <div
                  role="menu"
                  aria-label="Add or import music"
                  className="absolute top-11 right-0 z-30 w-[212px] rounded-xl border border-white/[0.08] bg-[#121218] p-1.5 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.85)]"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setImportMenuOpen(false);
                      onOpenAddLocal();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] text-[#E0E0E8] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                  >
                    <FolderPlus className="h-4 w-4 text-[#9a9aa8]" aria-hidden="true" />
                    <span>Add Local Files</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setImportMenuOpen(false);
                      onOpenPasteSpotifyLink();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] text-[#E0E0E8] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                  >
                    <Link2 className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
                    <span>Paste Spotify Link</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setImportMenuOpen(false);
                      onOpenImportCsv();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] text-[#E0E0E8] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                  >
                    <FileUp className="h-4 w-4 text-[#9a9aa8]" aria-hidden="true" />
                    <span>Import Exportify CSV</span>
                  </button>
                </div>
              )}
            </div>

            {!isAlbumsView && playableFiltered.length > 0 && (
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
              type="search"
              value={localFilter}
              onChange={(e) => setLocalFilter(e.target.value)}
              placeholder={
                isAlbumsView
                  ? 'Filter your albums...'
                  : activeTab === 'recent'
                  ? 'Filter recent history...'
                  : activeTab === 'liked'
                  ? 'Filter liked songs...'
                  : activeTab === 'offline'
                  ? 'Filter offline music...'
                  : 'Filter unmatched tracks...'
              }
              className="h-9 w-full rounded-full border border-transparent bg-white/[0.05] pr-3 pl-9 text-[12.5px] text-[#FCFCFC] placeholder-[#7a7a88] transition-colors hover:bg-white/[0.075] focus:border-white/[0.16] focus:bg-white/[0.085] focus:outline-none"
            />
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

        {!isAlbumsView && (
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
        )}
      </div>

      {/* Albums View (reachable directly from Sidebar's Albums shortcut) */}
      {isAlbumsView ? (
        <div className="space-y-8">
          <section className="border-b border-white/[0.06] pb-7">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-[17px] font-semibold text-[#FCFCFC]">
                  Discover Albums Online
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[#80808c]">
                  Search real albums, release years, tracklists, and cover art via MusicBrainz &amp; Cover Art Archive.
                </p>
              </div>
              <form onSubmit={handleMbSearch} className="flex w-full max-w-md items-center gap-2">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#707070]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={mbQuery}
                    onChange={(e) => setMbQuery(e.target.value)}
                    placeholder="e.g., Mezzanine, Daft Punk, Tycho..."
                    aria-label="Search MusicBrainz albums"
                    className="h-9.5 w-full rounded-full border border-[#28282C] bg-[#16161b] pr-3 pl-9.5 text-[12.5px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={mbLoading || !mbQuery.trim()}
                  className="inline-flex h-9.5 shrink-0 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-45"
                >
                  {mbLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Disc3 className="h-3.5 w-3.5" aria-hidden="true" />}
                  <span>Search</span>
                </button>
              </form>
            </div>

            {mbSearched && (
              <div className="mt-5">
                {mbLoading ? (
                  <p className="py-6 text-center text-[13px] text-[#707070]">
                    Querying MusicBrainz...
                  </p>
                ) : mbResults.length === 0 ? (
                  <p className="py-6 text-center text-[13px] text-[#707070]">
                    No online albums returned. Try a different search term.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
                    {mbResults.map((album) => (
                      <div
                        key={album.id}
                        className="vesper-card-lift group relative flex flex-col text-left"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenAlbum(album)}
                          aria-label={`Open album ${album.title}`}
                          className="absolute inset-0 z-0 cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                        />
                        <div className="pointer-events-none relative z-10 w-full overflow-hidden rounded-xl ring-1 ring-white/[0.06] shadow-[0_14px_30px_-14px_rgba(0,0,0,0.85)]">
                          <div className="w-full transition-transform duration-300 group-hover:scale-[1.03]">
                            <Artwork
                              artwork={{
                                imageUrl: album.coverUrl,
                                palette: album.palette,
                                motif: album.motif,
                                monogram: album.monogram,
                              }}
                              alt={album.title}
                              sizeClass="w-full aspect-square"
                              roundedClass="rounded-xl"
                            />
                          </div>
                        </div>
                        <span className="pointer-events-none relative z-10 mt-2.5 truncate font-display text-[14.5px] font-semibold text-[#FCFCFC] transition-colors group-hover:text-[#F06078]">
                          {album.title}
                        </span>
                        <span className="pointer-events-none relative z-10 mt-0.5 truncate text-[12px] text-[#B8B8C0]">
                          <span className="pointer-events-auto relative z-20 inline-block max-w-full truncate">
                            <ArtistLinks artist={album.artist} onOpenArtist={onOpenArtist} />
                          </span>
                        </span>
                        <span className="pointer-events-none relative z-10 mt-1 flex items-center gap-1.5 text-[11px] text-[#707070] tabular-nums">
                          <span className="text-[#F06078]">MusicBrainz</span>
                          {album.year && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{album.year}</span>
                            </>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-4 font-display text-[19px] font-semibold text-[#FCFCFC]">
              In Your Library
            </h2>
            {filteredLocalAlbums.length === 0 ? (
              <p className="py-12 text-center text-[13px] text-[#7c7c88]">
                No library albums match your filter.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
                {filteredLocalAlbums.map((album) => (
                  <div
                    key={album.id}
                    className="vesper-card-lift group relative flex flex-col text-left"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenAlbum(album)}
                      aria-label={`Open album ${album.title}`}
                      className="absolute inset-0 z-0 cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                    />
                    <div className="pointer-events-none relative z-10 w-full overflow-hidden rounded-xl ring-1 ring-white/[0.06] shadow-[0_14px_30px_-14px_rgba(0,0,0,0.85)]">
                      <div className="w-full transition-transform duration-300 group-hover:scale-[1.03]">
                        <Artwork
                          artwork={{
                            imageUrl: album.coverUrl,
                            palette: album.palette,
                            motif: album.motif,
                            monogram: album.monogram,
                          }}
                          alt={album.title}
                          sizeClass="w-full aspect-square"
                          roundedClass="rounded-xl"
                        />
                      </div>
                    </div>
                    <span className="pointer-events-none relative z-10 mt-2.5 truncate font-display text-[14.5px] font-semibold text-[#FCFCFC] transition-colors group-hover:text-[#F06078]">
                      {album.title}
                    </span>
                    <span className="pointer-events-none relative z-10 mt-0.5 truncate text-[12px] text-[#B8B8C0]">
                      <span className="pointer-events-auto relative z-20 inline-block max-w-full truncate">
                        <ArtistLinks artist={album.artist} onOpenArtist={onOpenArtist} />
                      </span>
                    </span>
                    <span className="pointer-events-none relative z-10 mt-1 flex items-center gap-1.5 text-[11px] text-[#707070] tabular-nums">
                      <span className="capitalize">{album.source}</span>
                      <span aria-hidden="true">·</span>
                      <span>{album.trackCount} {album.trackCount === 1 ? 'track' : 'tracks'}</span>
                      {album.year && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{album.year}</span>
                        </>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : activeTab === 'offline' && !isSecondaryFilter ? (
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
          onPlayTrack={onPlayTrack}
          onTogglePlay={onTogglePlay}
          onToggleLike={onToggleLike}
          onPlayNext={onPlayNext}
          onAddToPlaylist={onAddToPlaylist}
          onOpenSpotify={onOpenSpotify}
          onLinkTrack={onLinkTrack}
          onOpenArtist={onOpenArtist}
          onOpenAlbumForTrack={onOpenAlbumForTrack}
          onOpenPlaylist={onOpenPlaylist}
          onSaveTrackOffline={onSaveTrackOffline}
          onRemoveOfflineTrack={onRemoveOfflineTrack}
          onDownloadTrackFile={onDownloadTrackFile}
          onRetryFailedDownload={onRetryFailedDownload}
          onDismissFailedDownload={onDismissFailedDownload}
          onClearFailedDownloads={onClearFailedDownloads}
          onUpgradeAllPreviews={onUpgradeAllPreviews}
          onClearOfflineTracks={onClearOfflineTracks}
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
          onSaveTrackOffline={onSaveTrackOffline}
          onRemoveOfflineTrack={onRemoveOfflineTrack}
          onDownloadTrackFile={onDownloadTrackFile}
          downloadingTrackId={downloadingTrackId}
          activeDownloadIds={activeDownloadIds}
          onOpenArtist={onOpenArtist}
          onOpenAlbum={onOpenAlbumForTrack}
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
}
