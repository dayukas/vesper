import { memo, useEffect, useId, useRef, useState, type MutableRefObject } from 'react';
import {
  AlertTriangle,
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
  Share2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Playlist, SortDirection, SortField, Track } from '../types/music';
import { formatDisplayArtist, formatDisplayTitle, formatTime } from '../utils/formatters';
import { formatBytes, isPreviewOnlyTrack, isSavedTrackDurationMismatch } from '../utils/offline';
import { getTrackFallbackArtworkUrl, reportBrokenTrackArtwork } from '../utils/artworkCandidates';
import { computeReorderedIndex } from '../utils/dragLogic';
import {
  shouldSuppressClickAfterDrag,
  startPointerDragCandidate,
  subscribePointerDragCommit,
  subscribePointerDragState,
  type ActivePointerDragState,
} from '../utils/pointerDrag';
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

interface TrackTableHandlers {
  tracks: Track[];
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
  onMoveTrack?: (index: number, direction: 'up' | 'down') => void;
  onRemoveTrack?: (trackId: string) => void;
  onSaveTrackOffline?: (track: Track, options?: { forceUpgrade?: boolean }) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onDownloadTrackFile?: (track: Track) => void;
  onChooseDownloadSource?: (track: Track, mode?: 'offline' | 'file') => void;
  onDirectRemoveTrack?: (trackId: string) => void;
  setMenuTrackId: (id: string | null) => void;
  setDownloadMenuTrackId: (id: string | null) => void;
}

interface TrackTableRowProps {
  track: Track;
  index: number;
  tracksLength: number;
  isCurrent: boolean;
  isActivePlaying: boolean;
  liked: boolean;
  rowCanRemove: boolean;
  contributor?: CollabTrackContributor;
  isDownloading: boolean;
  menuOpen: boolean;
  downloadMenuOpen: boolean;
  dragActive: boolean;
  isDragging: boolean;
  isDropBefore: boolean;
  isDropAfter: boolean;
  canDragReorder: boolean;
  hasPlaylistOrderBar: boolean;
  hasDownloadHandlers: boolean;
  hasOpenArtist: boolean;
  hasLinkTrack: boolean;
  hasShareTrack: boolean;
  hasMoreLikeThis: boolean;
  hasDirectRemoveTrack: boolean;
  hasSaveTrackOffline: boolean;
  hasRemoveOfflineTrack: boolean;
  hasDownloadTrackFile: boolean;
  hasChooseDownloadSource: boolean;
  tableListId: string;
  gridColsClass: string;
  directOfflineRemove: boolean;
  directRemoveLabel: string;
  playlists: Playlist[];
  handlersRef: MutableRefObject<TrackTableHandlers>;
}

