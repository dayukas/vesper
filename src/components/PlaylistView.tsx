import { useMemo, useState } from 'react';
import { BookmarkPlus, Check, Download, HardDriveDownload, Loader2, Pencil, Play, RefreshCw, Shuffle, Sparkles, Trash2, X } from 'lucide-react';
import type { Playlist, Track } from '../types/music';
import { formatTotalDuration } from '../utils/formatters';
import { formatPlaylistSpotlightSubtitle } from '../utils/taste';
import { findDuplicateTrackIndices } from '../utils/playbackTools';
import { formatLastSyncedLabel } from '../utils/playlistSync';
import { Artwork } from './Artwork';
import { TrackTable } from './TrackTable';

interface PlaylistViewProps {
  playlist: Playlist;
  allTracks: Track[];
  playlists: Playlist[];
  likedTrackIds: Set<string>;
  currentTrackId: string | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[]) => void;
  onToggleLike: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onOpenSpotify: (track: Track) => void;
  onLinkTrack: (track: Track) => void;
  onMoveTrack: (playlistId: string, index: number, direction: 'up' | 'down') => void;
  onReorderTrack?: (playlistId: string, fromIndex: number, toIndex: number) => void;
  onUpdatePlaylist?: (playlistId: string, patch: { name: string; description: string }) => void;
  onRemoveTrack: (playlistId: string, trackId: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onExportCsv: (playlist: Playlist) => void;
  onRemoveDuplicates?: (playlistId: string) => void;
  autoMatchProgress?: { running: boolean; done: number; total: number };
  onAutoMatchTracks?: (targets: Track[]) => void;
  onSaveTrackOffline?: (track: Track) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onDownloadTrackFile?: (track: Track) => void;
  onSavePlaylistOffline?: (tracks: Track[]) => void;
  downloadingTrackId?: string | null;
  isExternalPlaylist?: boolean;
  onSaveExternalPlaylist?: (playlist: Playlist) => void;
  checkingUpdates?: boolean;
  onCheckUpdates?: (playlistId: string) => void;
  onToggleAutoSync?: (playlistId: string) => void;
}

