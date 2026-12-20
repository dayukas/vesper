import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Heart,
  Loader2,
  Pause,
  Play,
  Plus,
  Shuffle,
} from 'lucide-react';
import type { AlbumSummary, ArtistProfile, Playlist, Track } from '../types/music';
import { catalogSearchService } from '../services/catalogSearchService';
import { onlineStreamingService } from '../services/onlineStreamingService';
import { youtubeService } from '../services/youtubeService';
import { deezerService } from '../services/deezerService';
import { internetArchiveService } from '../services/internetArchiveService';
import { theAudioDbService } from '../services/theAudioDbService';
import { formatTime, normalizeText } from '../utils/formatters';
import {
  dedupeAndRankArtistTracks,
  filterAndDedupeArtistAlbums,
  isAudioDbArtistMatch,
  matchesArtistName,
} from '../utils/artistMatch';
import { Artwork } from './Artwork';
import { ArtistLinks } from './ArtistLinks';
import { fetchArtistPortrait } from '../utils/officialArtwork';

const FOLLOWED_ARTISTS_KEY = 'vesper_followed_artists_v1';

type DiscographyFilter = 'popular' | 'albums' | 'singles';

function classifyRelease(album: AlbumSummary): 'Album' | 'EP' | 'Single' {
  const count = album.trackCount ?? 0;
  if (count >= 7) return 'Album';
  if (count >= 4) return 'EP';
  if (count > 0) return 'Single';
  return 'Album';
}

