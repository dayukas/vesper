import { ArrowRight, ExternalLink, Pause, Play, Radio, Shuffle } from 'lucide-react';
import { HERO_BANNER_IMAGE } from '../data/mockCatalog';
import type { NavRoute, Playlist, Track } from '../types/music';
import { formatCount } from '../utils/formatters';
import { Artwork } from './Artwork';
import { SourceTag } from './SourceTag';

interface HomeViewProps {
  tracks: Track[];
  playlists: Playlist[];
  recentIds: string[];
  currentTrackId: string | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[]) => void;
  onNavigate: (route: NavRoute) => void;
  onOpenSpotify: (track: Track) => void;
}

export function HomeView({
  tracks,
  playlists,
  recentIds,
  currentTrackId,
  isPlaying,
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onNavigate,
  onOpenSpotify,
}: HomeViewProps) {
  const heroTrack = tracks.find((t) => t.id === 'loc-01') ?? tracks[0];
  const heroActive = currentTrackId === heroTrack?.id && isPlaying;

  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const quickPicks = recentIds
    .map((id) => trackById.get(id))
    .filter((t): t is Track => Boolean(t))
    .slice(0, 6);

  const radioStations = tracks.filter((t) => t.source === 'radio').slice(0, 4);
  const audiusTrending = tracks.filter((t) => t.source === 'audius').slice(0, 5);
  const unmatchedTracks = tracks.filter((t) => !t.playable && t.source === 'imported').slice(0, 4);
  const playableCatalog = tracks.filter((t) => t.playable);

  return (
    <div className="mx-auto max-w-[1220px] space-y-8 px-6 py-6 pb-12">
      {/* Hero Banner */}
      {heroTrack && (
        <section
          aria-label="Featured session"
          className="relative min-h-[252px] overflow-hidden rounded-2xl border border-[#202024] bg-[#0c0c10]"
        >
          <img
            src={HERO_BANNER_IMAGE}
            alt="Analog studio synthesizer console lit in deep crimson"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover object-right opacity-85"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(95deg, rgba(7,7,9,0.96) 0%, rgba(7,7,9,0.82) 44%, rgba(7,7,9,0.32) 78%, rgba(7,7,9,0.52) 100%)',
            }}
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full min-h-[252px] flex-col justify-end p-7">
            <div className="max-w-xl">
              <div className="mb-3 flex items-center gap-2.5 text-[13px]">
                <span className="font-semibold text-[#F85038]">Trending</span>
                <span className="text-[#707070]" aria-hidden="true">·</span>
                <span className="text-[#B8B8C0]">{heroTrack.formatLabel}</span>
                <span className="text-[#707070]" aria-hidden="true">·</span>
                <span className="text-[#B8B8C0]">{heroTrack.year}</span>
              </div>

              <h1 className="text-balance font-display text-[36px] leading-[1.12] font-bold tracking-tight text-[#FCFCFC]">
                {heroTrack.title}
              </h1>
              <p className="mt-2.5 max-w-lg text-[14.5px] leading-relaxed text-[#B8B8C0]">
                {heroTrack.artist} — {heroTrack.subtitle ?? 'Lossless nocturnal synth session indexed from your local vault.'}
              </p>

              <div className="mt-6 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    currentTrackId === heroTrack.id
                      ? onTogglePlay()
                      : onPlayTrack(heroTrack, playableCatalog)
                  }
                  className="inline-flex h-11 items-center gap-2.5 rounded-full bg-[#D01840] px-6 text-[14px] font-semibold text-[#FCFCFC] transition-colors duration-150 hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap"
                >
                  {heroActive ? (
                    <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                  )}
                  <span>{heroActive ? 'Pause Session' : 'Play Now'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onSmartShufflePlay(playableCatalog)}
                  className="inline-flex h-11 items-center gap-2 rounded-full border border-[#2d2d34] bg-[#242428]/90 px-5 text-[14px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#2f2f36] whitespace-nowrap"
                >
                  <Shuffle className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
                  <span>Smart Shuffle</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Quick Picks 2-Column Compact Grid */}
      <section aria-labelledby="heading-quick-picks">
        <div className="mb-4 flex items-end justify-between">
          <div>
            <h2 id="heading-quick-picks" className="font-display text-[20px] font-semibold text-[#FCFCFC]">
              Jump back in
            </h2>
            <p className="mt-0.5 text-[13px] text-[#707070]">
              Recent sessions across local files, Audius, and live broadcasts
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate({ view: 'library', sourceFilter: 'all' })}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#B8B8C0] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
          >
            <span>Open Library</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3">
          {quickPicks.map((track) => {
            const isCurrent = currentTrackId === track.id;
            const active = isCurrent && isPlaying;
            return (
              <div
                key={track.id}
                className={`group flex items-center gap-3 rounded-xl border p-2 transition-colors duration-150 ${
                  isCurrent
                    ? 'border-[#3a2028] bg-[#1a1216]'
                    : 'border-[#202024] bg-[#111115] hover:border-[#2d2d34] hover:bg-[#19191f]'
                }`}
              >
                <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg">
                  <Artwork
                    artwork={track.artwork}
                    alt={track.title}
                    sizeClass="w-12 h-12"
                    roundedClass="rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, quickPicks))}
                    aria-label={active ? `Pause ${track.title}` : `Play ${track.title}`}
                    className={`absolute inset-0 flex items-center justify-center bg-black/55 text-[#FCFCFC] transition-opacity ${
                      active
                        ? 'opacity-100'
                        : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                    }`}
                  >
                    {active ? (
                      <Pause className="h-4 w-4 fill-current text-[#F06078]" aria-hidden="true" />
                    ) : (
                      <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <div className="min-w-0 flex-1 pr-1">
                  <button
                    type="button"
                    onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, quickPicks))}
                    className={`block w-full truncate text-left text-[13.5px] font-semibold transition-colors ${
                      isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                    }`}
                  >
                    {track.title}
                  </button>
                  <p className="mt-0.5 truncate text-[12px] text-[#707070]">
                    {track.artist}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Live Radio Row */}
      <section aria-labelledby="heading-live-radio">
        <div className="mb-4 flex items-end justify-between">
          <div>
            <h2 id="heading-live-radio" className="font-display text-[20px] font-semibold text-[#FCFCFC]">
              Live Radio Channels
            </h2>
            <p className="mt-0.5 text-[13px] text-[#707070]">
              Authorized 24/7 independent broadcasts tuned instantly
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate({ view: 'radio' })}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#B8B8C0] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
          >
            <span>All Stations</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-4 gap-4">
          {radioStations.map((station) => {
            const isCurrent = currentTrackId === station.id;
            const active = isCurrent && isPlaying;
            return (
              <div
                key={station.id}
                className="group flex flex-col rounded-2xl border border-[#202024] bg-[#0f0f14] p-3.5 transition-colors hover:border-[#2e2e36] hover:bg-[#16161d]"
              >
                <div className="relative aspect-square w-full overflow-hidden rounded-xl">
                  <Artwork
                    artwork={station.artwork}
                    alt={station.title}
                    sizeClass="w-full h-full"
                    roundedClass="rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      isCurrent ? onTogglePlay() : onPlayTrack(station, radioStations)
                    }
                    aria-label={active ? `Pause ${station.title}` : `Listen to ${station.title}`}
                    className={`absolute right-3 bottom-3 flex h-10 w-10 items-center justify-center rounded-full shadow-xl transition-all duration-150 ${
                      active
                        ? 'bg-[#D01840] text-[#FCFCFC] opacity-100'
                        : 'translate-y-1 bg-[#FCFCFC] text-[#070709] opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#FCFCFC]'
                    }`}
                  >
                    {active ? (
                      <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                    )}
                  </button>
                </div>

                <div className="mt-3.5 flex items-center gap-1.5 text-[11.5px] font-medium text-[#F85038]">
                  <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Live</span>
                  <span className="text-[#707070]" aria-hidden="true">·</span>
                  <span className="font-mono text-[#707070] tabular-nums">
                    {formatCount(station.listeners ?? 0)} listening
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    isCurrent ? onTogglePlay() : onPlayTrack(station, radioStations)
                  }
                  className="mt-1 truncate text-left font-display text-[15px] font-semibold text-[#FCFCFC] hover:text-[#F06078]"
                >
                  {station.title}
                </button>
                <p className="mt-0.5 truncate text-[12.5px] text-[#707070]">
                  {station.artist}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Split Lower Row: Trending on Audius + Playlists & Unmatched Imported */}
      <div className="grid grid-cols-[1.35fr_1fr] gap-8">
        {/* Trending on Audius */}
        <section aria-labelledby="heading-audius-trending">
          <div className="mb-3 flex items-end justify-between">
            <h2 id="heading-audius-trending" className="font-display text-[20px] font-semibold text-[#FCFCFC]">
              Trending on Audius
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'library', sourceFilter: 'audius' })}
              className="text-[13px] font-medium text-[#B8B8C0] hover:text-[#FCFCFC]"
            >
              See all
            </button>
          </div>

          <div className="divide-y divide-[#1a1a20] rounded-2xl border border-[#202024] bg-[#0d0d12] px-2 py-1">
            {audiusTrending.map((track, idx) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              return (
                <div
                  key={track.id}
                  className="group flex items-center gap-3.5 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-[#16161d]"
                >
                  <span className="w-5 text-center font-mono text-[12px] text-[#707070] tabular-nums">
                    {idx + 1}
                  </span>
                  <Artwork
                    artwork={track.artwork}
                    alt={track.album}
                    sizeClass="w-10 h-10"
                    roundedClass="rounded-lg"
                  />
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() =>
                        isCurrent ? onTogglePlay() : onPlayTrack(track, audiusTrending)
                      }
                      className={`block w-full truncate text-left text-[13.5px] font-medium ${
                        isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                      }`}
                    >
                      {track.title}
                    </button>
                    <p className="truncate text-[12px] text-[#707070]">
                      {track.artist} · {formatCount(track.plays)} streams
                    </p>
                  </div>
                  <SourceTag source={track.source} playable={track.playable} />
                  <button
                    type="button"
                    onClick={() =>
                      isCurrent ? onTogglePlay() : onPlayTrack(track, audiusTrending)
                    }
                    aria-label={active ? `Pause ${track.title}` : `Play ${track.title}`}
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                      active
                        ? 'bg-[#D01840] text-[#FCFCFC]'
                        : 'bg-[#242428] text-[#FCFCFC] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#D01840]'
                    }`}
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

        {/* Unmatched Exportify Imports */}
        <section aria-labelledby="heading-unmatched">
          <div className="mb-3 flex items-end justify-between">
            <h2 id="heading-unmatched" className="font-display text-[20px] font-semibold text-[#FCFCFC]">
              Spotify handoff queue
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'library', sourceFilter: 'unmatched' })}
              className="text-[13px] font-medium text-[#B8B8C0] hover:text-[#FCFCFC]"
            >
              Manage
            </button>
          </div>

          <div className="divide-y divide-[#1a1a20] rounded-2xl border border-[#202024] bg-[#0d0d12] px-3 py-1">
            {unmatchedTracks.length === 0 ? (
              <div className="px-2 py-8 text-center text-[13px] text-[#707070]">
                All imported tracks are matched to playable audio sources.
              </div>
            ) : (
              unmatchedTracks.map((track) => (
                <div key={track.id} className="flex items-center gap-3 py-3">
                  <Artwork
                    artwork={track.artwork}
                    alt={track.album}
                    sizeClass="w-10 h-10 opacity-60 grayscale"
                    roundedClass="rounded-lg"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-medium text-[#FCFCFC]">
                      {track.title}
                    </p>
                    <p className="truncate text-[12px] text-[#707070]">
                      {track.artist}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenSpotify(track)}
                    aria-label={`Open ${track.title} in Spotify`}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[#28282C] bg-[#1a1a20] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F85038]/60 hover:bg-[#242428] whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-[#F85038]" aria-hidden="true" />
                    <span>Open</span>
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Quick Playlist Link */}
          {playlists.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate({ view: 'playlist', playlistId: playlists[0].id })}
              className="mt-4 flex w-full items-center justify-between rounded-2xl border border-[#202024] bg-[#111115] px-4 py-3 text-left transition-colors hover:border-[#2e2e36] hover:bg-[#191920]"
            >
              <div className="min-w-0">
                <p className="text-[11.5px] font-medium text-[#F06078]">Featured Playlist</p>
                <p className="truncate font-display text-[15px] font-semibold text-[#FCFCFC]">
                  {playlists[0].name}
                </p>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-[#707070]" aria-hidden="true" />
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
