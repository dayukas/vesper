import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  Globe,
  HardDriveDownload,
  ImagePlus,
  ListMusic,
  Loader2,
  LogIn,
  LogOut,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Shuffle,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { ArtworkVariant, Playlist, Track } from '../types/music';
import type { CollabMemberDoc, CollabTrackContributor } from '../utils/collabPlaylist';
import { formatTotalDuration, normalizeText } from '../utils/formatters';
import {
  formatBytes,
  getPlaylistOfflineSummary,
  type PlaylistDownloadProgress,
} from '../utils/offline';
import { formatPlaylistSpotlightSubtitle } from '../utils/taste';
import { filterHiddenTracks, findDuplicateTrackIndices } from '../utils/playbackTools';
import { formatLastSyncedLabel } from '../utils/playlistSync';
import { Artwork } from './Artwork';
import { PlaylistBuilderModal, type PlaylistPickerTab } from './PlaylistBuilderModal';
import { ResilientCoverImg } from './ResilientCoverImg';
import { TrackTable } from './TrackTable';
import { UserAvatar } from './UserAvatar';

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
  onUpdatePlaylist?: (
    playlistId: string,
    patch: {
      name: string;
      description: string;
      artwork?: ArtworkVariant;
      useAutoCollage?: boolean;
    }
  ) => void;
  onAddTracksToPlaylist?: (playlistId: string, incomingTracks: Track[]) => void;
  onRemoveTrack: (playlistId: string, trackId: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onExportCsv: (playlist: Playlist) => void;
  onRemoveDuplicates?: (playlistId: string) => void;
  autoMatchProgress?: { running: boolean; done: number; total: number };
  onAutoMatchTracks?: (targets: Track[]) => void;
  onSaveTrackOffline?: (track: Track) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onDownloadTrackFile?: (track: Track) => void;
  onChooseDownloadSource?: (track: Track, mode?: 'offline' | 'file') => void;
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
  onShareTrack?: (track: Track) => void;
  onCheckPlaylistUpdates?: (playlistId: string) => void;
  onTogglePlaylistAutoSync?: (playlistId: string, enabled: boolean) => void;
  syncingPlaylistId?: string | null;
  onOpenArtist?: (artistName: string) => void;
  onPauseMainPlayback?: () => void;
  blockedTrackIds?: ReadonlySet<string>;
  blockedTrackKeys?: ReadonlySet<string>;
  blockedArtistKeys?: ReadonlySet<string>;
  isCollab?: boolean;
  isCollabOwner?: boolean;
  canEditDetails?: boolean;
  canRemoveTrack?: (trackId: string) => boolean;
  collabMembers?: CollabMemberDoc[];
  collabTrackContributors?: Record<string, CollabTrackContributor>;
  onOpenCollaborate?: (playlist: Playlist, orderedTracks: Track[]) => void;
  isPublicCommunity?: boolean;
  communityOwnerName?: string;
  communityOwnerPhotoUrl?: string;
  communityGenre?: string;
  isCommunityOwner?: boolean;
  isPublishedInCommunity?: boolean;
  isSignedIn?: boolean;
  onOpenPublishCommunity?: (playlist: Playlist, orderedTracks: Track[]) => void;
  onUnpublishCommunity?: () => void;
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
  onAddTracksToPlaylist,
  onRemoveTrack,
  onDeletePlaylist,
  onExportCsv,
  onRemoveDuplicates,
  autoMatchProgress,
  onAutoMatchTracks,
  onSaveTrackOffline,
  onRemoveOfflineTrack,
  onDownloadTrackFile,
  onChooseDownloadSource,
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
  onShareTrack,
  onCheckPlaylistUpdates,
  onTogglePlaylistAutoSync,
  syncingPlaylistId = null,
  onOpenArtist,
  onPauseMainPlayback,
  blockedTrackIds,
  blockedTrackKeys,
  blockedArtistKeys,
  isCollab = false,
  isCollabOwner = true,
  canEditDetails = true,
  canRemoveTrack,
  collabMembers = [],
  collabTrackContributors,
  onOpenCollaborate,
  isPublicCommunity = false,
  communityOwnerName,
  communityOwnerPhotoUrl,
  communityGenre,
  isCommunityOwner = false,
  isPublishedInCommunity = false,
  isSignedIn = false,
  onOpenPublishCommunity,
  onUnpublishCommunity,
}: PlaylistViewProps) {
  const editableDetails = !isEphemeralMix && Boolean(onUpdatePlaylist) && canEditDetails && (!isCollab || isCollabOwner);
  const [filterMode, setFilterMode] = useState<'all' | 'playable' | 'unmatched'>('all');
  const [trackFilterQuery, setTrackFilterQuery] = useState('');
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [addTracksModalTab, setAddTracksModalTab] = useState<PlaylistPickerTab | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setFilterMode('all');
    setTrackFilterQuery('');
    setEditModalOpen(false);
    setAddTracksModalTab(null);
    setMoreMenuOpen(false);
  }, [playlist.id]);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen]);

  const openEditor = () => {
    setEditModalOpen(true);
    setMoreMenuOpen(false);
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

  const emptySet = useMemo(() => new Set<string>(), []);
  const activeBlockedTrackIds = blockedTrackIds ?? emptySet;
  const activeBlockedTrackKeys = blockedTrackKeys ?? emptySet;
  const activeBlockedArtistKeys = blockedArtistKeys ?? emptySet;

  const rawOrderedTracks = useMemo(
    () =>
      playlist.trackIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t)),
    [playlist.trackIds, trackById]
  );

  const orderedTracks = useMemo(
    () =>
      filterHiddenTracks(
        rawOrderedTracks,
        activeBlockedTrackIds,
        activeBlockedArtistKeys,
        activeBlockedTrackKeys
      ),
    [rawOrderedTracks, activeBlockedTrackIds, activeBlockedArtistKeys, activeBlockedTrackKeys]
  );

  const hiddenCount = Math.max(0, rawOrderedTracks.length - orderedTracks.length);

  const collageUrls = useMemo(() => {
    if (playlist.artwork.imageUrl) return [];
    if (playlist.useAutoCollage === false) return [];
    const urls: string[] = [];
    const seen = new Set<string>();
    for (const t of orderedTracks) {
      const img = t.artwork?.imageUrl;
      if (img && !seen.has(img)) {
        seen.add(img);
        urls.push(img);
        if (urls.length >= 4) break;
      }
    }
    return urls.length >= 2 ? urls : [];
  }, [playlist.artwork.imageUrl, playlist.useAutoCollage, orderedTracks]);

  const playableTracks = useMemo(() => orderedTracks.filter((t) => t.playable), [orderedTracks]);
  const unmatchedTracks = useMemo(() => orderedTracks.filter((t) => !t.playable), [orderedTracks]);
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

  const isFiltering = filterMode !== 'all' || trackFilterQuery.trim() !== '';

  const visibleTracks = useMemo(() => {
    const base =
      filterMode === 'playable'
        ? playableTracks
        : filterMode === 'unmatched'
        ? unmatchedTracks
        : orderedTracks;
    const q = normalizeText(trackFilterQuery);
    if (!q) return base;
    return base.filter(
      (t) =>
        normalizeText(t.title).includes(q) ||
        normalizeText(t.artist).includes(q)
    );
  }, [filterMode, playableTracks, unmatchedTracks, orderedTracks, trackFilterQuery]);

  const isSpotifySyncedPlaylist =
    !isEphemeralMix &&
    playlist.origin === 'spotify_link' &&
    Boolean(playlist.sourceUrl?.includes('/playlist/'));

  return (
    <div className="mx-auto max-w-[1220px] space-y-5 px-4 pb-12 sm:px-6">
      {/* Canvas-integrated Editorial Header */}
      <div className="relative -mx-4 overflow-visible px-4 pt-5 pb-5 sm:-mx-6 sm:px-6 sm:pt-7">
        <div
          className="pointer-events-none absolute inset-0 overflow-hidden"
          style={{
            background:
              'radial-gradient(ellipse 65% 80% at 15% 20%, rgba(var(--vesper-ambient-rgb, 208, 24, 64), 0.16) 0%, transparent 65%), linear-gradient(180deg, rgba(255,255,255,0.02) 0%, #070709 100%)',
          }}
          aria-hidden="true"
        />
        <div className="relative z-10 flex flex-wrap items-end gap-4 sm:gap-6">
          {/* Cover Artwork or 2x2 Mosaic Collage (clickable to change cover when editable) */}
          <div className="group relative shrink-0">
            {collageUrls.length >= 2 ? (
              <div className="grid h-[124px] w-[124px] shrink-0 grid-cols-2 grid-rows-2 overflow-hidden rounded-xl bg-[#121218] ring-1 ring-white/[0.1] shadow-[0_22px_48px_-14px_rgba(0,0,0,0.9)] sm:h-[164px] sm:w-[164px]">
                {[0, 1, 2, 3].map((slot) => {
                  const url = collageUrls[slot % collageUrls.length];
                  return (
                    <ResilientCoverImg
                      key={`collage-${slot}`}
                      src={url}
                      alt=""
                      decorative
                      priority
                      targetPx={280}
                      className="h-full w-full object-cover"
                      fallback={
                        <div
                          className="h-full w-full bg-gradient-to-br from-[#231420] to-[#101016]"
                          aria-hidden="true"
                        />
                      }
                    />
                  );
                })}
              </div>
            ) : (
              <Artwork
                artwork={playlist.artwork}
                alt={playlist.name}
                sizeClass="w-[124px] h-[124px] sm:w-[164px] sm:h-[164px] shrink-0"
                roundedClass="rounded-xl"
                priority
                targetPx={544}
                className="ring-1 ring-white/[0.1] shadow-[0_22px_48px_-14px_rgba(0,0,0,0.9)]"
              />
            )}
            {editableDetails && (
              <button
                type="button"
                onClick={openEditor}
                aria-label="Change playlist cover and details"
                className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 rounded-xl bg-black/55 text-[#FCFCFC] opacity-0 backdrop-blur-[2px] transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              >
                <ImagePlus className="h-5 w-5" aria-hidden="true" />
                <span className="text-[11.5px] font-semibold">Change cover</span>
              </button>
            )}
          </div>

          <div className="min-w-0 flex-1 pb-0.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-medium text-[#B8B8C0]">
              <span className="text-[#F06078]">
                {isPublicCommunity
                  ? 'Darbe'
                  : isEphemeralMix
                  ? 'Mix For You'
                  : isCollab
                  ? 'Collaborative Playlist'
                  : playlist.origin === 'exportify'
                  ? 'Exportify CSV Playlist'
                  : playlist.origin === 'spotify_link'
                  ? 'Spotify Link Import'
                  : playlist.origin === 'curated'
                  ? 'Curated Playlist'
                  : 'Personal Playlist'}
              </span>
              {isPublicCommunity && communityGenre && (
                <>
                  <span className="text-[#565660]" aria-hidden="true">·</span>
                  <span className="text-[#a8a8b6]">{communityGenre}</span>
                </>
              )}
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
              {isSpotifySyncedPlaylist && (
                <>
                  <span className="text-[#565660]" aria-hidden="true">·</span>
                  <span className="text-[#9898a6]">
                    {playlist.autoSync !== false ? 'Auto-sync on' : 'Auto-sync paused'} ·{' '}
                    {formatLastSyncedLabel(playlist.lastSyncedAt)}
                  </span>
                </>
              )}
            </div>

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

            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[12.5px] text-[#7c7c88] tabular-nums">
              <span>{orderedTracks.length} {orderedTracks.length === 1 ? 'track' : 'tracks'}</span>
              <span aria-hidden="true">·</span>
              <span>{playableTracks.length} playable</span>
              {hiddenCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{hiddenCount} hidden</span>
                </>
              )}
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
              {isPublicCommunity && communityOwnerName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1.5 text-[#D0D0D8]">
                    <UserAvatar
                      photoUrl={communityOwnerPhotoUrl}
                      displayName={communityOwnerName}
                      sizeClass="h-5 w-5"
                      textClass="text-[9px]"
                      iconClass="h-3 w-3"
                      className="ring-[#070709]"
                    />
                    <span>by {communityOwnerName}</span>
                  </span>
                </>
              )}
              {isCollab && collabMembers.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => onOpenCollaborate?.(playlist, orderedTracks)}
                    className="inline-flex items-center gap-1.5 text-[#D0D0D8] transition-colors hover:text-[#FCFCFC]"
                  >
                    <span className="flex -space-x-1.5">
                      {collabMembers.slice(0, 4).map((m) => (
                        <UserAvatar
                          key={m.uid}
                          photoUrl={m.photoUrl}
                          displayName={m.displayName}
                          sizeClass="h-5 w-5"
                          textClass="text-[9px]"
                          iconClass="h-3 w-3"
                          className="ring-[#070709]"
                        />
                      ))}
                    </span>
                    <span>
                      {collabMembers.length} {collabMembers.length === 1 ? 'collaborator' : 'collaborators'}
                    </span>
                  </button>
                </>
              )}
            </div>

            {/* Streamlined Action Bar */}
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

              {!isEphemeralMix && onAddTracksToPlaylist && (
                <button
                  type="button"
                  onClick={() => setAddTracksModalTab('search')}
                  className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-white/[0.08] px-4 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.14] whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                  <span>Add songs</span>
                </button>
              )}

              {unmatchedTracks.length > 0 && onAutoMatchTracks ? (
                <button
                  type="button"
                  disabled={Boolean(autoMatchProgress?.running)}
                  onClick={() => onAutoMatchTracks(unmatchedTracks)}
                  className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.14] disabled:opacity-55 whitespace-nowrap"
                >
                  {autoMatchProgress?.running ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                      <span>Matching {autoMatchProgress.done}/{autoMatchProgress.total}…</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                      <span>Auto-Match ({unmatchedTracks.length})</span>
                    </>
                  )}
                </button>
              ) : onSavePlaylistOffline && orderedTracks.length > 0 ? (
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
              ) : null}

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

              {!isEphemeralMix && onOpenCollaborate && (
                <button
                  type="button"
                  onClick={() => onOpenCollaborate(playlist, orderedTracks)}
                  aria-label={
                    isCollab
                      ? `Manage collaborators (${collabMembers.length} member${collabMembers.length === 1 ? '' : 's'})`
                      : 'Invite collaborators to this playlist'
                  }
                  title={isCollab ? 'Manage collaborators & invite link' : 'Turn into a shared playlist'}
                  className={`inline-flex h-9.5 items-center gap-2 rounded-full border px-4 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                    isCollab
                      ? 'border-[#F06078]/35 bg-[#221218]/90 text-[#ffd6de] hover:border-[#F06078]/55 hover:bg-[#2c1620]'
                      : 'border-white/[0.12] bg-white/[0.06] text-[#f2f2f7] hover:border-white/[0.22] hover:bg-white/[0.12]'
                  }`}
                >
                  {isCollab && collabMembers.length > 0 ? (
                    <span className="flex -space-x-1.5" aria-hidden="true">
                      {collabMembers.slice(0, 3).map((m) => (
                        <span
                          key={m.uid}
                          className="rounded-full ring-1 ring-[#221218]"
                        >
                          <UserAvatar
                            photoUrl={m.photoUrl}
                            displayName={m.displayName}
                            sizeClass="h-4.5 w-4.5"
                            textClass="text-[8.5px]"
                            iconClass="h-2.5 w-2.5"
                          />
                        </span>
                      ))}
                    </span>
                  ) : (
                    <Users className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                  )}
                  <span>{isCollab ? 'Collaborators' : 'Collaborate'}</span>
                  {isCollab && collabMembers.length > 0 && (
                    <span className="text-[11.5px] font-semibold text-[#F06078] tabular-nums">
                      {collabMembers.length}
                    </span>
                  )}
                </button>
              )}

              {!isEphemeralMix && !isCollab && onOpenPublishCommunity && orderedTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => onOpenPublishCommunity(playlist, orderedTracks)}
                  aria-label={
                    isPublishedInCommunity
                      ? 'Edit published community playlist'
                      : isSignedIn
                      ? 'Publish playlist to Darbe'
                      : 'Sign in with Google to publish playlist'
                  }
                  title={
                    isPublishedInCommunity
                      ? 'Live on Darbe — click to edit or unpublish'
                      : isSignedIn
                      ? 'Share a public copy on Darbe'
                      : 'Sign in with Google to publish this playlist'
                  }
                  className={`inline-flex h-9.5 items-center gap-2 rounded-full border px-4 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                    isPublishedInCommunity
                      ? 'border-[#70d69c]/35 bg-[#13221a] text-[#8be3b2] hover:border-[#70d69c]/55 hover:bg-[#192e23]'
                      : 'border-white/[0.12] bg-white/[0.06] text-[#f2f2f7] hover:border-white/[0.22] hover:bg-white/[0.12]'
                  }`}
                >
                  {isPublishedInCommunity ? (
                    <span className="h-2 w-2 rounded-full bg-[#70d69c]" aria-hidden="true" />
                  ) : isSignedIn ? (
                    <Globe className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                  ) : (
                    <LogIn className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                  )}
                  <span>
                    {isPublishedInCommunity
                      ? 'Published'
                      : isSignedIn
                      ? 'Publish'
                      : 'Sign in to publish'}
                  </span>
                </button>
              )}

              {isPublicCommunity && isCommunityOwner && onUnpublishCommunity && (
                <button
                  type="button"
                  onClick={onUnpublishCommunity}
                  className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-white/[0.07] px-4 text-[12.5px] font-medium text-[#f2a6b3] transition-colors hover:bg-[#F06078]/15 whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Unpublish</span>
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

              {/* Overflow Menu for Secondary Actions */}
              {!isEphemeralMix && (
                <div className="relative" ref={moreMenuRef}>
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={moreMenuOpen}
                    aria-label="More playlist actions"
                    title="More actions"
                    onClick={() => setMoreMenuOpen((v) => !v)}
                    className="flex h-9.5 w-9.5 items-center justify-center rounded-full bg-white/[0.06] text-[#B8B8C0] transition-colors hover:bg-white/[0.14] hover:text-[#FCFCFC]"
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                  </button>

                  {moreMenuOpen && (
                    <>
                      <div
                        onClick={() => setMoreMenuOpen(false)}
                        aria-hidden="true"
                        className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px] sm:hidden"
                      />
                      <div
                        role="menu"
                        aria-label="Playlist options"
                        className="fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom,0px)+84px)] z-50 max-h-[65dvh] overflow-y-auto rounded-2xl border border-white/[0.12] bg-[#131319] p-1.5 shadow-2xl sm:absolute sm:inset-x-auto sm:top-11 sm:right-0 sm:bottom-auto sm:z-40 sm:w-56 sm:rounded-xl sm:border-white/[0.1]"
                      >
                      {editableDetails && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={openEditor}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] text-[#FCFCFC] transition-colors hover:bg-white/[0.08]"
                        >
                          <Pencil className="h-3.5 w-3.5 text-[#9898a6]" aria-hidden="true" />
                          <span>Edit cover &amp; details</span>
                        </button>
                      )}

                      {onSavePlaylistOffline && unmatchedTracks.length > 0 && orderedTracks.length > 0 && (
                        <button
                          type="button"
                          role="menuitem"
                          disabled={Boolean(playlistDownloadProgress?.running) || offlineSummary.status === 'full'}
                          onClick={() => {
                            onSavePlaylistOffline(orderedTracks, playlist);
                            setMoreMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] text-[#FCFCFC] transition-colors hover:bg-white/[0.08] disabled:opacity-45"
                        >
                          <HardDriveDownload className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                          <span>
                            {offlineSummary.status === 'full'
                              ? 'Saved Offline'
                              : offlineSummary.status === 'partial'
                              ? `Save Remaining (${remainingOfflineCount})`
                              : `Save Offline (${orderedTracks.length})`}
                          </span>
                        </button>
                      )}

                      {onRemovePlaylistOffline && offlineSummary.cachedCount > 0 && !isDownloadingThisPlaylist && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            onRemovePlaylistOffline(playlist);
                            setMoreMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] text-[#B8B8C0] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[#9898a6]" aria-hidden="true" />
                          <span>Remove offline ({offlineSummary.cachedCount})</span>
                        </button>
                      )}

                      {onRemoveDuplicates && duplicateCount > 0 && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            onRemoveDuplicates(playlist.id);
                            setMoreMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] text-[#F06078] transition-colors hover:bg-[#D01840]/15"
                        >
                          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Remove duplicates ({duplicateCount})</span>
                        </button>
                      )}

                      {isSpotifySyncedPlaylist && onCheckPlaylistUpdates && (
                        <button
                          type="button"
                          role="menuitem"
                          disabled={syncingPlaylistId === playlist.id}
                          onClick={() => {
                            onCheckPlaylistUpdates(playlist.id);
                            setMoreMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] text-[#FCFCFC] transition-colors hover:bg-white/[0.08] disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 text-[#F06078] ${syncingPlaylistId === playlist.id ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          <span>{syncingPlaylistId === playlist.id ? 'Checking updates…' : 'Check updates'}</span>
                        </button>
                      )}

                      {isSpotifySyncedPlaylist && onTogglePlaylistAutoSync && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            onTogglePlaylistAutoSync(playlist.id, playlist.autoSync === false);
                            setMoreMenuOpen(false);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[12.5px] text-[#FCFCFC] transition-colors hover:bg-white/[0.08]"
                        >
                          <span>Auto-sync</span>
                          <span className={`font-mono text-[11px] font-semibold ${playlist.autoSync !== false ? 'text-[#70d69c]' : 'text-[#848494]'}`}>
                            {playlist.autoSync !== false ? 'ON' : 'OFF'}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onExportCsv(playlist);
                          setMoreMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] text-[#FCFCFC] transition-colors hover:bg-white/[0.08]"
                      >
                        <Download className="h-3.5 w-3.5 text-[#9898a6]" aria-hidden="true" />
                        <span>Export CSV</span>
                      </button>

                      <div className="my-1 border-t border-white/[0.06]" />

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          onDeletePlaylist(playlist.id);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] font-medium text-[#F85038] transition-colors hover:bg-[#F85038]/12"
                      >
                        {isCollab && !isCollabOwner ? (
                          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{isCollab && !isCollabOwner ? 'Leave playlist' : 'Delete playlist'}</span>
                      </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Persistent Track Filter & Match Bar */}
      {orderedTracks.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3.5">
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <div className="relative flex w-full items-center sm:w-auto">
              <Search
                className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#70707c]"
                aria-hidden="true"
              />
              <input
                type="text"
                role="searchbox"
                value={trackFilterQuery}
                onChange={(e) => setTrackFilterQuery(e.target.value)}
                placeholder="Filter tracks, artists…"
                aria-label="Filter songs in playlist"
                className="h-9.5 w-full rounded-lg bg-white/[0.04] pr-8 pl-8.5 text-[16px] text-[#FCFCFC] placeholder-[#70707c] ring-1 ring-white/[0.07] transition-all focus:ring-[#F06078]/60 focus:outline-none sm:h-8.5 sm:w-[240px] sm:text-[12.5px] sm:focus:w-[260px]"
              />
              {trackFilterQuery && (
                <button
                  type="button"
                  onClick={() => setTrackFilterQuery('')}
                  aria-label="Clear playlist filter"
                  className="absolute right-2 rounded p-0.5 text-[#787886] hover:text-[#FCFCFC]"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>

            {unmatchedTracks.length > 0 && (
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
            )}
          </div>

          <p className="text-[12px] text-[#7c7c88] tabular-nums">
            {trackFilterQuery.trim()
              ? `Showing ${visibleTracks.length} of ${orderedTracks.length}`
              : !isEphemeralMix
              ? 'Drag rows to reorder'
              : null}
          </p>
        </div>
      )}

      {/* Tracks or Rich Empty-State CTA */}
      {orderedTracks.length === 0 && !isEphemeralMix && onAddTracksToPlaylist ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-white/[0.07] bg-white/[0.02] px-6 py-12 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-white/[0.06] text-[#F06078]">
            <ListMusic className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="font-display text-[17px] font-bold text-[#FCFCFC]">
            Start building this playlist
          </h2>
          <p className="mt-1 max-w-[40ch] text-[13px] text-[#8E8E9E]">
            Search songs online, browse your library, or pull tracks straight from your other playlists.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => setAddTracksModalTab('search')}
              className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-[#D01840] px-5 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add songs</span>
            </button>
            <button
              type="button"
              onClick={() => setAddTracksModalTab('playlists')}
              className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-white/[0.08] px-4.5 text-[13px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.14]"
            >
              <ListMusic className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
              <span>From other playlists</span>
            </button>
          </div>
        </div>
      ) : (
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
          onShareTrack={onShareTrack}
          onOpenSpotify={onOpenSpotify}
          onLinkTrack={onLinkTrack}
          showPlaylistOrderControls={!isEphemeralMix && !isFiltering}
          onMoveTrack={isEphemeralMix ? undefined : (idx, dir) => onMoveTrack(playlist.id, idx, dir)}
          onReorderTrack={
            !isEphemeralMix && !isFiltering && onReorderTrack
              ? (fromIdx, toIdx) => onReorderTrack(playlist.id, fromIdx, toIdx)
              : undefined
          }
          onRemoveTrack={isEphemeralMix ? undefined : (trackId) => onRemoveTrack(playlist.id, trackId)}
          onSaveTrackOffline={onSaveTrackOffline}
          onRemoveOfflineTrack={onRemoveOfflineTrack}
          onDownloadTrackFile={onDownloadTrackFile}
          onChooseDownloadSource={onChooseDownloadSource}
          downloadingTrackId={downloadingTrackId}
          onOpenArtist={onOpenArtist}
          trackContributors={isCollab ? collabTrackContributors : undefined}
          canRemoveTrack={isCollab ? canRemoveTrack : undefined}
          emptyMessage={
            trackFilterQuery.trim()
              ? 'No tracks in this playlist match your search.'
              : 'This playlist is empty. Add songs to start listening.'
          }
        />
      )}

      {editModalOpen && editableDetails && onUpdatePlaylist && (
        <PlaylistBuilderModal
          mode="edit"
          initialPlaylist={playlist}
          allTracks={allTracks}
          playlists={playlists}
          likedTrackIds={likedTrackIds}
          isCollaborativeTarget={isCollab}
          onSubmitEdit={onUpdatePlaylist}
          onClose={() => setEditModalOpen(false)}
        />
      )}

      {addTracksModalTab && onAddTracksToPlaylist && (
        <PlaylistBuilderModal
          mode="add-tracks"
          initialPlaylist={playlist}
          initialPickerTab={addTracksModalTab}
          allTracks={allTracks}
          playlists={playlists}
          likedTrackIds={likedTrackIds}
          isMainPlaying={isPlaying}
          onPauseMainPlayback={onPauseMainPlayback}
          onSubmitAddTracks={onAddTracksToPlaylist}
          onClose={() => setAddTracksModalTab(null)}
        />
      )}
    </div>
  );
}
