import { Loader2, Pause, Play, Radio, User } from 'lucide-react';
import type { AlbumSummary, NavRoute, Playlist, SearchResults, Track } from '../types/music';
import { Artwork } from './Artwork';
import { TrackTable } from './TrackTable';

interface SearchViewProps {
  results: SearchResults;
  onlineAlbums?: AlbumSummary[];
  onlineLoading?: boolean;
  onlineOffline?: boolean;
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
  onLinkTrack?: (track: Track) => void;
  onOpenAlbum?: (album: AlbumSummary) => void;
  onNavigate: (route: NavRoute) => void;
}

export function SearchView({
  results,
  onlineAlbums = [],
  onlineLoading = false,
  onlineOffline = false,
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
  onLinkTrack,
  onOpenAlbum,
  onNavigate,
}: SearchViewProps) {
  const totalMatches =
    results.tracks.length + results.stations.length + results.playlists.length + onlineAlbums.length;

  const topArtist = results.tracks[0]?.artist;

  return (
    <div className="mx-auto max-w-[1220px] space-y-7 px-6 py-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[28px] font-bold tracking-tight text-[#FCFCFC]">
            Results for &ldquo;{results.query}&rdquo;
          </h1>
          <p className="mt-1 text-[13.5px] text-[#707070] tabular-nums">
            {totalMatches} {totalMatches === 1 ? 'match' : 'matches'} across local files, Audius streams, previews, albums, and live radio
          </p>
        </div>
        {onlineLoading && (
          <div className="inline-flex items-center gap-2 text-[12.5px] text-[#B8B8C0]" role="status">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
            <span>Searching live music catalogs...</span>
          </div>
        )}
      </div>

      {onlineOffline && (
        <p className="rounded-xl border border-[#242428] bg-[#121216] px-4 py-2.5 text-[12.5px] text-[#B8B8C0]" role="status">
          Online music catalogs are unreachable right now — showing local &amp; cached matches.
        </p>
      )}

      {totalMatches === 0 && !onlineLoading ? (
        <div className="rounded-2xl border border-[#202024] bg-[#0e0e13] px-6 py-16 text-center">
          <p className="text-[15px] font-medium text-[#FCFCFC]">No matches found</p>
          <p className="mt-1.5 text-[13px] text-[#707070]">
            Try searching for any artist, song, album, genre, or live radio station.
          </p>
        </div>
      ) : (
        <>
          {/* Quick Artist Card */}
          {topArtist && (
            <button
              type="button"
              onClick={() => onNavigate({ view: 'artist', artistName: topArtist })}
              className="group flex w-full max-w-[420px] items-center gap-4 rounded-2xl border border-[#202024] bg-[#101016] p-3.5 text-left transition-colors hover:border-[#F06078]/50 hover:bg-[#17131a]"
            >
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#1e1318] text-[#F06078]">
                <User className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11.5px] font-medium text-[#F06078]">Artist</p>
                <p className="truncate font-display text-[17px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                  {topArtist}
                </p>
                <p className="text-[12px] text-[#707070]">Open top tracks &amp; albums</p>
              </div>
            </button>
          )}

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
                onLinkTrack={onLinkTrack}
              />
            </section>
          )}

          {onlineAlbums.length > 0 && (
            <section aria-labelledby="search-albums-heading">
              <h2 id="search-albums-heading" className="mb-3 font-display text-[19px] font-semibold text-[#FCFCFC]">
                Albums
              </h2>
              <div className="grid grid-cols-4 gap-4">
                {onlineAlbums.slice(0, 8).map((alb) => (
                  <button
                    key={alb.id}
                    type="button"
                    onClick={() => (onOpenAlbum ? onOpenAlbum(alb) : onNavigate({ view: 'album', album: alb }))}
                    className="group flex flex-col rounded-2xl border border-[#202024] bg-[#0f0f14] p-3.5 text-left transition-colors hover:border-[#2e2e36] hover:bg-[#17171f]"
                  >
                    <div className="aspect-square w-full overflow-hidden rounded-xl">
                      <Artwork
                        artwork={{
                          imageUrl: alb.coverUrl,
                          palette: alb.palette,
                          motif: alb.motif,
                          monogram: alb.monogram,
                        }}
                        alt={alb.title}
                        sizeClass="w-full h-full"
                        roundedClass="rounded-xl"
                      />
                    </div>
                    <span className="mt-3 truncate font-display text-[14.5px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                      {alb.title}
                    </span>
                    <span className="mt-0.5 truncate text-[12px] text-[#707070]">
                      {[alb.artist, alb.year].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                ))}
              </div>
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
