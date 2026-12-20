import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Disc3,
  FileUp,
  FolderPlus,
  Link2,
  Loader2,
  Play,
  Search,
  Shuffle,
  SlidersHorizontal,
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
import { formatBytes } from '../utils/offline';
import { buildLibraryAlbums } from '../services/musicService';
import { musicBrainzService } from '../services/musicBrainzService';
import { ArtistLinks } from './ArtistLinks';
import { Artwork } from './Artwork';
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
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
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
  onSaveTrackOffline?: (track: Track) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onClearOfflineTracks?: () => void;
  onDownloadTrackFile?: (track: Track) => void;
  downloadingTrackId?: string | null;
  onOpenArtist?: (artistName: string) => void;
  onOpenAlbumForTrack?: (track: Track) => void;
}

type ProviderFilterId = Exclude<LibrarySourceFilter, 'recent' | 'albums' | 'liked' | 'unmatched' | 'imported' | 'offline'>;

const PROVIDER_OPTIONS: Array<{ id: ProviderFilterId; label: string }> = [
  { id: 'all', label: 'All sources' },
  { id: 'youtube', label: 'YouTube Music' },
  { id: 'audius', label: 'Audius' },
  { id: 'jamendo', label: 'Jamendo' },
  { id: 'openverse', label: 'Openverse' },
  { id: 'ccmixter', label: 'ccMixter' },
  { id: 'archive', label: 'Internet Archive' },
  { id: 'deezer', label: 'Deezer' },
  { id: 'preview', label: '30s Previews' },
  { id: 'local', label: 'Local Files' },
];

