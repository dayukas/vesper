import { useMemo, useState } from 'react';
import { ArrowRight, ExternalLink, Pause, Play, Shuffle } from 'lucide-react';
import { HERO_BANNER_IMAGE } from '../data/mockCatalog';
import type { NavRoute, Playlist, Track } from '../types/music';
import { formatCount } from '../utils/formatters';
import { buildDailyMixes, filterTracksByMood, MOOD_TABS, type MoodId } from '../utils/mixGenerator';
import { Artwork } from './Artwork';
import { SourceTag } from './SourceTag';

const POPULAR_ARTISTS = [
  'The Weeknd',
  'Daft Punk',
  'Tame Impala',
  'SZA',
  'Billie Eilish',
  'Frank Ocean',
  'Fred again..',
  'Drake',
];

interface HomeViewProps {
  tracks: Track[];
  playlists: Playlist[];
  recentIds: string[];
  likedTrackIds?: Set<string>;
  currentTrackId: string | null;
  isPlaying: boolean;
  liveStatus?: 'loading' | 'online' | 'offline';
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
  likedTrackIds = new Set(),
  currentTrackId,
  isPlaying,
  liveStatus = 'loading',
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onNavigate,
  onOpenSpotify,
}: HomeViewProps) {
  const [selectedMood, setSelectedMood] = useState<MoodId>('all');

  const liveYouTubeTracks = useMemo(
    () => tracks.filter((t) => t.source === 'youtube' && t.playable && Boolean(t.youtubeVideoId)),
    [tracks]
  );
  const liveAudiusTracks = useMemo(
    () => tracks.filter((t) => t.id.startsWith('aud-live-') && t.streamUrl),
    [tracks]
  );
  const topChartTracks = useMemo(
    () => tracks.filter((t) => t.id.startsWith('itv-chart-') && t.streamUrl).slice(0, 6),
    [tracks]
  );

  const liveJamendoTracks = useMemo(
    () => tracks.filter((t) => t.source === 'jamendo' && t.playable && t.streamUrl),
    [tracks]
  );

  // Showcase the top trending full-length YouTube Music song when live,
  // falling back cleanly to the curated studio session offline.
  const heroTrack =
    liveYouTubeTracks[0] ??
    tracks.find((t) => t.id === 'loc-01') ??
    tracks.find((t) => t.source === 'local' && t.playable) ??
    liveJamendoTracks[0] ??
    liveAudiusTracks[0] ??
    tracks[0];
  const heroActive = currentTrackId === heroTrack?.id && isPlaying;
  const heroIsYouTube = Boolean(heroTrack?.source === 'youtube' && heroTrack.youtubeVideoId);
  const heroIsLiveAudius = Boolean(heroTrack?.id.startsWith('aud-live-') && heroTrack.streamUrl);
  const heroIsPreview = Boolean(heroTrack?.isPreview);

  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const recentTracks = recentIds
    .map((id) => trackById.get(id))
    .filter((t): t is Track => Boolean(t));
  const quickPicks = (
    recentTracks.length > 0
      ? recentTracks
      : [...liveYouTubeTracks.slice(0, 4), ...liveJamendoTracks.slice(0, 2), ...liveAudiusTracks.slice(0, 2)]
  ).slice(0, 6);

  const dailyMixes = useMemo(() => buildDailyMixes(tracks, likedTrackIds), [tracks, likedTrackIds]);
  const moodTracks = useMemo(() => filterTracksByMood(tracks, selectedMood).slice(0, 8), [tracks, selectedMood]);

  const audiusTrending = [
    ...tracks.filter((t) => t.source === 'audius' && !t.id.startsWith('aud-live-')),
    ...liveAudiusTracks,
  ].slice(0, 6);
  const unmatchedTracks = tracks.filter((t) => !t.playable && t.source === 'imported').slice(0, 4);
  const playableCatalog = useMemo(() => {
    const ytFull = tracks.filter((t) => t.playable && t.source === 'youtube' && Boolean(t.youtubeVideoId));
    const fullReal = tracks.filter((t) => t.playable && t.source !== 'youtube' && (t.streamUrl || t.blobUrl) && !t.isPreview && !t.isLive);
    const localCurated = tracks.filter((t) => t.playable && t.source !== 'youtube' && !t.streamUrl && !t.blobUrl && !t.isLive);
    const previews = tracks.filter((t) => t.playable && t.streamUrl && t.isPreview);
    return [...ytFull, ...fullReal, ...localCurated, ...previews];
  }, [tracks]);

  const heroImageUrl = (heroIsYouTube && heroTrack?.artwork.imageUrl) ? heroTrack.artwork.imageUrl : HERO_BANNER_IMAGE;
  const heroBadge = heroIsYouTube
    ? 'YouTube Music · Full Song'
    : heroIsLiveAudius
    ? 'Live · 320 kbps'
    : heroIsPreview
    ? 'Chart Preview · 30s'
    : 'Featured';

  return (
    <div className="vesper-view-enter mx-auto max-w-[1220px] space-y-8 px-5 py-6 pb-12 xl:px-6">
      {/* Hero Banner */}
      {heroTrack && (
        <section
          aria-label="Featured session"
          className="group relative min-h-[252px] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0c0c10] shadow-[0_24px_60px_-24px_rgba(0,0,0,0.9)]"
        >
          <img
            src={heroImageUrl}
            alt={heroTrack.artwork.imageUrl ? `${heroTrack.title} cover art` : 'Analog studio synthesizer console lit in deep crimson'}
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover object-center opacity-80 transition-transform duration-700 ease-out group-hover:scale-[1.03]"
          />
          <div
            className="vesper-hero-glow pointer-events-none absolute -top-24 right-8 h-72 w-72 rounded-full bg-[#D01840]/22 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(95deg, rgba(7,7,9,0.97) 0%, rgba(7,7,9,0.85) 45%, rgba(7,7,9,0.34) 80%, rgba(7,7,9,0.6) 100%)',
            }}
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full min-h-[252px] flex-col justify-end p-6 lg:p-8">
            <div className="max-w-xl">
              <div className="mb-3 flex flex-wrap items-center gap-2 text-[12.5px]">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F85038]/30 bg-[#F85038]/10 px-2.5 py-0.5 font-semibold text-[#F85038]">
                  <span className="vesper-live-dot h-1.5 w-1.5 rounded-full bg-[#F85038]" aria-hidden="true" />
                  <span>{heroBadge}</span>
                </span>
                <span className="text-[#707070]" aria-hidden="true">·</span>
                <span className="text-[#B8B8C0]">{heroTrack.formatLabel}</span>
                {heroTrack.year && (
                  <>
                    <span className="text-[#707070]" aria-hidden="true">·</span>
                    <span className="text-[#B8B8C0]">{heroTrack.year}</span>
                  </>
                )}
                {liveStatus === 'loading' && (
                  <>
                    <span className="text-[#707070]" aria-hidden="true">·</span>
                    <span className="text-[#707070]">Loading live streams…</span>
                  </>
                )}
                {liveStatus === 'offline' && (
                  <>
                    <span className="text-[#707070]" aria-hidden="true">·</span>
                    <span className="text-[#707070]">Offline — local library</span>
                  </>
                )}
              </div>

              <h1 className="text-balance font-display text-[32px] leading-[1.1] font-bold tracking-tight text-[#FCFCFC] lg:text-[38px]">
                {heroTrack.title}
              </h1>
              <p className="mt-2.5 max-w-lg text-[14.5px] leading-relaxed text-[#B8B8C0]">
                {heroTrack.artist} —{' '}
                {heroIsYouTube
                  ? 'Trending full-length song streaming live via YouTube Music with synced transport controls.'
                  : heroIsLiveAudius
                  ? 'Full-length stream from Audius, playable instantly with real-time EQ.'
                  : heroIsPreview
                  ? 'Trending chart release with an official 30-second preview stream.'
                  : heroTrack.subtitle ?? 'Lossless nocturnal synth session indexed from your local vault.'}
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    currentTrackId === heroTrack.id
                      ? onTogglePlay()
                      : onPlayTrack(heroTrack, playableCatalog)
                  }
                  className="vesper-crimson-glow inline-flex h-11 items-center gap-2.5 rounded-full bg-[#D01840] px-6 text-[14px] font-semibold text-[#FCFCFC] transition-all duration-150 hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap"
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
                  className="inline-flex h-11 items-center gap-2 rounded-full border border-white/[0.12] bg-[#1d1d24]/80 px-5 text-[14px] font-medium text-[#FCFCFC] backdrop-blur-md transition-colors hover:border-white/[0.2] hover:bg-[#2a2a33] whitespace-nowrap"
                >
                  <Shuffle className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
                  <span>Smart Shuffle</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      )}


      {/* Trending on YouTube Music (Primary Full-Length Source) */}
      {liveYouTubeTracks.length > 0 && (
        <section aria-labelledby="heading-youtube-trending">
          <div className="mb-4 flex items-end justify-between">
            <div>
              <h2 id="heading-youtube-trending" className="font-display text-[20px] font-semibold text-[#FCFCFC]">
                Trending on YouTube Music
              </h2>
              <p className="mt-0.5 text-[13px] text-[#707070]">
                Full-length official mainstream tracks streaming live right inside Vesper
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'library', sourceFilter: 'youtube' })}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#B8B8C0] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <span>All YouTube</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {liveYouTubeTracks.slice(0, 8).map((track) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              return (
                <div
                  key={track.id}
                  className="vesper-card-lift group flex flex-col rounded-2xl border border-white/[0.06] bg-[#0f0f14] p-3.5 hover:border-[#D01840]/35 hover:bg-[#16161e]"
                >
                  <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-[#16161b]">
                    <div className="h-full w-full transition-transform duration-300 group-hover:scale-[1.04]">
                      <Artwork
                        artwork={track.artwork}
                        alt={track.title}
                        sizeClass="w-full h-full"
                        roundedClass="rounded-xl"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, liveYouTubeTracks))}
                      aria-label={active ? `Pause ${track.title}` : `Play ${track.title}`}
                      className={`vesper-crimson-glow absolute right-2.5 bottom-2.5 flex h-9 w-9 items-center justify-center rounded-full transition-all duration-150 ${
                        active
                          ? 'bg-[#D01840] text-[#FCFCFC] opacity-100'
                          : 'translate-y-1 bg-[#D01840] text-[#FCFCFC] opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]'
                      }`}
                    >
                      {active ? (
                        <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, liveYouTubeTracks))}
                    className={`mt-3 truncate text-left font-display text-[14px] font-semibold hover:text-[#F06078] ${
                      isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                    }`}
                  >
                    {track.title}
                  </button>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                      className="min-w-0 truncate text-left text-[12px] text-[#707070] hover:text-[#B8B8C0]"
                    >
                      {track.artist}
                    </button>
                    <SourceTag source={track.source} playable={track.playable} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Daily Mixes Shelf */}
      {dailyMixes.length > 0 && (
        <section aria-labelledby="heading-daily-mixes">
          <div className="mb-4 flex items-end justify-between">
            <div>
              <h2 id="heading-daily-mixes" className="font-display text-[20px] font-semibold text-[#FCFCFC]">
                Daily Mixes
              </h2>
              <p className="mt-0.5 text-[13px] text-[#707070]">
                Full-length YouTube Music hits blended with live streams, favorites, and your library
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'explore' })}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#B8B8C0] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <span>Discover more</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {dailyMixes.map((mix) => {
              const isMixCurrent = mix.tracks.some((t) => t.id === currentTrackId);
              const active = isMixCurrent && isPlaying;
              return (
                <div
                  key={mix.id}
                  className="vesper-card-lift group flex flex-col rounded-2xl border border-white/[0.06] bg-[#0f0f14] p-3.5 hover:border-white/[0.12] hover:bg-[#16161e]"
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-xl">
                    <div className="h-full w-full transition-transform duration-300 group-hover:scale-[1.04]">
                      <Artwork
                        artwork={mix.artwork}
                        alt={mix.title}
                        sizeClass="w-full h-full"
                        roundedClass="rounded-xl"
                      />
                    </div>
                    <span className="absolute top-2.5 left-2.5 rounded-full border border-white/[0.1] bg-black/65 px-2.5 py-0.5 text-[11px] font-semibold text-[#FCFCFC] backdrop-blur-sm">
                      {mix.accentLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (active) onTogglePlay();
                        else onPlayTrack(mix.tracks[0], mix.tracks);
                      }}
                      aria-label={active ? `Pause ${mix.title}` : `Play ${mix.title}`}
                      className={`vesper-crimson-glow absolute right-3 bottom-3 flex h-10 w-10 items-center justify-center rounded-full transition-all duration-150 ${
                        active
                          ? 'bg-[#D01840] text-[#FCFCFC] opacity-100'
                          : 'translate-y-1 bg-[#D01840] text-[#FCFCFC] opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]'
                      }`}
                    >
                      {active ? (
                        <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onPlayTrack(mix.tracks[0], mix.tracks)}
                    className="mt-3 truncate text-left font-display text-[15px] font-semibold text-[#FCFCFC] hover:text-[#F06078]"
                  >
                    {mix.title}
                  </button>
                  <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-[#707070]">
                    {mix.subtitle}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Top Charts Now (Real Mainstream 30s Previews) */}
      {topChartTracks.length > 0 && (
        <section aria-labelledby="heading-top-charts">
          <div className="mb-4 flex items-end justify-between">
            <div>
              <h2 id="heading-top-charts" className="font-display text-[20px] font-semibold text-[#FCFCFC]">
                Top Charts Now
              </h2>
              <p className="mt-0.5 text-[13px] text-[#707070]">
                Live mainstream chart hits with official 30-second audio previews — no login required
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'library', sourceFilter: 'preview' })}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#B8B8C0] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <span>All Previews</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {topChartTracks.map((track, idx) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              return (
                <div
                  key={track.id}
                  className={`group flex items-center gap-3 rounded-xl border p-2.5 transition-colors ${
                    isCurrent
                      ? 'border-[#3a2028] bg-[#1a1216]'
                      : 'border-[#202024] bg-[#0f0f14] hover:border-[#2e2e36] hover:bg-[#17171f]'
                  }`}
                >
                  <span className="w-4 shrink-0 text-center font-mono text-[12px] text-[#707070] tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg">
                    <Artwork
                      artwork={track.artwork}
                      alt={track.title}
                      sizeClass="w-12 h-12"
                      roundedClass="rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, topChartTracks))}
                      aria-label={active ? `Pause ${track.title}` : `Play preview of ${track.title}`}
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
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, topChartTracks))}
                      className={`block w-full truncate text-left text-[13.5px] font-semibold ${
                        isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                      }`}
                    >
                      {track.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                      className="block max-w-full truncate text-left text-[12px] text-[#707070] hover:text-[#B8B8C0]"
                    >
                      {track.artist}
                    </button>
                  </div>
                  <SourceTag source={track.source} playable={track.playable} />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Mood Shelves */}
      <section aria-labelledby="heading-mood-shelves">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="heading-mood-shelves" className="font-display text-[20px] font-semibold text-[#FCFCFC]">
              Mood Shelves
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter tracks by mood">
            {MOOD_TABS.map((mood) => {
              const active = selectedMood === mood.id;
              return (
                <button
                  key={mood.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedMood(mood.id)}
                  className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#FCFCFC] text-[#070709]'
                      : 'border border-[#242428] bg-[#111115] text-[#B8B8C0] hover:border-[#34343c] hover:text-[#FCFCFC]'
                  }`}
                >
                  {mood.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {moodTracks.map((track) => {
            const isCurrent = currentTrackId === track.id;
            const active = isCurrent && isPlaying;
            return (
              <div
                key={track.id}
                className={`group flex items-center gap-3 rounded-xl border p-2.5 transition-colors ${
                  isCurrent
                    ? 'border-[#3a2028] bg-[#1a1216]'
                    : 'border-[#202024] bg-[#101015] hover:border-[#2d2d34] hover:bg-[#17171f]'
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
                    onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, moodTracks))}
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
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, moodTracks))}
                    className={`block w-full truncate text-left text-[13px] font-semibold ${
                      isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                    }`}
                  >
                    {track.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                    className="block max-w-full truncate text-left text-[11.5px] text-[#707070] hover:text-[#B8B8C0]"
                  >
                    {track.artist}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Quick Picks Compact Grid */}
      {quickPicks.length > 0 && (
        <section aria-labelledby="heading-quick-picks">
          <div className="mb-3.5 flex items-end justify-between">
            <div>
              <h2 id="heading-quick-picks" className="font-display text-[20px] font-semibold text-[#FCFCFC]">
                Jump back in
              </h2>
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

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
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
                    <button
                      type="button"
                      onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                      className="mt-0.5 block max-w-full truncate text-left text-[12px] text-[#707070] hover:text-[#B8B8C0]"
                    >
                      {track.artist}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Popular Artists */}
      <section aria-labelledby="heading-popular-artists">
        <div className="mb-3 flex items-end justify-between">
          <div>
            <h2 id="heading-popular-artists" className="font-display text-[20px] font-semibold text-[#FCFCFC]">
              Explore Artists
            </h2>
            <p className="mt-0.5 text-[13px] text-[#707070]">
              Jump into real albums, covers, synced lyrics, and free streams or 30s previews — no subscription needed
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate({ view: 'explore' })}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#B8B8C0] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
          >
            <span>Explore All</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {POPULAR_ARTISTS.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => onNavigate({ view: 'artist', artistName: name })}
              className="rounded-full border border-[#242428] bg-[#111115] px-4 py-2 text-[13px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F06078]/60 hover:bg-[#1a1317] hover:text-[#F06078]"
            >
              {name}
            </button>
          ))}
        </div>
      </section>

      {/* Popular on Jamendo (Full-length Creative Commons MP3s) */}
      {liveJamendoTracks.length > 0 && (
        <section aria-labelledby="heading-jamendo-popular">
          <div className="mb-4 flex items-end justify-between">
            <div>
              <h2 id="heading-jamendo-popular" className="font-display text-[20px] font-semibold text-[#FCFCFC]">
                Popular on Jamendo
              </h2>
              <p className="mt-0.5 text-[13px] text-[#707070]">
                Full-length Creative Commons MP3 streams — built in for everyone
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'library', sourceFilter: 'jamendo' })}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#B8B8C0] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <span>All Jamendo</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {liveJamendoTracks.slice(0, 4).map((track) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              return (
                <div
                  key={track.id}
                  className="vesper-card-lift group flex flex-col rounded-2xl border border-white/[0.06] bg-[#0f0f14] p-3.5 hover:border-white/[0.12] hover:bg-[#16161e]"
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-xl">
                    <div className="h-full w-full transition-transform duration-300 group-hover:scale-[1.04]">
                      <Artwork
                        artwork={track.artwork}
                        alt={track.title}
                        sizeClass="w-full h-full"
                        roundedClass="rounded-xl"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, liveJamendoTracks))}
                      aria-label={active ? `Pause ${track.title}` : `Play ${track.title}`}
                      className={`vesper-crimson-glow absolute right-3 bottom-3 flex h-10 w-10 items-center justify-center rounded-full transition-all duration-150 ${
                        active
                          ? 'bg-[#D01840] text-[#FCFCFC] opacity-100'
                          : 'translate-y-1 bg-[#D01840] text-[#FCFCFC] opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-[#F06078] hover:text-[#070709]'
                      }`}
                    >
                      {active ? (
                        <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, liveJamendoTracks))}
                    className={`mt-3 truncate text-left font-display text-[14.5px] font-semibold hover:text-[#F06078] ${
                      isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                    }`}
                  >
                    {track.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                    className="mt-0.5 truncate text-left text-[12px] text-[#707070] hover:text-[#B8B8C0]"
                  >
                    {track.artist}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Split Lower Row: Trending on Audius + Playlists & Unmatched Imported */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1.35fr_1fr]">
        <section aria-labelledby="heading-audius-trending">
          <div className="mb-3 flex items-end justify-between">
            <h2 id="heading-audius-trending" className="font-display text-[20px] font-semibold text-[#FCFCFC]">
              Live Audius Drops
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
                  <div className="flex w-5 shrink-0 items-center justify-center">
                    {active ? (
                      <div className="flex h-3.5 items-end gap-[2px]" aria-label="Playing">
                        <span className="eq-bar-1 h-full w-[2px] rounded-full bg-[#D01840]" />
                        <span className="eq-bar-2 h-full w-[2px] rounded-full bg-[#F06078]" />
                        <span className="eq-bar-3 h-full w-[2px] rounded-full bg-[#D01840]" />
                      </div>
                    ) : (
                      <span className="font-mono text-[12px] text-[#707070] tabular-nums">
                        {idx + 1}
                      </span>
                    )}
                  </div>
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
                    <button
                      type="button"
                      onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                      className="block max-w-full truncate text-left text-[12px] text-[#707070] hover:text-[#B8B8C0]"
                    >
                      {track.artist} · {formatCount(track.plays)} streams
                    </button>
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
