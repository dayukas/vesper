import { useEffect, useMemo, useState } from 'react';
import {
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Shuffle,
} from 'lucide-react';
import type { NavRoute, Playlist, Track } from '../types/music';
import { formatCount } from '../utils/formatters';
import { onlineStreamingService } from '../services/onlineStreamingService';
import { Artwork } from './Artwork';
import { TrackTable } from './TrackTable';

interface ExploreViewProps {
  tracks: Track[];
  playlists: Playlist[];
  currentTrackId: string | null;
  isPlaying: boolean;
  likedTrackIds: Set<string>;
  initialOnlineQuery?: string;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[]) => void;
  onToggleLike: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onAddOnlineTracks?: (newTracks: Track[]) => void;
  onOpenSpotify: (track: Track) => void;
  onLinkTrack?: (track: Track) => void;
  onNavigate: (route: NavRoute) => void;
}

export function ExploreView({
  tracks,
  playlists,
  currentTrackId,
  isPlaying,
  likedTrackIds,
  initialOnlineQuery = '',
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onToggleLike,
  onPlayNext,
  onAddToPlaylist,
  onAddOnlineTracks,
  onOpenSpotify,
  onLinkTrack,
  onNavigate,
}: ExploreViewProps) {
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [onlineQuery, setOnlineQuery] = useState(initialOnlineQuery);
  const [onlineResults, setOnlineResults] = useState<Track[]>([]);
  const [livePlaylists, setLivePlaylists] = useState<Playlist[]>([]);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineNote, setOnlineNote] = useState<string | null>(null);
  const [hasSearchedOnline, setHasSearchedOnline] = useState(false);
  const [activeSearchLabel, setActiveSearchLabel] = useState('');

  const loadTrending = async () => {
    setOnlineLoading(true);
    setOnlineNote(null);
    setActiveSearchLabel('');
    const res = await onlineStreamingService.fetchTrendingWithFallback(16);
    setOnlineLoading(false);
    setHasSearchedOnline(true);

    if (res.tracks.length > 0) {
      onAddOnlineTracks?.(res.tracks);
    }

    if (!res.online) {
      setOnlineNote('Online streams are temporarily unavailable — showing your local & saved catalog.');
      setOnlineResults([]);
      setLivePlaylists([]);
      return;
    }

    setOnlineResults(res.tracks);
    setLivePlaylists(res.playlists);
    if (res.tracks.length === 0) {
      setOnlineNote('No trending streams returned right now — showing your saved catalog.');
    }
  };

  const runOnlineSearch = async (queryText: string) => {
    const clean = queryText.trim();
    if (!clean) {
      await loadTrending();
      return;
    }

    setOnlineLoading(true);
    setOnlineNote(null);
    setHasSearchedOnline(true);
    setActiveSearchLabel(clean);
    setLivePlaylists([]);

    const res = await onlineStreamingService.searchWithFallback(clean, 16);
    setOnlineLoading(false);

    if (!res.online) {
      setOnlineResults([]);
      setOnlineNote('Online streams are temporarily unavailable — showing your local & saved catalog.');
      return;
    }

    setOnlineResults(res.tracks);
    if (res.tracks.length > 0) {
      onAddOnlineTracks?.(res.tracks);
    } else {
      setOnlineNote(`No live streams found for "${clean}".`);
    }
  };

  useEffect(() => {
    if (initialOnlineQuery.trim()) {
      setOnlineQuery(initialOnlineQuery);
      void runOnlineSearch(initialOnlineQuery);
    } else {
      void loadTrending();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialOnlineQuery]);

  const genres = useMemo(() => {
    const counts = new Map<string, number>();
    const blocked = /\b(christmas|holiday|christian|crda|spoken)\b/i;
    tracks.forEach((t) => {
      if (!t.playable || t.source === 'radio') return;
      const g = (t.genre || '').trim();
      if (!g || g.includes(',') || g.length > 16 || blocked.test(g)) return;
      counts.set(g, (counts.get(g) ?? 0) + 1);
    });
    const ranked = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 10)
      .map(([name]) => name);
    return ['All', ...ranked];
  }, [tracks]);

  const discoverTracks = useMemo(() => {
    return tracks.filter(
      (t) =>
        t.playable &&
        t.source !== 'radio' &&
        (selectedGenre === 'All' || t.genre === selectedGenre)
    );
  }, [tracks, selectedGenre]);

  const curatedPlaylists = playlists.slice(0, 4);

  return (
    <div className="vesper-view-enter mx-auto max-w-[1220px] space-y-8 px-5 py-6 pb-12 xl:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-[28px] font-bold tracking-tight text-[#FCFCFC]">
            Explore
          </h1>
          <p className="mt-1 text-[13.5px] text-[#B8B8C0]">
            Prioritizes full streams (YouTube, Audius, Jamendo, Internet Archive) before Deezer &amp; iTunes previews
          </p>
        </div>

        <button
          type="button"
          onClick={() => onSmartShufflePlay(discoverTracks)}
          disabled={discoverTracks.length === 0}
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-[#28282C] bg-[#1a1a21] px-5 text-[13px] font-medium text-[#FCFCFC] transition-colors hover:border-[#D01840]/60 hover:bg-[#D01840] disabled:opacity-40 whitespace-nowrap"
        >
          <Shuffle className="h-4 w-4" aria-hidden="true" />
          <span>Shuffle Selection</span>
        </button>
      </div>

      {/* Live Online Discovery Panel */}
      <section
        aria-labelledby="heading-online-discovery"
        className="rounded-2xl border border-white/[0.06] bg-gradient-to-b from-[#111117] to-[#0c0c11] p-5"
      >
        <div>
          <h2
            id="heading-online-discovery"
            className="font-display text-[17px] font-semibold text-[#FCFCFC]"
          >
            YouTube Music &amp; Live Discovery
          </h2>
          <p className="mt-0.5 text-[12.5px] text-[#707070]">
            Full-length songs first — automatically cascades Audius, Jamendo, Internet Archive, Deezer, and iTunes as fallbacks
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runOnlineSearch(onlineQuery);
          }}
          className="mt-4 flex flex-wrap items-center gap-2.5"
        >
          <div className="relative min-w-[200px] flex-1">
            <label htmlFor="explore-online-search" className="sr-only">
              Search live tracks
            </label>
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#707070]"
              aria-hidden="true"
            />
            <input
              id="explore-online-search"
              type="search"
              value={onlineQuery}
              onChange={(e) => setOnlineQuery(e.target.value)}
              placeholder="Search mainstream songs on YouTube Music..."
              className="h-10 w-full rounded-xl border border-[#28282C] bg-[#16161b] pr-3.5 pl-10 text-[13px] text-[#FCFCFC] placeholder-[#707070] transition-colors focus:border-[#D01840]/70 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={onlineLoading}
            className="vesper-crimson-glow inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-[#D01840] px-5 text-[13px] font-semibold text-[#FCFCFC] transition-all hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-50 disabled:shadow-none whitespace-nowrap"
          >
            {onlineLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Search</span>
          </button>

          <button
            type="button"
            disabled={onlineLoading}
            onClick={() => void loadTrending()}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[#28282C] bg-[#18181f] px-4 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:border-[#3a3a44] hover:bg-[#242428] hover:text-[#FCFCFC] disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Trending</span>
          </button>
        </form>

        {onlineNote && (
          <p className="mt-3 text-[12.5px] text-[#B8B8C0]" role="status">
            {onlineNote}
          </p>
        )}

        {livePlaylists.length > 0 && (
          <div className="mt-5">
            <h3 className="mb-3 text-[13px] font-semibold text-[#B8B8C0]">
              Trending playlists
            </h3>
            <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
              {livePlaylists.map((pl) => {
                const plTracks = pl.trackIds
                  .map((id) => tracks.find((t) => t.id === id))
                  .filter((t): t is Track => Boolean(t && t.playable));
                const firstPlayable = plTracks[0];
                const active = firstPlayable && currentTrackId === firstPlayable.id && isPlaying;
                return (
                  <div
                    key={pl.id}
                    className="vesper-card-lift group flex flex-col rounded-xl border border-white/[0.06] bg-[#131318] p-3 hover:border-white/[0.12] hover:bg-[#191922]"
                  >
                    <div className="relative aspect-square w-full overflow-hidden rounded-lg">
                      <div className="h-full w-full transition-transform duration-300 group-hover:scale-[1.04]">
                        <Artwork
                          artwork={pl.artwork}
                          alt={pl.name}
                          sizeClass="w-full h-full"
                          roundedClass="rounded-lg"
                        />
                      </div>
                      {firstPlayable && (
                        <button
                          type="button"
                          onClick={() => {
                            if (active) onTogglePlay();
                            else onPlayTrack(firstPlayable, plTracks);
                          }}
                          aria-label={active ? `Pause ${pl.name}` : `Play ${pl.name}`}
                          className="vesper-crimson-glow absolute right-2.5 bottom-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] opacity-0 transition-all duration-150 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]"
                        >
                          {active ? (
                            <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                          ) : (
                            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                          )}
                        </button>
                      )}
                    </div>
                    <p className="mt-2.5 truncate font-display text-[13.5px] font-semibold text-[#FCFCFC]">
                      {pl.name}
                    </p>
                    <p className="mt-0.5 truncate text-[11.5px] text-[#707070]">
                      {pl.trackIds.length} tracks
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {hasSearchedOnline && onlineResults.length > 0 && (
          <div className="mt-5">
            <div className="mb-2.5 flex items-baseline justify-between gap-3">
              <h3 className="truncate text-[13px] font-semibold text-[#B8B8C0]">
                {activeSearchLabel
                  ? `Live results for "${activeSearchLabel}"`
                  : 'Trending now'}
              </h3>
              <span className="shrink-0 font-mono text-[11.5px] text-[#707070] tabular-nums">
                {formatCount(onlineResults.length)} streams
              </span>
            </div>
            <TrackTable
              tracks={onlineResults}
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
          </div>
        )}
      </section>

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
              className={`rounded-full border px-4 py-1.5 text-[12.5px] font-medium transition-all whitespace-nowrap ${
                active
                  ? 'border-[#FCFCFC] bg-[#FCFCFC] text-[#070709]'
                  : 'border-[#242428] bg-[#121216] text-[#B8B8C0] hover:border-[#383840] hover:text-[#FCFCFC]'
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
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {curatedPlaylists.map((pl) => {
            const firstPlayable = tracks.find(
              (t) => pl.trackIds.includes(t.id) && t.playable
            );
            const active = firstPlayable && currentTrackId === firstPlayable.id && isPlaying;
            return (
              <div
                key={pl.id}
                className="vesper-card-lift group flex flex-col rounded-2xl border border-white/[0.06] bg-[#0f0f14] p-3.5 hover:border-white/[0.12] hover:bg-[#17171f]"
              >
                <div className="relative aspect-square w-full overflow-hidden rounded-xl">
                  <div className="h-full w-full transition-transform duration-300 group-hover:scale-[1.04]">
                    <Artwork
                      artwork={pl.artwork}
                      alt={pl.name}
                      sizeClass="w-full h-full"
                      roundedClass="rounded-xl"
                    />
                  </div>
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
                      className="vesper-crimson-glow absolute right-3 bottom-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] opacity-0 transition-all duration-150 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]"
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
          onLinkTrack={onLinkTrack}
        />
      </section>
    </div>
  );
}
