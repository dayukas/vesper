import { useMemo, useState } from 'react';
import { FileUp, FolderPlus, Play, Search, Shuffle } from 'lucide-react';
import type { LibrarySourceFilter, Playlist, SortDirection, SortField, Track } from '../types/music';
import { formatTotalDuration, normalizeText } from '../utils/formatters';
import { TrackTable } from './TrackTable';

interface LibraryViewProps {
  tracks: Track[];
  playlists: Playlist[];
  likedTrackIds: Set<string>;
  sourceFilter: LibrarySourceFilter;
  currentTrackId: string | null;
  isPlaying: boolean;
  onSourceFilterChange: (filter: LibrarySourceFilter) => void;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[]) => void;
  onToggleLike: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onOpenSpotify: (track: Track) => void;
  onOpenImportCsv: () => void;
  onOpenAddLocal: () => void;
}

const FILTER_TABS: Array<{ id: LibrarySourceFilter; label: string }> = [
  { id: 'all', label: 'All Sources' },
  { id: 'local', label: 'Local' },
  { id: 'audius', label: 'Audius' },
  { id: 'radio', label: 'Radio' },
  { id: 'liked', label: 'Favorites' },
  { id: 'unmatched', label: 'Unmatched' },
];

export function LibraryView({
  tracks,
  playlists,
  likedTrackIds,
  sourceFilter,
  currentTrackId,
  isPlaying,
  onSourceFilterChange,
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onToggleLike,
  onPlayNext,
  onAddToPlaylist,
  onOpenSpotify,
  onOpenImportCsv,
  onOpenAddLocal,
}: LibraryViewProps) {
  const [localFilter, setLocalFilter] = useState('');
  const [sortField, setSortField] = useState<SortField>('title');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const counts = useMemo(() => ({
    all: tracks.length,
    local: tracks.filter((t) => t.source === 'local').length,
    audius: tracks.filter((t) => t.source === 'audius').length,
    radio: tracks.filter((t) => t.source === 'radio').length,
    liked: tracks.filter((t) => likedTrackIds.has(t.id)).length,
    imported: tracks.filter((t) => t.source === 'imported').length,
    unmatched: tracks.filter((t) => !t.playable && t.source === 'imported').length,
  }), [tracks, likedTrackIds]);

  const filteredTracks = useMemo(() => {
    const q = normalizeText(localFilter);
    const list = tracks.filter((t) => {
      if (sourceFilter === 'local' && t.source !== 'local') return false;
      if (sourceFilter === 'audius' && t.source !== 'audius') return false;
      if (sourceFilter === 'radio' && t.source !== 'radio') return false;
      if (sourceFilter === 'imported' && t.source !== 'imported') return false;
      if (sourceFilter === 'unmatched' && (t.playable || t.source !== 'imported')) return false;
      if (sourceFilter === 'liked' && !likedTrackIds.has(t.id)) return false;
      if (!q) return true;
      return normalizeText(`${t.title} ${t.artist} ${t.album} ${t.genre}`).includes(q);
    });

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
        case 'source':
          return a.source.localeCompare(b.source) * mult;
        case 'plays':
          return (a.plays - b.plays) * mult;
      }
    });
  }, [tracks, sourceFilter, localFilter, sortField, sortDir, likedTrackIds]);

  const playableFiltered = filteredTracks.filter((t) => t.playable);

  return (
    <div className="mx-auto max-w-[1220px] space-y-5 px-6 py-6 pb-12">
      {/* Header */}
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-bold tracking-tight text-[#FCFCFC]">
            Library
          </h1>
          <p className="mt-1 flex items-center gap-2 text-[13px] text-[#707070] tabular-nums">
            <span>{filteredTracks.length} items</span>
            <span aria-hidden="true">·</span>
            <span>{playableFiltered.length} playable</span>
            <span aria-hidden="true">·</span>
            <span>{formatTotalDuration(filteredTracks)}</span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenAddLocal}
            className="inline-flex h-9 items-center gap-2 rounded-full border border-[#28282C] bg-[#16161b] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#242428] whitespace-nowrap"
          >
            <FolderPlus className="h-3.5 w-3.5 text-[#B8B8C0]" aria-hidden="true" />
            <span>Add Files</span>
          </button>

          <button
            type="button"
            onClick={onOpenImportCsv}
            className="inline-flex h-9 items-center gap-2 rounded-full border border-[#28282C] bg-[#16161b] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#242428] whitespace-nowrap"
          >
            <FileUp className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
            <span>Import CSV</span>
          </button>

          <button
            type="button"
            onClick={() => playableFiltered[0] && onPlayTrack(playableFiltered[0], playableFiltered)}
            disabled={playableFiltered.length === 0}
            className="inline-flex h-9 items-center gap-2 rounded-full bg-[#D01840] px-4.5 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-40 whitespace-nowrap"
          >
            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Play All</span>
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#202024] pb-3.5">
        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Filter library by source">
          {FILTER_TABS.map((tab) => {
            const active = sourceFilter === tab.id;
            const count = counts[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSourceFilterChange(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#242428] text-[#FCFCFC]'
                    : 'text-[#B8B8C0] hover:bg-[#141418] hover:text-[#FCFCFC]'
                }`}
              >
                <span>{tab.label}</span>
                <span className={`font-mono text-[11px] tabular-nums ${active ? 'text-[#F06078]' : 'text-[#707070]'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-44">
            <label htmlFor="library-filter-input" className="sr-only">
              Filter library
            </label>
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#707070]"
              aria-hidden="true"
            />
            <input
              id="library-filter-input"
              type="search"
              value={localFilter}
              onChange={(e) => setLocalFilter(e.target.value)}
              placeholder="Filter view..."
              className="h-8.5 w-full rounded-full border border-[#242428] bg-[#121216] pr-3 pl-8.5 text-[12px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#404048] focus:bg-[#1b1b22] focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => onSmartShufflePlay(playableFiltered)}
            disabled={playableFiltered.length < 2}
            aria-label="Smart shuffle filtered tracks"
            title="Smart Shuffle"
            className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-full border border-[#242428] bg-[#121216] text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#F06078] disabled:opacity-35"
          >
            <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Track Table */}
      <TrackTable
        tracks={filteredTracks}
        currentTrackId={currentTrackId}
        isPlaying={isPlaying}
        likedTrackIds={likedTrackIds}
        playlists={playlists}
        sortField={sortField}
        sortDir={sortDir}
        onSort={handleSort}
        onPlayTrack={onPlayTrack}
        onTogglePlay={onTogglePlay}
        onToggleLike={onToggleLike}
        onPlayNext={onPlayNext}
        onAddToPlaylist={onAddToPlaylist}
        onOpenSpotify={onOpenSpotify}
        emptyMessage={
          sourceFilter === 'unmatched'
            ? 'No unmatched imported tracks. Everything is playable inside Vesper.'
            : 'No tracks match your current filter.'
        }
      />
    </div>
  );
}