const TrackTableRow = memo(function TrackTableRow({
  track,
  index,
  tracksLength,
  isCurrent,
  isActivePlaying,
  liked,
  rowCanRemove,
  contributor,
  isDownloading,
  menuOpen,
  downloadMenuOpen,
  dragActive,
  isDragging,
  isDropBefore,
  isDropAfter,
  canDragReorder,
  hasPlaylistOrderBar,
  hasDownloadHandlers,
  hasOpenArtist,
  hasLinkTrack,
  hasShareTrack,
  hasMoreLikeThis,
  hasDirectRemoveTrack,
  hasSaveTrackOffline,
  hasRemoveOfflineTrack,
  hasDownloadTrackFile,
  hasChooseDownloadSource,
  tableListId,
  gridColsClass,
  directOfflineRemove,
  directRemoveLabel,
  playlists,
  handlersRef,
}: TrackTableRowProps) {
  const isUnmatched = !track.playable;
  return (
    <div
      role="row"
      data-vesper-drop-zone={canDragReorder ? 'table-row' : undefined}
      data-vesper-drop-list={canDragReorder ? tableListId : undefined}
      data-vesper-drop-index={canDragReorder ? String(index) : undefined}
      data-vesper-drop-key={canDragReorder ? `${track.id}-${index}` : undefined}
      onPointerDown={(e) => {
        if (!track.playable && !canDragReorder) return;
        startPointerDragCandidate(e, {
          kind: 'track',
          trackId: track.id,
          source: 'table',
          index,
          listId: tableListId,
          label: formatDisplayTitle(track.title, track.artist),
          sublabel: formatDisplayArtist(track.artist),
          imageUrl: track.artwork?.imageUrl,
        });
      }}
      className={`group relative grid min-h-[54px] ${gridColsClass} items-center gap-2 rounded-lg px-2 py-1.5 transition-colors duration-150 @md:px-2.5 @xl:gap-2.5 ${
        canDragReorder ? 'cursor-grab active:cursor-grabbing' : ''
      } ${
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
          canDragReorder ? (
            <span
              data-drag-handle="true"
              className="inline-flex cursor-grab items-center justify-center text-[#707070] active:cursor-grabbing"
              title="Drag to reorder"
            >
              <GripVertical className="hidden h-3.5 w-3.5 text-[#8a8a98] group-hover:block" aria-hidden="true" />
              <span className="font-mono text-[12px] tabular-nums group-hover:hidden">{index + 1}</span>
            </span>
          ) : (
            <span className="font-mono text-[12px] text-[#707070] tabular-nums">
              {index + 1}
            </span>
          )
        ) : isActivePlaying ? (
          <>
            <div className="flex h-4 items-end gap-[2.5px] group-hover:hidden" aria-label="Playing">
              <span className="eq-bar-1 h-full w-[2.5px] rounded-full bg-[#D01840]" />
              <span className="eq-bar-2 h-full w-[2.5px] rounded-full bg-[#F06078]" />
              <span className="eq-bar-3 h-full w-[2.5px] rounded-full bg-[#D01840]" />
            </div>
            <button
              type="button"
              onClick={() => handlersRef.current.onTogglePlay()}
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
              onClick={() =>
                isCurrent
                  ? handlersRef.current.onTogglePlay()
                  : handlersRef.current.onPlayTrack(track, handlersRef.current.tracks)
              }
              aria-label={`Play ${track.title}`}
              className="hidden h-7 w-7 items-center justify-center rounded-full bg-[#242428] text-[#FCFCFC] transition-colors hover:bg-[#D01840] group-hover:flex"
            >
              <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {/* Track & Artist */}
      <div role="cell" className="flex min-w-0 items-center gap-2.5 overflow-hidden @md:gap-3">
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
                data-drag-handle="true"
                onClick={() => {
                  if (shouldSuppressClickAfterDrag()) return;
                  if (isCurrent) handlersRef.current.onTogglePlay();
                  else handlersRef.current.onPlayTrack(track, handlersRef.current.tracks);
                }}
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
              {hasOpenArtist && !track.isLive ? (
                <ArtistLinks
                  artist={track.artist}
                  onOpenArtist={(artistName) => handlersRef.current.onOpenArtist?.(artistName)}
                />
              ) : (
                formatDisplayArtist(track.artist)
              )}
            </span>
            {contributor && (
              <span
                title={`Added by ${contributor.displayName}${contributor.username ? ` (${formatUserHandle(contributor)})` : ''}`}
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
                <span className="max-w-[100px] truncate">{formatUserHandle(contributor)}</span>
              </span>
            )}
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
          className={`${
            dragActive ? 'pointer-events-none opacity-0 ' : ''
          }${
            hasPlaylistOrderBar
              ? `absolute right-0 top-1/2 z-10 flex -translate-y-1/2 items-center gap-0.5 rounded-full border border-transparent transition-colors duration-150 @md:gap-1 @xl:group-hover:z-20 @xl:group-hover:border-white/[0.08] @xl:group-hover:px-1.5 @xl:group-hover:py-0.5 @xl:group-hover:shadow-xl @xl:group-focus-within:z-20 @xl:group-focus-within:border-white/[0.08] @xl:group-focus-within:px-1.5 @xl:group-focus-within:py-0.5 @xl:group-focus-within:shadow-xl ${
                  isCurrent
                    ? '@xl:group-hover:bg-[#23151b] @xl:group-focus-within:bg-[#23151b]'
                    : '@xl:group-hover:bg-[#17171e] @xl:group-focus-within:bg-[#17171e]'
                }`
              : 'flex shrink-0 items-center gap-0.5 @md:gap-1'
          }`}
        >
          {hasPlaylistOrderBar && (
            <div className="mr-0.5 hidden items-center gap-0.5 border-r border-white/[0.1] pr-1 @xl:group-hover:flex @xl:group-focus-within:flex">
              <button
                type="button"
                disabled={index === 0}
                onClick={() => handlersRef.current.onMoveTrack?.(index, 'up')}
                title="Move up"
                aria-label={`Move ${track.title} up`}
                className="rounded-full p-1 text-[#B8B8C0] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC] disabled:opacity-25"
              >
                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={index === tracksLength - 1}
                onClick={() => handlersRef.current.onMoveTrack?.(index, 'down')}
                title="Move down"
                aria-label={`Move ${track.title} down`}
                className="rounded-full p-1 text-[#B8B8C0] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC] disabled:opacity-25"
              >
                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              {rowCanRemove && (
                <button
                  type="button"
                  onClick={() => handlersRef.current.onRemoveTrack?.(track.id)}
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
              {hasLinkTrack && (
                <button
                  type="button"
                  onClick={() => handlersRef.current.onLinkTrack?.(track)}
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
                onClick={() => handlersRef.current.onOpenSpotify(track)}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-[#28282C] bg-[#18181d] px-2 text-[11px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F85038]/60 hover:bg-[#242428] @4xl:px-2 whitespace-nowrap"
                aria-label={`Open ${track.title} in Spotify`}
                title="Open in Spotify"
              >
                <ExternalLink className="h-3 w-3 shrink-0 text-[#F85038]" aria-hidden="true" />
                <span className="hidden @4xl:inline">Spotify</span>
              </button>
              {hasDirectRemoveTrack && (
                <button
                  type="button"
                  onClick={() => handlersRef.current.onDirectRemoveTrack?.(track.id)}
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
                onClick={() => handlersRef.current.onToggleLike(track.id)}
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
                onClick={() => handlersRef.current.onPlayNext(track.id)}
                title="Play next"
                aria-label={`Play ${track.title} next`}
                className="hidden rounded-full p-1.5 text-[#707070] opacity-40 transition-colors group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#FCFCFC] @4xl:inline-flex"
              >
                <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              {hasShareTrack && (
                <button
                  type="button"
                  onClick={() => handlersRef.current.onShareTrack?.(track)}
                  title="Share song link"
                  aria-label={`Share ${track.title}`}
                  className="hidden rounded-full p-1.5 text-[#707070] opacity-40 transition-colors group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#F06078] @xl:inline-flex"
                >
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}

              {directOfflineRemove && track.offlineCached && hasRemoveOfflineTrack ? (
                <>
                  {hasChooseDownloadSource && (() => {
                    const durCheck = isSavedTrackDurationMismatch(track);
                    return (
                      <button
                        type="button"
                        onClick={() => handlersRef.current.onChooseDownloadSource?.(track, 'offline')}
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
                  {hasSaveTrackOffline && isPreviewOnlyTrack(track) && (
                    <button
                      type="button"
                      disabled={isDownloading}
                      onClick={() => handlersRef.current.onSaveTrackOffline?.(track, { forceUpgrade: true })}
                      title="Try upgrading this 30s preview to a full song"
                      aria-label={`Upgrade ${track.title} to full audio`}
                      className="rounded-full p-1.5 text-[#F06078] opacity-85 transition-colors group-hover:opacity-100 hover:bg-[#D01840]/20 hover:text-[#FCFCFC] disabled:opacity-50"
                    >
                      {isDownloading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <ArrowUpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  )}
                  {hasDownloadTrackFile && (
                    <button
                      type="button"
                      onClick={() => handlersRef.current.onDownloadTrackFile?.(track)}
                      title="Download file to device"
                      aria-label={`Download ${track.title} file`}
                      className="hidden rounded-full p-1.5 text-[#707070] opacity-70 transition-colors group-hover:opacity-100 hover:bg-[#242428] hover:text-[#70d69c] @xl:inline-flex"
                    >
                      {isDownloading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                      ) : (
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handlersRef.current.onRemoveOfflineTrack?.(track.id)}
                    title="Remove from offline"
                    aria-label={`Remove ${track.title} from offline`}
                    className="rounded-full p-1.5 text-[#70d69c] transition-colors hover:bg-[#F85038]/15 hover:text-[#F85038]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </>
              ) : (
                hasDownloadHandlers && (
                  <div className={`relative ${hasDirectRemoveTrack ? 'hidden @xl:block' : ''}`}>
                    <button
                      type="button"
                      onClick={() => {
                        handlersRef.current.setDownloadMenuTrackId(downloadMenuOpen ? null : track.id);
                        handlersRef.current.setMenuTrackId(null);
                      }}
                      title={track.offlineCached ? 'Saved offline — Remove or download' : 'Save offline or download file'}
                      aria-label={`Download options for ${track.title}`}
                      className={`rounded-full p-1.5 transition-colors ${
                        track.offlineCached
                          ? 'text-[#70d69c]'
                          : 'text-[#8e8e9c] opacity-85 @xl:opacity-40 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#FCFCFC]'
                      }`}
                    >
                      {isDownloading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                      ) : track.offlineCached ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                    {downloadMenuOpen && (
                      <div
                        className="absolute right-0 top-8 z-30 max-h-72 w-52 max-w-[calc(100vw-32px)] overflow-y-auto rounded-xl border border-[#28282C] bg-[#16161b] p-1.5 shadow-2xl"
                        role="menu"
                      >
                        {track.offlineCached ? (
                          hasRemoveOfflineTrack && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                handlersRef.current.onRemoveOfflineTrack?.(track.id);
                                handlersRef.current.setDownloadMenuTrackId(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#F85038]"
                            >
                              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>Remove offline copy</span>
                            </button>
                          )
                        ) : (
                          hasSaveTrackOffline && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                handlersRef.current.onSaveTrackOffline?.(track);
                                handlersRef.current.setDownloadMenuTrackId(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                            >
                              <HardDriveDownload className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
                              <span>Save in app (Offline)</span>
                            </button>
                          )
                        )}
                        {hasDownloadTrackFile && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              handlersRef.current.onDownloadTrackFile?.(track);
                              handlersRef.current.setDownloadMenuTrackId(null);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                          >
                            <Download className="h-3.5 w-3.5 shrink-0 text-[#70d69c]" aria-hidden="true" />
                            <span>Download file to device</span>
                          </button>
                        )}
                        {hasChooseDownloadSource && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              handlersRef.current.onChooseDownloadSource?.(track, 'offline');
                              handlersRef.current.setDownloadMenuTrackId(null);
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
                    handlersRef.current.setMenuTrackId(menuOpen ? null : track.id);
                    handlersRef.current.setDownloadMenuTrackId(null);
                  }}
                  title="Add to playlist"
                  aria-label={`Add ${track.title} to playlist`}
                  aria-expanded={menuOpen}
                  className="rounded-full p-1.5 text-[#8e8e9c] opacity-85 transition-colors @xl:opacity-40 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#242428] hover:text-[#FCFCFC]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                {menuOpen && (
                  <div
                    className="absolute right-0 top-8 z-30 max-h-72 w-52 max-w-[calc(100vw-32px)] overflow-y-auto rounded-xl border border-[#28282C] bg-[#16161b] p-1.5 shadow-2xl"
                    role="menu"
                  >
                    {hasMoreLikeThis && track.playable && !track.isLive && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          handlersRef.current.onMoreLikeThis?.(track);
                          handlersRef.current.setMenuTrackId(null);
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
                        handlersRef.current.onPlayNext(track.id);
                        handlersRef.current.setMenuTrackId(null);
                      }}
                      className="mb-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#242428] @4xl:hidden"
                    >
                      <ListPlus className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
                      <span>Play next</span>
                    </button>
                    {hasShareTrack && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          handlersRef.current.onShareTrack?.(track);
                          handlersRef.current.setMenuTrackId(null);
                        }}
                        className="mb-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#242428] @xl:hidden"
                      >
                        <Share2 className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
                        <span>Share song link</span>
                      </button>
                    )}
                    {hasPlaylistOrderBar && (
                      <div className="mb-1 border-b border-white/[0.06] pb-1 @xl:hidden">
                        <button
                          type="button"
                          role="menuitem"
                          disabled={index === 0}
                          onClick={() => {
                            handlersRef.current.onMoveTrack?.(index, 'up');
                            handlersRef.current.setMenuTrackId(null);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428] disabled:opacity-35"
                        >
                          <ArrowUp className="h-3.5 w-3.5 shrink-0 text-[#9898a6]" aria-hidden="true" />
                          <span>Move up</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={index === tracksLength - 1}
                          onClick={() => {
                            handlersRef.current.onMoveTrack?.(index, 'down');
                            handlersRef.current.setMenuTrackId(null);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428] disabled:opacity-35"
                        >
                          <ArrowDown className="h-3.5 w-3.5 shrink-0 text-[#9898a6]" aria-hidden="true" />
                          <span>Move down</span>
                        </button>
                        {rowCanRemove && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              handlersRef.current.onRemoveTrack?.(track.id);
                              handlersRef.current.setMenuTrackId(null);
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
                          handlersRef.current.onAddToPlaylist(track.id, pl.id);
                          handlersRef.current.setMenuTrackId(null);
                        }}
                        className="flex w-full items-center truncate rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                      >
                        {pl.name}
                      </button>
                    ))}
                    {hasDownloadHandlers && (hasDirectRemoveTrack || (directOfflineRemove && track.offlineCached && hasRemoveOfflineTrack)) && (
                      <div className="mt-1 border-t border-white/[0.06] pt-1 @xl:hidden">
                        {!(directOfflineRemove && track.offlineCached && hasRemoveOfflineTrack) && (
                          track.offlineCached && hasRemoveOfflineTrack ? (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                handlersRef.current.onRemoveOfflineTrack?.(track.id);
                                handlersRef.current.setMenuTrackId(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#F85038]"
                            >
                              <Trash2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>Remove offline copy</span>
                            </button>
                          ) : hasSaveTrackOffline ? (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                handlersRef.current.onSaveTrackOffline?.(track);
                                handlersRef.current.setMenuTrackId(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                            >
                              <HardDriveDownload className="h-3 w-3 shrink-0 text-[#F06078]" aria-hidden="true" />
                              <span>Save Offline in App</span>
                            </button>
                          ) : null
                        )}
                        {hasDownloadTrackFile && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              handlersRef.current.onDownloadTrackFile?.(track);
                              handlersRef.current.setMenuTrackId(null);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                          >
                            <Download className="h-3 w-3 shrink-0 text-[#70d69c]" aria-hidden="true" />
                            <span>Download File</span>
                          </button>
                        )}
                        {hasChooseDownloadSource && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              handlersRef.current.onChooseDownloadSource?.(track, 'offline');
                              handlersRef.current.setMenuTrackId(null);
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
              {hasDirectRemoveTrack && !(directOfflineRemove && track.offlineCached && hasRemoveOfflineTrack) && (
                <button
                  type="button"
                  onClick={() => handlersRef.current.onDirectRemoveTrack?.(track.id)}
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
});

export const TrackTable = memo(function TrackTable({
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
  const [pointerDrag, setPointerDrag] = useState<ActivePointerDragState | null>(null);
  const tableListId = useId();
  const canDragReorder = Boolean(showPlaylistOrderControls && onReorderTrack);
  const tracksLengthRef = useRef(tracks.length);
  tracksLengthRef.current = tracks.length;
  const onReorderTrackRef = useRef(onReorderTrack);
  onReorderTrackRef.current = onReorderTrack;
  const hasDownloadHandlers = Boolean(
    onSaveTrackOffline || onDownloadTrackFile || onRemoveOfflineTrack || onChooseDownloadSource
  );
  const handlersRef = useRef<TrackTableHandlers>({
    tracks,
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
    onMoveTrack,
    onRemoveTrack,
    onSaveTrackOffline,
    onRemoveOfflineTrack,
    onDownloadTrackFile,
    onChooseDownloadSource,
    onDirectRemoveTrack,
    setMenuTrackId,
    setDownloadMenuTrackId,
  });
  handlersRef.current = {
    tracks,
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
    onMoveTrack,
    onRemoveTrack,
    onSaveTrackOffline,
    onRemoveOfflineTrack,
    onDownloadTrackFile,
    onChooseDownloadSource,
    onDirectRemoveTrack,
    setMenuTrackId,
    setDownloadMenuTrackId,
  };
  const isTrackDownloading = (id: string) => Boolean(activeDownloadIds?.has(id) || downloadingTrackId === id);

  useEffect(() => subscribePointerDragState(setPointerDrag), []);

  useEffect(() => {
    if (!canDragReorder) return;
    return subscribePointerDragCommit(({ payload, target }) => {
      if (
        payload.kind !== 'track' ||
        payload.source !== 'table' ||
        payload.listId !== tableListId ||
        target.zone !== 'table-row' ||
        target.action !== 'reorder' ||
        target.listId !== tableListId ||
        typeof target.index !== 'number'
      ) {
        return;
      }
      const finalIdx = computeReorderedIndex(
        payload.index,
        target.index,
        target.position,
        tracksLengthRef.current
      );
      if (finalIdx !== null) {
        onReorderTrackRef.current?.(payload.index, finalIdx);
      }
    });
  }, [canDragReorder, tableListId]);

  const activeTableDragIdx =
    pointerDrag?.payload.kind === 'track' &&
    pointerDrag.payload.source === 'table' &&
    pointerDrag.payload.listId === tableListId
      ? pointerDrag.payload.index
      : null;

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
    'grid-cols-[24px_minmax(0,1fr)_40px_76px] @md:grid-cols-[28px_minmax(0,1fr)_44px_104px] @xl:grid-cols-[28px_minmax(0,1fr)_50px_156px] @4xl:grid-cols-[32px_minmax(0,1fr)_54px_196px]';

  return (
    <div className="@container w-full" role="table" aria-label="Track list">
      {/* Header Row */}
      <div
        role="row"
        className={`grid ${gridColsClass} items-center gap-2 border-b border-white/[0.06] px-2 py-2.5 text-[12px] font-medium text-[#707070] @md:px-2.5 @xl:gap-2.5`}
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
          const rowCanRemove = Boolean(onRemoveTrack && (canRemoveTrack ? canRemoveTrack(track.id) : true));
          const hasPlaylistOrderBar = Boolean(showPlaylistOrderControls && onMoveTrack);

          const isDragging = activeTableDragIdx === index;
          const isDropTargetHere =
            activeTableDragIdx !== null &&
            pointerDrag?.target?.zone === 'table-row' &&
            pointerDrag.target.listId === tableListId &&
            pointerDrag.target.index === index;
          const isDropBefore =
            isDropTargetHere &&
            pointerDrag?.target?.position === 'before' &&
            activeTableDragIdx !== null &&
            computeReorderedIndex(activeTableDragIdx, index, 'before', tracks.length) !== null;
          const isDropAfter =
            isDropTargetHere &&
            pointerDrag?.target?.position === 'after' &&
            activeTableDragIdx !== null &&
            computeReorderedIndex(activeTableDragIdx, index, 'after', tracks.length) !== null;

          return (
            <TrackTableRow
              key={`${track.id}-${index}`}
              track={track}
              index={index}
              tracksLength={tracks.length}
              isCurrent={isCurrent}
              isActivePlaying={isActivePlaying}
              liked={liked}
              rowCanRemove={rowCanRemove}
              contributor={trackContributors?.[track.id]}
              isDownloading={isTrackDownloading(track.id)}
              menuOpen={menuTrackId === track.id}
              downloadMenuOpen={downloadMenuTrackId === track.id}
              dragActive={activeTableDragIdx !== null}
              isDragging={isDragging}
              isDropBefore={isDropBefore}
              isDropAfter={isDropAfter}
              canDragReorder={canDragReorder}
              hasPlaylistOrderBar={hasPlaylistOrderBar}
              hasDownloadHandlers={hasDownloadHandlers}
              hasOpenArtist={Boolean(onOpenArtist)}
              hasLinkTrack={Boolean(onLinkTrack)}
              hasShareTrack={Boolean(onShareTrack)}
              hasMoreLikeThis={Boolean(onMoreLikeThis)}
              hasDirectRemoveTrack={Boolean(onDirectRemoveTrack)}
              hasSaveTrackOffline={Boolean(onSaveTrackOffline)}
              hasRemoveOfflineTrack={Boolean(onRemoveOfflineTrack)}
              hasDownloadTrackFile={Boolean(onDownloadTrackFile)}
              hasChooseDownloadSource={Boolean(onChooseDownloadSource)}
              tableListId={tableListId}
              gridColsClass={gridColsClass}
              directOfflineRemove={directOfflineRemove}
              directRemoveLabel={directRemoveLabel}
              playlists={playlists}
              handlersRef={handlersRef}
            />
          );
        })}
      </div>
    </div>
  );
});

