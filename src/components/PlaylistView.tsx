import { useMemo, useState } from 'react';
import { Download, Play, Shuffle, Trash2 } from 'lucide-react';
import type { Playlist, Track } from '../types/music';
import { formatTotalDuration } from '../utils/formatters';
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
  onMoveTrack: (playlistId: string, index: number, direction: 'up' | 'down') => void;
  onRemoveTrack: (playlistId: string, trackId: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onExportCsv: (playlist: Playlist) => void;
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
  onMoveTrack,
  onRemoveTrack,
  onDeletePlaylist,
  onExportCsv,
}: PlaylistViewProps) {
  const [filterMode, setFilterMode] = useState<'all' | 'playable' | 'unmatched'>('all');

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

  const visibleTracks =
    filterMode === 'playable'
      ? playableTracks
      : filterMode === 'unmatched'
      ? unmatchedTracks
      : orderedTracks;

  return (
    <div className="mx-auto max-w-[1220px] space-y-7 px-6 py-6 pb-12">
      {/* Editorial Header */}
      <div className="flex items-end gap-6">
        <Artwork
          artwork={playlist.artwork}
          alt={playlist.name}
          sizeClass="w-[152px] h-[152px]"
          roundedClass="rounded-2xl"
          className="border border-[#28282C]"
        />

        <div className="min-w-0 flex-1 pb-1">
          <p className="text-[12.5px] font-medium text-[#F06078]">
            {playlist.origin === 'exportify'
              ? 'Exportify CSV Playlist'
              : playlist.origin === 'curated'
              ? 'Curated Playlist'
              : 'Personal Playlist'}
          </p>
          <h1 className="mt-1.5 text-balance font-display text-[36px] leading-tight font-bold tracking-tight text-[#FCFCFC]">
            {playlist.name}
          </h1>
          <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-[#B8B8C0]">
            {playlist.description}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-[#707070] tabular-nums">
            <span>{orderedTracks.length} tracks</span>
            <span aria-hidden="true">·</span>
            <span>{playableTracks.length} playable</span>
            {unmatchedTracks.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[#F85038]">
                  {unmatchedTracks.length} unmatched (Spotify available)
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{formatTotalDuration(orderedTracks)}</span>
          </div>

          <div className="mt-5 flex items-center gap-2.5">
            <button
              type="button"
              onClick={() =>
                playableTracks[0] && onPlayTrack(playableTracks[0], playableTracks)
              }
              disabled={playableTracks.length === 0}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-[#D01840] px-6 text-[13.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-40 whitespace-nowrap"
            >
              <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
              <span>Play</span>
            </button>

            <button
              type="button"
              onClick={() => onSmartShufflePlay(playableTracks)}
              disabled={playableTracks.length < 2}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-[#242428] px-5 text-[13.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#2f2f36] disabled:opacity-40 whitespace-nowrap"
            >
              <Shuffle className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
              <span>Smart Shuffle</span>
            </button>

            <button
              type="button"
              onClick={() => onExportCsv(playlist)}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-[#28282C] bg-[#141418] px-4 text-[13px] font-medium text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Export CSV</span>
            </button>

            {playlist.origin !== 'curated' && (
              <button
                type="button"
                onClick={() => onDeletePlaylist(playlist.id)}
                aria-label={`Delete playlist ${playlist.name}`}
                className="inline-flex h-10 items-center gap-2 rounded-full border border-[#28282C] bg-[#141418] px-4 text-[13px] font-medium text-[#B8B8C0] transition-colors hover:border-[#F85038]/50 hover:text-[#F85038] whitespace-nowrap"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>Delete</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Match Filter Toggle (especially useful for Exportify playlists) */}
      {unmatchedTracks.length > 0 && (
        <div className="flex items-center justify-between border-b border-[#202024] pb-3.5">
          <div className="flex items-center gap-1.5" role="group" aria-label="Filter playlist tracks">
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
                className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                  filterMode === opt.id
                    ? 'bg-[#242428] text-[#FCFCFC]'
                    : 'text-[#B8B8C0] hover:bg-[#141418] hover:text-[#FCFCFC]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="text-[12.5px] text-[#707070]">
            Unmatched tracks can be opened directly in Spotify.
          </p>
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
        showPlaylistOrderControls={filterMode === 'all'}
        onMoveTrack={(idx, dir) => onMoveTrack(playlist.id, idx, dir)}
        onRemoveTrack={(trackId) => onRemoveTrack(playlist.id, trackId)}
        emptyMessage="This playlist is empty. Add tracks from your Library or import an Exportify CSV."
      />
    </div>
  );
}