function readFollowedArtists(): Set<string> {
  try {
    const raw = localStorage.getItem(FOLLOWED_ARTISTS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function writeFollowedArtists(set: Set<string>): void {
  try {
    localStorage.setItem(FOLLOWED_ARTISTS_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // Ignore storage issues
  }
}

interface ArtistViewProps {
  artistName: string;
  catalog: Track[];
  playlists: Playlist[];
  likedTrackIds: Set<string>;
  currentTrackId: string | null;
  isPlaying: boolean;
  onBack: () => void;
  onOpenAlbum: (album: AlbumSummary) => void;
  onOpenArtist?: (artistName: string) => void;
  onPlayTrack: (track: Track, contextTracks: Track[], contextLabel?: string) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[], contextLabel?: string) => void;
  onToggleLike: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onAddOnlineTracks: (newTracks: Track[]) => void;
  onOpenSpotify: (track: Track) => void;
  onLinkTrack?: (track: Track) => void;
  onSaveTrackOffline?: (track: Track) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onDownloadTrackFile?: (track: Track) => void;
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
  onOpenArtist,
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onToggleLike,
  onPlayNext,
  onAddToPlaylist,
  onAddOnlineTracks,
  onOpenSpotify,
  onSaveTrackOffline,
  onRemoveOfflineTrack,
  onDownloadTrackFile,
}: ArtistViewProps) {
  const [artistTracks, setArtistTracks] = useState<Track[]>([]);
  const [artistAlbums, setArtistAlbums] = useState<AlbumSummary[]>([]);
  const [artistProfile, setArtistProfile] = useState<ArtistProfile | null>(null);
  const [deezerPortrait, setDeezerPortrait] = useState<string | null>(null);
  const [bioExpanded, setBioExpanded] = useState(false);
  const [showAllTracks, setShowAllTracks] = useState(false);
  const [showAllDiscography, setShowAllDiscography] = useState(false);
  const [discographyFilter, setDiscographyFilter] = useState<DiscographyFilter>('popular');
  const [menuTrackId, setMenuTrackId] = useState<string | null>(null);
  const [followedSet, setFollowedSet] = useState<Set<string>>(() => readFollowedArtists());
  const [loading, setLoading] = useState(true);
  const [offlineNote, setOfflineNote] = useState<string | null>(null);

  const artistKey = normalizeText(artistName);
  const isFollowed = followedSet.has(artistKey);

  const toggleFollow = () => {
    setFollowedSet((prev) => {
      const next = new Set(prev);
      if (next.has(artistKey)) next.delete(artistKey);
      else next.add(artistKey);
      writeFollowedArtists(next);
      return next;
    });
  };

  useEffect(() => {
    const controller = new AbortController();
    const localMatches = catalog.filter(
      (t) => t.source !== 'radio' && !t.isLive && matchesArtistName(t.artist, artistName)
    );

    setLoading(true);
    setOfflineNote(null);
    setArtistProfile(null);
    setDeezerPortrait(null);
    setArtistTracks(localMatches);
    setArtistAlbums([]);
    setBioExpanded(false);
    setShowAllTracks(false);
    setShowAllDiscography(false);
    setDiscographyFilter('popular');
    setMenuTrackId(null);

    fetchArtistPortrait(artistName)
      .then((portraitUrl) => {
        if (!controller.signal.aborted && portraitUrl) {
          setDeezerPortrait(portraitUrl);
        }
      })
      .catch(() => {
        // Fallback to AudioDB or track cover
      });

    Promise.all([
      theAudioDbService.fetchArtistProfile(artistName, controller.signal),
      youtubeService.searchTracks(artistName, 14, controller.signal),
      onlineStreamingService.searchAudiusTracks(artistName, 10, controller.signal),
      onlineStreamingService.searchJamendoTracks(artistName, 8, controller.signal),
      internetArchiveService.searchTracks(artistName, 6, controller.signal),
      deezerService.fetchArtistCatalog(artistName, controller.signal),
      catalogSearchService.fetchArtistCatalog(artistName, controller.signal),
    ])
      .then(([audioDbRes, ytRes, audiusRes, jamendoRes, archiveRes, deezerRes, itunesRes]) => {
        if (controller.signal.aborted) return;

        if (audioDbRes.artist && isAudioDbArtistMatch(audioDbRes.artist.name, artistName)) {
          setArtistProfile(audioDbRes.artist);
        }

        const rawCombined = [
          ...ytRes.tracks,
          ...audiusRes.tracks,
          ...jamendoRes.tracks,
          ...archiveRes.tracks,
          ...localMatches,
          ...deezerRes.tracks,
          ...itunesRes.tracks,
        ];

        const strictTracks = dedupeAndRankArtistTracks(rawCombined, artistName);
        const uniqueAlbums = filterAndDedupeArtistAlbums(
          [...deezerRes.albums, ...itunesRes.albums],
          artistName
        );

        setArtistTracks(strictTracks);
        setArtistAlbums(uniqueAlbums);

        const onlineNew = strictTracks.filter(
          (t) => t.source !== 'local' && t.source !== 'imported'
        );
        if (onlineNew.length > 0) onAddOnlineTracks(onlineNew);

        if (
          !ytRes.online &&
          !audiusRes.online &&
          !jamendoRes.online &&
          !archiveRes.online &&
          !deezerRes.online &&
          !itunesRes.online
        ) {
          setOfflineNote('Offline or online catalogs unreachable — showing saved matches only.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artistName]);

  const playableTracks = useMemo(
    () => artistTracks.filter((t) => t.playable),
    [artistTracks]
  );

  const visiblePopular = showAllTracks ? playableTracks.slice(0, 10) : playableTracks.slice(0, 5);
  const canExpandPopular = playableTracks.length > 5;

  const likedByArtist = useMemo(
    () => artistTracks.filter((t) => likedTrackIds.has(t.id)),
    [artistTracks, likedTrackIds]
  );

  const filteredDiscography = useMemo(() => {
    if (discographyFilter === 'albums') {
      return artistAlbums.filter((a) => classifyRelease(a) === 'Album');
    }
    if (discographyFilter === 'singles') {
      return artistAlbums.filter((a) => {
        const kind = classifyRelease(a);
        return kind === 'Single' || kind === 'EP';
      });
    }
    return artistAlbums;
  }, [artistAlbums, discographyFilter]);

  const visibleDiscography = showAllDiscography
    ? filteredDiscography
    : filteredDiscography.slice(0, 6);

  const heroArt =
    artistProfile?.thumbUrl ||
    deezerPortrait ||
    artistAlbums[0]?.coverUrl ||
    artistTracks.find((t) => t.artwork.imageUrl)?.artwork.imageUrl;
  const heroBanner = artistProfile?.bannerUrl || artistProfile?.fanartUrl || heroArt;
  const heroActive = playableTracks.some((t) => t.id === currentTrackId) && isPlaying;
  const queueContextLabel = `${artistName} Popular`;

  const metaParts = [
    artistProfile?.genre || artistProfile?.style || null,
    artistProfile?.country || null,
    artistProfile?.formedYear ? `Since ${artistProfile.formedYear}` : null,
    !loading ? `${playableTracks.length} ${playableTracks.length === 1 ? 'track' : 'tracks'}` : null,
  ].filter(Boolean);

  return (
    <div className="vesper-view-enter pb-16">
      {/* Bold Editorial Artist Hero */}
      <section className="relative min-h-[250px] overflow-hidden bg-[#0e0e13]">
        {heroBanner && (
          <>
            <img
              src={heroBanner}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className={`pointer-events-none absolute inset-0 h-full w-full object-cover object-center ${
                artistProfile?.bannerUrl || artistProfile?.fanartUrl
                  ? 'opacity-45'
                  : 'scale-110 opacity-30 blur-2xl'
              }`}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(180deg, rgba(7,7,9,0.28) 0%, rgba(7,7,9,0.58) 58%, rgba(7,7,9,0.98) 100%)',
              }}
            />
          </>
        )}

        <div className="relative z-10 mx-auto flex min-h-[250px] max-w-[1220px] flex-col justify-between px-5 pt-4 pb-6 xl:px-6">
          <div className="flex items-center">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-black/45 px-3 text-[12.5px] font-medium text-[#E4E4E8] backdrop-blur-md transition-colors hover:bg-black/70 hover:text-[#FCFCFC]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back</span>
            </button>
          </div>

          <div className="mt-10 flex items-end gap-5">
            {heroArt && !artistProfile?.bannerUrl && !artistProfile?.fanartUrl && (
              <Artwork
                artwork={{
                  imageUrl: heroArt,
                  palette: ['#18080e', '#3c1423', '#f06078'],
                  motif: 'rings',
                  monogram: artistName.slice(0, 2).toUpperCase(),
                }}
                alt={artistName}
                sizeClass="hidden sm:block w-[124px] h-[124px] shrink-0"
                roundedClass="rounded-full"
                className="shadow-2xl"
              />
            )}

            <div className="min-w-0 flex-1">
              {artistProfile?.logoUrl ? (
                <div className="mb-1">
                  <img
                    src={artistProfile.logoUrl}
                    alt={artistName}
                    referrerPolicy="no-referrer"
                    className="max-h-16 w-auto max-w-[320px] object-contain"
                  />
                  <h1 className="sr-only">{artistName}</h1>
                </div>
              ) : (
                <h1 className="text-balance font-display text-[clamp(2.4rem,5.5vw,4.25rem)] leading-[1.02] font-bold tracking-tight text-[#FCFCFC]">
                  {artistName}
                </h1>
              )}
              <p className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13.5px] text-[#C8C8D0] tabular-nums">
                {metaParts.length > 0 ? metaParts.join(' · ') : loading ? 'Loading artist catalog…' : 'Artist'}
              </p>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1220px] space-y-10 px-5 pt-5 xl:px-6">
        {/* Action Bar (Play / Shuffle / Follow) */}
        <div className="flex items-center gap-4">
          <button
            type="button"
            disabled={playableTracks.length === 0}
            onClick={() => {
              if (heroActive) onTogglePlay();
              else if (playableTracks[0]) onPlayTrack(playableTracks[0], playableTracks, queueContextLabel);
            }}
            aria-label={heroActive ? `Pause ${artistName}` : `Play ${artistName}`}
            className="vesper-crimson-glow flex h-13 w-13 shrink-0 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] transition-transform duration-150 hover:scale-105 hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-40 disabled:hover:scale-100"
          >
            {heroActive ? (
              <Pause className="h-5.5 w-5.5 fill-current" aria-hidden="true" />
            ) : (
              <Play className="ml-0.5 h-5.5 w-5.5 fill-current" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            disabled={playableTracks.length < 2}
            onClick={() => onSmartShufflePlay(playableTracks, queueContextLabel)}
            aria-label={`Shuffle ${artistName}`}
            title="Shuffle artist"
            className="flex h-10 w-10 items-center justify-center rounded-full text-[#B8B8C0] transition-colors hover:bg-[#191922] hover:text-[#F06078] disabled:opacity-35"
          >
            <Shuffle className="h-5 w-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={toggleFollow}
            aria-pressed={isFollowed}
            className={`inline-flex h-8.5 items-center gap-1.5 rounded-full border px-4 text-[13px] font-semibold transition-colors whitespace-nowrap ${
              isFollowed
                ? 'border-[#F06078]/50 bg-[#24151b] text-[#F06078]'
                : 'border-white/[0.22] bg-transparent text-[#FCFCFC] hover:border-white/[0.45]'
            }`}
          >
            {isFollowed && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{isFollowed ? 'Following' : 'Follow'}</span>
          </button>
        </div>

        {offlineNote && (
          <p className="text-[13px] text-[#9898a2]" role="status">
            {offlineNote}
          </p>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2.5 py-16 text-[13.5px] text-[#B8B8C0]">
            <Loader2 className="h-4 w-4 animate-spin text-[#F06078]" aria-hidden="true" />
            <span>Loading {artistName} releases…</span>
          </div>
        ) : (
          <>
            {/* Popular Tracks (Spotify-style clean borderless rows) */}
            <section aria-labelledby="artist-popular">
              <h2 id="artist-popular" className="mb-3 font-display text-[22px] font-bold tracking-tight text-[#FCFCFC]">
                Popular
              </h2>

              {playableTracks.length === 0 ? (
                <p className="py-10 text-[13.5px] text-[#7e7e88]">
                  No playable tracks found for {artistName}.
                </p>
              ) : (
                <>
                  <div className="space-y-0.5">
                    {visiblePopular.map((track, idx) => {
                      const isCurrent = currentTrackId === track.id;
                      const active = isCurrent && isPlaying;
                      const liked = likedTrackIds.has(track.id);
                      return (
                        <div
                          key={track.id}
                          className={`group grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3.5 rounded-lg px-2.5 py-2 transition-colors sm:grid-cols-[28px_minmax(0,1fr)_110px_auto] ${
                            isCurrent ? 'bg-[#1c1116]' : 'hover:bg-[#14141b]'
                          }`}
                        >
                          {/* Index / Play / EQ */}
                          <div className="flex items-center justify-center">
                            {active ? (
                              <>
                                <div className="flex h-3.5 items-end gap-[2px] group-hover:hidden" aria-label="Playing">
                                  <span className="eq-bar-1 h-full w-[2.5px] rounded-full bg-[#D01840]" />
                                  <span className="eq-bar-2 h-full w-[2.5px] rounded-full bg-[#F06078]" />
                                  <span className="eq-bar-3 h-full w-[2.5px] rounded-full bg-[#D01840]" />
                                </div>
                                <button
                                  type="button"
                                  onClick={onTogglePlay}
                                  aria-label={`Pause ${track.title}`}
                                  className="hidden items-center justify-center text-[#FCFCFC] group-hover:flex"
                                >
                                  <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                                </button>
                              </>
                            ) : (
                              <>
                                <span
                                  className={`font-mono text-[13px] tabular-nums group-hover:hidden ${
                                    isCurrent ? 'text-[#F06078]' : 'text-[#80808a]'
                                  }`}
                                >
                                  {idx + 1}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    isCurrent
                                      ? onTogglePlay()
                                      : onPlayTrack(track, playableTracks, queueContextLabel)
                                  }
                                  aria-label={`Play ${track.title}`}
                                  className="hidden items-center justify-center text-[#FCFCFC] group-hover:flex"
                                >
                                  <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                                </button>
                              </>
                            )}
                          </div>

                          {/* Artwork + Title + Clickable Artist Credits */}
                          <div className="flex min-w-0 items-center gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                isCurrent
                                  ? onTogglePlay()
                                  : onPlayTrack(track, playableTracks, queueContextLabel)
                              }
                              aria-label={active ? `Pause ${track.title}` : `Play ${track.title}`}
                              className="shrink-0 rounded focus-visible:outline-2 focus-visible:outline-[#F06078]"
                            >
                              <Artwork
                                artwork={track.artwork}
                                alt={track.album}
                                sizeClass="w-10 h-10 shrink-0"
                                roundedClass="rounded"
                                priority={idx < 5}
                                targetPx={240}
                                fallbackImageUrl={
                                  track.youtubeVideoId
                                    ? `https://i.ytimg.com/vi/${track.youtubeVideoId}/hqdefault.jpg`
                                    : undefined
                                }
                              />
                            </button>
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() =>
                                  isCurrent
                                    ? onTogglePlay()
                                    : onPlayTrack(track, playableTracks, queueContextLabel)
                                }
                                className={`block max-w-full truncate text-left text-[14.5px] font-medium hover:underline ${
                                  isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                                }`}
                              >
                                {track.title}
                              </button>
                              <p className="flex items-center gap-1.5 truncate text-[12.5px] text-[#80808a]">
                                <ArtistLinks
                                  artist={track.artist}
                                  onOpenArtist={onOpenArtist}
                                  className="truncate"
                                />
                                {track.offlineCached && (
                                  <span className="inline-flex shrink-0 items-center rounded bg-[#18241d] px-1.5 py-0.5 text-[10px] font-medium text-[#70d69c]">
                                    Offline
                                  </span>
                                )}
                              </p>
                            </div>
                          </div>

                          {/* Plays (when available) */}
                          <span className="hidden text-right font-mono text-[12.5px] text-[#80808a] tabular-nums sm:block">
                            {track.plays > 0 ? track.plays.toLocaleString() : ''}
                          </span>

                          {/* Hover Actions + Duration */}
                          <div className="relative flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => onToggleLike(track.id)}
                              aria-label={liked ? `Unlike ${track.title}` : `Like ${track.title}`}
                              aria-pressed={liked}
                              className={`p-1 transition-opacity ${
                                liked
                                  ? 'text-[#F06078] opacity-100'
                                  : 'text-[#80808a] opacity-0 hover:text-[#FCFCFC] group-hover:opacity-100 focus-visible:opacity-100'
                              }`}
                            >
                              <Heart className={`h-4 w-4 ${liked ? 'fill-current' : ''}`} aria-hidden="true" />
                            </button>

                            <span className="w-10 text-right font-mono text-[12.5px] text-[#80808a] tabular-nums">
                              {track.isLive ? 'Live' : formatTime(track.durationSec)}
                            </span>

                            <div className="relative">
                              <button
                                type="button"
                                onClick={() => setMenuTrackId(menuTrackId === track.id ? null : track.id)}
                                aria-label={`More options for ${track.title}`}
                                className="p-1 text-[#80808a] opacity-0 transition-opacity hover:text-[#FCFCFC] group-hover:opacity-100 focus-visible:opacity-100"
                              >
                                <Plus className="h-4 w-4" aria-hidden="true" />
                              </button>
                              {menuTrackId === track.id && (
                                <div
                                  role="menu"
                                  className="absolute top-8 right-0 z-30 w-48 rounded-xl border border-white/[0.08] bg-[#14141a] p-1.5 shadow-2xl"
                                >
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onPlayNext(track.id);
                                      setMenuTrackId(null);
                                    }}
                                    className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#FCFCFC] hover:bg-[#22222a]"
                                  >
                                    Play next
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onOpenSpotify(track);
                                      setMenuTrackId(null);
                                    }}
                                    className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#FCFCFC] hover:bg-[#22222a]"
                                  >
                                    Open in Spotify
                                  </button>
                                  {track.offlineCached && onRemoveOfflineTrack ? (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onRemoveOfflineTrack(track.id);
                                        setMenuTrackId(null);
                                      }}
                                      className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#B8B8C0] hover:bg-[#22222a] hover:text-[#F85038]"
                                    >
                                      Remove offline copy
                                    </button>
                                  ) : onSaveTrackOffline ? (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onSaveTrackOffline(track);
                                        setMenuTrackId(null);
                                      }}
                                      className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#FCFCFC] hover:bg-[#22222a]"
                                    >
                                      Save offline in app
                                    </button>
                                  ) : null}
                                  {onDownloadTrackFile && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onDownloadTrackFile(track);
                                        setMenuTrackId(null);
                                      }}
                                      className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#70d69c] hover:bg-[#22222a]"
                                    >
                                      Download file
                                    </button>
                                  )}
                                  {playlists.length > 0 && (
                                    <div className="my-1 border-t border-white/[0.06]" />
                                  )}
                                  {playlists.map((pl) => (
                                    <button
                                      key={pl.id}
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onAddToPlaylist(track.id, pl.id);
                                        setMenuTrackId(null);
                                      }}
                                      className="flex w-full items-center truncate rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#C8C8D0] hover:bg-[#22222a] hover:text-[#FCFCFC]"
                                    >
                                      {pl.name}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {canExpandPopular && (
                    <button
                      type="button"
                      onClick={() => setShowAllTracks((prev) => !prev)}
                      className="mt-3 px-2.5 text-[12.5px] font-semibold text-[#9898a2] transition-colors hover:text-[#FCFCFC]"
                    >
                      {showAllTracks ? 'Show less' : 'See more'}
                    </button>
                  )}
                </>
              )}
            </section>

            {/* You Liked */}
            {likedByArtist.length > 0 && (
              <section aria-labelledby="artist-liked">
                <h2 id="artist-liked" className="mb-3 font-display text-[19px] font-bold tracking-tight text-[#FCFCFC]">
                  You Liked
                </h2>
                <button
                  type="button"
                  onClick={() => onPlayTrack(likedByArtist[0], likedByArtist, `${artistName} Favorites`)}
                  className="group flex items-center gap-4 rounded-xl p-2 text-left transition-colors hover:bg-[#14141b]"
                >
                  <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-full">
                    <Artwork
                      artwork={{
                        imageUrl: heroArt,
                        palette: ['#280c16', '#5a162c', '#f06078'],
                        motif: 'rings',
                        monogram: artistName.slice(0, 2).toUpperCase(),
                      }}
                      alt={`${artistName} liked songs`}
                      sizeClass="w-14 h-14"
                      roundedClass="rounded-full"
                    />
                    <span className="absolute right-0 bottom-0 flex h-5 w-5 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC]">
                      <Heart className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                    </span>
                  </div>
                  <div>
                    <p className="text-[14.5px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                      You&apos;ve liked {likedByArtist.length} {likedByArtist.length === 1 ? 'song' : 'songs'}
                    </p>
                    <p className="text-[12.5px] text-[#80808a]">By {artistName}</p>
                  </div>
                </button>
              </section>
            )}

            {/* Discography (Matching Spotify layout with filter tabs) */}
            {artistAlbums.length > 0 && (
              <section aria-labelledby="artist-discography">
                <div className="mb-3.5 flex items-end justify-between">
                  <h2 id="artist-discography" className="font-display text-[22px] font-bold tracking-tight text-[#FCFCFC]">
                    Discography
                  </h2>
                  {filteredDiscography.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setShowAllDiscography((prev) => !prev)}
                      className="text-[12.5px] font-semibold text-[#9898a2] transition-colors hover:text-[#FCFCFC]"
                    >
                      {showAllDiscography ? 'Show less' : 'Show all'}
                    </button>
                  )}
                </div>

                <div className="mb-4 flex items-center gap-2" role="tablist" aria-label="Filter discography">
                  {(
                    [
                      { id: 'popular', label: 'Popular releases' },
                      { id: 'albums', label: 'Albums' },
                      { id: 'singles', label: 'Singles and EPs' },
                    ] as const
                  ).map((tab) => {
                    const active = discographyFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setDiscographyFilter(tab.id);
                          setShowAllDiscography(false);
                        }}
                        className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-[#FCFCFC] text-[#070709]'
                            : 'bg-[#191920] text-[#D8D8E0] hover:bg-[#24242d]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {visibleDiscography.length === 0 ? (
                  <p className="py-6 text-[13px] text-[#7e7e88]">
                    No releases in this category yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                    {visibleDiscography.map((alb) => (
                      <button
                        key={alb.id}
                        type="button"
                        onClick={() => onOpenAlbum(alb)}
                        className="group flex flex-col rounded-xl p-2.5 text-left transition-colors hover:bg-[#14141b]"
                      >
                        <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#16161c]">
                          <div className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]">
                            <Artwork
                              artwork={{
                                imageUrl: alb.coverUrl,
                                palette: alb.palette,
                                motif: alb.motif,
                                monogram: alb.monogram,
                              }}
                              alt={alb.title}
                              sizeClass="w-full h-full"
                              roundedClass="rounded-lg"
                            />
                          </div>
                          <span
                            className="vesper-crimson-glow absolute right-2 bottom-2 flex h-10 w-10 translate-y-1.5 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] opacity-0 transition-all duration-150 group-hover:translate-y-0 group-hover:opacity-100"
                            aria-hidden="true"
                          >
                            <Play className="ml-0.5 h-4 w-4 fill-current" />
                          </span>
                        </div>
                        <span className="mt-2.5 truncate font-display text-[14px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                          {alb.title}
                        </span>
                        <span className="mt-0.5 truncate text-[12px] text-[#80808a] tabular-nums">
                          {[alb.year, classifyRelease(alb)].filter(Boolean).join(' · ')}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* About (placed cleanly below music like Spotify) */}
            {artistProfile?.bio && (
              <section className="max-w-3xl border-t border-white/[0.06] pt-6">
                <h2 className="font-display text-[20px] font-bold tracking-tight text-[#FCFCFC]">
                  About
                </h2>
                <p
                  className={`mt-2.5 text-[13.5px] leading-relaxed text-[#B8B8C0] ${
                    bioExpanded ? '' : 'line-clamp-4'
                  }`}
                >
                  {artistProfile.bio}
                </p>
                {artistProfile.bio.length > 260 && (
                  <button
                    type="button"
                    onClick={() => setBioExpanded((prev) => !prev)}
                    className="mt-2 text-[12.5px] font-semibold text-[#F06078] hover:underline"
                  >
                    {bioExpanded ? 'Show less' : 'Read more'}
                  </button>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
