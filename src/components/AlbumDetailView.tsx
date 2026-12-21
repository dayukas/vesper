import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Cloud,
  Disc3,
  ExternalLink,
  HardDrive,
  Loader2,
  Pause,
  Play,
  Shuffle,
} from 'lucide-react';
import type { AlbumSummary, AlbumTrackItem, Track } from '../types/music';
import { formatTime, formatTotalDuration } from '../utils/formatters';
import { musicBrainzService } from '../services/musicBrainzService';
import { catalogSearchService } from '../services/catalogSearchService';
import { deezerService } from '../services/deezerService';
import { resolveFullTrack } from '../services/fullTrackResolverService';
import { ArtistLinks } from './ArtistLinks';
import { Artwork } from './Artwork';

interface AlbumDetailViewProps {
  album: AlbumSummary;
  catalog: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  onBack: () => void;
  onPlayTrack: (track: Track, contextTracks: Track[], contextLabel?: string) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[], contextLabel?: string) => void;
  onSearchAudius: (query: string) => void;
  onAddOnlineTracks?: (newTracks: Track[]) => void;
  onOpenArtist?: (artistName: string) => void;
}

export function AlbumDetailView({
  album,
  catalog,
  currentTrackId,
  isPlaying,
  onBack,
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onSearchAudius,
  onAddOnlineTracks,
  onOpenArtist,
}: AlbumDetailViewProps) {
  const [tracks, setTracks] = useState<AlbumTrackItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [resolvingKey, setResolvingKey] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | undefined>(album.coverUrl);
  const [year, setYear] = useState<number | undefined>(album.year);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setCoverUrl(album.coverUrl);
    setYear(album.year);

    if (album.source === 'deezer' && album.releaseId) {
      deezerService
        .fetchAlbumTracks(album.releaseId, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          setTracks(res.tracks);
          if (res.coverUrl) setCoverUrl(res.coverUrl);
          if (res.year) setYear(res.year);
          const playable = res.tracks
            .map((t) => t.track)
            .filter((t): t is Track => Boolean(t));
          if (playable.length > 0) onAddOnlineTracks?.(playable);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    } else if (album.source === 'itunes' && album.releaseId) {
      catalogSearchService
        .fetchItunesAlbumTracks(album.releaseId, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          setTracks(res.tracks);
          if (res.coverUrl) setCoverUrl(res.coverUrl);
          if (res.year) setYear(res.year);
          const playable = res.tracks
            .map((t) => t.track)
            .filter((t): t is Track => Boolean(t));
          if (playable.length > 0) onAddOnlineTracks?.(playable);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    } else {
      musicBrainzService
        .fetchAlbumTracks(album, catalog, controller.signal)
        .then(async (res) => {
          if (controller.signal.aborted) return;
          setTracks(res.tracks);
          if (res.coverUrl) setCoverUrl(res.coverUrl);
          if (res.year) setYear(res.year);
          // Fallback cover lookup: Cover Art Archive -> Deezer (1000px) -> iTunes (600px)
          if (!res.coverUrl && !album.coverUrl) {
            const q = `${album.artist} ${album.title}`.trim();
            const dz = await deezerService.searchAlbums(q, 1, controller.signal);
            if (!controller.signal.aborted && dz.albums[0]?.coverUrl) {
              setCoverUrl(dz.albums[0].coverUrl);
              return;
            }
            const it = await catalogSearchService.searchAlbums(q, 1, controller.signal);
            if (!controller.signal.aborted && it.albums[0]?.coverUrl) {
              setCoverUrl(it.albums[0].coverUrl);
            }
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }

    return () => controller.abort();
  }, [album, catalog, onAddOnlineTracks]);

  const playableTracks = tracks
    .map((item) => item.track)
    .filter((t): t is Track => Boolean(t && t.playable));

  const handleResolveAndPlay = async (item: AlbumTrackItem) => {
    const key = `${item.position}-${item.title}`;
    if (resolvingKey === key) return;
    setResolvingKey(key);
    try {
      const hit = await resolveFullTrack(
        {
          title: item.title,
          artist: item.artist,
          album: album.title,
          fullDurationSec: item.durationSec > 35 ? item.durationSec : undefined,
          artwork: {
            imageUrl: coverUrl,
            palette: album.palette,
            motif: album.motif,
            monogram: album.monogram ?? album.title.slice(0, 2).toUpperCase(),
          },
        },
        catalog
      );
      if (hit) {
        setTracks((prev) =>
          prev.map((row) =>
            row.position === item.position && row.title === item.title
              ? { ...row, track: hit.track }
              : row
          )
        );
        onAddOnlineTracks?.([hit.track]);
        onPlayTrack(hit.track, [hit.track, ...playableTracks], album.title);
        return;
      }
      // Fallback to search view if no confident full match was returned
      onSearchAudius(`${item.artist} ${item.title}`);
    } finally {
      setResolvingKey(null);
    }
  };

  const sourceBadge = () => {
    switch (album.source) {
      case 'musicbrainz':
        return (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#F06078]">
            <Disc3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>MusicBrainz · Cover Art Archive</span>
          </span>
        );
      case 'deezer':
        return (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#F06078]">
            <Disc3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Album · Full-Match Playback</span>
          </span>
        );
      case 'itunes':
        return (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#F06078]">
            <Disc3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Album · Full-Match Playback</span>
          </span>
        );
      case 'audius':
        return (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#F06078]">
            <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Audius</span>
          </span>
        );
      case 'jamendo':
        return (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#F06078]">
            <Disc3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Jamendo</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#B8B8C0]">
            <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Local Album</span>
          </span>
        );
    }
  };

  return (
    <div className="mx-auto max-w-[1220px] space-y-7 px-6 py-7 pb-12">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 rounded-md px-2 py-1 text-[13px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back to Albums</span>
      </button>

      {/* Album Editorial Header */}
      <div className="flex flex-wrap items-end gap-6">
        <Artwork
          artwork={{
            imageUrl: coverUrl,
            palette: album.palette,
            motif: album.motif,
            monogram: album.monogram ?? album.title.slice(0, 2).toUpperCase(),
          }}
          alt={`${album.title} cover art`}
          sizeClass="w-[176px] h-[176px]"
          roundedClass="rounded-xl"
          className="border border-white/[0.08] shadow-2xl"
        />

        <div className="min-w-[260px] flex-1 pb-1">
          {sourceBadge()}
          <h1 className="mt-1.5 text-balance font-display text-[36px] leading-tight font-bold tracking-tight text-[#FCFCFC]">
            {album.title}
          </h1>
          <p className="mt-1.5 text-[16px] font-medium text-[#B8B8C0]">
            <ArtistLinks artist={album.artist} onOpenArtist={onOpenArtist} />
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-[#707070] tabular-nums">
            {year && <span>{year}</span>}
            {year && <span aria-hidden="true">·</span>}
            <span>{tracks.length || album.trackCount || 0} tracks</span>
            {tracks.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {formatTotalDuration(
                    tracks.map((t) => ({ durationSec: t.durationSec, isLive: false }))
                  )}
                </span>
              </>
            )}
            {album.genre && (
              <>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{album.genre}</span>
              </>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            {playableTracks.length > 0 ? (
              <>
                <button
                  type="button"
                  onClick={() => onPlayTrack(playableTracks[0], playableTracks, album.title)}
                  className="vesper-crimson-glow inline-flex h-9.5 items-center gap-2 rounded-md bg-[#D01840] px-5 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
                >
                  <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Play Album</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSmartShufflePlay(playableTracks, album.title)}
                  disabled={playableTracks.length < 2}
                  className="inline-flex h-9.5 items-center gap-2 rounded-md bg-white/[0.07] px-4 text-[13px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12] disabled:opacity-40"
                >
                  <Shuffle className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                  <span>Smart Shuffle</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onSearchAudius(`${album.artist} ${album.title}`)}
                className="inline-flex h-9.5 items-center gap-2 rounded-md bg-[#D01840] px-4.5 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
              >
                <Cloud className="h-4 w-4" aria-hidden="true" />
                <span>Search on Audius</span>
              </button>
            )}

            {album.releaseGroupId && (
              <a
                href={`https://musicbrainz.org/release-group/${encodeURIComponent(album.releaseGroupId)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9.5 items-center gap-2 rounded-md border border-white/[0.08] bg-white/[0.03] px-3.5 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>MusicBrainz</span>
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Tracklist */}
      <section aria-label="Album tracklist">
        {loading ? (
          <div className="flex items-center justify-center gap-2.5 border-t border-white/[0.06] py-16 text-[13.5px] text-[#B8B8C0]">
            <Loader2 className="h-4 w-4 animate-spin text-[#F06078]" aria-hidden="true" />
            <span>Loading tracklist from MusicBrainz...</span>
          </div>
        ) : tracks.length === 0 ? (
          <div className="border-t border-white/[0.06] px-6 py-14 text-center">
            <p className="text-[14px] text-[#B8B8C0]">No tracklist details returned for this release.</p>
            <p className="mt-1 text-[12.5px] text-[#707070]">
              You may be offline or MusicBrainz may not list an official tracklist yet.
            </p>
          </div>
        ) : (
          <div>
            <div className="grid grid-cols-[44px_minmax(0,1fr)_120px_72px] items-center gap-3 border-b border-white/[0.06] px-3 py-2.5 text-[12px] font-medium text-[#707070]">
              <div className="text-center">#</div>
              <div>Title</div>
              <div>Availability</div>
              <div className="text-right">Time</div>
            </div>

            <div className="divide-y divide-white/[0.035]">
              {tracks.map((item) => {
                const isCurrent = item.track && currentTrackId === item.track.id;
                const active = Boolean(isCurrent && isPlaying);
                return (
                  <div
                    key={`${item.position}-${item.title}`}
                    className={`group grid min-h-[50px] grid-cols-[44px_minmax(0,1fr)_120px_72px] items-center gap-3 rounded-md px-3 py-1.5 transition-colors ${
                      isCurrent ? 'bg-[#D01840]/12' : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center justify-center">
                      {item.track ? (
                        <button
                          type="button"
                          onClick={() =>
                            isCurrent ? onTogglePlay() : onPlayTrack(item.track!, playableTracks, album.title)
                          }
                          aria-label={active ? `Pause ${item.title}` : `Play ${item.title}`}
                          className="flex h-7 w-7 items-center justify-center rounded-full text-[#B8B8C0] hover:bg-[#D01840] hover:text-[#FCFCFC]"
                        >
                          {active ? (
                            <Pause className="h-3.5 w-3.5 fill-current text-[#F06078]" aria-hidden="true" />
                          ) : (
                            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                          )}
                        </button>
                      ) : resolvingKey === `${item.position}-${item.title}` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleResolveAndPlay(item)}
                          aria-label={`Find and play full version of ${item.title}`}
                          className="flex h-7 w-7 items-center justify-center rounded-full text-[#707070] transition-colors hover:bg-[#D01840] hover:text-[#FCFCFC]"
                        >
                          <span className="font-mono text-[12px] tabular-nums group-hover:hidden">
                            {item.position}
                          </span>
                          <Play className="ml-0.5 hidden h-3.5 w-3.5 fill-current group-hover:block" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (item.track) {
                            if (isCurrent) onTogglePlay();
                            else onPlayTrack(item.track, playableTracks, album.title);
                          } else {
                            void handleResolveAndPlay(item);
                          }
                        }}
                        className={`block max-w-full cursor-pointer truncate text-left text-[13.5px] font-medium transition-colors hover:underline ${
                          isCurrent ? 'text-[#F06078]' : item.track ? 'text-[#FCFCFC]' : 'text-[#B8B8C0]'
                        }`}
                      >
                        {item.title}
                      </button>
                      <div className="truncate text-[12px] text-[#707070]">
                        <ArtistLinks artist={item.artist} onOpenArtist={onOpenArtist} />
                      </div>
                    </div>

                    <div>
                      {item.track ? (
                        <span className="text-[12px] font-medium text-[#F06078]/85">
                          {item.track.isPreview
                            ? 'Full Match'
                            : item.track.source === 'local'
                            ? 'Local'
                            : item.track.source === 'youtube'
                            ? 'YouTube'
                            : item.track.source === 'audius'
                            ? 'Audius'
                            : item.track.source === 'openverse'
                            ? 'Openverse'
                            : item.track.source === 'ccmixter'
                            ? 'ccMixter'
                            : item.track.source === 'archive'
                            ? 'Archive'
                            : 'Jamendo'}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleResolveAndPlay(item)}
                          disabled={resolvingKey === `${item.position}-${item.title}`}
                          className="text-[12px] font-medium text-[#707070] transition-colors hover:text-[#F06078] disabled:opacity-60"
                        >
                          {resolvingKey === `${item.position}-${item.title}` ? 'Matching...' : 'Play Full'}
                        </button>
                      )}
                    </div>

                    <div className="text-right font-mono text-[12px] text-[#707070] tabular-nums">
                      {item.durationSec > 0 ? formatTime(item.durationSec) : '—'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
