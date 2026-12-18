import { Pause, Play, Radio } from 'lucide-react';
import type { NavRoute, Playlist, SearchResults, Track } from '../types/music';
import { Artwork } from './Artwork';
import { TrackTable } from './TrackTable';

interface SearchViewProps {
  results: SearchResults;
  playlists: Playlist[];
  likedTrackIds: Set<string>;
  currentTrackId: string | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
  onTogglePlay: () => void;
  onToggleLike: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onOpenSpotify: (track: Track) => void;
  onNavigate: (route: NavRoute) => void;
}

export function SearchView({
  results,
  playlists,
  likedTrackIds,
  currentTrackId,
  isPlaying,
  onPlayTrack,
  onTogglePlay,
  onToggleLike,
  onPlayNext,
  onAddToPlaylist,
  onOpenSpotify,
  onNavigate,
}: SearchViewProps) {
  const totalMatches =
    results.tracks.length + results.stations.length + results.playlists.length;

  return (
    <div className="mx-auto max-w-[1220px] space-y-7 px-6 py-6 pb-12">
      <div>
        <h1 className="font-display text-[28px] font-bold tracking-tight text-[#FCFCFC]">
          Results for &ldquo;{results.query}&rdquo;
        </h1>
        <p className="mt-1 text-[13.5px] text-[#707070] tabular-nums">
          {totalMatches} {totalMatches === 1 ? 'match' : 'matches'} across local files, Audius, live radio, and playlists
        </p>
      </div>

      {totalMatches === 0 ? (
        <div className="rounded-2xl border border-[#202024] bg-[#0e0e13] px-6 py-16 text-center">
          <p className="text-[15px] font-medium text-[#FCFCFC]">No matches found</p>
          <p className="mt-1.5 text-[13px] text-[#707070]">
            Try searching for an artist, genre (like Ambient or Synthwave), or radio station.
          </p>
        </div>
      ) : (
        <>
          {results.tracks.length > 0 && (
            <section aria-labelledby="search-tracks-heading">
              <h2 id="search-tracks-heading" className="mb-3 font-display text-[19px] font-semibold text-[#FCFCFC]">
                Tracks
              </h2>
              <TrackTable
                tracks={results.tracks}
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
          )}

          {results.stations.length > 0 && (
            <section aria-labelledby="search-stations-heading">
              <h2 id="search-stations-heading" className="mb-3 font-display text-[19px] font-semibold text-[#FCFCFC]">
                Live Radio
              </h2>
              <div className="grid grid-cols-3 gap-3">
                {results.stations.map((station) => {
                  const isCurrent = currentTrackId === station.id;
                  const active = isCurrent && isPlaying;
                  return (
                    <div
                      key={station.id}
                      className="flex items-center gap-3.5 rounded-2xl border border-[#202024] bg-[#101015] p-3"
                    >
                      <Artwork
                        artwork={station.artwork}
                        alt={station.title}
                        sizeClass="w-12 h-12"
                        roundedClass="rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#F85038]">
                          <Radio className="h-3 w-3" aria-hidden="true" />
                          <span>Live</span>
                        </p>
                        <p className="truncate font-display text-[14px] font-semibold text-[#FCFCFC]">
                          {station.title}
                        </p>
                        <p className="truncate text-[12px] text-[#707070]">{station.artist}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          isCurrent ? onTogglePlay() : onPlayTrack(station, results.stations)
                        }
                        aria-label={active ? `Pause ${station.title}` : `Play ${station.title}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#242428] text-[#FCFCFC] hover:bg-[#D01840]"
                      >
                        {active ? (
                          <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        ) : (
                          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {results.playlists.length > 0 && (
            <section aria-labelledby="search-playlists-heading">
              <h2 id="search-playlists-heading" className="mb-3 font-display text-[19px] font-semibold text-[#FCFCFC]">
                Playlists
              </h2>
              <div className="grid grid-cols-4 gap-4">
                {results.playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => onNavigate({ view: 'playlist', playlistId: pl.id })}
                    className="flex flex-col rounded-2xl border border-[#202024] bg-[#0f0f14] p-3.5 text-left transition-colors hover:border-[#2e2e36] hover:bg-[#17171f]"
                  >
                    <Artwork
                      artwork={pl.artwork}
                      alt={pl.name}
                      sizeClass="w-full aspect-square"
                      roundedClass="rounded-xl"
                    />
                    <span className="mt-3 truncate font-display text-[14.5px] font-semibold text-[#FCFCFC]">
                      {pl.name}
                    </span>
                    <span className="mt-0.5 text-[12px] text-[#707070] tabular-nums">
                      {pl.trackIds.length} tracks
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
