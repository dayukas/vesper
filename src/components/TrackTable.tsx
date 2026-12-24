import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpCircle,
  ArrowUpDown,
  Check,
  Download,
  ExternalLink,
  HardDriveDownload,
  Heart,
  Link2,
  ListPlus,
  Loader2,
  Pause,
  Play,
  Plus,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Playlist, SortDirection, SortField, Track } from '../types/music';
import { formatDisplayArtist, formatDisplayTitle, formatTime } from '../utils/formatters';
import { formatBytes, isPreviewOnlyTrack, isSavedTrackDurationMismatch } from '../utils/offline';
import { getTrackFallbackArtworkUrl, reportBrokenTrackArtwork } from '../utils/artworkCandidates';
import {
  computeAutoScrollDelta,
  computeDropPosition,
  computeReorderedIndex,
  findScrollableAncestor,
  hasDraggedFiles,
  hasDraggedVesperTrack,
  parseTrackDragPayload,
  serializeTrackDragPayload,
  VESPER_TRACK_DRAG_MIME,
  type DropPosition,
} from '../utils/dragLogic';
import type { CollabTrackContributor } from '../utils/collabPlaylist';
import { formatUserHandle } from '../utils/userProfile';
import { ArtistLinks } from './ArtistLinks';
import { Artwork } from './Artwork';
import { UserAvatar } from './UserAvatar';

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
  onShareTrack?: (track: Track) => void;
  onOpenArtist?: (artistName: string) => void;
  showPlaylistOrderControls?: boolean;
  onMoveTrack?: (index: number, direction: 'up' | 'down') => void;
  onReorderTrack?: (fromIndex: number, toIndex: number) => void;
  onRemoveTrack?: (trackId: string) => void;
  onSaveTrackOffline?: (track: Track, options?: { forceUpgrade?: boolean }) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onDownloadTrackFile?: (track: Track) => void;
  onChooseDownloadSource?: (track: Track, mode?: 'offline' | 'file') => void;
  downloadingTrackId?: string | null;
  activeDownloadIds?: Set<string>;
  directOfflineRemove?: boolean;
  onDirectRemoveTrack?: (trackId: string) => void;
  directRemoveLabel?: string;
  emptyMessage?: string;
  trackContributors?: Record<string, CollabTrackContributor>;
  canRemoveTrack?: (trackId: string) => boolean;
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
  onShareTrack,
  onOpenArtist,
  showPlaylistOrderControls = false,
  onMoveTrack,
  onReorderTrack,
  onRemoveTrack,
  onSaveTrackOffline,
  onRemoveOfflineTrack,
  onDownloadTrackFile,
  onChooseDownloadSource,
  downloadingTrackId = null,
  activeDownloadIds,
  directOfflineRemove = false,
  onDirectRemoveTrack,
  directRemoveLabel = 'Remove',
  emptyMessage = 'No tracks match your current filter.',
  trackContributors,
  canRemoveTrack,
}: TrackTableProps) {
  const [menuTrackId, setMenuTrackId] = useState<string | null>(null);
  const [downloadMenuTrackId, setDownloadMenuTrackId] = useState<string | null>(null);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dropState, setDropState] = useState<{ index: number; position: DropPosition } | null>(null);
  const canDragReorder = Boolean(showPlaylistOrderControls && onReorderTrack);
  const hasDownloadHandlers = Boolean(
    onSaveTrackOffline || onDownloadTrackFile || onRemoveOfflineTrack || onChooseDownloadSource
  );
  const isTrackDownloading = (id: string) => Boolean(activeDownloadIds?.has(id) || downloadingTrackId === id);

  useEffect(() => {
    if (draggedIdx === null && !dropState) return;
    const clearDrag = () => {
      setDraggedIdx(null);
      setDropState(null);
    };
    window.addEventListener('dragend', clearDrag);
    window.addEventListener('drop', clearDrag);
    return () => {
      window.removeEventListener('dragend', clearDrag);
      window.removeEventListener('drop', clearDrag);
    };
  }, [draggedIdx, dropState]);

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
    'grid-cols-[24px_minmax(0,1fr)_40px_96px] @md:grid-cols-[28px_minmax(0,1fr)_44px_112px] @xl:grid-cols-[28px_minmax(0,1fr)_50px_156px] @4xl:grid-cols-[32px_minmax(0,1fr)_54px_196px]';

  return (
    <div className="@container w-full" role="table" aria-label="Track list">
      {/* Header Row */}
      <div
        role="row"
        className={`grid ${gridColsClass} items-center gap-2 border-b border-white/[0.06] px-2.5 py-2.5 text-[12px] font-medium text-[#707070] @xl:gap-2.5`}
      >
        <div role="columnheader" className="text-center">#</div>
        <div role="columnheader" className="min-w-0 overflow-hidden">{renderSortButton('Title', 'title')}</div>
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
          const rowCanRemove = Boolean(onRemoveTrack && (canRemoveTrack ? canRemoveTrack(track.id) : true));
          const hasPlaylistOrderBar = Boolean(showPlaylistOrderControls && onMoveTrack);

          const isDragging = draggedIdx === index;
          const isDropBefore =
            dropState?.index === index &&
            dropState.position === 'before' &&
            draggedIdx !== null &&
            computeReorderedIndex(draggedIdx, index, 'before', tracks.length) !== null;
          const isDropAfter =
            dropState?.index === index &&
            dropState.position === 'after' &&
            draggedIdx !== null &&
            computeReorderedIndex(draggedIdx, index, 'after', tracks.length) !== null;

          return (
            <div
              key={`${track.id}-${index}`}
              role="row"
              draggable={track.playable || canDragReorder}
              onDragStart={(e) => {
                setDraggedIdx(canDragReorder ? index : null);
                e.dataTransfer.effectAllowed = canDragReorder ? 'copyMove' : 'copy';
                e.dataTransfer.setData(
                  VESPER_TRACK_DRAG_MIME,
                  serializeTrackDragPayload({
                    trackId: track.id,
                    source: 'table',
                    index,
                  })
                );
                // Keep text/plain readable if dragged out to an external app
                e.dataTransfer.setData('text/plain', `${track.artist} - ${track.title}`);
              }}
              onDragOver={
                canDragReorder
                  ? (e) => {
                      // Never swallow external OS file drops — let global/sidebar dropzones handle them
                      if (hasDraggedFiles(e.dataTransfer)) return;
                      if (!hasDraggedVesperTrack(e.dataTransfer) && draggedIdx === null) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pos = computeDropPosition(e.clientY, rect.top, rect.height);
                      if (!dropState || dropState.index !== index || dropState.position !== pos) {
                        setDropState({ index, position: pos });
                      }
                      const scroller = findScrollableAncestor(e.currentTarget);
                      if (scroller) {
                        const sRect = scroller.getBoundingClientRect();
                        const delta = computeAutoScrollDelta(e.clientY, sRect.top, sRect.bottom);
                        if (delta !== 0) scroller.scrollTop += delta;
                      }
                    }
                  : undefined
              }
              onDrop={
                canDragReorder
                  ? (e) => {
                      if (hasDraggedFiles(e.dataTransfer)) return;
                      e.preventDefault();
                      const payload = parseTrackDragPayload(e.dataTransfer.getData(VESPER_TRACK_DRAG_MIME));
                      const sourceIdx =
                        draggedIdx ?? (payload?.source === 'table' ? payload.index : NaN);
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pos = computeDropPosition(e.clientY, rect.top, rect.height);
                      const finalIdx = Number.isInteger(sourceIdx)
                        ? computeReorderedIndex(sourceIdx, index, pos, tracks.length)
                        : null;
                      if (finalIdx !== null) {
                        onReorderTrack?.(sourceIdx, finalIdx);
                      }
                      setDraggedIdx(null);
                      setDropState(null);
                    }
                  : undefined
              }
              onDragEnd={() => {
                setDraggedIdx(null);
                setDropState(null);
              }}
              className={`group relative grid min-h-[54px] ${gridColsClass} items-center gap-2 rounded-lg px-2.5 py-1.5 transition-colors duration-150 @xl:gap-2.5 ${
                isDragging
                  ? 'bg-[#1a1418] opacity-40 ring-1 ring-[#F06078]/35'
                  : isCurrent
                  ? 'bg-[#1d1217]'
                  : 'hover:bg-[#14141a]'
              }`}
            >
              {isDropBefore && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-2 -top-[1px] z-20 h-[2px] rounded-full bg-[#F06078] shadow-[0_0_8px_rgba(240,96,120,0.85)]"
                >
                  <span className="absolute -top-[3px] left-0 h-2 w-2 rounded-full bg-[#F06078]" />
                </span>
              )}
              {isDropAfter && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-2 -bottom-[1px] z-20 h-[2px] rounded-full bg-[#F06078] shadow-[0_0_8px_rgba(240,96,120,0.85)]"
                >
                  <span className="absolute -top-[3px] left-0 h-2 w-2 rounded-full bg-[#F06078]" />
                </span>
              )}
              {/* Index / Play control */}
              <div role="cell" className="flex min-w-0 items-center justify-center">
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
                  fallbackImageUrl={getTrackFallbackArtworkUrl(track)}
                  onPrimaryFailed={(failedUrl) => reportBrokenTrackArtwork(track.id, failedUrl)}
                  onImageExhausted={(failedUrl) => reportBrokenTrackArtwork(track.id, failedUrl)}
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
                    {trackContributors?.[track.id] && (() => {
                      const contributor = trackContributors[track.id];
                      const handle = formatUserHandle(contributor);
                      return (
                        <span
                          title={`Added by ${contributor.displayName}${contributor.username ? ` (${handle})` : ''}`}
                          className="hidden shrink-0 items-center gap-1 whitespace-nowrap text-[11px] text-[#8a8a98] @md:inline-flex"
                        >
                          <span className="text-[#52525c]" aria-hidden="true">·</span>
                          <UserAvatar
                            photoUrl={contributor.photoUrl}
                            displayName={contributor.displayName}
                            sizeClass="h-4 w-4"
                            textClass="text-[8px]"
                            iconClass="h-2.5 w-2.5"
                          />
                          <span className="max-w-[100px] truncate">{handle}</span>
                        </span>
                      );
                    })()}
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
              <div role="cell" className="relative flex h-8 min-w-0 items-center justify-end gap-0.5">
                <div
                  className={
                    hasPlaylistOrderBar
                      ? `absolute right-0 top-1/2 z-10 flex -translate-y-1/2 items-center gap-1 rounded-full border border-transparent transition-colors duration-150 @xl:group-hover:z-20 @xl:group-hover:border-white/[0.08] @xl:group-hover:px-1.5 @xl:group-hover:py-0.5 @xl:group-hover:shadow-xl @xl:group-focus-within:z-20 @xl:group-focus-within:border-white/[0.08] @xl:group-focus-within:px-1.5 @xl:group-focus-within:py-0.5 @xl:group-focus-within:shadow-xl ${
                          isCurrent
                            ? '@xl:group-hover:bg-[#23151b] @xl:group-focus-within:bg-[#23151b]'
                            : '@xl:group-hover:bg-[#17171e] @xl:group-focus-within:bg-[#17171e]'
                        }`
                      : 'flex shrink-0 items-center gap-1'
                  }
                >
                  {hasPlaylistOrderBar && onMoveTrack && (
                    <div className="mr-0.5 hidden items-center gap-0.5 border-r border-white/[0.1] pr-1 @xl:group-hover:flex @xl:group-focus-within:flex">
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
                      {rowCanRemove && onRemoveTrack && (
                        <button
                          type="button"
                          onClick={() => onRemoveTrack(track.id)}
                          title="Remove from playlist"
                          aria-label={`Remove ${track.title} from playlist`}
                          className="rounded-full p-1 text-[#B8B8C0] transition-colors hover:bg-white/[0.1] hover:text-[#F85038]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  )}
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
                            : 'text-[#8e8e9c] opacity-85 @xl:opacity-40 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#FCFCFC]'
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

                      {onShareTrack && (
                        <button
                          type="button"
                          onClick={() => onShareTrack(track)}
                          title="Share song link"
                          aria-label={`Share ${track.title}`}
                          className="hidden rounded-full p-1.5 text-[#707070] opacity-40 transition-colors group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#F06078] @xl:inline-flex"
                        >
                          <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}

                      {directOfflineRemove && track.offlineCached && onRemoveOfflineTrack ? (
                        <>
                          {onChooseDownloadSource && (() => {
                            const durCheck = isSavedTrackDurationMismatch(track);
                            return (
                              <button
                                type="button"
                                onClick={() => onChooseDownloadSource(track, 'offline')}
                                title={
                                  durCheck.mismatch
                                    ? `Saved length is ${durCheck.deltaSec && durCheck.deltaSec > 0 ? '+' : ''}${durCheck.deltaSec}s off — click to pick the right version`
                                    : 'Choose a different download source or version'
                                }
                                aria-label={`Choose download source for ${track.title}`}
                                className={`rounded-full p-1.5 transition-colors hover:bg-[#242428] ${
                                  durCheck.mismatch
                                    ? 'text-[#ff9385] opacity-100 hover:text-[#FCFCFC]'
                                    : 'text-[#8e8e98] opacity-70 group-hover:opacity-100 hover:text-[#FCFCFC]'
                                }`}
                              >
                                {durCheck.mismatch ? (
                                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : (
                                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                              </button>
                            );
                          })()}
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
                                  : 'text-[#8e8e9c] opacity-85 @xl:opacity-40 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#FCFCFC]'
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
                                className="absolute right-0 top-8 z-30 max-h-72 w-52 max-w-[calc(100vw-32px)] overflow-y-auto rounded-xl border border-[#28282C] bg-[#16161b] p-1.5 shadow-2xl"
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
                                {onChooseDownloadSource && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onChooseDownloadSource(track, 'offline');
                                      setDownloadMenuTrackId(null);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                                  >
                                    <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-[#9696a4]" aria-hidden="true" />
                                    <span>{track.offlineCached ? 'Replace / choose source…' : 'Choose source…'}</span>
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
                          className="rounded-full p-1.5 text-[#8e8e9c] opacity-85 transition-colors @xl:opacity-40 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#FCFCFC]"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        {menuTrackId === track.id && (
                          <div
                            className="absolute right-0 top-8 z-30 max-h-72 w-52 max-w-[calc(100vw-32px)] overflow-y-auto rounded-xl border border-[#28282C] bg-[#16161b] p-1.5 shadow-2xl"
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
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                onPlayNext(track.id);
                                setMenuTrackId(null);
                              }}
                              className="mb-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#242428] @4xl:hidden"
                            >
                              <ListPlus className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
                              <span>Play next</span>
                            </button>
                            {onShareTrack && (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  onShareTrack(track);
                                  setMenuTrackId(null);
                                }}
                                className="mb-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#242428] @xl:hidden"
                              >
                                <Share2 className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
                                <span>Share song link</span>
                              </button>
                            )}
                            {hasPlaylistOrderBar && onMoveTrack && (
                              <div className="mb-1 border-b border-white/[0.06] pb-1 @xl:hidden">
                                <button
                                  type="button"
                                  role="menuitem"
                                  disabled={index === 0}
                                  onClick={() => {
                                    onMoveTrack(index, 'up');
                                    setMenuTrackId(null);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428] disabled:opacity-35"
                                >
                                  <ArrowUp className="h-3.5 w-3.5 shrink-0 text-[#9898a6]" aria-hidden="true" />
                                  <span>Move up</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  disabled={index === tracks.length - 1}
                                  onClick={() => {
                                    onMoveTrack(index, 'down');
                                    setMenuTrackId(null);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428] disabled:opacity-35"
                                >
                                  <ArrowDown className="h-3.5 w-3.5 shrink-0 text-[#9898a6]" aria-hidden="true" />
                                  <span>Move down</span>
                                </button>
                                {rowCanRemove && onRemoveTrack && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onRemoveTrack(track.id);
                                      setMenuTrackId(null);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#F85038] transition-colors hover:bg-[#242428]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                    <span>Remove from playlist</span>
                                  </button>
                                )}
                              </div>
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
                            {hasDownloadHandlers && (onDirectRemoveTrack || (directOfflineRemove && track.offlineCached && onRemoveOfflineTrack)) && (
                              <div className="mt-1 border-t border-white/[0.06] pt-1 @xl:hidden">
                                {!(directOfflineRemove && track.offlineCached && onRemoveOfflineTrack) && (
                                  track.offlineCached && onRemoveOfflineTrack ? (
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
                                  ) : null
                                )}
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
                                {onChooseDownloadSource && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onChooseDownloadSource(track, 'offline');
                                      setMenuTrackId(null);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                                  >
                                    <SlidersHorizontal className="h-3 w-3 shrink-0 text-[#9696a4]" aria-hidden="true" />
                                    <span>{track.offlineCached ? 'Replace / Choose Source' : 'Choose Download Source'}</span>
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
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
