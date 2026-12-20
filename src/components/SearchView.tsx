import { useMemo, useState } from 'react';
import {
  Clock,
  Disc3,
  Heart,
  Loader2,
  Pause,
  Play,
  Plus,
  Search,
  Shuffle,
  User,
  X,
} from 'lucide-react';
import type { AlbumSummary, NavRoute, Playlist, Track } from '../types/music';
import type { UnifiedSearchSnapshot } from '../services/unifiedSearchService';
import { formatDisplayArtist, formatDisplayTitle, formatTime } from '../utils/formatters';
import { Artwork } from './Artwork';
import { SourceTag } from './SourceTag';
import { TrackTable } from './TrackTable';

type SearchTab = 'all' | 'songs' | 'artists' | 'albums' | 'playlists';

interface SearchViewProps {
  query: string;
  snapshot: UnifiedSearchSnapshot | null;
  recentSearches: string[];
  globalHits?: Track[];
  freshReleases: AlbumSummary[];
  freshReleasesLoading?: boolean;
  playlists: Playlist[];
  likedTrackIds: Set<string>;
  currentTrackId: string | null;
  isPlaying: boolean;
  onSelectQuery: (q: string) => void;
  onRemoveRecentSearch: (q: string) => void;
  onClearRecentSearches: () => void;
  onPlayTrack: (track: Track, contextTracks?: Track[], contextLabel?: string) => void;
  onTogglePlay: () => void;
  onToggleLike: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onOpenSpotify: (track: Track) => void;
  onLinkTrack?: (track: Track) => void;
  onOpenAlbum: (album: AlbumSummary) => void;
  onPlayPlaylist?: (playlist: Playlist) => void;
  onNavigate: (route: NavRoute) => void;
  onSaveTrackOffline?: (track: Track) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onDownloadTrackFile?: (track: Track) => void;
  downloadingTrackId?: string | null;
}

const BROWSE_GENRES: Array<{ label: string; query: string; gradient: string }> = [
  { label: 'Electronic', query: 'electronic', gradient: 'from-[#6e1233] to-[#1a0d16]' },
  { label: 'Hip-Hop', query: 'hip hop', gradient: 'from-[#4f1d28] to-[#150f14]' },
  { label: 'Lo-Fi & Chill', query: 'lofi chill', gradient: 'from-[#233247] to-[#0f131b]' },
  { label: 'Synthwave', query: 'synthwave', gradient: 'from-[#5a1a4e] to-[#150d1a]' },
  { label: 'Jazz', query: 'jazz', gradient: 'from-[#4b2d18] to-[#14100d]' },
  { label: 'Ambient', query: 'ambient', gradient: 'from-[#1a3c3c] to-[#0d1416]' },
  { label: 'Indie Rock', query: 'indie rock', gradient: 'from-[#3d212e] to-[#140e12]' },
  { label: 'Rai & Maghreb', query: 'rai', gradient: 'from-[#6b2020] to-[#170f10]' },
];

