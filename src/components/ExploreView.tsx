import { useMemo, useState } from 'react';
import { Pause, Play, Shuffle } from 'lucide-react';
import type { NavRoute, Playlist, Track } from '../types/music';
import { formatCount } from '../utils/formatters';
import { Artwork } from './Artwork';
import { TrackTable } from './TrackTable';

interface ExploreViewProps {
  tracks: Track[];
  playlists: Playlist[];
  currentTrackId: string | null;
  isPlaying: boolean;
  likedTrackIds: Set<string>;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[]) => void;
  onToggleLike: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onOpenSpotify: (track: Track) => void;
  onNavigate: (route: NavRoute) => void;
}

export function ExploreView({
  tracks,
  playlists,
  currentTrackId,
  isPlaying,
  likedTrackIds,
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onToggleLike,
  onPlayNext,
  onAddToPlaylist,
  onOpenSpotify,
  onNavigate,
}: ExploreViewProps) {
  const [selectedGenre, setSelectedGenre] = useState<string>('All');

  const genres = useMemo(() => {
    const set = new Set<string>();
    tracks.forEach((t) => {
      if (t.playable && t.source !== 'radio') set.add(t.genre);
    });
    return ['All', ...Array.from(set).sort()];
  }, [tracks]);

  const discoverTracks = useMemo(() => {
    return tracks.filter(
      (t) => t.playable && t.source !== 'radio' && (selectedGenre === 'All' || t.genre === selectedGenre)
    );
  }, [tracks, selectedGenre]);

  const curatedPlaylists = playlists.slice(0, 4);

  return (
    <div className="mx-auto max-w-[1220px] space-y-8 px-6 py-6 pb-12">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[30px] font-bold tracking-tight text-[#FCFCFC]">
            Explore
          </h1>
          <p className="mt-1 text-[14px] text-[#B8B8C0]">
            Discover lossless local masters, independent Audius drops, and curated playlists
          </p>
        </div>

        <button
          type="button"
          onClick={() => onSmartShufflePlay(discoverTracks)}
          disabled={discoverTracks.length === 0}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-[#242428] px-5 text-[13.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#D01840] disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          <Shuffle className="h-4 w-4" aria-hidden="true" />
          <span>Shuffle Selection</span>
        </button>
      </div>

      {/* Genre Segmented Filters */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by genre">
        {genres.map((genre) => {
          const active = selectedGenre === genre;
          return (
            <button
              key={genre}
              type="button"
              onClick={() => setSelectedGenre(genre)}
              aria-pressed={active}
              className={`rounded-full px-4 py-1.5 text-[13px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#FCFCFC] text-[#070709]'
                  : 'border border-[#242428] bg-[#121216] text-[#B8B8C0] hover:border-[#383840] hover:text-[#FCFCFC]'
              }`}
            >
              {genre}
            </button>
          );
        })}
      </div>

      {/* Curated Collections Grid */}
      <section aria-labelledby="heading-collections">
        <h2 id="heading-collections" className="mb-4 font-display text-[19px] font-semibold text-[#FCFCFC]">
          Curated collections
        </h2>
        <div className="grid grid-cols-4 gap-4">
          {curatedPlaylists.map((pl) => {
            const firstPlayable = tracks.find(
              (t) => pl.trackIds.includes(t.id) && t.playable
            );
            const active = firstPlayable && currentTrackId === firstPlayable.id && isPlaying;
            return (
              <div
                key={pl.id}
                className="group flex flex-col rounded-2xl border border-[#202024] bg-[#0f0f14] p-3.5 transition-colors hover:border-[#2d2d35] hover:bg-[#17171f]"
              >
                <div className="relative aspect-square w-full overflow-hidden rounded-xl">
                  <Artwork
                    artwork={pl.artwork}
                    alt={pl.name}
                    sizeClass="w-full h-full"
                    roundedClass="rounded-xl"
                  />
                  {firstPlayable && (
                    <button
                      type="button"
                      onClick={() => {
                        const plTracks = pl.trackIds
                          .map((id) => tracks.find((t) => t.id === id))
                          .filter((t): t is Track => Boolean(t && t.playable));
                        if (active) {
                          onTogglePlay();
                        } else {
                          onPlayTrack(firstPlayable, plTracks);
                        }
                      }}
                      aria-label={active ? `Pause ${pl.name}` : `Play ${pl.name}`}
                      className="absolute right-3 bottom-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] opacity-0 shadow-xl transition-all duration-150 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]"
                    >
                      {active ? (
                        <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate({ view: 'playlist', playlistId: pl.id })}
                  className="mt-3 truncate text-left font-display text-[15px] font-semibold text-[#FCFCFC] hover:text-[#F06078]"
                >
                  {pl.name}
                </button>
                <p className="mt-1 line-clamp-2 text-[12.5px] leading-snug text-[#707070]">
                  {pl.description}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Filtered Tracks */}
      <section aria-labelledby="heading-explore-tracks">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 id="heading-explore-tracks" className="font-display text-[19px] font-semibold text-[#FCFCFC]">
            {selectedGenre === 'All' ? 'All playable releases' : `${selectedGenre} releases`}
          </h2>
          <span className="font-mono text-[12px] text-[#707070] tabular-nums">
            {formatCount(discoverTracks.length)} tracks
          </span>
        </div>

        <TrackTable
          tracks={discoverTracks}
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
        />
      </section>
    </div>
  );
}
