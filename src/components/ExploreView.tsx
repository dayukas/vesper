import { useEffect, useMemo, useState } from 'react';
import {
  Cloud,
  Disc3,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Settings2,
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
  jamendoClientId?: string;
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

type OnlineTab = 'audius' | 'jamendo';

export function ExploreView({
  tracks,
  playlists,
  currentTrackId,
  isPlaying,
  likedTrackIds,
  jamendoClientId = '',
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
  const [onlineTab, setOnlineTab] = useState<OnlineTab>('audius');
  const [onlineQuery, setOnlineQuery] = useState(initialOnlineQuery);
  const [onlineResults, setOnlineResults] = useState<Track[]>([]);
  const [livePlaylists, setLivePlaylists] = useState<Playlist[]>([]);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineNote, setOnlineNote] = useState<string | null>(null);
  const [hasSearchedOnline, setHasSearchedOnline] = useState(false);

  const loadAudiusTrending = async () => {
    setOnlineLoading(true);
    setOnlineNote(null);
    const [trackRes, plRes] = await Promise.all([
      onlineStreamingService.fetchAudiusTrending(16),
      onlineStreamingService.fetchAudiusTrendingPlaylists(4),
    ]);
    setOnlineLoading(false);
    setHasSearchedOnline(true);

    const combined: Track[] = [...trackRes.tracks, ...plRes.tracks];
    if (combined.length > 0) {
      onAddOnlineTracks?.(combined);
    }

    if (!trackRes.online) {
      setOnlineNote('Offline or Audius rate-limited — showing your local & sample catalog.');
      setOnlineResults([]);
      setLivePlaylists([]);
      return;
    }

    setOnlineResults(trackRes.tracks);
    setLivePlaylists(plRes.playlists);
    if (trackRes.tracks.length === 0) {
      setOnlineNote('No trending Audius tracks returned right now — showing saved catalog.');
    }
  };

  const runOnlineSearch = async (queryText: string, tab: OnlineTab = onlineTab) => {
    const clean = queryText.trim();
    if (!clean) {
      if (tab === 'audius') {
        await loadAudiusTrending();
      } else {
        setOnlineResults([]);
        setOnlineNote(
          jamendoClientId.trim()
            ? 'Enter a search term to explore Jamendo Creative Commons tracks.'
            : null
        );
      }
      return;
    }

    setOnlineLoading(true);
    setOnlineNote(null);
    setHasSearchedOnline(true);

    if (tab === 'audius') {
      const res = await onlineStreamingService.searchAudiusTracks(clean, 16);
      setOnlineLoading(false);
      if (!res.online) {
        setOnlineNote('Offline or Audius unreachable — falling back to catalog tracks.');
        setOnlineResults([]);
        return;
      }
      setOnlineResults(res.tracks);
      if (res.tracks.length > 0) {
        onAddOnlineTracks?.(res.tracks);
      } else {
        setOnlineNote(`No Audius results for "${clean}".`);
      }
      return;
    }

    const res = await onlineStreamingService.searchJamendoTracks(clean, jamendoClientId, 14);
    setOnlineLoading(false);
    if (!res.configured) {
      setOnlineResults([]);
      setOnlineNote('Add a free Jamendo client_id in Settings to stream Creative Commons tracks.');
      return;
    }
    if (!res.online) {
      setOnlineResults([]);
      setOnlineNote('Offline or Jamendo unreachable — check your client_id or connection.');
      return;
    }
    setOnlineResults(res.tracks);
    if (res.tracks.length > 0) {
      onAddOnlineTracks?.(res.tracks);
    } else {
      setOnlineNote(`No Jamendo tracks found for "${clean}".`);
    }
  };

  useEffect(() => {
    if (initialOnlineQuery.trim()) {
      setOnlineTab('audius');
      setOnlineQuery(initialOnlineQuery);
      void runOnlineSearch(initialOnlineQuery, 'audius');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialOnlineQuery]);

  const genres = useMemo(() => {
    const set = new Set<string>();
    tracks.forEach((t) => {
      if (t.playable && t.source !== 'radio') set.add(t.genre);
    });
    return ['All', ...Array.from(set).sort()];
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
    <div className="mx-auto max-w-[1220px] space-y-8 px-6 py-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[30px] font-bold tracking-tight text-[#FCFCFC]">
            Explore
          </h1>
          <p className="mt-1 text-[14px] text-[#B8B8C0]">
            Stream live Audius drops, Jamendo Creative Commons releases, lossless local masters, and curated playlists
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

      {/* Live Online Discovery Panel */}
      <section
        aria-labelledby="heading-online-discovery"
        className="rounded-2xl border border-[#202024] bg-[#0e0e13] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="heading-online-discovery"
              className="font-display text-[17px] font-semibold text-[#FCFCFC]"
            >
              Live Online Discovery
            </h2>
            <p className="mt-0.5 text-[12.5px] text-[#707070]">
              Direct 320 kbps streams via Audius (no key) and Creative Commons MP3 via Jamendo (optional client_id)
            </p>
          </div>

          <div
            className="flex items-center gap-1 rounded-full border border-[#242428] bg-[#141418] p-1"
            role="tablist"
            aria-label="Online streaming source"
          >
            <button
              type="button"
              role="tab"
              aria-selected={onlineTab === 'audius'}
              onClick={() => {
                setOnlineTab('audius');
                setOnlineResults([]);
                setOnlineNote(null);
                setHasSearchedOnline(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap ${
                onlineTab === 'audius'
                  ? 'bg-[#D01840] text-[#FCFCFC]'
                  : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
              }`}
            >
              <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Audius</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={onlineTab === 'jamendo'}
              onClick={() => {
                setOnlineTab('jamendo');
                setOnlineResults([]);
                setOnlineNote(null);
                setHasSearchedOnline(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap ${
                onlineTab === 'jamendo'
                  ? 'bg-[#D01840] text-[#FCFCFC]'
                  : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
              }`}
            >
              <Disc3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Jamendo</span>
            </button>
          </div>
        </div>

        {onlineTab === 'jamendo' && !jamendoClientId.trim() ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#242428] bg-[#131318] px-4 py-3.5">
            <p className="text-[13px] text-[#B8B8C0]">
              Jamendo API v3 uses a free optional <span className="font-mono text-[#FCFCFC]">client_id</span>. Add yours in Settings to search and stream Creative Commons MP3 tracks.
            </p>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'settings' })}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#242428] px-4 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#D01840]"
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Open Settings</span>
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runOnlineSearch(onlineQuery, onlineTab);
            }}
            className="mt-4 flex flex-wrap items-center gap-2.5"
          >
            <div className="relative min-w-[220px] flex-1">
              <label htmlFor="explore-online-search" className="sr-only">
                Search {onlineTab === 'audius' ? 'Audius' : 'Jamendo'} tracks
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
                placeholder={
                  onlineTab === 'audius'
                    ? 'Search live Audius tracks, artists, or moods...'
                    : 'Search Jamendo Creative Commons tracks...'
                }
                className="h-10 w-full rounded-xl border border-[#28282C] bg-[#16161b] pr-3.5 pl-10 text-[13px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={onlineLoading}
              className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-[#D01840] px-5 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-50"
            >
              {onlineLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{onlineTab === 'audius' ? 'Search Audius' : 'Search Jamendo'}</span>
            </button>

            {onlineTab === 'audius' && (
              <button
                type="button"
                disabled={onlineLoading}
                onClick={() => void loadAudiusTrending()}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[#28282C] bg-[#18181f] px-4 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC] disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Trending</span>
              </button>
            )}
          </form>
        )}

        {onlineNote && (
          <p className="mt-3 text-[12.5px] text-[#B8B8C0]" role="status">
            {onlineNote}
          </p>
        )}

        {onlineTab === 'audius' && livePlaylists.length > 0 && (
          <div className="mt-5">
            <h3 className="mb-3 text-[13px] font-semibold text-[#B8B8C0]">
              Trending Audius playlists
            </h3>
            <div className="grid grid-cols-4 gap-3.5">
              {livePlaylists.map((pl) => {
                const plTracks = pl.trackIds
                  .map((id) => tracks.find((t) => t.id === id))
                  .filter((t): t is Track => Boolean(t && t.playable));
                const firstPlayable = plTracks[0];
                const active = firstPlayable && currentTrackId === firstPlayable.id && isPlaying;
                return (
                  <div
                    key={pl.id}
                    className="group flex flex-col rounded-xl border border-[#202024] bg-[#131318] p-3 transition-colors hover:border-[#2d2d35] hover:bg-[#191922]"
                  >
                    <div className="relative aspect-square w-full overflow-hidden rounded-lg">
                      <Artwork
                        artwork={pl.artwork}
                        alt={pl.name}
                        sizeClass="w-full h-full"
                        roundedClass="rounded-lg"
                      />
                      {firstPlayable && (
                        <button
                          type="button"
                          onClick={() => {
                            if (active) onTogglePlay();
                            else onPlayTrack(firstPlayable, plTracks);
                          }}
                          aria-label={active ? `Pause ${pl.name}` : `Play ${pl.name}`}
                          className="absolute right-2.5 bottom-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] opacity-0 shadow-xl transition-all duration-150 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]"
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
                      {pl.trackIds.length} tracks · Audius
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {hasSearchedOnline && onlineResults.length > 0 && (
          <div className="mt-5">
            <div className="mb-2.5 flex items-baseline justify-between">
              <h3 className="text-[13px] font-semibold text-[#B8B8C0]">
                {onlineQuery.trim()
                  ? `Live ${onlineTab === 'audius' ? 'Audius' : 'Jamendo'} results for "${onlineQuery.trim()}"`
                  : 'Trending on Audius'}
              </h3>
              <span className="font-mono text-[11.5px] text-[#707070] tabular-nums">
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
          onLinkTrack={onLinkTrack}
        />
      </section>
    </div>
  );
}
