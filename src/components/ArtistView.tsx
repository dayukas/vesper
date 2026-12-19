import { useEffect, useState } from 'react';
import { ArrowLeft, Cloud, Loader2, Pause, Play, Shuffle } from 'lucide-react';
import type { AlbumSummary, Playlist, Track } from '../types/music';
import { catalogSearchService } from '../services/catalogSearchService';
import { onlineStreamingService } from '../services/onlineStreamingService';
import { youtubeService } from '../services/youtubeService';
import { deezerService } from '../services/deezerService';
import { normalizeText } from '../utils/formatters';
import { Artwork } from './Artwork';
import { TrackTable } from './TrackTable';

interface ArtistViewProps {
  artistName: string;
  catalog: Track[];
  playlists: Playlist[];
  likedTrackIds: Set<string>;
  currentTrackId: string | null;
  isPlaying: boolean;
  onBack: () => void;
  onOpenAlbum: (album: AlbumSummary) => void;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[]) => void;
  onToggleLike: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onAddOnlineTracks: (newTracks: Track[]) => void;
  onOpenSpotify: (track: Track) => void;
  onLinkTrack?: (track: Track) => void;
}

export function ArtistView({
  artistName,
  catalog,
  playlists,
  likedTrackIds,
  currentTrackId,
  isPlaying,
  onBack,
  onOpenAlbum,
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onToggleLike,
  onPlayNext,
  onAddToPlaylist,
  onAddOnlineTracks,
  onOpenSpotify,
  onLinkTrack,
}: ArtistViewProps) {
  const [artistTracks, setArtistTracks] = useState<Track[]>([]);
  const [artistAlbums, setArtistAlbums] = useState<AlbumSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [offlineNote, setOfflineNote] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setOfflineNote(null);

    const norm = normalizeText(artistName);
    const localMatches = catalog.filter(
      (t) => t.source !== 'radio' && normalizeText(t.artist).includes(norm)
    );

    Promise.all([
      youtubeService.searchTracks(artistName, 8, controller.signal),
      onlineStreamingService.searchAudiusTracks(artistName, 8, controller.signal),
      deezerService.fetchArtistCatalog(artistName, controller.signal),
      catalogSearchService.fetchArtistCatalog(artistName, controller.signal),
    ])
      .then(([ytRes, audiusRes, deezerRes, itunesRes]) => {
        if (controller.signal.aborted) return;

        const seen = new Set<string>();
        const merged: Track[] = [];
        const addUnique = (items: Track[]) => {
          for (const t of items) {
            if (seen.has(t.id)) continue;
            seen.add(t.id);
            merged.push(t);
          }
        };

        // Full streams first (YouTube, Audius, Local), then official 30s previews (Deezer, iTunes)
        addUnique(ytRes.tracks);
        addUnique(audiusRes.tracks);
        addUnique(localMatches.filter((t) => t.source === 'youtube' || t.source === 'audius' || t.source === 'local'));
        addUnique(deezerRes.tracks);
        addUnique(itunesRes.tracks);
        addUnique(localMatches);

        const mergedAlbums = [...deezerRes.albums, ...itunesRes.albums];
        const uniqueAlbums = mergedAlbums.filter(
          (alb, idx, arr) =>
            arr.findIndex(
              (other) => normalizeText(other.title) === normalizeText(alb.title)
            ) === idx
        );

        setArtistTracks(merged);
        setArtistAlbums(uniqueAlbums);

        const onlineNew = [
          ...ytRes.tracks,
          ...audiusRes.tracks,
          ...deezerRes.tracks,
          ...itunesRes.tracks,
        ];
        if (onlineNew.length > 0) onAddOnlineTracks(onlineNew);

        if (!ytRes.online && !audiusRes.online && !deezerRes.online && !itunesRes.online) {
          setOfflineNote('Offline or online catalogs unreachable — showing saved matches only.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artistName]);

  const playableTracks = artistTracks.filter((t) => t.playable);
  const heroArt = artistAlbums[0]?.coverUrl || artistTracks.find((t) => t.artwork.imageUrl)?.artwork.imageUrl;
  const heroActive = playableTracks.some((t) => t.id === currentTrackId) && isPlaying;

  return (
    <div className="mx-auto max-w-[1220px] space-y-8 px-6 py-6 pb-12">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[13px] font-medium text-[#B8B8C0] transition-colors hover:bg-[#17171b] hover:text-[#FCFCFC]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back</span>
      </button>

      {/* Artist Hero */}
      <section className="relative flex min-h-[210px] flex-wrap items-end gap-6 overflow-hidden rounded-2xl border border-[#202024] bg-[#0e0e13] p-6">
        {heroArt && (
          <>
            <img
              src={heroArt}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-20 blur-2xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(90deg, rgba(7,7,9,0.92) 0%, rgba(7,7,9,0.72) 60%, rgba(7,7,9,0.88) 100%)',
              }}
            />
          </>
        )}

        <div className="relative z-10">
          <Artwork
            artwork={{
              imageUrl: heroArt,
              palette: ['#18080e', '#3c1423', '#f06078'],
              motif: 'rings',
              monogram: artistName.slice(0, 2).toUpperCase(),
            }}
            alt={artistName}
            sizeClass="w-[148px] h-[148px]"
            roundedClass="rounded-full"
            className="border border-[#28282C] shadow-2xl"
          />
        </div>

        <div className="relative z-10 min-w-[240px] flex-1">
          <div className="mb-2 flex items-center gap-2 text-[12.5px] font-medium text-[#F06078]">
            <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Artist · Free Streams &amp; Previews</span>
          </div>
          <h1 className="font-display text-[38px] leading-[1.08] font-bold tracking-tight text-[#FCFCFC]">
            {artistName}
          </h1>
          <p className="mt-2 text-[13.5px] text-[#B8B8C0]">
            {loading
              ? 'Loading tracks and albums...'
              : `${playableTracks.length} playable tracks · ${artistAlbums.length} albums`}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={playableTracks.length === 0}
              onClick={() => {
                if (heroActive) onTogglePlay();
                else if (playableTracks[0]) onPlayTrack(playableTracks[0], playableTracks);
              }}
              className="inline-flex h-10.5 items-center gap-2 rounded-full bg-[#D01840] px-6 text-[13.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-40"
            >
              {heroActive ? (
                <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
              ) : (
                <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
              )}
              <span>{heroActive ? 'Pause' : 'Play'}</span>
            </button>

            <button
              type="button"
              disabled={playableTracks.length < 2}
              onClick={() => onSmartShufflePlay(playableTracks)}
              className="inline-flex h-10.5 items-center gap-2 rounded-full border border-[#2d2d34] bg-[#242428]/90 px-5 text-[13.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#2f2f36] disabled:opacity-40"
            >
              <Shuffle className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
              <span>Smart Shuffle</span>
            </button>
          </div>
        </div>
      </section>

      {offlineNote && (
        <p className="rounded-xl border border-[#242428] bg-[#121216] px-4 py-3 text-[13px] text-[#B8B8C0]" role="status">
          {offlineNote}
        </p>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-[#202024] bg-[#0e0e13] py-16 text-[13.5px] text-[#B8B8C0]">
          <Loader2 className="h-4 w-4 animate-spin text-[#F06078]" aria-hidden="true" />
          <span>Fetching {artistName} releases...</span>
        </div>
      ) : (
        <>
          {/* Top Tracks */}
          <section aria-labelledby="artist-top-tracks">
            <h2 id="artist-top-tracks" className="mb-3 font-display text-[20px] font-semibold text-[#FCFCFC]">
              Popular tracks
            </h2>
            {artistTracks.length === 0 ? (
              <p className="rounded-2xl border border-[#202024] bg-[#0e0e13] px-5 py-10 text-center text-[13px] text-[#707070]">
                No playable tracks found for {artistName}.
              </p>
            ) : (
              <TrackTable
                tracks={artistTracks.slice(0, 15)}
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
            )}
          </section>

          {/* Albums */}
          {artistAlbums.length > 0 && (
            <section aria-labelledby="artist-albums">
              <h2 id="artist-albums" className="mb-4 font-display text-[20px] font-semibold text-[#FCFCFC]">
                Albums &amp; releases
              </h2>
              <div className="grid grid-cols-4 gap-4">
                {artistAlbums.map((alb) => (
                  <button
                    key={alb.id}
                    type="button"
                    onClick={() => onOpenAlbum(alb)}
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
                    <span className="mt-3 truncate font-display text-[15px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                      {alb.title}
                    </span>
                    <span className="mt-0.5 truncate text-[12px] text-[#707070]">
                      {[alb.year, alb.trackCount ? `${alb.trackCount} tracks` : null]
                        .filter(Boolean)
                        .join(' · ') || alb.artist}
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