const PROVIDER_SHORT_LABELS: Record<string, string> = {
  all: 'All sources',
  youtube: 'YouTube',
  audius: 'Audius',
  jamendo: 'Jamendo',
  openverse: 'Openverse',
  ccmixter: 'ccMixter',
  archive: 'Archive',
  deezer: 'Deezer',
  preview: 'Previews',
  local: 'Local',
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
  onDownloadTrackFile,
  downloadingTrackId = null,
  onOpenArtist,
  onOpenAlbumForTrack,
}: LibraryViewProps) {
  const [localFilter, setLocalFilter] = useState('');
  const [sortField, setSortField] = useState<SortField>('source');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [sourceMenuOpen, setSourceMenuOpen] = useState(false);
  const sourceMenuRef = useRef<HTMLDivElement>(null);

  // Online MusicBrainz album search state
  const [mbQuery, setMbQuery] = useState('');
  const [mbResults, setMbResults] = useState<AlbumSummary[]>([]);
  const [mbLoading, setMbLoading] = useState(false);
  const [mbSearched, setMbSearched] = useState(false);

  useEffect(() => {
    if (!sourceMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (sourceMenuRef.current && !sourceMenuRef.current.contains(e.target as Node)) {
        setSourceMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSourceMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [sourceMenuOpen]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const localAlbums = useMemo(() => buildLibraryAlbums(tracks), [tracks]);

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const recentOrdered = useMemo(
    () =>
      recentIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t)),
    [recentIds, trackById]
  );

  const counts = useMemo(
    () => ({
      all: tracks.length,
      recent: recentOrdered.length,
      albums: localAlbums.length + mbResults.length,
      youtube: tracks.filter((t) => t.source === 'youtube').length,
      audius: tracks.filter((t) => t.source === 'audius').length,
      jamendo: tracks.filter((t) => t.source === 'jamendo').length,
      openverse: tracks.filter((t) => t.source === 'openverse').length,
      ccmixter: tracks.filter((t) => t.source === 'ccmixter').length,
      archive: tracks.filter((t) => t.source === 'archive').length,
      deezer: tracks.filter((t) => t.source === 'deezer').length,
      local: tracks.filter((t) => t.source === 'local').length,
      preview: tracks.filter((t) => t.source === 'preview').length,
      liked: tracks.filter((t) => likedTrackIds.has(t.id)).length,
      offline: tracks.filter((t) => t.offlineCached || t.blobUrl || t.source === 'local').length,
      imported: tracks.filter((t) => t.source === 'imported').length,
      unmatched: tracks.filter((t) => !t.playable && t.source === 'imported').length,
    }),
    [tracks, recentOrdered.length, likedTrackIds, localAlbums.length, mbResults.length]
  );

  const isProviderFiltered =
    sourceFilter !== 'all' &&
    sourceFilter !== 'recent' &&
    sourceFilter !== 'albums' &&
    sourceFilter !== 'liked' &&
    sourceFilter !== 'offline' &&
    sourceFilter !== 'unmatched';

  const activePrimaryTab: 'tracks' | 'recent' | 'albums' | 'liked' | 'offline' | 'unmatched' =
    sourceFilter === 'recent'
      ? 'recent'
      : sourceFilter === 'albums'
      ? 'albums'
      : sourceFilter === 'liked'
      ? 'liked'
      : sourceFilter === 'offline'
      ? 'offline'
      : sourceFilter === 'unmatched'
      ? 'unmatched'
      : 'tracks';

  const filteredTracks = useMemo(() => {
    const q = normalizeText(localFilter);
    if (sourceFilter === 'recent') {
      if (!q) return recentOrdered;
      return recentOrdered.filter((t) =>
        normalizeText(`${t.title} ${t.artist} ${t.album} ${t.genre}`).includes(q)
      );
    }
    const list = tracks.filter((t) => {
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
      if (sourceFilter === 'unmatched' && (t.playable || t.source !== 'imported')) return false;
      if (sourceFilter === 'liked' && !likedTrackIds.has(t.id)) return false;
      if (sourceFilter === 'offline' && !(t.offlineCached || t.blobUrl || t.source === 'local')) return false;
      if (!q) return true;
      return normalizeText(`${t.title} ${t.artist} ${t.album} ${t.genre}`).includes(q);
    });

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
  }, [tracks, recentOrdered, sourceFilter, localFilter, sortField, sortDir, likedTrackIds]);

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

  const playableFiltered = filteredTracks.filter((t) => t.playable);
  const savedOfflineTracks = useMemo(() => tracks.filter((t) => Boolean(t.offlineCached)), [tracks]);
  const savedOfflineBytes = useMemo(
    () => savedOfflineTracks.reduce((sum, t) => sum + (t.offlineSizeBytes ?? 0), 0),
    [savedOfflineTracks]
  );

  const filteredLocalAlbums = useMemo(() => {
    const q = normalizeText(localFilter);
    if (!q) return localAlbums;
    return localAlbums.filter((a) => normalizeText(`${a.title} ${a.artist} ${a.genre ?? ''}`).includes(q));
  }, [localAlbums, localFilter]);

  const primaryTabs: Array<{
    id: 'tracks' | 'recent' | 'albums' | 'liked' | 'offline' | 'unmatched';
    label: string;
    count: number;
    targetFilter: LibrarySourceFilter;
    accent?: boolean;
  }> = [
    { id: 'tracks', label: 'Tracks', count: counts.all, targetFilter: 'all' },
    { id: 'recent', label: 'Recent', count: counts.recent, targetFilter: 'recent' },
    { id: 'albums', label: 'Albums', count: counts.albums, targetFilter: 'albums' },
    { id: 'liked', label: 'Favorites', count: counts.liked, targetFilter: 'liked' },
    { id: 'offline', label: 'Offline', count: counts.offline, targetFilter: 'offline' },
    ...(counts.unmatched > 0 || sourceFilter === 'unmatched'
      ? [
          {
            id: 'unmatched' as const,
            label: 'Unmatched',
            count: counts.unmatched,
            targetFilter: 'unmatched' as LibrarySourceFilter,
            accent: true,
          },
        ]
      : []),
  ];

  const pageTitle =
    sourceFilter === 'recent'
      ? 'Recently Played'
      : sourceFilter === 'liked'
      ? 'Favorites'
      : sourceFilter === 'offline'
      ? 'Saved Offline'
      : sourceFilter === 'albums'
      ? 'Albums'
      : sourceFilter === 'unmatched'
      ? 'Unmatched'
      : 'Library';

  const matchingBusy = Boolean(autoMatchProgress?.running);

  const headerBackdropUrl = useMemo(() => {
    const firstCover = filteredTracks.find((t) => t.artwork?.imageUrl)?.artwork?.imageUrl;
    return firstCover ?? localAlbums.find((a) => a.coverUrl)?.coverUrl ?? null;
  }, [filteredTracks, localAlbums]);

  return (
    <div className="vesper-view-enter mx-auto max-w-[1220px] space-y-5 px-5 pb-12 xl:px-6">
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
            background:
              'radial-gradient(ellipse 68% 95% at 15% 15%, rgba(var(--vesper-ambient-rgb, 208, 24, 64), 0.16) 0%, transparent 65%), linear-gradient(180deg, rgba(16,10,16,0.35) 0%, rgba(7,7,9,0.72) 68%, #070709 100%)',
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
              Collection
            </p>
            <h1 className="font-display text-[clamp(1.7rem,2.7vw,2.25rem)] leading-[1.06] font-bold tracking-[-0.03em] text-[#FCFCFC]">
              {pageTitle}
            </h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-[#9696a4] tabular-nums">
              {sourceFilter === 'albums' ? (
                <>
                  <span className="whitespace-nowrap">{localAlbums.length} library albums</span>
                  {mbResults.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="whitespace-nowrap">{mbResults.length} online results</span>
                    </>
                  )}
                </>
              ) : (
                <>
                  <span className="whitespace-nowrap">
                    {filteredTracks.length} {filteredTracks.length === 1 ? 'track' : 'tracks'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="whitespace-nowrap">{playableFiltered.length} playable</span>
                  <span aria-hidden="true">·</span>
                  <span className="whitespace-nowrap">{formatTotalDuration(filteredTracks)}</span>
                  {sourceFilter === 'offline' && savedOfflineBytes > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="whitespace-nowrap text-[#70d69c]">
                        {formatBytes(savedOfflineBytes)} saved
                      </span>
                    </>
                  )}
                  {isProviderFiltered && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="whitespace-nowrap text-[#F06078]">
                        {PROVIDER_SHORT_LABELS[sourceFilter] ?? sourceFilter}
                      </span>
                    </>
                  )}
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenAddLocal}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 text-[12.5px] font-medium text-[#d4d4de] backdrop-blur-md transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Files</span>
            </button>

            <button
              type="button"
              onClick={onOpenPasteSpotifyLink}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 text-[12.5px] font-medium text-[#d4d4de] backdrop-blur-md transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <Link2 className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
              <span>Paste Link</span>
            </button>

            <button
              type="button"
              onClick={onOpenImportCsv}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 text-[12.5px] font-medium text-[#d4d4de] backdrop-blur-md transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Import CSV</span>
            </button>

            {sourceFilter === 'offline' && onClearOfflineTracks && savedOfflineTracks.length > 0 && (
              <button
                type="button"
                onClick={onClearOfflineTracks}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#D01840]/15 px-3.5 text-[12.5px] font-medium text-[#ff7b89] transition-colors hover:bg-[#D01840]/30 hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Remove All ({savedOfflineTracks.length})</span>
              </button>
            )}

            {sourceFilter !== 'albums' && (
              <button
                type="button"
                onClick={() => playableFiltered[0] && onPlayTrack(playableFiltered[0], playableFiltered)}
                disabled={playableFiltered.length === 0}
                className="vesper-crimson-glow ml-1 inline-flex h-9 shrink-0 items-center gap-2 rounded-full bg-[#D01840] px-4.5 text-[12.5px] font-semibold text-[#FCFCFC] transition-all hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-40 disabled:shadow-none whitespace-nowrap"
              >
                <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Play All</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Clean Single-Row Underline Tabs */}
      <div className="border-b border-white/[0.07]">
        <div
          className="no-scrollbar flex items-center gap-6 overflow-x-auto"
          role="tablist"
          aria-label="Library sections"
        >
          {primaryTabs.map((tab) => {
            const active = activePrimaryTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSourceFilterChange(tab.targetFilter)}
                className={`group relative flex shrink-0 items-center gap-2 pb-3 text-[13.5px] font-medium transition-colors whitespace-nowrap ${
                  active ? 'text-[#FCFCFC]' : 'text-[#8e8e98] hover:text-[#FCFCFC]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`font-mono text-[11.5px] tabular-nums ${
                    active
                      ? tab.accent
                        ? 'text-[#F85038]'
                        : 'text-[#F06078]'
                      : tab.accent
                      ? 'text-[#F85038]/80'
                      : 'text-[#666670] group-hover:text-[#9898a2]'
                  }`}
                >
                  {tab.count}
                </span>
                {active && (
                  <span
                    className={`absolute right-0 bottom-[-1px] left-0 h-[2px] rounded-full ${
                      tab.accent ? 'bg-[#F85038]' : 'bg-[#D01840]'
                    }`}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Unified Filter & Control Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative min-w-[200px] max-w-[360px] flex-1">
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
            placeholder={sourceFilter === 'albums' ? 'Filter your albums...' : 'Filter tracks, artists, albums...'}
            className="h-9 w-full rounded-full border border-white/[0.07] bg-white/[0.045] pr-3 pl-9 text-[12.5px] text-[#FCFCFC] placeholder-[#707078] transition-colors focus:border-[#D01840]/60 focus:bg-white/[0.07] focus:outline-none"
          />
        </div>

        {sourceFilter !== 'albums' && (
          <div className="flex items-center gap-2">
            {/* Compact Source Dropdown (replaces 10-pill clutter) */}
            {activePrimaryTab === 'tracks' && (
              <div className="relative flex items-center gap-1" ref={sourceMenuRef}>
                <button
                  type="button"
                  onClick={() => setSourceMenuOpen((o) => !o)}
                  aria-haspopup="listbox"
                  aria-expanded={sourceMenuOpen}
                  className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                    isProviderFiltered
                      ? 'border-[#D01840]/50 bg-[#24161b] text-[#FCFCFC]'
                      : 'border-white/[0.07] bg-white/[0.045] text-[#C8C8D2] hover:border-white/[0.14] hover:bg-white/[0.08] hover:text-[#FCFCFC]'
                  }`}
                >
                  <SlidersHorizontal
                    className={`h-3.5 w-3.5 ${isProviderFiltered ? 'text-[#F06078]' : 'text-[#808088]'}`}
                    aria-hidden="true"
                  />
                  <span>{PROVIDER_SHORT_LABELS[sourceFilter] ?? 'All sources'}</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-[#707070] transition-transform ${sourceMenuOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>

                {isProviderFiltered && (
                  <button
                    type="button"
                    onClick={() => {
                      onSourceFilterChange('all');
                      setSourceMenuOpen(false);
                    }}
                    title="Clear source filter"
                    aria-label="Clear source filter"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/[0.07] bg-white/[0.045] text-[#9e9ea8] transition-colors hover:border-white/[0.14] hover:bg-white/[0.09] hover:text-[#FCFCFC]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}

                {sourceMenuOpen && (
                  <div
                    role="listbox"
                    aria-label="Filter by source"
                    className="absolute top-11 right-0 z-30 w-[210px] rounded-xl border border-white/[0.08] bg-[#111116] p-1.5 shadow-[0_18px_40px_-10px_rgba(0,0,0,0.85)]"
                  >
                    {PROVIDER_OPTIONS.map((opt) => {
                      const selected = sourceFilter === opt.id;
                      const count = counts[opt.id];
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          onClick={() => {
                            onSourceFilterChange(opt.id);
                            setSourceMenuOpen(false);
                          }}
                          className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] transition-colors ${
                            selected
                              ? 'bg-[#24161b] font-medium text-[#FCFCFC]'
                              : 'text-[#B8B8C0] hover:bg-[#1c1c23] hover:text-[#FCFCFC]'
                          }`}
                        >
                          <span className="w-3.5 shrink-0">
                            {selected && <Check className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />}
                          </span>
                          <span className="truncate">{opt.label}</span>
                          <span
                            className={`ml-auto font-mono text-[11px] tabular-nums ${
                              selected ? 'text-[#F06078]' : 'text-[#666670]'
                            }`}
                          >
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => onSmartShufflePlay(playableFiltered)}
              disabled={playableFiltered.length < 2}
              aria-label="Smart shuffle filtered tracks"
              title="Smart Shuffle"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/[0.07] bg-white/[0.045] px-3.5 text-[12.5px] font-medium text-[#C8C8D2] transition-colors hover:border-white/[0.14] hover:bg-white/[0.09] hover:text-[#F06078] disabled:opacity-35 whitespace-nowrap"
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Shuffle</span>
            </button>
          </div>
        )}
      </div>

      {/* Albums View (Library + Online MusicBrainz / Cover Art Archive) */}
      {sourceFilter === 'albums' ? (
        <div className="space-y-8">
          {/* MusicBrainz Online Album Search (unboxed canvas strip) */}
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
                    Querying MusicBrainz (rate-limited at ~1 req/sec)...
                  </p>
                ) : mbResults.length === 0 ? (
                  <p className="py-6 text-center text-[13px] text-[#707070]">
                    No online albums returned. You may be offline or try a different search term.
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

          {/* Local / Library Albums Grid */}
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
      ) : (
        <>
          {/* Unmatched Action Bar with One-Click Auto-Match All */}
          {sourceFilter === 'unmatched' && filteredTracks.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] pb-4 text-[12.5px] text-[#B8B8C0]">
              <span>
                Automatically find playable matches for all unmatched tracks, or link/open them individually below.
              </span>
              <div className="flex items-center gap-3">
                <span className="shrink-0 font-mono text-[11.5px] text-[#F85038] tabular-nums">
                  {filteredTracks.length} pending
                </span>
                {onAutoMatchAll && (
                  <button
                    type="button"
                    disabled={matchingBusy}
                    onClick={onAutoMatchAll}
                    className="inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-60 whitespace-nowrap"
                  >
                    {matchingBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {matchingBusy
                        ? `Matching ${autoMatchProgress?.done ?? 0}/${autoMatchProgress?.total ?? filteredTracks.length}…`
                        : 'Auto-Match All'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Track Table */}
          <TrackTable
            tracks={filteredTracks}
            currentTrackId={currentTrackId}
            isPlaying={isPlaying}
            likedTrackIds={likedTrackIds}
            playlists={playlists}
            sortField={sourceFilter === 'recent' ? undefined : sortField}
            sortDir={sortDir}
            onSort={sourceFilter === 'recent' ? undefined : handleSort}
            onPlayTrack={onPlayTrack}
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
            onOpenArtist={onOpenArtist}
            onOpenAlbum={onOpenAlbumForTrack}
            directOfflineRemove={sourceFilter === 'offline'}
            emptyMessage={
              sourceFilter === 'recent'
                ? 'Nothing played yet. Play any track to build your listening history.'
                : sourceFilter === 'offline'
                ? 'No saved offline songs yet. Click the download icon on any Audius, Jamendo, Archive, ccMixter, or local track to save it for offline playback.'
                : sourceFilter === 'unmatched'
                ? 'No unmatched imported tracks. Everything is playable inside Vesper.'
                : sourceFilter === 'youtube'
                ? 'No YouTube tracks loaded yet. Search mainstream songs in the top bar or Explore to play full songs live.'
                : sourceFilter === 'deezer'
                ? 'No Deezer previews loaded yet. Search any artist or album to discover covers and 30s previews.'
                : sourceFilter === 'jamendo'
                ? 'No Jamendo tracks loaded yet. Search Jamendo in Explore to stream Creative Commons releases.'
                : sourceFilter === 'openverse'
                ? 'No Openverse tracks loaded yet. Search any mood or genre in Search to discover Creative Commons music.'
                : sourceFilter === 'ccmixter'
                ? 'No ccMixter tracks loaded yet. Search any genre like electronic, jazz, or lofi to stream full CC MP3s.'
                : sourceFilter === 'archive'
                ? 'No Internet Archive tracks loaded yet. Search live recordings in Explore or import a Spotify link.'
                : sourceFilter === 'liked'
                ? 'No favorite tracks yet. Click the heart on any track to save it here.'
                : 'No tracks match your current filter.'
            }
          />
        </>
      )}
    </div>
  );
}