function ArtistAvatar({
  src,
  alt,
  sizeClass,
  iconClass,
}: {
  src?: string;
  alt: string;
  sizeClass: string;
  iconClass: string;
}) {
  const [broken, setBroken] = useState(false);
  const showImage = Boolean(src) && !broken;
  return (
    <div className={`${sizeClass} overflow-hidden rounded-full bg-[#1a1318] shadow-lg`}>
      {showImage ? (
        <img
          src={src}
          alt={alt}
          className="h-full w-full object-cover"
          loading="lazy"
          onError={() => setBroken(true)}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-[#F06078]">
          <User className={iconClass} aria-hidden="true" />
        </div>
      )}
    </div>
  );
}

export function SearchView({
  query,
  snapshot,
  recentSearches,
  globalHits = [],
  freshReleases,
  freshReleasesLoading = false,
  playlists,
  likedTrackIds,
  currentTrackId,
  isPlaying,
  onSelectQuery,
  onRemoveRecentSearch,
  onClearRecentSearches,
  onPlayTrack,
  onTogglePlay,
  onToggleLike,
  onPlayNext,
  onAddToPlaylist,
  onOpenSpotify,
  onLinkTrack,
  onOpenAlbum,
  onPlayPlaylist,
  onNavigate,
  onSaveTrackOffline,
  onRemoveOfflineTrack,
  onDownloadTrackFile,
  downloadingTrackId = null,
}: SearchViewProps) {
  const [activeTab, setActiveTab] = useState<SearchTab>('all');
  const [fullTracksOnly, setFullTracksOnly] = useState(false);

  const trimmedQuery = query.trim();
  const contextLabel = trimmedQuery ? `Search: ${trimmedQuery}` : 'Search';

  const visibleTracks = useMemo(() => {
    const raw = snapshot?.tracks ?? [];
    if (!fullTracksOnly) return raw;
    return raw.filter((t) => t.playable && !t.isPreview);
  }, [snapshot?.tracks, fullTracksOnly]);

  const previewCount = useMemo(
    () => (snapshot?.tracks ?? []).filter((t) => t.isPreview).length,
    [snapshot?.tracks]
  );

  // Empty-query Browse & Fresh Releases Hub
  if (!trimmedQuery) {
    return (
      <div className="mx-auto max-w-[1220px] space-y-8 px-6 py-6 pb-14">
        <header>
          <h1 className="font-display text-[30px] font-bold tracking-tight text-[#FCFCFC]">
            Search
          </h1>
          <p className="mt-1 text-[13.5px] text-[#808088]">
            Instant search across songs, artists, albums, and your library.
          </p>
        </header>

        {recentSearches.length > 0 && (
          <section aria-labelledby="recent-searches-heading" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="recent-searches-heading"
                className="font-display text-[17px] font-semibold text-[#FCFCFC]"
              >
                Recent searches
              </h2>
              <button
                type="button"
                onClick={onClearRecentSearches}
                className="text-[12px] font-medium text-[#808088] transition-colors hover:text-[#FCFCFC]"
              >
                Clear all
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {recentSearches.map((item) => (
                <div
                  key={item}
                  className="group inline-flex items-center gap-1 rounded-full bg-[#15151b] py-1.5 pr-1.5 pl-3 text-[13px] text-[#d0d0d8] transition-colors hover:bg-[#1f1f27]"
                >
                  <button
                    type="button"
                    onClick={() => onSelectQuery(item)}
                    className="inline-flex items-center gap-2 text-left hover:text-[#FCFCFC]"
                  >
                    <Clock className="h-3.5 w-3.5 text-[#707078]" aria-hidden="true" />
                    <span>{item}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveRecentSearch(item)}
                    aria-label={`Remove ${item} from recent searches`}
                    className="rounded-full p-1 text-[#707078] transition-colors hover:bg-white/10 hover:text-[#FCFCFC]"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {globalHits.length > 0 && (
          <section aria-labelledby="search-global-hits-heading" className="space-y-3.5">
            <div className="flex items-end justify-between gap-2">
              <div>
                <h2
                  id="search-global-hits-heading"
                  className="font-display text-[19px] font-semibold text-[#FCFCFC]"
                >
                  Global Top Hits
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[#7a7a84]">
                  Trending worldwide — plays full tracks automatically
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectQuery('global hits')}
                className="text-[12.5px] font-medium text-[#8a8a94] transition-colors hover:text-[#FCFCFC]"
              >
                See chart
              </button>
            </div>
            <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2">
              {globalHits.slice(0, 8).map((track, idx) => {
                const isCurrent = track.id === currentTrackId;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => {
                      if (isCurrent) onTogglePlay();
                      else onPlayTrack(track, globalHits, 'Global Top Hits');
                    }}
                    className={`group flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
                      isCurrent ? 'bg-[#1d1217]' : 'bg-[#0e0e13] hover:bg-[#17171f]'
                    }`}
                  >
                    <span
                      className={`w-5 shrink-0 text-center font-mono text-[12px] font-semibold tabular-nums ${
                        idx < 3 ? 'text-[#F06078]' : 'text-[#707078]'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md">
                      <Artwork
                        artwork={track.artwork}
                        alt={track.title}
                        sizeClass="w-10 h-10"
                        roundedClass="rounded-md"
                      />
                      <span
                        className={`absolute inset-0 flex items-center justify-center bg-black/55 text-[#FCFCFC] transition-opacity ${
                          isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {isCurrent && isPlaying ? (
                          <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        ) : (
                          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        )}
                      </span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block truncate text-[13.5px] font-medium ${
                          isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                        }`}
                      >
                        {track.title}
                      </span>
                      <span className="block truncate text-[12px] text-[#808088]">{track.artist}</span>
                    </span>
                    <span className="font-mono text-[11.5px] text-[#707078] tabular-nums">
                      {formatTime(track.fullDurationSec ?? track.durationSec)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section aria-labelledby="browse-genres-heading" className="space-y-3.5">
          <h2
            id="browse-genres-heading"
            className="font-display text-[19px] font-semibold text-[#FCFCFC]"
          >
            Browse genres
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {BROWSE_GENRES.map((genre) => (
              <button
                key={genre.label}
                type="button"
                onClick={() => onSelectQuery(genre.query)}
                className={`group relative flex h-[92px] items-end overflow-hidden rounded-xl bg-gradient-to-br ${genre.gradient} p-4 text-left transition-transform duration-150 hover:scale-[1.015]`}
              >
                <span className="font-display text-[17px] font-bold tracking-tight text-[#FCFCFC]">
                  {genre.label}
                </span>
                <Search
                  className="absolute top-3.5 right-3.5 h-5 w-5 text-white/25 transition-colors group-hover:text-white/55"
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
        </section>

        {(freshReleasesLoading || freshReleases.length > 0) && (
          <section aria-labelledby="fresh-releases-heading" className="space-y-3.5">
            <div className="flex items-end justify-between gap-2">
              <div>
                <h2
                  id="fresh-releases-heading"
                  className="font-display text-[19px] font-semibold text-[#FCFCFC]"
                >
                  Fresh Releases
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[#7a7a84]">
                  New albums, EPs, and singles from the past two weeks
                </p>
              </div>
              {freshReleasesLoading && (
                <Loader2 className="h-4 w-4 animate-spin text-[#F06078]" aria-hidden="true" />
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {freshReleases.slice(0, 12).map((alb, idx) => (
                <button
                  key={alb.id}
                  type="button"
                  onClick={() => onOpenAlbum(alb)}
                  className="group flex flex-col rounded-xl bg-[#0e0e13] p-2 text-left transition-colors hover:bg-[#17171f]"
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-lg">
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
                      priority={idx < 6}
                    />
                    <span className="absolute right-2 bottom-2 flex h-8 w-8 translate-y-1.5 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] opacity-0 shadow-lg transition-all duration-150 group-hover:translate-y-0 group-hover:opacity-100">
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    </span>
                  </div>
                  <span className="mt-2 truncate font-display text-[13px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                    {alb.title}
                  </span>
                  <span className="mt-0.5 truncate text-[11.5px] text-[#808088]">
                    {[alb.artist, alb.year].filter(Boolean).join(' · ')}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  const artists = snapshot?.artists ?? [];
  const albums = snapshot?.albums ?? [];
  const matchingPlaylists = snapshot?.playlists ?? [];
  const pendingSources = snapshot?.pendingSources ?? 0;
  const isSearchingMore = pendingSources > 0;
  const offline = snapshot?.offline ?? false;
  const topResult = snapshot?.topResult ?? null;

  const totalMatches =
    visibleTracks.length +
    artists.length +
    albums.length +
    matchingPlaylists.length;

  const tabs: Array<{ id: SearchTab; label: string; count: number }> = [
    { id: 'all', label: 'All', count: totalMatches },
    { id: 'songs', label: 'Songs', count: visibleTracks.length },
    { id: 'artists', label: 'Artists', count: artists.length },
    { id: 'albums', label: 'Albums', count: albums.length },
    { id: 'playlists', label: 'Playlists', count: matchingPlaylists.length },
  ];

  const handlePlayAllVisible = () => {
    const first = visibleTracks.find((t) => t.playable);
    if (!first) return;
    onPlayTrack(first, visibleTracks, contextLabel);
  };

  const handleShuffleVisible = () => {
    const playable = visibleTracks.filter((t) => t.playable);
    if (playable.length === 0) return;
    const shuffled = [...playable];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    onPlayTrack(shuffled[0], shuffled, `${contextLabel} (Shuffle)`);
  };

  const renderTopResultCard = () => {
    if (!topResult) return null;

    if (topResult.kind === 'artist') {
      const artist = topResult.artist;
      const artistTracks = visibleTracks.filter((t) =>
        t.artist.toLowerCase().includes(artist.name.toLowerCase())
      );
      const firstTrack = artistTracks.find((t) => t.playable) ?? visibleTracks.find((t) => t.playable);
      return (
        <div className="group relative flex min-h-[212px] flex-1 flex-col justify-between overflow-hidden rounded-2xl bg-[#101016] p-5 transition-colors hover:bg-[#171720]">
          <button
            type="button"
            onClick={() => onNavigate({ view: 'artist', artistName: artist.name })}
            aria-label={`Open artist ${artist.name}`}
            className="absolute inset-0 z-0 cursor-pointer rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
          />

          <div className="pointer-events-none relative z-10">
            <ArtistAvatar
              src={artist.imageUrl}
              alt={artist.name}
              sizeClass="h-[108px] w-[108px] shadow-xl"
              iconClass="h-11 w-11"
            />
          </div>

          <div className="pointer-events-none relative z-10 mt-5 min-w-0 pr-14">
            <h3 className="truncate font-display text-[28px] font-bold leading-tight tracking-tight text-[#FCFCFC]">
              {artist.name}
            </h3>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-[#9b9ba6]">
              <span className="whitespace-nowrap font-medium text-[#d4d4dc]">Artist</span>
              {artist.genre && <span className="whitespace-nowrap">· {artist.genre}</span>}
              {artist.country && <span className="whitespace-nowrap">· {artist.country}</span>}
            </p>
          </div>

          {firstTrack && (
            <button
              type="button"
              onClick={() =>
                onPlayTrack(firstTrack, artistTracks.length > 0 ? artistTracks : visibleTracks, artist.name)
              }
              aria-label={`Play ${artist.name}`}
              className="absolute right-5 bottom-5 z-20 flex h-12 w-12 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] shadow-[0_8px_24px_rgba(208,24,64,0.45)] transition-transform duration-150 hover:scale-105 hover:bg-[#e01e4a]"
            >
              <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
            </button>
          )}
        </div>
      );
    }

    if (topResult.kind === 'album') {
      const alb = topResult.album;
      return (
        <div className="group relative flex min-h-[212px] flex-1 flex-col justify-between overflow-hidden rounded-2xl bg-[#101016] p-5 transition-colors hover:bg-[#171720]">
          <button
            type="button"
            onClick={() => onOpenAlbum(alb)}
            aria-label={`Open album ${alb.title}`}
            className="absolute inset-0 z-0 cursor-pointer rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
          />
          <div className="pointer-events-none relative z-10 h-[96px] w-[96px] overflow-hidden rounded-xl shadow-xl">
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
              priority
            />
          </div>
          <div className="pointer-events-none relative z-10 mt-5 min-w-0 pr-14">
            <h3 className="truncate font-display text-[26px] font-bold leading-tight tracking-tight text-[#FCFCFC]">
              {alb.title}
            </h3>
            <p className="mt-1.5 truncate text-[13px] text-[#9b9ba6]">
              <span className="font-medium text-[#d4d4dc]">Album</span> · {alb.artist}
              {alb.year ? ` · ${alb.year}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenAlbum(alb)}
            aria-label={`Browse tracks on ${alb.title}`}
            className="absolute right-5 bottom-5 z-20 flex h-12 w-12 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] shadow-[0_8px_24px_rgba(208,24,64,0.45)] transition-transform duration-150 hover:scale-105 hover:bg-[#e01e4a]"
          >
            <Disc3 className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      );
    }

    const tr = topResult.track;
    const isCurrent = tr.id === currentTrackId;
    const showPause = isCurrent && isPlaying;
    return (
      <div className="group relative flex min-h-[212px] flex-1 flex-col justify-between overflow-hidden rounded-2xl bg-[#101016] p-5 transition-colors hover:bg-[#171720]">
        <button
          type="button"
          onClick={() => {
            if (isCurrent) onTogglePlay();
            else onPlayTrack(tr, visibleTracks, contextLabel);
          }}
          aria-label={showPause ? `Pause ${tr.title}` : `Play ${tr.title}`}
          className="absolute inset-0 z-0 cursor-pointer rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
        />
        <div className="pointer-events-none relative z-10 h-[96px] w-[96px] overflow-hidden rounded-xl shadow-xl">
          <Artwork
            artwork={tr.artwork}
            alt={tr.title}
            sizeClass="w-full h-full"
            roundedClass="rounded-xl"
            priority
          />
        </div>
        <div className="pointer-events-none relative z-10 mt-5 min-w-0 pr-14">
          <h3 className="truncate font-display text-[26px] font-bold leading-tight tracking-tight text-[#FCFCFC]">
            {formatDisplayTitle(tr.title, tr.artist)}
          </h3>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-[#9b9ba6]">
            <span className="font-medium text-[#d4d4dc]">
              {tr.isPreview ? 'Preview' : 'Song'}
            </span>
            <span>·</span>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'artist', artistName: tr.artist })}
              className="pointer-events-auto relative z-20 truncate hover:text-[#FCFCFC] hover:underline"
            >
              {formatDisplayArtist(tr.artist)}
            </button>
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (isCurrent) onTogglePlay();
            else onPlayTrack(tr, visibleTracks, contextLabel);
          }}
          aria-label={showPause ? `Pause ${tr.title} track` : `Play ${tr.title} track`}
          className="absolute right-5 bottom-5 z-20 flex h-12 w-12 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] shadow-[0_8px_24px_rgba(208,24,64,0.45)] transition-transform duration-150 hover:scale-105 hover:bg-[#e01e4a]"
        >
          {showPause ? (
            <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
          ) : (
            <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
          )}
        </button>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-[1220px] space-y-6 px-6 py-5 pb-14">
      {/* Header + Subtle Live Stream Status */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate font-display text-[28px] font-bold tracking-tight text-[#FCFCFC]">
            {trimmedQuery}
          </h1>
          <div className="mt-1 flex items-center gap-3 text-[12.5px] text-[#808088]">
            {isSearchingMore ? (
              <span className="inline-flex items-center gap-1.5 text-[#b8b8c0]" role="status">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                <span>Searching music catalogs...</span>
              </span>
            ) : (
              <span className="tabular-nums">
                {totalMatches} {totalMatches === 1 ? 'result' : 'results'}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {previewCount > 0 && (
            <button
              type="button"
              onClick={() => setFullTracksOnly((v) => !v)}
              aria-pressed={fullTracksOnly}
              className={`h-8.5 rounded-full px-3.5 text-[12px] font-medium transition-colors ${
                fullTracksOnly
                  ? 'bg-[#2a151c] text-[#F06078]'
                  : 'bg-[#15151b] text-[#9b9ba6] hover:bg-[#1e1e26] hover:text-[#FCFCFC]'
              }`}
            >
              {fullTracksOnly ? 'Full tracks only' : 'Hide 30s previews'}
            </button>
          )}
          {visibleTracks.some((t) => t.playable) && (
            <>
              <button
                type="button"
                onClick={handleShuffleVisible}
                className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[#18181f] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#24242c]"
              >
                <Shuffle className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                <span>Shuffle</span>
              </button>
              <button
                type="button"
                onClick={handlePlayAllVisible}
                className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e01e4a]"
              >
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Play</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Single Clean Underline Tab Bar */}
      <nav
        aria-label="Search result categories"
        className="flex items-center gap-6 overflow-x-auto border-b border-white/[0.06]"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative shrink-0 pb-3 text-[13.5px] font-medium transition-colors whitespace-nowrap ${
                active ? 'text-[#FCFCFC]' : 'text-[#808088] hover:text-[#d0d0d8]'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count > 0 && (
                <span className="ml-1.5 font-mono text-[11px] text-[#6d6d76] tabular-nums">
                  {tab.count}
                </span>
              )}
              {active && (
                <span className="absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-[#D01840]" />
              )}
            </button>
          );
        })}
      </nav>

      {offline && (
        <p className="rounded-xl bg-[#131318] px-4 py-2.5 text-[12.5px] text-[#B8B8C0]" role="status">
          Online music catalogs are unreachable right now — showing local &amp; cached matches.
        </p>
      )}

      {totalMatches === 0 && !isSearchingMore ? (
        <div className="space-y-7">
          <div className="rounded-2xl bg-[#0e0e13] px-6 py-12 text-center">
            <p className="text-[16px] font-semibold text-[#FCFCFC]">
              No matches for &ldquo;{trimmedQuery}&rdquo;
            </p>
            <p className="mt-1.5 text-[13px] text-[#808088]">
              {fullTracksOnly
                ? 'Try turning off "Full tracks only" or searching with another keyword.'
                : 'Try searching for an artist name, song title, album, or genre.'}
            </p>
          </div>
          {((snapshot?.fallbackHits?.length ?? 0) > 0 || globalHits.length > 0) && (
            <section aria-labelledby="fallback-hits-heading" className="space-y-3">
              <h2
                id="fallback-hits-heading"
                className="font-display text-[19px] font-semibold text-[#FCFCFC]"
              >
                Global Top Hits
              </h2>
              <TrackTable
                tracks={(snapshot?.fallbackHits?.length ? snapshot.fallbackHits : globalHits).slice(0, 10)}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                likedTrackIds={likedTrackIds}
                playlists={playlists}
                onPlayTrack={(track, list) => onPlayTrack(track, list, 'Global Top Hits')}
                onTogglePlay={onTogglePlay}
                onToggleLike={onToggleLike}
                onPlayNext={onPlayNext}
                onAddToPlaylist={onAddToPlaylist}
                onOpenSpotify={onOpenSpotify}
                onLinkTrack={onLinkTrack}
                onSaveTrackOffline={onSaveTrackOffline}
                onRemoveOfflineTrack={onRemoveOfflineTrack}
                onDownloadTrackFile={onDownloadTrackFile}
                downloadingTrackId={downloadingTrackId}
              />
            </section>
          )}
        </div>
      ) : (
        <>
          {/* ALL TAB: Spotify-style Top Result + Top Songs + Artists + Albums + Radio + Playlists */}
          {activeTab === 'all' && (
            <div className="space-y-9">
              {(topResult || visibleTracks.length > 0) && (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                  {topResult && (
                    <section aria-labelledby="top-result-heading" className="flex flex-col lg:col-span-5">
                      <h2
                        id="top-result-heading"
                        className="mb-3 shrink-0 font-display text-[19px] font-semibold text-[#FCFCFC]"
                      >
                        Top result
                      </h2>
                      {renderTopResultCard()}
                    </section>
                  )}

                  {visibleTracks.length > 0 && (
                    <section
                      aria-labelledby="top-songs-heading"
                      className={topResult ? 'lg:col-span-7' : 'lg:col-span-12'}
                    >
                      <div className="mb-3 flex items-center justify-between">
                        <h2
                          id="top-songs-heading"
                          className="font-display text-[19px] font-semibold text-[#FCFCFC]"
                        >
                          Songs
                        </h2>
                        {visibleTracks.length > 5 && (
                          <button
                            type="button"
                            onClick={() => setActiveTab('songs')}
                            className="text-[12.5px] font-medium text-[#8a8a94] hover:text-[#FCFCFC]"
                          >
                            Show all
                          </button>
                        )}
                      </div>
                      <div className="space-y-0.5">
                        {visibleTracks.slice(0, 5).map((track) => {
                          const isCurrent = track.id === currentTrackId;
                          const liked = likedTrackIds.has(track.id);
                          return (
                            <div
                              key={track.id}
                              className={`group relative flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors ${
                                isCurrent ? 'bg-[#1d1217]' : 'hover:bg-white/[0.04]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  if (isCurrent) onTogglePlay();
                                  else onPlayTrack(track, visibleTracks, contextLabel);
                                }}
                                aria-label={
                                  isCurrent && isPlaying
                                    ? `Pause ${formatDisplayTitle(track.title, track.artist)}`
                                    : `Play ${formatDisplayTitle(track.title, track.artist)}`
                                }
                                className="absolute inset-0 z-0 cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                              />

                              <div className="pointer-events-none relative z-10 h-11 w-11 shrink-0 overflow-hidden rounded-md">
                                <Artwork
                                  artwork={track.artwork}
                                  alt={track.title}
                                  sizeClass="w-11 h-11"
                                  roundedClass="rounded-md"
                                  priority
                                  targetPx={200}
                                />
                                <span
                                  className={`absolute inset-0 flex items-center justify-center bg-black/50 text-[#FCFCFC] transition-opacity ${
                                    isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                                  }`}
                                >
                                  {isCurrent && isPlaying ? (
                                    <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                                  ) : (
                                    <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                                  )}
                                </span>
                              </div>

                              <div className="pointer-events-none relative z-10 min-w-0 flex-1">
                                <p
                                  className={`truncate text-[14px] font-medium ${
                                    isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                                  }`}
                                >
                                  {formatDisplayTitle(track.title, track.artist)}
                                </p>
                                <div className="mt-0.5 flex items-center gap-2 text-[12px] text-[#858590]">
                                  <button
                                    type="button"
                                    onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                                    className="pointer-events-auto relative z-20 truncate hover:text-[#FCFCFC] hover:underline"
                                  >
                                    {formatDisplayArtist(track.artist)}
                                  </button>
                                  {track.isPreview && (
                                    <span className="shrink-0 text-[10.5px] text-[#F06078]/85">
                                      30s preview
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="pointer-events-none relative z-10 hidden items-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 sm:flex">
                                <SourceTag source={track.source} playable={track.playable} className="mr-3 text-[11px]" />
                              </div>

                              <div className="relative z-20 flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => onToggleLike(track.id)}
                                  aria-label={liked ? `Unlike ${track.title}` : `Like ${track.title}`}
                                  className={`rounded-full p-1.5 transition-opacity ${
                                    liked
                                      ? 'text-[#F06078] opacity-100'
                                      : 'text-[#808088] opacity-0 hover:text-[#FCFCFC] group-hover:opacity-100 focus-visible:opacity-100'
                                  }`}
                                >
                                  <Heart className={`h-3.5 w-3.5 ${liked ? 'fill-current' : ''}`} aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onPlayNext(track.id)}
                                  aria-label={`Play ${track.title} next`}
                                  title="Play next"
                                  className="rounded-full p-1.5 text-[#808088] opacity-0 transition-opacity hover:text-[#FCFCFC] group-hover:opacity-100 focus-visible:opacity-100"
                                >
                                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <span className="pointer-events-none w-10 text-right font-mono text-[12px] text-[#808088] tabular-nums">
                                  {formatTime(track.durationSec)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </div>
              )}

              {artists.length > 0 && (
                <section aria-labelledby="search-artists-heading">
                  <div className="mb-3.5 flex items-center justify-between">
                    <h2
                      id="search-artists-heading"
                      className="font-display text-[19px] font-semibold text-[#FCFCFC]"
                    >
                      Artists
                    </h2>
                    {artists.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('artists')}
                        className="text-[12.5px] font-medium text-[#8a8a94] hover:text-[#FCFCFC]"
                      >
                        Show all
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    {artists.slice(0, 6).map((artist) => (
                      <button
                        key={artist.name}
                        type="button"
                        onClick={() => onNavigate({ view: 'artist', artistName: artist.name })}
                        className="group flex flex-col items-center rounded-xl bg-[#0e0e13] p-3 text-center transition-colors hover:bg-[#17171f]"
                      >
                        <ArtistAvatar
                          src={artist.imageUrl}
                          alt={artist.name}
                          sizeClass="h-[96px] w-[96px]"
                          iconClass="h-8 w-8"
                        />
                        <span className="mt-2.5 w-full truncate font-display text-[13.5px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                          {artist.name}
                        </span>
                        <span className="mt-0.5 text-[11.5px] text-[#808088]">Artist</span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {albums.length > 0 && (
                <section aria-labelledby="search-albums-heading">
                  <div className="mb-3.5 flex items-center justify-between">
                    <h2
                      id="search-albums-heading"
                      className="font-display text-[19px] font-semibold text-[#FCFCFC]"
                    >
                      Albums
                    </h2>
                    {albums.length > 6 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('albums')}
                        className="text-[12.5px] font-medium text-[#8a8a94] hover:text-[#FCFCFC]"
                      >
                        Show all
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    {albums.slice(0, 6).map((alb) => (
                      <button
                        key={alb.id}
                        type="button"
                        onClick={() => onOpenAlbum(alb)}
                        className="group flex flex-col rounded-xl bg-[#0e0e13] p-2 text-left transition-colors hover:bg-[#17171f]"
                      >
                        <div className="relative aspect-square w-full overflow-hidden rounded-lg">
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
                          <span className="absolute right-2 bottom-2 flex h-8 w-8 translate-y-1.5 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] opacity-0 shadow-lg transition-all duration-150 group-hover:translate-y-0 group-hover:opacity-100">
                            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                          </span>
                        </div>
                        <span className="mt-2 truncate font-display text-[13px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                          {alb.title}
                        </span>
                        <span className="mt-0.5 truncate text-[11.5px] text-[#808088]">
                          {[alb.artist, alb.year].filter(Boolean).join(' · ')}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {matchingPlaylists.length > 0 && (
                <section aria-labelledby="search-playlists-heading">
                  <h2
                    id="search-playlists-heading"
                    className="mb-3.5 font-display text-[19px] font-semibold text-[#FCFCFC]"
                  >
                    Playlists
                  </h2>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    {matchingPlaylists.map((pl) => (
                      <div
                        key={pl.id}
                        className="vesper-card-lift group relative flex flex-col rounded-xl bg-[#0e0e13] p-2 transition-colors hover:bg-[#17171f]"
                      >
                        <button
                          type="button"
                          onClick={() => onNavigate({ view: 'playlist', playlistId: pl.id })}
                          className="flex flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F06078]"
                        >
                          <Artwork
                            artwork={pl.artwork}
                            alt={pl.name}
                            sizeClass="w-full aspect-square"
                            roundedClass="rounded-lg"
                          />
                          <span className="mt-2 truncate font-display text-[13px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                            {pl.name}
                          </span>
                          <span className="mt-0.5 text-[11.5px] text-[#808088] tabular-nums">
                            {pl.trackIds.length} tracks
                          </span>
                        </button>
                        {onPlayPlaylist && pl.trackIds.length > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onPlayPlaylist(pl);
                            }}
                            aria-label={`Play ${pl.name}`}
                            className="vesper-crimson-glow absolute right-3.5 bottom-[54px] z-10 flex h-8 w-8 translate-y-1 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] opacity-0 transition-all duration-150 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]"
                          >
                            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* SONGS TAB */}
          {activeTab === 'songs' && (
            <section aria-label="Matching songs">
              {visibleTracks.length === 0 ? (
                <p className="py-12 text-center text-[13.5px] text-[#808088]">
                  No matching songs yet.
                </p>
              ) : (
                <TrackTable
                  tracks={visibleTracks}
                  currentTrackId={currentTrackId}
                  isPlaying={isPlaying}
                  likedTrackIds={likedTrackIds}
                  playlists={playlists}
                  onPlayTrack={(track, list) => onPlayTrack(track, list, contextLabel)}
                  onTogglePlay={onTogglePlay}
                  onToggleLike={onToggleLike}
                  onPlayNext={onPlayNext}
                  onAddToPlaylist={onAddToPlaylist}
                  onOpenSpotify={onOpenSpotify}
                  onLinkTrack={onLinkTrack}
                  onSaveTrackOffline={onSaveTrackOffline}
                  onRemoveOfflineTrack={onRemoveOfflineTrack}
                  onDownloadTrackFile={onDownloadTrackFile}
                  downloadingTrackId={downloadingTrackId}
                />
              )}
            </section>
          )}

          {/* ARTISTS TAB */}
          {activeTab === 'artists' && (
            <section aria-label="Matching artists">
              {artists.length === 0 ? (
                <p className="py-12 text-center text-[13.5px] text-[#808088]">No matching artists.</p>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  {artists.map((artist) => (
                    <button
                      key={artist.name}
                      type="button"
                      onClick={() => onNavigate({ view: 'artist', artistName: artist.name })}
                      className="group flex flex-col items-center rounded-xl bg-[#0e0e13] p-3.5 text-center transition-colors hover:bg-[#17171f]"
                    >
                      <ArtistAvatar
                        src={artist.imageUrl}
                        alt={artist.name}
                        sizeClass="h-[104px] w-[104px]"
                        iconClass="h-9 w-9"
                      />
                      <span className="mt-2.5 w-full truncate font-display text-[13.5px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                        {artist.name}
                      </span>
                      <span className="mt-0.5 truncate text-[11.5px] text-[#808088]">
                        {artist.genre || 'Artist'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* ALBUMS TAB */}
          {activeTab === 'albums' && (
            <section aria-label="Matching albums">
              {albums.length === 0 ? (
                <p className="py-12 text-center text-[13.5px] text-[#808088]">No matching albums.</p>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  {albums.map((alb) => (
                    <button
                      key={alb.id}
                      type="button"
                      onClick={() => onOpenAlbum(alb)}
                      className="group flex flex-col rounded-xl bg-[#0e0e13] p-2 text-left transition-colors hover:bg-[#17171f]"
                    >
                      <div className="relative aspect-square w-full overflow-hidden rounded-lg">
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
                        <span className="absolute right-2 bottom-2 flex h-8 w-8 translate-y-1.5 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] opacity-0 shadow-lg transition-all duration-150 group-hover:translate-y-0 group-hover:opacity-100">
                          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        </span>
                      </div>
                      <span className="mt-2 truncate font-display text-[13px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                        {alb.title}
                      </span>
                      <span className="mt-0.5 truncate text-[11.5px] text-[#808088]">
                        {[alb.artist, alb.year].filter(Boolean).join(' · ')}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* PLAYLISTS TAB */}
          {activeTab === 'playlists' && (
            <section aria-label="Matching playlists">
              {matchingPlaylists.length === 0 ? (
                <p className="py-12 text-center text-[13.5px] text-[#808088]">No matching playlists.</p>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  {matchingPlaylists.map((pl) => (
                    <div
                      key={pl.id}
                      className="vesper-card-lift group relative flex flex-col rounded-xl bg-[#0e0e13] p-2 transition-colors hover:bg-[#17171f]"
                    >
                      <button
                        type="button"
                        onClick={() => onNavigate({ view: 'playlist', playlistId: pl.id })}
                        className="flex flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F06078]"
                      >
                        <Artwork
                          artwork={pl.artwork}
                          alt={pl.name}
                          sizeClass="w-full aspect-square"
                          roundedClass="rounded-lg"
                        />
                        <span className="mt-2 truncate font-display text-[13px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                          {pl.name}
                        </span>
                        <span className="mt-0.5 text-[11.5px] text-[#808088] tabular-nums">
                          {pl.trackIds.length} tracks
                        </span>
                      </button>
                      {onPlayPlaylist && pl.trackIds.length > 0 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPlayPlaylist(pl);
                          }}
                          aria-label={`Play ${pl.name}`}
                          className="vesper-crimson-glow absolute right-3.5 bottom-[54px] z-10 flex h-8 w-8 translate-y-1 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] opacity-0 transition-all duration-150 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]"
                        >
                          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
