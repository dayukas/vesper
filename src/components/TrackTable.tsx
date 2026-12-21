import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpCircle,
  ArrowUpDown,
  Check,
  Download,
  ExternalLink,
  GripVertical,
  HardDriveDownload,
  Heart,
  Link2,
  ListPlus,
  Loader2,
  Pause,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Playlist, SortDirection, SortField, Track } from '../types/music';
import { formatDisplayArtist, formatDisplayTitle, formatTime } from '../utils/formatters';
import { formatBytes, isPreviewOnlyTrack } from '../utils/offline';
import { ArtistLinks } from './ArtistLinks';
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
  onMoreLikeThis?: (track: Track) => void;
  onOpenSpotify: (track: Track) => void;
  onLinkTrack?: (track: Track) => void;
  onOpenArtist?: (artistName: string) => void;
  onOpenAlbum?: (track: Track) => void;
  showPlaylistOrderControls?: boolean;
  onMoveTrack?: (index: number, direction: 'up' | 'down') => void;
  onReorderTrack?: (fromIndex: number, toIndex: number) => void;
  onRemoveTrack?: (trackId: string) => void;
  onSaveTrackOffline?: (track: Track, options?: { forceUpgrade?: boolean }) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onDownloadTrackFile?: (track: Track) => void;
  downloadingTrackId?: string | null;
  activeDownloadIds?: Set<string>;
  directOfflineRemove?: boolean;
  onDirectRemoveTrack?: (trackId: string) => void;
  directRemoveLabel?: string;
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
  onMoreLikeThis,
  onOpenSpotify,
  onLinkTrack,
  onOpenArtist,
  onOpenAlbum,
  showPlaylistOrderControls = false,
  onMoveTrack,
  onReorderTrack,
  onRemoveTrack,
  onSaveTrackOffline,
  onRemoveOfflineTrack,
  onDownloadTrackFile,
  downloadingTrackId = null,
  activeDownloadIds,
  directOfflineRemove = false,
  onDirectRemoveTrack,
  directRemoveLabel = 'Remove',
  emptyMessage = 'No tracks match your current filter.',
}: TrackTableProps) {
  const [menuTrackId, setMenuTrackId] = useState<string | null>(null);
  const [downloadMenuTrackId, setDownloadMenuTrackId] = useState<string | null>(null);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dropTargetIdx, setDropTargetIdx] = useState<number | null>(null);
  const canDragReorder = Boolean(showPlaylistOrderControls && onReorderTrack);
  const hasDownloadHandlers = Boolean(onSaveTrackOffline || onDownloadTrackFile || onRemoveOfflineTrack);
  const isTrackDownloading = (id: string) => Boolean(activeDownloadIds?.has(id) || downloadingTrackId === id);

  if (tracks.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
        <p className="max-w-[38ch] text-[14px] leading-relaxed text-[#8d8d9b]">{emptyMessage}</p>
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

  const gridColsClass =
    'grid-cols-[28px_minmax(0,1fr)_40px_96px] @xl:grid-cols-[28px_minmax(0,1fr)_116px_46px_144px] @4xl:grid-cols-[32px_minmax(0,2.2fr)_minmax(0,1fr)_116px_50px_174px]';

  return (
    <div className="@container w-full" role="table" aria-label="Track list">
      {/* Header Row */}
      <div
        role="row"
        className={`grid ${gridColsClass} items-center gap-2 border-b border-white/[0.06] px-2.5 py-2.5 text-[12px] font-medium text-[#707070] @xl:gap-2.5`}
      >
        <div role="columnheader" className="text-center">#</div>
        <div role="columnheader" className="min-w-0 overflow-hidden">{renderSortButton('Title', 'title')}</div>
        <div role="columnheader" className="hidden min-w-0 overflow-hidden @4xl:block">{renderSortButton('Album', 'album')}</div>
        <div role="columnheader" className="hidden min-w-0 overflow-hidden @xl:block">{renderSortButton('Source', 'source')}</div>
        <div role="columnheader" className="min-w-0 text-right">{renderSortButton('Time', 'duration', true)}</div>
        <div role="columnheader" className="min-w-0 pr-1 text-right">Actions</div>
      </div>

      {/* Body Rows */}
      <div role="rowgroup" className="divide-y divide-white/[0.035]">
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
              className={`group relative grid min-h-[54px] ${gridColsClass} items-center gap-2 rounded-lg px-2.5 py-1.5 transition-colors duration-150 @xl:gap-2.5 ${
                isDragging
                  ? 'bg-[#1a1418] opacity-45'
                  : isCurrent
                  ? 'bg-[#1d1217]'
                  : 'hover:bg-[#14141a]'
              } ${
                isDropTarget ? 'border-t-2 border-t-[#F06078]' : 'border-t-2 border-t-transparent'
              }`}
            >
              {/* Index / Drag handle / Play control */}
              <div role="cell" className="flex min-w-0 items-center justify-center">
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
                      className="hidden h-7 w-7 items-center justify-center rounded-full bg-[#242428] text-[#FCFCFC] transition-colors hover:bg-[#D01840] group-hover:flex"
                    >
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    </button>
                  </>
                )}
              </div>

              {/* Track & Artist */}
              <div role="cell" className="flex min-w-0 items-center gap-3 overflow-hidden">
                <Artwork
                  artwork={track.artwork}
                  alt={track.album}
                  sizeClass={`w-9 h-9 shrink-0 ${isUnmatched ? 'opacity-55 grayscale' : ''}`}
                  roundedClass="rounded-md"
                  priority={index < 8}
                  targetPx={160}
                />
                <div className="min-w-0 flex-1 overflow-hidden">
                  <div className="flex min-w-0 items-center gap-2">
                    {isUnmatched ? (
                      <span className="min-w-0 truncate text-[13.5px] font-medium text-[#B8B8C0]">
                        {formatDisplayTitle(track.title, track.artist)}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, tracks))}
                        className={`min-w-0 truncate text-left text-[13.5px] font-medium transition-colors hover:underline ${
                          isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                        }`}
                      >
                        {formatDisplayTitle(track.title, track.artist)}
                      </button>
                    )}
                    {track.featuredTag && (
                      <span className="hidden shrink-0 rounded-full bg-[#F85038]/12 px-2 py-0.5 text-[10.5px] font-semibold text-[#F85038] @4xl:inline-block">
                        {track.featuredTag}
                      </span>
                    )}
                  </div>
                  <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-[#707070]">
                    <span className="min-w-0 flex-1 truncate">
                      {onOpenArtist && !track.isLive ? (
                        <ArtistLinks artist={track.artist} onOpenArtist={onOpenArtist} />
                      ) : (
                        formatDisplayArtist(track.artist)
                      )}
                    </span>
                    {track.offlineCached && (
                      <span
                        title={
                          track.offlineIsPreview
                            ? 'Saved offline as official 30s preview (full stream unavailable for direct download)'
                            : 'Full track saved for offline listening'
                        }
                        className={`inline-flex shrink-0 items-center gap-1 font-medium whitespace-nowrap ${
                          track.offlineIsPreview ? 'text-[#f0b35e]' : 'text-[#70d69c]'
                        }`}
                      >
                        <span className="text-[#52525c]" aria-hidden="true">·</span>
                        <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>{track.offlineIsPreview ? '30s' : 'Offline'}</span>
                        {track.offlineSizeBytes ? (
                          <span className="hidden @md:inline">· {formatBytes(track.offlineSizeBytes)}</span>
                        ) : null}
                      </span>
                    )}
                    {isUnmatched && (
                      <span className="shrink-0 text-[11px] font-medium text-[#F85038]/85 @xl:hidden">
                        · Unmatched
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Album */}
              <div role="cell" className="hidden min-w-0 truncate text-[13px] text-[#B8B8C0] @4xl:block">
                {track.album &&
                track.album !== 'YouTube Music' &&
                track.album !== 'Spotify Playlist' &&
                track.album !== 'Spotify Import' &&
                track.album !== 'Offline Archive' &&
                track.album !== 'Local Import' ? (
                  onOpenAlbum && !track.isLive ? (
                    <button
                      type="button"
                      onClick={() => onOpenAlbum(track)}
                      title={`Open album: ${track.album}`}
                      className="block max-w-full cursor-pointer truncate text-left transition-colors hover:text-[#FCFCFC] hover:underline"
                    >
                      {track.album}
                    </button>
                  ) : (
                    track.album
                  )
                ) : (
                  <span className="text-[#52525c]">—</span>
                )}
              </div>

              {/* Source (understated at rest, full contrast on hover) */}
              <div
                role="cell"
                className={`hidden min-w-0 overflow-hidden transition-opacity duration-150 @xl:block ${
                  isUnmatched ? 'opacity-100' : 'opacity-75 group-hover:opacity-100 focus-within:opacity-100'
                }`}
              >
                <SourceTag source={track.source} playable={track.playable} />
              </div>

              {/* Duration */}
              <div role="cell" className="min-w-0 text-right font-mono text-[12px] text-[#707070] tabular-nums">
                {track.isLive ? (
                  <span className="inline-flex items-center justify-end gap-1.5 font-sans text-[12px] font-medium text-[#F85038]">
                    <span className="vesper-live-dot h-1.5 w-1.5 rounded-full bg-[#F85038]" aria-hidden="true" />
                    <span>Live</span>
                  </span>
                ) : (
                  formatTime(track.durationSec)
                )}
              </div>

              {/* Actions */}
              <div role="cell" className="relative flex min-w-0 items-center justify-end gap-0.5">
                {/* Resting compact actions (always visible for unmatched, subtle for playable) */}
                <div
                  className={`flex shrink-0 items-center gap-1 ${
                    showPlaylistOrderControls && onMoveTrack && onRemoveTrack
                      ? 'group-hover:opacity-0 group-focus-within:opacity-0'
                      : ''
                  }`}
                >
                  {isUnmatched ? (
                    <>
                      {onLinkTrack && (
                        <button
                          type="button"
                          onClick={() => onLinkTrack(track)}
                          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-[#28282C] bg-[#18181d] px-2 text-[11px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F06078]/60 hover:bg-[#242428] @4xl:px-2.5 whitespace-nowrap"
                          aria-label={`Link local file or match ${track.title} on Audius`}
                          title="Link Local File / Match Online"
                        >
                          <Link2 className="h-3 w-3 shrink-0 text-[#F06078]" aria-hidden="true" />
                          <span className="hidden @4xl:inline">Link</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenSpotify(track)}
                        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-[#28282C] bg-[#18181d] px-2 text-[11px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F85038]/60 hover:bg-[#242428] @4xl:px-2 whitespace-nowrap"
                        aria-label={`Open ${track.title} in Spotify`}
                        title="Open in Spotify"
                      >
                        <ExternalLink className="h-3 w-3 shrink-0 text-[#F85038]" aria-hidden="true" />
                        <span className="hidden @4xl:inline">Spotify</span>
                      </button>
                      {onDirectRemoveTrack && (
                        <button
                          type="button"
                          onClick={() => onDirectRemoveTrack(track.id)}
                          title={directRemoveLabel}
                          aria-label={`${directRemoveLabel}: ${track.title}`}
                          className="rounded-full p-1.5 text-[#858592] transition-colors hover:bg-[#F85038]/15 hover:text-[#F85038]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </>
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
                            : 'text-[#707070] opacity-40 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#FCFCFC]'
                        }`}
                      >
                        <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-current' : ''}`} aria-hidden="true" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onPlayNext(track.id)}
                        title="Play next"
                        aria-label={`Play ${track.title} next`}
                        className="hidden rounded-full p-1.5 text-[#707070] opacity-40 transition-colors group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#FCFCFC] @4xl:inline-flex"
                      >
                        <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>

                      {directOfflineRemove && track.offlineCached && onRemoveOfflineTrack ? (
                        <>
                          {onSaveTrackOffline && isPreviewOnlyTrack(track) && (
                            <button
                              type="button"
                              disabled={isTrackDownloading(track.id)}
                              onClick={() => onSaveTrackOffline(track, { forceUpgrade: true })}
                              title="Try upgrading this 30s preview to a full song"
                              aria-label={`Upgrade ${track.title} to full audio`}
                              className="rounded-full p-1.5 text-[#F06078] opacity-85 transition-colors group-hover:opacity-100 hover:bg-[#D01840]/20 hover:text-[#FCFCFC] disabled:opacity-50"
                            >
                              {isTrackDownloading(track.id) ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <ArrowUpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                            </button>
                          )}
                          {onDownloadTrackFile && (
                            <button
                              type="button"
                              onClick={() => onDownloadTrackFile(track)}
                              title="Download file to device"
                              aria-label={`Download ${track.title} file`}
                              className="hidden rounded-full p-1.5 text-[#707070] opacity-70 transition-colors group-hover:opacity-100 hover:bg-[#242428] hover:text-[#70d69c] @xl:inline-flex"
                            >
                              {isTrackDownloading(track.id) ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                              ) : (
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onRemoveOfflineTrack(track.id)}
                            title="Remove from offline"
                            aria-label={`Remove ${track.title} from offline`}
                            className="rounded-full p-1.5 text-[#70d69c] transition-colors hover:bg-[#F85038]/15 hover:text-[#F85038]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </>
                      ) : (
                        hasDownloadHandlers && (
                          <div className={`relative ${onDirectRemoveTrack ? 'hidden @xl:block' : ''}`}>
                            <button
                              type="button"
                              onClick={() => {
                                setDownloadMenuTrackId(downloadMenuTrackId === track.id ? null : track.id);
                                setMenuTrackId(null);
                              }}
                              title={track.offlineCached ? 'Saved offline — Remove or download' : 'Save offline or download file'}
                              aria-label={`Download options for ${track.title}`}
                              className={`rounded-full p-1.5 transition-colors ${
                                track.offlineCached
                                  ? 'text-[#70d69c]'
                                  : 'text-[#707070] opacity-40 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#FCFCFC]'
                              }`}
                            >
                              {isTrackDownloading(track.id) ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                              ) : track.offlineCached ? (
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                            </button>
                            {downloadMenuTrackId === track.id && (
                              <div
                                className="absolute right-0 top-8 z-30 w-52 rounded-xl border border-[#28282C] bg-[#16161b] p-1.5 shadow-2xl"
                                role="menu"
                              >
                                {track.offlineCached ? (
                                  onRemoveOfflineTrack && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onRemoveOfflineTrack(track.id);
                                        setDownloadMenuTrackId(null);
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#F85038]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      <span>Remove offline copy</span>
                                    </button>
                                  )
                                ) : (
                                  onSaveTrackOffline && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onSaveTrackOffline(track);
                                        setDownloadMenuTrackId(null);
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                                    >
                                      <HardDriveDownload className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
                                      <span>Save in app (Offline)</span>
                                    </button>
                                  )
                                )}
                                {onDownloadTrackFile && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onDownloadTrackFile(track);
                                      setDownloadMenuTrackId(null);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                                  >
                                    <Download className="h-3.5 w-3.5 shrink-0 text-[#70d69c]" aria-hidden="true" />
                                    <span>Download file to device</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )
                      )}

                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => {
                            setMenuTrackId(menuTrackId === track.id ? null : track.id);
                            setDownloadMenuTrackId(null);
                          }}
                          title="Add to playlist"
                          aria-label={`Add ${track.title} to playlist`}
                          aria-expanded={menuTrackId === track.id}
                          className="rounded-full p-1.5 text-[#707070] opacity-40 transition-colors group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#FCFCFC]"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {!showPlaylistOrderControls && menuTrackId === track.id && (
                          <div
                            className="absolute right-0 top-8 z-30 w-48 rounded-xl border border-[#28282C] bg-[#16161b] p-1.5 shadow-2xl"
                            role="menu"
                          >
                            {onMoreLikeThis && track.playable && !track.isLive && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  onMoreLikeThis(track);
                                  setMenuTrackId(null);
                                }}
                                className="mb-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-medium text-[#F06078] transition-colors hover:bg-[#D01840]/15"
                              >
                                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>More like this vibe</span>
                              </button>
                            )}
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
                            {hasDownloadHandlers && (
                              <div className="mt-1 border-t border-white/[0.06] pt-1">
                                {track.offlineCached && onRemoveOfflineTrack ? (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onRemoveOfflineTrack(track.id);
                                      setMenuTrackId(null);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#F85038]"
                                  >
                                    <Trash2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span>Remove offline copy</span>
                                  </button>
                                ) : onSaveTrackOffline ? (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onSaveTrackOffline(track);
                                      setMenuTrackId(null);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                                  >
                                    <HardDriveDownload className="h-3 w-3 shrink-0 text-[#F06078]" aria-hidden="true" />
                                    <span>Save Offline in App</span>
                                  </button>
                                ) : null}
                                {onDownloadTrackFile && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onDownloadTrackFile(track);
                                      setMenuTrackId(null);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                                  >
                                    <Download className="h-3 w-3 shrink-0 text-[#70d69c]" aria-hidden="true" />
                                    <span>Download File</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      {onDirectRemoveTrack && !(directOfflineRemove && track.offlineCached && onRemoveOfflineTrack) && (
                        <button
                          type="button"
                          onClick={() => onDirectRemoveTrack(track.id)}
                          title={directRemoveLabel}
                          aria-label={`${directRemoveLabel}: ${track.title}`}
                          className="rounded-full p-1.5 text-[#858592] opacity-85 transition-colors @xl:opacity-60 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F85038]/15 hover:text-[#F85038]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </>
                  )}
                </div>

                {/* Hover-expanded playlist action tray (keeps ALL buttons accessible without crushing Titles at rest) */}
                {showPlaylistOrderControls && onMoveTrack && onRemoveTrack && (
                  <div
                    className={`pointer-events-none absolute right-0 top-1/2 z-20 flex -translate-y-1/2 items-center gap-0.5 rounded-full border border-white/[0.08] px-1.5 py-0.5 opacity-0 shadow-xl transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 ${
                      isCurrent ? 'bg-[#23151b]' : 'bg-[#17171e]'
                    }`}
                  >
                    {isUnmatched ? (
                      <>
                        {onLinkTrack && (
                          <button
                            type="button"
                            onClick={() => onLinkTrack(track)}
                            title="Link Local File / Match Online"
                            aria-label={`Link local file or match ${track.title} on Audius`}
                            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.1] whitespace-nowrap"
                          >
                            <Link2 className="h-3 w-3 shrink-0 text-[#F06078]" aria-hidden="true" />
                            <span className="hidden @4xl:inline">Link</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenSpotify(track)}
                          title="Open in Spotify"
                          aria-label={`Open ${track.title} in Spotify`}
                          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.1] whitespace-nowrap"
                        >
                          <ExternalLink className="h-3 w-3 shrink-0 text-[#F85038]" aria-hidden="true" />
                          <span className="hidden @4xl:inline">Spotify</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onToggleLike(track.id)}
                          aria-label={liked ? `Unlike ${track.title}` : `Like ${track.title}`}
                          aria-pressed={liked}
                          className={`rounded-full p-1 transition-colors hover:bg-white/[0.1] ${
                            liked ? 'text-[#F06078]' : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
                          }`}
                        >
                          <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-current' : ''}`} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onPlayNext(track.id)}
                          title="Play next"
                          aria-label={`Play ${track.title} next`}
                          className="rounded-full p-1 text-[#B8B8C0] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC]"
                        >
                          <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {hasDownloadHandlers && (
                          <button
                            type="button"
                            onClick={() => {
                              if (track.offlineCached && onRemoveOfflineTrack) {
                                onRemoveOfflineTrack(track.id);
                              } else if (onSaveTrackOffline) {
                                onSaveTrackOffline(track);
                              }
                            }}
                            title={track.offlineCached ? 'Remove offline copy' : 'Save offline in app'}
                            aria-label={
                              track.offlineCached
                                ? `Remove offline copy of ${track.title}`
                                : `Save ${track.title} offline`
                            }
                            className={`rounded-full p-1 transition-colors hover:bg-white/[0.1] ${
                              track.offlineCached ? 'text-[#70d69c] hover:text-[#F85038]' : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
                            }`}
                          >
                            {isTrackDownloading(track.id) ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                            ) : track.offlineCached ? (
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <HardDriveDownload className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        )}
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => setMenuTrackId(menuTrackId === track.id ? null : track.id)}
                            title="Add to playlist"
                            aria-label={`Add ${track.title} to playlist`}
                            aria-expanded={menuTrackId === track.id}
                            className="rounded-full p-1 text-[#B8B8C0] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC]"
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
                              {hasDownloadHandlers && (
                                <div className="mt-1 border-t border-white/[0.06] pt-1">
                                  {track.offlineCached && onRemoveOfflineTrack ? (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onRemoveOfflineTrack(track.id);
                                        setMenuTrackId(null);
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#F85038]"
                                    >
                                      <Trash2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                      <span>Remove offline copy</span>
                                    </button>
                                  ) : onSaveTrackOffline ? (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onSaveTrackOffline(track);
                                        setMenuTrackId(null);
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                                    >
                                      <HardDriveDownload className="h-3 w-3 shrink-0 text-[#F06078]" aria-hidden="true" />
                                      <span>Save Offline in App</span>
                                    </button>
                                  ) : null}
                                  {onDownloadTrackFile && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onDownloadTrackFile(track);
                                        setMenuTrackId(null);
                                      }}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                                    >
                                      <Download className="h-3 w-3 shrink-0 text-[#70d69c]" aria-hidden="true" />
                                      <span>Download File</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </>
                    )}
                    <span className="mx-0.5 h-3.5 w-px bg-white/[0.1]" aria-hidden="true" />
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => onMoveTrack(index, 'up')}
                      title="Move up"
                      aria-label={`Move ${track.title} up`}
                      className="rounded-full p-1 text-[#B8B8C0] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC] disabled:opacity-25"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={index === tracks.length - 1}
                      onClick={() => onMoveTrack(index, 'down')}
                      title="Move down"
                      aria-label={`Move ${track.title} down`}
                      className="rounded-full p-1 text-[#B8B8C0] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC] disabled:opacity-25"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveTrack(track.id)}
                      title="Remove from playlist"
                      aria-label={`Remove ${track.title} from playlist`}
                      className="rounded-full p-1 text-[#B8B8C0] transition-colors hover:bg-white/[0.1] hover:text-[#F85038]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
