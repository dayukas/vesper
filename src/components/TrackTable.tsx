import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ExternalLink,
  GripVertical,
  Heart,
  Link2,
  ListPlus,
  Pause,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import type { Playlist, SortDirection, SortField, Track } from '../types/music';
import { formatTime } from '../utils/formatters';
import { Artwork } from './Artwork';
import { SourceTag } from './SourceTag';

interface TrackTableProps {
  tracks: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  likedTrackIds: Set<string>;
  playlists: Playlist[];
  sortField?: SortField;
  sortDir?: SortDirection;
  onSort?: (field: SortField) => void;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
  onTogglePlay: () => void;
  onToggleLike: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onOpenSpotify: (track: Track) => void;
  onLinkTrack?: (track: Track) => void;
  showPlaylistOrderControls?: boolean;
  onMoveTrack?: (index: number, direction: 'up' | 'down') => void;
  onReorderTrack?: (fromIndex: number, toIndex: number) => void;
  onRemoveTrack?: (trackId: string) => void;
  emptyMessage?: string;
}

export function TrackTable({
  tracks,
  currentTrackId,
  isPlaying,
  likedTrackIds,
  playlists,
  sortField,
  sortDir,
  onSort,
  onPlayTrack,
  onTogglePlay,
  onToggleLike,
  onPlayNext,
  onAddToPlaylist,
  onOpenSpotify,
  onLinkTrack,
  showPlaylistOrderControls = false,
  onMoveTrack,
  onReorderTrack,
  onRemoveTrack,
  emptyMessage = 'No tracks match your current filter.',
}: TrackTableProps) {
  const [menuTrackId, setMenuTrackId] = useState<string | null>(null);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dropTargetIdx, setDropTargetIdx] = useState<number | null>(null);
  const canDragReorder = Boolean(showPlaylistOrderControls && onReorderTrack);

  if (tracks.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-[#202024] bg-[#0d0d12] px-6 py-16 text-center">
        <p className="text-[14px] text-[#B8B8C0]">{emptyMessage}</p>
      </div>
    );
  }

  const renderSortButton = (label: string, field: SortField, alignRight = false) => {
    if (!onSort) {
      return <span className={alignRight ? 'ml-auto' : ''}>{label}</span>;
    }
    const active = sortField === field;
    return (
      <button
        type="button"
        onClick={() => onSort(field)}
        className={`inline-flex items-center gap-1 transition-colors hover:text-[#FCFCFC] ${
          alignRight ? 'ml-auto' : ''
        } ${active ? 'text-[#FCFCFC]' : 'text-[#707070]'}`}
      >
        <span>{label}</span>
        <ArrowUpDown
          className={`h-3 w-3 ${active ? 'text-[#F06078]' : 'opacity-50'}`}
          aria-hidden="true"
        />
        {active && (
          <span className="sr-only">({sortDir === 'asc' ? 'ascending' : 'descending'})</span>
        )}
      </button>
    );
  };

  return (
    <div className="w-full" role="table" aria-label="Track list">
      {/* Header Row */}
      <div
        role="row"
        className="grid grid-cols-[36px_minmax(0,2.1fr)_minmax(0,1.1fr)_96px_58px_176px] items-center gap-2.5 border-b border-[#202024] px-2.5 py-2.5 text-[12px] font-medium text-[#707070]"
      >
        <div role="columnheader" className="text-center">#</div>
        <div role="columnheader">{renderSortButton('Title', 'title')}</div>
        <div role="columnheader">{renderSortButton('Album', 'album')}</div>
        <div role="columnheader">{renderSortButton('Source', 'source')}</div>
        <div role="columnheader" className="text-right">{renderSortButton('Time', 'duration', true)}</div>
        <div role="columnheader" className="text-right pr-1">Actions</div>
      </div>

      {/* Body Rows */}
      <div role="rowgroup" className="divide-y divide-[#17171b]">
        {tracks.map((track, index) => {
          const isCurrent = currentTrackId === track.id;
          const isActivePlaying = isCurrent && isPlaying;
          const liked = likedTrackIds.has(track.id);
          const isUnmatched = !track.playable;

          const isDragging = draggedIdx === index;
          const isDropTarget = dropTargetIdx === index && draggedIdx !== index;

          return (
            <div
              key={`${track.id}-${index}`}
              role="row"
              draggable={canDragReorder}
              onDragStart={
                canDragReorder
                  ? (e) => {
                      setDraggedIdx(index);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', String(index));
                    }
                  : undefined
              }
              onDragOver={
                canDragReorder
                  ? (e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dropTargetIdx !== index) setDropTargetIdx(index);
                    }
                  : undefined
              }
              onDrop={
                canDragReorder
                  ? (e) => {
                      e.preventDefault();
                      const raw = e.dataTransfer.getData('text/plain');
                      const sourceIdx = draggedIdx ?? (raw ? Number(raw) : NaN);
                      if (Number.isInteger(sourceIdx) && sourceIdx !== index) {
                        onReorderTrack?.(sourceIdx, index);
                      }
                      setDraggedIdx(null);
                      setDropTargetIdx(null);
                    }
                  : undefined
              }
              onDragEnd={
                canDragReorder
                  ? () => {
                      setDraggedIdx(null);
                      setDropTargetIdx(null);
                    }
                  : undefined
              }
              className={`group grid min-h-[52px] grid-cols-[36px_minmax(0,2.1fr)_minmax(0,1.1fr)_96px_58px_176px] items-center gap-2.5 rounded-lg px-2.5 py-1.5 transition-colors duration-150 ${
                isDragging
                  ? 'bg-[#1a1418] opacity-45'
                  : isCurrent
                  ? 'bg-[#1a1418]'
                  : 'hover:bg-[#141418]'
              } ${
                isDropTarget ? 'border-t-2 border-[#F06078]' : 'border-t-2 border-transparent'
              }`}
            >
              {/* Index / Drag handle / Play control */}
              <div role="cell" className="flex items-center justify-center">
                {canDragReorder && !isActivePlaying && (
                  <span
                    className="hidden cursor-grab text-[#707070] group-hover:hidden"
                    aria-hidden="true"
                  >
                    <GripVertical className="h-3.5 w-3.5" />
                  </span>
                )}
                {isUnmatched ? (
                  <span className={`font-mono text-[12px] text-[#707070] tabular-nums ${canDragReorder ? 'cursor-grab' : ''}`}>
                    {index + 1}
                  </span>
                ) : isActivePlaying ? (
                  <>
                    <div className="flex h-4 items-end gap-[2.5px] group-hover:hidden" aria-label="Playing">
                      <span className="eq-bar-1 h-full w-[2.5px] rounded-full bg-[#D01840]" />
                      <span className="eq-bar-2 h-full w-[2.5px] rounded-full bg-[#F06078]" />
                      <span className="eq-bar-3 h-full w-[2.5px] rounded-full bg-[#D01840]" />
                    </div>
                    <button
                      type="button"
                      onClick={onTogglePlay}
                      aria-label={`Pause ${track.title}`}
                      className="hidden h-7 w-7 items-center justify-center rounded-full bg-[#242428] text-[#FCFCFC] group-hover:flex"
                    >
                      <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    </button>
                  </>
                ) : (
                  <>
                    <span
                      className={`font-mono text-[12px] tabular-nums group-hover:hidden ${
                        isCurrent ? 'text-[#F06078]' : 'text-[#707070]'
                      }`}
                    >
                      {index + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, tracks))}
                      aria-label={`Play ${track.title}`}
                      className="hidden h-7 w-7 items-center justify-center rounded-full bg-[#242428] text-[#FCFCFC] hover:bg-[#D01840] group-hover:flex"
                    >
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    </button>
                  </>
                )}
              </div>

              {/* Track & Artist */}
              <div role="cell" className="flex min-w-0 items-center gap-3">
                <Artwork
                  artwork={track.artwork}
                  alt={track.album}
                  sizeClass={`w-9 h-9 ${isUnmatched ? 'opacity-55 grayscale' : ''}`}
                  roundedClass="rounded-md"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {isUnmatched ? (
                      <span className="truncate text-[13.5px] font-medium text-[#B8B8C0]">
                        {track.title}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, tracks))}
                        className={`truncate text-left text-[13.5px] font-medium transition-colors hover:underline ${
                          isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                        }`}
                      >
                        {track.title}
                      </button>
                    )}
                    {track.featuredTag && (
                      <span className="shrink-0 text-[11px] font-medium text-[#F85038]">
                        {track.featuredTag}
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[12px] text-[#707070]">{track.artist}</p>
                </div>
              </div>

              {/* Album */}
              <div role="cell" className="truncate text-[13px] text-[#B8B8C0]">
                {track.album}
              </div>

              {/* Source */}
              <div role="cell">
                <SourceTag source={track.source} playable={track.playable} />
              </div>

              {/* Duration */}
              <div role="cell" className="text-right font-mono text-[12px] text-[#707070] tabular-nums">
                {track.isLive ? (
                  <span className="font-sans text-[12px] font-medium text-[#F85038]">Live</span>
                ) : (
                  formatTime(track.durationSec)
                )}
              </div>

              {/* Actions */}
              <div role="cell" className="relative flex items-center justify-end gap-1">
                {isUnmatched ? (
                  <div className="flex items-center gap-1.5">
                    {onLinkTrack && (
                      <button
                        type="button"
                        onClick={() => onLinkTrack(track)}
                        className="inline-flex h-7 items-center gap-1 rounded-full border border-[#28282C] bg-[#18181d] px-2.5 text-[11px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F06078]/60 hover:bg-[#242428] whitespace-nowrap"
                        aria-label={`Link local file or match ${track.title} on Audius`}
                        title="Link Local File / Match on Audius"
                      >
                        <Link2 className="h-3 w-3 text-[#F06078]" aria-hidden="true" />
                        <span>Link</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenSpotify(track)}
                      className="inline-flex h-7 items-center gap-1 rounded-full border border-[#28282C] bg-[#18181d] px-2.5 text-[11px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F85038]/60 hover:bg-[#242428] whitespace-nowrap"
                      aria-label={`Open ${track.title} in Spotify`}
                      title="Open in Spotify"
                    >
                      <ExternalLink className="h-3 w-3 text-[#F85038]" aria-hidden="true" />
                      <span>Spotify</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onToggleLike(track.id)}
                      aria-label={liked ? `Unlike ${track.title}` : `Like ${track.title}`}
                      aria-pressed={liked}
                      className={`rounded-full p-1.5 transition-colors ${
                        liked
                          ? 'text-[#F06078]'
                          : 'text-[#707070] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#FCFCFC]'
                      }`}
                    >
                      <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-current' : ''}`} aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onPlayNext(track.id)}
                      title="Play next"
                      aria-label={`Play ${track.title} next`}
                      className="rounded-full p-1.5 text-[#707070] opacity-0 transition-colors group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#FCFCFC]"
                    >
                      <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setMenuTrackId(menuTrackId === track.id ? null : track.id)}
                        title="Add to playlist"
                        aria-label={`Add ${track.title} to playlist`}
                        aria-expanded={menuTrackId === track.id}
                        className="rounded-full p-1.5 text-[#707070] opacity-0 transition-colors group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#FCFCFC]"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      {menuTrackId === track.id && (
                        <div
                          className="absolute right-0 top-8 z-30 w-48 rounded-xl border border-[#28282C] bg-[#16161b] p-1.5 shadow-2xl"
                          role="menu"
                        >
                          <p className="px-2.5 py-1.5 text-[11px] font-medium text-[#707070]">
                            Add to playlist
                          </p>
                          {playlists.map((pl) => (
                            <button
                              key={pl.id}
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                onAddToPlaylist(track.id, pl.id);
                                setMenuTrackId(null);
                              }}
                              className="flex w-full items-center truncate rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                            >
                              {pl.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {showPlaylistOrderControls && onMoveTrack && onRemoveTrack && (
                  <>
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => onMoveTrack(index, 'up')}
                      aria-label={`Move ${track.title} up`}
                      className="rounded-full p-1 text-[#707070] opacity-0 transition-colors group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#FCFCFC] disabled:opacity-20"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={index === tracks.length - 1}
                      onClick={() => onMoveTrack(index, 'down')}
                      aria-label={`Move ${track.title} down`}
                      className="rounded-full p-1 text-[#707070] opacity-0 transition-colors group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#FCFCFC] disabled:opacity-20"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveTrack(track.id)}
                      aria-label={`Remove ${track.title} from playlist`}
                      className="rounded-full p-1 text-[#707070] opacity-0 transition-colors group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#F85038]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
