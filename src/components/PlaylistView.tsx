import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  HardDriveDownload,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Share2,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Playlist, Track } from '../types/music';
import { formatTotalDuration } from '../utils/formatters';
import {
  formatBytes,
  getPlaylistOfflineSummary,
  type PlaylistDownloadProgress,
} from '../utils/offline';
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
  onPlayTrack: (track: Track, contextTracks: Track[], contextLabel?: string) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[], contextLabel?: string) => void;
  onMoreLikeThis?: (track: Track) => void;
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
  onSavePlaylistOffline?: (tracks: Track[], playlist: Playlist) => void;
  onRemovePlaylistOffline?: (playlist: Playlist) => void;
  playlistDownloadProgress?: PlaylistDownloadProgress;
  downloadingTrackId?: string | null;
  isEphemeralMix?: boolean;
  mixTracks?: Track[];
  mixExpanding?: boolean;
  mixTargetCount?: number;
  onRefreshMix?: () => void;
  onSaveMixToLibrary?: (playlist: Playlist, tracks: Track[]) => void;
  onSharePlaylist?: (playlist: Playlist, orderedTracks: Track[]) => void;
  onCheckPlaylistUpdates?: (playlistId: string) => void;
  onTogglePlaylistAutoSync?: (playlistId: string, enabled: boolean) => void;
  syncingPlaylistId?: string | null;
  onOpenArtist?: (artistName: string) => void;
  onOpenAlbumForTrack?: (track: Track) => void;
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
  onMoreLikeThis,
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
  onRemovePlaylistOffline,
  playlistDownloadProgress,
  downloadingTrackId = null,
  isEphemeralMix = false,
  mixTracks,
  mixExpanding = false,
  mixTargetCount,
  onRefreshMix,
  onSaveMixToLibrary,
  onSharePlaylist,
  onCheckPlaylistUpdates,
  onTogglePlaylistAutoSync,
  syncingPlaylistId = null,
  onOpenArtist,
  onOpenAlbumForTrack,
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

  const trackById = useMemo(() => {
    const map = new Map(allTracks.map((t) => [t.id, t]));
    if (mixTracks) {
      for (const t of mixTracks) {
        if (!map.has(t.id)) map.set(t.id, t);
      }
    }
    return map;
  }, [allTracks, mixTracks]);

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
  const offlineSummary = useMemo(
    () => getPlaylistOfflineSummary(playlist.trackIds, trackById),
    [playlist.trackIds, trackById]
  );
  const isDownloadingThisPlaylist = Boolean(
    playlistDownloadProgress?.running && playlistDownloadProgress.playlistId === playlist.id
  );
  const remainingOfflineCount = Math.max(0, offlineSummary.totalCount - offlineSummary.availableOfflineCount);

  const visibleTracks =
    filterMode === 'playable'
      ? playableTracks
      : filterMode === 'unmatched'
      ? unmatchedTracks
      : orderedTracks;

  return (
    <div className="mx-auto max-w-[1220px] space-y-6 px-6 pb-12">
      {/* Canvas-integrated Editorial Header */}
      <div className="relative -mx-6 overflow-hidden px-6 pt-7 pb-6">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 65% 80% at 15% 20%, rgba(var(--vesper-ambient-rgb, 208, 24, 64), 0.16) 0%, transparent 65%), linear-gradient(180deg, rgba(255,255,255,0.02) 0%, #070709 100%)',
          }}
          aria-hidden="true"
        />
        <div className="relative z-10 flex flex-wrap items-end gap-6">
          <Artwork
            artwork={playlist.artwork}
            alt={playlist.name}
            sizeClass="w-[144px] h-[144px] sm:w-[164px] sm:h-[164px] shrink-0"
            roundedClass="rounded-xl"
            priority
            targetPx={544}
            className="ring-1 ring-white/[0.1] shadow-[0_22px_48px_-14px_rgba(0,0,0,0.9)]"
          />

          <div className="min-w-0 flex-1 pb-0.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-medium text-[#B8B8C0]">
              <span className="text-[#F06078]">
                {isEphemeralMix
                  ? 'Mix For You'
                  : playlist.origin === 'exportify'
                  ? 'Exportify CSV Playlist'
                  : playlist.origin === 'spotify_link'
                  ? 'Spotify Link Import'
                  : playlist.origin === 'curated'
                  ? 'Curated Playlist'
                  : 'Personal Playlist'}
              </span>
              {offlineSummary.status === 'full' && (
                <>
                  <span className="text-[#565660]" aria-hidden="true">·</span>
                  <span
                    title="All songs in this playlist are downloaded for offline listening"
                    className="inline-flex items-center gap-1 font-medium text-[#70d69c]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Offline{offlineSummary.totalBytes > 0 ? ` · ${formatBytes(offlineSummary.totalBytes)}` : ''}
                    </span>
                  </span>
                </>
              )}
              {offlineSummary.status === 'partial' && (
                <>
                  <span className="text-[#565660]" aria-hidden="true">·</span>
                  <span
                    title="Some songs in this playlist are saved offline"
                    className="font-medium text-[#70d69c] tabular-nums"
                  >
                    {offlineSummary.availableOfflineCount}/{offlineSummary.totalCount} Offline
                  </span>
                </>
              )}
              {!isEphemeralMix &&
                playlist.origin === 'spotify_link' &&
                Boolean(playlist.sourceUrl?.includes('/playlist/')) && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span className="text-[#9898a6]">
                      {playlist.autoSync !== false ? 'Auto-sync on' : 'Auto-sync paused'} ·{' '}
                      {formatLastSyncedLabel(playlist.lastSyncedAt)}
                    </span>
                  </>
                )}
            </div>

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
                    className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] hover:bg-[#F06078] hover:text-[#070709]"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditing(false)}
                    className="inline-flex h-8.5 items-center gap-1 rounded-full bg-white/[0.07] px-3.5 text-[12.5px] font-medium text-[#B8B8C0] hover:bg-white/[0.12] hover:text-[#FCFCFC]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Cancel</span>
                  </button>
                </div>
              </form>
            ) : (
              <>
                <h1 className="mt-1.5 text-balance font-display text-[clamp(1.75rem,3vw,2.5rem)] leading-[1.08] font-bold tracking-[-0.03em] text-[#FCFCFC]">
                  {playlist.name}
                </h1>
                {(() => {
                  const cleanDesc = formatPlaylistSpotlightSubtitle(
                    playlist,
                    orderedTracks.length,
                    playableTracks.length
                  );
                  return cleanDesc ? (
                    <p className="mt-2 max-w-[54ch] text-[14px] leading-relaxed text-[#9c9ca8]">
                      {cleanDesc}
                    </p>
                  ) : null;
                })()}
              </>
            )}

            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[12.5px] text-[#7c7c88] tabular-nums">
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
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const first = playableTracks[0] ?? orderedTracks[0];
                  if (first) onPlayTrack(first, playableTracks.length > 0 ? playableTracks : orderedTracks, playlist.name);
                }}
                disabled={orderedTracks.length === 0}
                className="vesper-crimson-glow inline-flex h-9.5 items-center gap-2 rounded-full bg-[#D01840] px-5.5 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-40 disabled:shadow-none whitespace-nowrap"
              >
                <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Play</span>
              </button>

              <button
                type="button"
                onClick={() => onSmartShufflePlay(playableTracks, playlist.name)}
                disabled={playableTracks.length < 2}
                className="inline-flex h-9.5 items-center gap-2 rounded-full bg-white/[0.08] px-4 text-[13px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.14] disabled:opacity-40 whitespace-nowrap"
              >
                <Shuffle className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                <span>Shuffle</span>
              </button>

              {onSavePlaylistOffline && orderedTracks.length > 0 && (
                isDownloadingThisPlaylist ? (
                  <button
                    type="button"
                    disabled
                    className="inline-flex h-9.5 items-center gap-2 rounded-full bg-[#221218] px-4 text-[12.5px] font-medium text-[#FCFCFC] opacity-90 whitespace-nowrap"
                  >
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                    <span>
                      Downloading {playlistDownloadProgress?.done ?? 0}/{playlistDownloadProgress?.total ?? orderedTracks.length}…
                    </span>
                  </button>
                ) : offlineSummary.status === 'full' ? (
                  <span className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-[#15211a] px-3.5 text-[12.5px] font-semibold text-[#70d69c] whitespace-nowrap">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Saved Offline</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(playlistDownloadProgress?.running)}
                    onClick={() => onSavePlaylistOffline(orderedTracks, playlist)}
                    className="inline-flex h-9.5 items-center gap-2 rounded-full bg-white/[0.06] px-4 text-[12.5px] font-medium text-[#D8D8E0] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC] disabled:opacity-45 whitespace-nowrap"
                  >
                    <HardDriveDownload className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                    <span>
                      {offlineSummary.status === 'partial'
                        ? `Save Remaining (${remainingOfflineCount})`
                        : `Save Offline (${orderedTracks.length})`}
                    </span>
                  </button>
                )
              )}

              {onRemovePlaylistOffline && offlineSummary.cachedCount > 0 && !isDownloadingThisPlaylist && (
                <button
                  type="button"
                  onClick={() => onRemovePlaylistOffline(playlist)}
                  className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-white/[0.05] px-3.5 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:bg-[#F85038]/15 hover:text-[#F85038] whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Remove Offline ({offlineSummary.cachedCount})</span>
                </button>
              )}

              {onRemoveDuplicates && duplicateCount > 0 && (
                <button
                  type="button"
                  onClick={() => onRemoveDuplicates(playlist.id)}
                  className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-[#201218] px-3.5 text-[12.5px] font-medium text-[#F06078] transition-colors hover:bg-[#2c151e] hover:text-[#FCFCFC] whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Remove dupes ({duplicateCount})</span>
                </button>
              )}

              {isEphemeralMix && mixExpanding && (
                <span className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-[#221218] px-3.5 text-[12.5px] font-medium text-[#F06078] tabular-nums whitespace-nowrap">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>
                    Building mix… {orderedTracks.length}/{mixTargetCount ?? 50}
                  </span>
                </span>
              )}

              {isEphemeralMix && onRefreshMix && (
                <button
                  type="button"
                  disabled={mixExpanding}
                  onClick={onRefreshMix}
                  className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.14] disabled:opacity-55 whitespace-nowrap"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 text-[#F06078] ${mixExpanding ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Refresh Mix</span>
                </button>
              )}

              {isEphemeralMix && onSaveMixToLibrary && (
                <button
                  type="button"
                  onClick={() => onSaveMixToLibrary(playlist, orderedTracks)}
                  className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-white/[0.08] px-4 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.14] whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                  <span>Save to Playlists</span>
                </button>
              )}

              {onSharePlaylist && orderedTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => onSharePlaylist(playlist, orderedTracks)}
                  className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.14] whitespace-nowrap"
                >
                  <Share2 className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                  <span>Share</span>
                </button>
              )}

              {!isEphemeralMix &&
                playlist.origin === 'spotify_link' &&
                Boolean(playlist.sourceUrl?.includes('/playlist/')) &&
                onCheckPlaylistUpdates && (
                  <button
                    type="button"
                    disabled={syncingPlaylistId === playlist.id}
                    onClick={() => onCheckPlaylistUpdates(playlist.id)}
                    className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 text-[12.5px] font-medium text-[#D8D8E0] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC] disabled:opacity-55 whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 text-[#F06078] ${
                        syncingPlaylistId === playlist.id ? 'animate-spin' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span>{syncingPlaylistId === playlist.id ? 'Checking…' : 'Check updates'}</span>
                  </button>
                )}

              {!isEphemeralMix &&
                playlist.origin === 'spotify_link' &&
                Boolean(playlist.sourceUrl?.includes('/playlist/')) &&
                onTogglePlaylistAutoSync && (
                  <button
                    type="button"
                    aria-pressed={playlist.autoSync !== false}
                    onClick={() => onTogglePlaylistAutoSync(playlist.id, playlist.autoSync === false)}
                    className={`inline-flex h-9.5 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium transition-colors whitespace-nowrap ${
                      playlist.autoSync !== false
                        ? 'bg-[#221218] text-[#F06078] hover:bg-[#2d161f]'
                        : 'bg-white/[0.05] text-[#8e8e9a] hover:bg-white/[0.1] hover:text-[#FCFCFC]'
                    }`}
                  >
                    <span>{playlist.autoSync !== false ? 'Auto-sync: On' : 'Auto-sync: Off'}</span>
                  </button>
                )}

              {/* Quiet utility icon controls (only for saved library playlists) */}
              {!isEphemeralMix && (
                <div className="flex items-center gap-0.5 pl-1">
                  {onUpdatePlaylist && !isEditing && (
                    <button
                      type="button"
                      onClick={openEditor}
                      title="Edit playlist details"
                      aria-label="Edit details"
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[#8e8e9a] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onExportCsv(playlist)}
                    title="Export playlist as CSV"
                    aria-label="Export CSV"
                    className="flex h-9 w-9 items-center justify-center rounded-full text-[#8e8e9a] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeletePlaylist(playlist.id)}
                    title={`Delete ${playlist.name}`}
                    aria-label={`Delete playlist ${playlist.name}`}
                    className="flex h-9 w-9 items-center justify-center rounded-full text-[#8e8e9a] transition-colors hover:bg-[#F85038]/15 hover:text-[#F85038]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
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
        onPlayTrack={(track, ctx) => onPlayTrack(track, ctx, playlist.name)}
        onTogglePlay={onTogglePlay}
        onToggleLike={onToggleLike}
        onPlayNext={onPlayNext}
        onAddToPlaylist={onAddToPlaylist}
        onMoreLikeThis={onMoreLikeThis}
        onOpenSpotify={onOpenSpotify}
        onLinkTrack={onLinkTrack}
        showPlaylistOrderControls={!isEphemeralMix && filterMode === 'all'}
        onMoveTrack={isEphemeralMix ? undefined : (idx, dir) => onMoveTrack(playlist.id, idx, dir)}
        onReorderTrack={
          !isEphemeralMix && onReorderTrack
            ? (fromIdx, toIdx) => onReorderTrack(playlist.id, fromIdx, toIdx)
            : undefined
        }
        onRemoveTrack={isEphemeralMix ? undefined : (trackId) => onRemoveTrack(playlist.id, trackId)}
        onSaveTrackOffline={onSaveTrackOffline}
        onRemoveOfflineTrack={onRemoveOfflineTrack}
        onDownloadTrackFile={onDownloadTrackFile}
        downloadingTrackId={downloadingTrackId}
        onOpenArtist={onOpenArtist}
        onOpenAlbum={onOpenAlbumForTrack}
        emptyMessage="This playlist is empty. Add tracks from your Library or import an Exportify CSV."
      />
    </div>
  );
}
