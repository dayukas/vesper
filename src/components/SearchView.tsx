import { Loader2, User } from 'lucide-react';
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
    results.tracks.length + results.playlists.length + onlineAlbums.length;

  const qLower = results.query.trim().toLowerCase();
  const topArtist =
    onlineAlbums.find((a) => a.artist.toLowerCase().includes(qLower))?.artist ??
    results.tracks.find((t) => t.artist.toLowerCase().includes(qLower))?.artist ??
    onlineAlbums[0]?.artist ??
    results.tracks[0]?.artist;

  return (
    <div className="mx-auto max-w-[1220px] space-y-7 px-6 py-7 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[28px] font-bold tracking-tight text-[#FCFCFC]">
            Results for &ldquo;{results.query}&rdquo;
          </h1>
          <p className="mt-1 text-[13.5px] text-[#707070] tabular-nums">
            {totalMatches} {totalMatches === 1 ? 'match' : 'matches'} across YouTube, Audius, Jamendo, Deezer, and your library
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
        <p className="border-b border-white/[0.06] pb-3 text-[12.5px] text-[#B8B8C0]" role="status">
          Online music catalogs are unreachable right now — showing local &amp; cached matches.
        </p>
      )}

      {totalMatches === 0 && !onlineLoading ? (
        <div className="rounded-lg border border-white/[0.06] bg-white/[0.02] px-6 py-16 text-center">
          <p className="text-[15px] font-medium text-[#FCFCFC]">No matches found</p>
          <p className="mt-1.5 text-[13px] text-[#707070]">
            Try searching for any artist, song, album, or genre.
          </p>
        </div>
      ) : (
        <>
          {/* Quick Artist Card */}
          {topArtist && (
            <button
              type="button"
              onClick={() => onNavigate({ view: 'artist', artistName: topArtist })}
              className="group flex w-full max-w-[400px] items-center gap-3.5 rounded-lg bg-white/[0.03] p-3 text-left transition-colors hover:bg-white/[0.06]"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#D01840]/15 text-[#F06078]">
                <User className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium text-[#F06078]">Artist</p>
                <p className="truncate font-display text-[16px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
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
              <h2 id="search-albums-heading" className="mb-3 font-display text-[18px] font-semibold text-[#FCFCFC]">
                Albums
              </h2>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                {onlineAlbums.slice(0, 8).map((alb) => (
                  <button
                    key={alb.id}
                    type="button"
                    onClick={() => (onOpenAlbum ? onOpenAlbum(alb) : onNavigate({ view: 'album', album: alb }))}
                    className="group flex flex-col rounded-lg bg-white/[0.025] p-3 text-left transition-colors hover:bg-white/[0.06]"
                  >
                    <div className="aspect-square w-full overflow-hidden rounded-md">
                      <Artwork
                        artwork={{
                          imageUrl: alb.coverUrl,
                          palette: alb.palette,
                          motif: alb.motif,
                          monogram: alb.monogram,
                        }}
                        alt={alb.title}
                        sizeClass="w-full h-full"
                        roundedClass="rounded-md"
                      />
                    </div>
                    <span className="mt-3 truncate font-display text-[14px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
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

          {results.playlists.length > 0 && (
            <section aria-labelledby="search-playlists-heading">
              <h2 id="search-playlists-heading" className="mb-3 font-display text-[18px] font-semibold text-[#FCFCFC]">
                Playlists
              </h2>
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                {results.playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => onNavigate({ view: 'playlist', playlistId: pl.id })}
                    className="group flex flex-col rounded-lg bg-white/[0.025] p-3 text-left transition-colors hover:bg-white/[0.06]"
                  >
                    <Artwork
                      artwork={pl.artwork}
                      alt={pl.name}
                      sizeClass="w-full aspect-square"
                      roundedClass="rounded-md"
                    />
                    <span className="mt-3 truncate font-display text-[14px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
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