export function PlaylistView({
  playlist,
  allTracks,
  playlists,
  likedTrackIds,
  currentTrackId,
  isPlaying,
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onToggleLike,
  onPlayNext,
  onAddToPlaylist,
  onOpenSpotify,
  onLinkTrack,
  onMoveTrack,
  onReorderTrack,
  onUpdatePlaylist,
  onRemoveTrack,
  onDeletePlaylist,
  onExportCsv,
  onRemoveDuplicates,
  autoMatchProgress,
  onAutoMatchTracks,
  onSaveTrackOffline,
  onRemoveOfflineTrack,
  onDownloadTrackFile,
  onSavePlaylistOffline,
  downloadingTrackId = null,
  isExternalPlaylist = false,
  onSaveExternalPlaylist,
  checkingUpdates = false,
  onCheckUpdates,
  onToggleAutoSync,
}: PlaylistViewProps) {
  const [filterMode, setFilterMode] = useState<'all' | 'playable' | 'unmatched'>('all');
  const [isEditing, setIsEditing] = useState(false);
  const [draftName, setDraftName] = useState(playlist.name);
  const [draftDesc, setDraftDesc] = useState(playlist.description);

  const openEditor = () => {
    setDraftName(playlist.name);
    setDraftDesc(playlist.description);
    setIsEditing(true);
  };

  const handleSaveDetails = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = draftName.trim();
    if (!cleanName) return;
    onUpdatePlaylist?.(playlist.id, {
      name: cleanName,
      description: draftDesc.trim() || 'Playlist edited in Vesper.',
    });
    setIsEditing(false);
  };

  const trackById = useMemo(() => new Map(allTracks.map((t) => [t.id, t])), [allTracks]);

  const orderedTracks = useMemo(
    () =>
      playlist.trackIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t)),
    [playlist.trackIds, trackById]
  );

  const playableTracks = orderedTracks.filter((t) => t.playable);
  const unmatchedTracks = orderedTracks.filter((t) => !t.playable);
  const duplicateCount = useMemo(
    () => findDuplicateTrackIndices(orderedTracks).length,
    [orderedTracks]
  );

  const visibleTracks =
    filterMode === 'playable'
      ? playableTracks
      : filterMode === 'unmatched'
      ? unmatchedTracks
      : orderedTracks;

  return (
    <div className="mx-auto max-w-[1220px] space-y-7 px-6 py-7 pb-12">
      {/* Editorial Header */}
      <div className="flex flex-wrap items-end gap-6">
        <Artwork
          artwork={playlist.artwork}
          alt={playlist.name}
          sizeClass="w-[152px] h-[152px] shrink-0"
          roundedClass="rounded-xl"
          className="border border-white/[0.08]"
        />

        <div className="min-w-0 flex-1 pb-1">
          <p className="text-[12.5px] font-medium text-[#F06078]">
            {isExternalPlaylist
              ? 'Trending Playlist'
              : playlist.origin === 'exportify'
              ? 'Exportify CSV Playlist'
              : playlist.origin === 'spotify_link'
              ? 'Spotify Link Import'
              : playlist.origin === 'curated'
              ? 'Curated Playlist'
              : 'Personal Playlist'}
          </p>
          {isEditing ? (
            <form onSubmit={handleSaveDetails} className="mt-2 max-w-xl space-y-2.5">
              <input
                type="text"
                autoFocus
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                aria-label="Playlist name"
                placeholder="Playlist name"
                className="h-10 w-full rounded-xl border border-[#34343c] bg-[#16161b] px-3.5 font-display text-[18px] font-bold text-[#FCFCFC] focus:border-[#F06078] focus:outline-none"
              />
              <textarea
                rows={2}
                value={draftDesc}
                onChange={(e) => setDraftDesc(e.target.value)}
                aria-label="Playlist notes and description"
                placeholder="Add notes, mood, or session details..."
                className="w-full rounded-xl border border-[#28282C] bg-[#16161b] px-3.5 py-2 text-[13.5px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-md bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] hover:bg-[#F06078] hover:text-[#070709]"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Save</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="inline-flex h-8.5 items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-3.5 text-[12.5px] font-medium text-[#B8B8C0] hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cancel</span>
                </button>
              </div>
            </form>
          ) : (
            <>
              <h1 className="mt-1.5 text-balance font-display text-[36px] leading-tight font-bold tracking-tight text-[#FCFCFC]">
                {playlist.name}
              </h1>
              {(() => {
                const cleanDesc = formatPlaylistSpotlightSubtitle(
                  playlist,
                  orderedTracks.length,
                  playableTracks.length
                );
                return cleanDesc ? (
                  <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-[#B8B8C0]">
                    {cleanDesc}
                  </p>
                ) : null;
              })()}
            </>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-[#707070] tabular-nums">
            <span>{orderedTracks.length} tracks</span>
            <span aria-hidden="true">·</span>
            <span>{playableTracks.length} playable</span>
            {unmatchedTracks.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[#F06078]">
                  {unmatchedTracks.length} ready to auto-match
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{formatTotalDuration(orderedTracks)}</span>
            {!isExternalPlaylist && playlist.sourceUrl && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#9b9ba6]">
                  Synced {formatLastSyncedLabel(playlist.lastSyncedAt)}
                </span>
              </>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const first = playableTracks[0] ?? orderedTracks[0];
                if (first) onPlayTrack(first, playableTracks.length > 0 ? playableTracks : orderedTracks);
              }}
              disabled={orderedTracks.length === 0}
              className="vesper-crimson-glow inline-flex h-9.5 items-center gap-2 rounded-md bg-[#D01840] px-5 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-40 disabled:shadow-none whitespace-nowrap"
            >
              <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Play</span>
            </button>

            <button
              type="button"
              onClick={() => onSmartShufflePlay(playableTracks)}
              disabled={playableTracks.length < 2}
              className="inline-flex h-9.5 items-center gap-2 rounded-md bg-white/[0.07] px-4 text-[13px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12] disabled:opacity-40 whitespace-nowrap"
            >
              <Shuffle className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
              <span>Smart Shuffle</span>
            </button>

            {isExternalPlaylist && onSaveExternalPlaylist && (
              <button
                type="button"
                onClick={() => onSaveExternalPlaylist(playlist)}
                className="inline-flex h-9.5 items-center gap-2 rounded-md border border-[#F06078]/40 bg-[#241219] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#D01840] whitespace-nowrap"
              >
                <BookmarkPlus className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                <span>Save to Library</span>
              </button>
            )}

            {!isExternalPlaylist && playlist.sourceUrl && onCheckUpdates && (
              <button
                type="button"
                disabled={checkingUpdates}
                onClick={() => onCheckUpdates(playlist.id)}
                className="inline-flex h-9.5 items-center gap-2 rounded-md border border-white/[0.08] bg-white/[0.03] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F06078]/45 hover:bg-white/[0.08] disabled:opacity-55 whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-[#F06078] ${checkingUpdates ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{checkingUpdates ? 'Checking…' : 'Check updates'}</span>
              </button>
            )}

            {!isExternalPlaylist && playlist.sourceUrl && onToggleAutoSync && (
              <button
                type="button"
                onClick={() => onToggleAutoSync(playlist.id)}
                aria-pressed={playlist.autoSync !== false}
                className={`inline-flex h-9.5 items-center gap-1.5 rounded-md border px-3.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                  playlist.autoSync !== false
                    ? 'border-[#F06078]/35 bg-[#201218] text-[#F06078] hover:bg-[#2a1620]'
                    : 'border-white/[0.08] bg-white/[0.03] text-[#8e8e98] hover:bg-white/[0.08] hover:text-[#FCFCFC]'
                }`}
              >
                <span>Auto-update: {playlist.autoSync !== false ? 'On' : 'Off'}</span>
              </button>
            )}

            {!isExternalPlaylist && onUpdatePlaylist && !isEditing && (
              <button
                type="button"
                onClick={openEditor}
                className="inline-flex h-9.5 items-center gap-2 rounded-md border border-white/[0.08] bg-white/[0.03] px-3.5 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Edit details</span>
              </button>
            )}

            {!isExternalPlaylist && (
              <button
                type="button"
                onClick={() => onExportCsv(playlist)}
                className="inline-flex h-9.5 items-center gap-2 rounded-md border border-white/[0.08] bg-white/[0.03] px-3.5 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Export CSV</span>
              </button>
            )}

            {onSavePlaylistOffline && playableTracks.length > 0 && (
              <button
                type="button"
                onClick={() => onSavePlaylistOffline(playableTracks)}
                className="inline-flex h-9.5 items-center gap-2 rounded-md border border-white/[0.08] bg-white/[0.03] px-3.5 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:border-[#F06078]/45 hover:bg-white/[0.08] hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <HardDriveDownload className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                <span>Save Offline</span>
              </button>
            )}

            {!isExternalPlaylist && onRemoveDuplicates && duplicateCount > 0 && (
              <button
                type="button"
                onClick={() => onRemoveDuplicates(playlist.id)}
                className="inline-flex h-9.5 items-center gap-2 rounded-md border border-[#F06078]/35 bg-[#201218] px-3.5 text-[12.5px] font-medium text-[#F06078] transition-colors hover:bg-[#2c151e] hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Remove dupes ({duplicateCount})</span>
              </button>
            )}

            {!isExternalPlaylist && (
              <button
                type="button"
                onClick={() => onDeletePlaylist(playlist.id)}
                aria-label={`Delete playlist ${playlist.name}`}
                className="inline-flex h-9.5 items-center gap-2 rounded-md border border-white/[0.08] bg-white/[0.03] px-3.5 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:border-[#F85038]/50 hover:text-[#F85038] whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Delete</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Match Filter Toggle (especially useful for Exportify playlists) */}
      {unmatchedTracks.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3.5">
          <div className="flex items-center gap-1" role="group" aria-label="Filter playlist tracks">
            {(
              [
                { id: 'all', label: `All (${orderedTracks.length})` },
                { id: 'playable', label: `Matched (${playableTracks.length})` },
                { id: 'unmatched', label: `Unmatched (${unmatchedTracks.length})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilterMode(opt.id)}
                aria-pressed={filterMode === opt.id}
                className={`rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap ${
                  filterMode === opt.id
                    ? 'bg-white/[0.09] text-[#FCFCFC]'
                    : 'text-[#8b8b96] hover:bg-white/[0.04] hover:text-[#FCFCFC]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <p className="hidden text-[12px] text-[#707070] sm:block">
              Link locally, auto-match online, or open in Spotify.
            </p>
            {onAutoMatchTracks && (
              <button
                type="button"
                disabled={Boolean(autoMatchProgress?.running)}
                onClick={() => onAutoMatchTracks(unmatchedTracks)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#D01840]/15 px-3 text-[12px] font-semibold text-[#F06078] transition-colors hover:bg-[#D01840] hover:text-[#FCFCFC] disabled:opacity-55 whitespace-nowrap"
              >
                {autoMatchProgress?.running ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span>
                      Matching {autoMatchProgress.done}/{autoMatchProgress.total}…
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Auto-Match ({unmatchedTracks.length})</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Tracks */}
      <TrackTable
        tracks={visibleTracks}
        currentTrackId={currentTrackId}
        isPlaying={isPlaying}
        likedTrackIds={likedTrackIds}
        playlists={playlists}
        onPlayTrack={onPlayTrack}
        onTogglePlay={onTogglePlay}
        onToggleLike={onToggleLike}
        onPlayNext={onPlayNext}
        onAddToPlaylist={onAddToPlaylist}
        onOpenSpotify={onOpenSpotify}
        onLinkTrack={onLinkTrack}
        showPlaylistOrderControls={filterMode === 'all'}
        onMoveTrack={(idx, dir) => onMoveTrack(playlist.id, idx, dir)}
        onReorderTrack={
          onReorderTrack ? (fromIdx, toIdx) => onReorderTrack(playlist.id, fromIdx, toIdx) : undefined
        }
        onRemoveTrack={(trackId) => onRemoveTrack(playlist.id, trackId)}
        onSaveTrackOffline={onSaveTrackOffline}
        onRemoveOfflineTrack={onRemoveOfflineTrack}
        onDownloadTrackFile={onDownloadTrackFile}
        downloadingTrackId={downloadingTrackId}
        emptyMessage="This playlist is empty. Add tracks from your Library or import an Exportify CSV."
      />
    </div>
  );
}
