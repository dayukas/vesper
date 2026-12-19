import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Loader2, Pause, Play, Shuffle, Sparkles } from 'lucide-react';
import { HERO_BANNER_IMAGE } from '../data/mockCatalog';
import type { NavRoute, Playlist, Track } from '../types/music';
import { theAudioDbService } from '../services/theAudioDbService';
import { buildDailyMixes, filterTracksByMood, MOOD_TABS, type MoodId } from '../utils/mixGenerator';
import { Artwork } from './Artwork';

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

export interface AutoMatchProgress {
  running: boolean;
  done: number;
  total: number;
}

interface HomeViewProps {
  tracks: Track[];
  playlists: Playlist[];
  recentIds: string[];
  likedTrackIds?: Set<string>;
  currentTrackId: string | null;
  isPlaying: boolean;
  liveStatus?: 'loading' | 'online' | 'offline';
  autoMatchProgress?: AutoMatchProgress;
  onAutoMatchAll?: () => void;
  onPlayTrack: (track: Track, contextTracks: Track[]) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[]) => void;
  onNavigate: (route: NavRoute) => void;
  onOpenSpotify: (track: Track) => void;
}

function getArtistInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export function HomeView({
  tracks,
  playlists,
  recentIds,
  likedTrackIds = new Set(),
  currentTrackId,
  isPlaying,
  liveStatus = 'loading',
  autoMatchProgress,
  onAutoMatchAll,
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onNavigate,
}: HomeViewProps) {
  const [selectedMood, setSelectedMood] = useState<MoodId>('all');
  const [artistImages, setArtistImages] = useState<Record<string, string>>({});
  const [failedArtistImages, setFailedArtistImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const controller = new AbortController();
    POPULAR_ARTISTS.forEach((name) => {
      theAudioDbService
        .fetchArtistProfile(name, controller.signal)
        .then(({ artist }) => {
          if (controller.signal.aborted) return;
          const url = artist?.thumbUrl || artist?.fanartUrl;
          if (url) {
            setArtistImages((prev) => (prev[name] === url ? prev : { ...prev, [name]: url }));
          }
        })
        .catch(() => {
          // Keep clean initials fallback if artist portrait cannot load
        });
    });
    return () => controller.abort();
  }, []);

  // Unified prioritized playable pool (never exposing provider names on Home)
  const playableCatalog = useMemo(() => {
    const ytFull = tracks.filter((t) => t.playable && t.source === 'youtube' && Boolean(t.youtubeVideoId));
    const fullStreams = tracks.filter(
      (t) =>
        t.playable &&
        (t.source === 'audius' || t.source === 'jamendo' || t.source === 'openverse' || t.source === 'ccmixter' || t.source === 'archive') &&
        Boolean(t.streamUrl)
    );
    const localPlayable = tracks.filter((t) => t.playable && t.source === 'local');
    const previews = tracks.filter((t) => t.playable && Boolean(t.streamUrl) && (t.isPreview || t.source === 'deezer'));
    return [...ytFull, ...fullStreams, ...localPlayable, ...previews];
  }, [tracks]);

  const heroTrack = playableCatalog[0] ?? tracks.find((t) => t.playable) ?? tracks[0];
  const heroActive = currentTrackId === heroTrack?.id && isPlaying;
  const heroImageUrl = heroTrack?.artwork.imageUrl ? heroTrack.artwork.imageUrl : HERO_BANNER_IMAGE;

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  const recentTracks = useMemo(
    () =>
      recentIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t && t.playable))
        .slice(0, 6),
    [recentIds, trackById]
  );

  const dailyMixes = useMemo(() => buildDailyMixes(tracks, likedTrackIds), [tracks, likedTrackIds]);

  // Unified "Trending Now" shelf blending top available full tracks and chart releases
  const trendingTracks = useMemo(() => {
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const t of playableCatalog) {
      if (t.id === heroTrack?.id || seen.has(t.id)) continue;
      seen.add(t.id);
      out.push(t);
      if (out.length >= 8) break;
    }
    return out;
  }, [playableCatalog, heroTrack?.id]);

  const moodTracks = useMemo(() => filterTracksByMood(tracks, selectedMood).slice(0, 8), [tracks, selectedMood]);

  const unmatchedTracks = useMemo(
    () => tracks.filter((t) => !t.playable && t.source === 'imported'),
    [tracks]
  );

  const matchingBusy = Boolean(autoMatchProgress?.running);

  return (
    <div className="vesper-view-enter mx-auto max-w-[1220px] space-y-10 px-5 py-6 pb-14 xl:px-6">
      {/* 1. Compact Featured Hero */}
      {heroTrack && (
        <section
          aria-label="Featured track"
          className="group relative min-h-[212px] overflow-hidden rounded-2xl bg-[#0e0e13] shadow-[0_24px_60px_-28px_rgba(0,0,0,0.95)]"
        >
          <img
            src={heroImageUrl}
            alt={heroTrack.artwork.imageUrl ? `${heroTrack.title} cover art` : 'Dark obsidian studio console lit in deep crimson'}
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover object-center opacity-75 transition-transform duration-700 ease-out group-hover:scale-[1.03]"
          />
          <div
            className="vesper-hero-glow pointer-events-none absolute -top-24 right-10 h-64 w-64 rounded-full bg-[#D01840]/20 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(96deg, rgba(7,7,9,0.96) 0%, rgba(7,7,9,0.84) 48%, rgba(7,7,9,0.3) 82%, rgba(7,7,9,0.58) 100%)',
            }}
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full min-h-[212px] flex-col justify-end p-6 lg:p-7">
            <div className="max-w-xl">
              <p className="mb-2 flex flex-wrap items-center gap-2 text-[12px] font-medium text-[#B8B8C0]">
                <span className="text-[#F06078]">Featured</span>
                {heroTrack.year && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span className="tabular-nums">{heroTrack.year}</span>
                  </>
                )}
                {heroTrack.genre && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span>{heroTrack.genre}</span>
                  </>
                )}
                {liveStatus === 'loading' && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span className="text-[#80808a]">Refreshing…</span>
                  </>
                )}
                {liveStatus === 'offline' && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span className="text-[#80808a]">Offline library</span>
                  </>
                )}
              </p>

              <h1 className="text-balance font-display text-[30px] leading-[1.1] font-bold tracking-tight text-[#FCFCFC] lg:text-[36px]">
                {heroTrack.title}
              </h1>
              <p className="mt-1.5 truncate text-[14.5px] text-[#B8B8C0]">
                {heroTrack.artist}
                {heroTrack.album ? ` · ${heroTrack.album}` : ''}
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    currentTrackId === heroTrack.id
                      ? onTogglePlay()
                      : onPlayTrack(heroTrack, playableCatalog)
                  }
                  className="vesper-crimson-glow inline-flex h-10 items-center gap-2 rounded-full bg-[#D01840] px-5.5 text-[13.5px] font-semibold text-[#FCFCFC] transition-all duration-150 hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap"
                >
                  {heroActive ? (
                    <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                  )}
                  <span>{heroActive ? 'Pause' : 'Play Now'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onSmartShufflePlay(playableCatalog)}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-[#1a1a22]/85 px-4.5 text-[13.5px] font-medium text-[#FCFCFC] backdrop-blur-md transition-colors hover:bg-[#272731] whitespace-nowrap"
                >
                  <Shuffle className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
                  <span>Shuffle</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 2. Recently Played */}
      {recentTracks.length > 0 && (
        <section aria-labelledby="heading-recently-played">
          <div className="mb-3.5 flex items-end justify-between">
            <h2 id="heading-recently-played" className="font-display text-[20px] font-semibold tracking-tight text-[#FCFCFC]">
              Recently Played
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'library', sourceFilter: 'recent' })}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#9898a2] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <span>See all</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {recentTracks.map((track) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              return (
                <div
                  key={track.id}
                  className={`group flex items-center gap-3 overflow-hidden rounded-xl pr-3 transition-colors duration-150 ${
                    isCurrent
                      ? 'bg-[#1f1318]'
                      : 'bg-[#111116] hover:bg-[#191921]'
                  }`}
                >
                  <div className="relative h-14 w-14 shrink-0 overflow-hidden bg-[#181820]">
                    <Artwork
                      artwork={track.artwork}
                      alt={track.title}
                      sizeClass="w-14 h-14"
                      roundedClass="rounded-none"
                    />
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, recentTracks))}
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
                  <div className="min-w-0 flex-1 py-1.5">
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, recentTracks))}
                      className={`block w-full truncate text-left text-[13.5px] font-semibold transition-colors ${
                        isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                      }`}
                    >
                      {track.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                      className="block max-w-full truncate text-left text-[12px] text-[#7e7e88] hover:text-[#B8B8C0]"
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

      {/* 3. Made For You (Daily Mixes) */}
      {dailyMixes.length > 0 && (
        <section aria-labelledby="heading-made-for-you">
          <div className="mb-4 flex items-end justify-between">
            <h2 id="heading-made-for-you" className="font-display text-[20px] font-semibold tracking-tight text-[#FCFCFC]">
              Made For You
            </h2>
            {playlists.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate({ view: 'playlist', playlistId: playlists[0].id })}
                className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#9898a2] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <span className="max-w-[180px] truncate">{playlists[0].name}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {dailyMixes.map((mix) => {
              const isMixCurrent = mix.tracks.some((t) => t.id === currentTrackId);
              const active = isMixCurrent && isPlaying;
              return (
                <div
                  key={mix.id}
                  className="vesper-card-lift group flex flex-col rounded-xl bg-[#0e0e13] p-3 transition-colors hover:bg-[#17171f]"
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-lg">
                    <div className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]">
                      <Artwork
                        artwork={mix.artwork}
                        alt={mix.title}
                        sizeClass="w-full h-full"
                        roundedClass="rounded-lg"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (active) onTogglePlay();
                        else onPlayTrack(mix.tracks[0], mix.tracks);
                      }}
                      aria-label={active ? `Pause ${mix.title}` : `Play ${mix.title}`}
                      className={`vesper-crimson-glow absolute right-2.5 bottom-2.5 flex h-10 w-10 items-center justify-center rounded-full transition-all duration-150 ${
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
                    className="mt-3 truncate text-left font-display text-[14.5px] font-semibold text-[#FCFCFC] hover:text-[#F06078]"
                  >
                    {mix.title}
                  </button>
                  <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-[#7e7e88]">
                    {mix.subtitle}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. Trending Now (Single Unified Shelf) */}
      {trendingTracks.length > 0 && (
        <section aria-labelledby="heading-trending-now">
          <div className="mb-4 flex items-end justify-between">
            <h2 id="heading-trending-now" className="font-display text-[20px] font-semibold tracking-tight text-[#FCFCFC]">
              Trending Now
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'explore' })}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#9898a2] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <span>Explore all</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {trendingTracks.map((track) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              return (
                <div
                  key={track.id}
                  className="vesper-card-lift group flex flex-col rounded-xl bg-[#0e0e13] p-3 transition-colors hover:bg-[#17171f]"
                >
                  <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#16161c]">
                    <div className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]">
                      <Artwork
                        artwork={track.artwork}
                        alt={track.title}
                        sizeClass="w-full h-full"
                        roundedClass="rounded-lg"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, trendingTracks))}
                      aria-label={active ? `Pause ${track.title}` : `Play ${track.title}`}
                      className={`vesper-crimson-glow absolute right-2.5 bottom-2.5 flex h-10 w-10 items-center justify-center rounded-full transition-all duration-150 ${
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
                    onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, trendingTracks))}
                    className={`mt-3 truncate text-left font-display text-[14px] font-semibold transition-colors hover:text-[#F06078] ${
                      isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                    }`}
                  >
                    {track.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                    className="mt-0.5 truncate text-left text-[12px] text-[#7e7e88] hover:text-[#B8B8C0]"
                  >
                    {track.artist}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 5. Browse by Mood & Popular Artists */}
      <section aria-labelledby="heading-mood-browse" className="space-y-8">
        <div>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.06]">
            <h2 id="heading-mood-browse" className="pb-2.5 font-display text-[20px] font-semibold tracking-tight text-[#FCFCFC]">
              Moods
            </h2>
            <div className="no-scrollbar flex items-center gap-5 overflow-x-auto" role="tablist" aria-label="Filter tracks by mood">
              {MOOD_TABS.map((mood) => {
                const active = selectedMood === mood.id;
                return (
                  <button
                    key={mood.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedMood(mood.id)}
                    className={`relative shrink-0 pb-2.5 text-[13px] font-medium transition-colors whitespace-nowrap ${
                      active ? 'text-[#FCFCFC]' : 'text-[#80808a] hover:text-[#FCFCFC]'
                    }`}
                  >
                    {mood.label}
                    {active && (
                      <span
                        className="absolute right-0 bottom-[-1px] left-0 h-[2px] rounded-full bg-[#D01840]"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-4">
            {moodTracks.map((track) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              return (
                <div
                  key={track.id}
                  className={`group flex items-center gap-3 rounded-lg p-2 transition-colors ${
                    isCurrent ? 'bg-[#1f1318]' : 'hover:bg-[#14141b]'
                  }`}
                >
                  <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md">
                    <Artwork
                      artwork={track.artwork}
                      alt={track.title}
                      sizeClass="w-11 h-11"
                      roundedClass="rounded-md"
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
                        <Pause className="h-3.5 w-3.5 fill-current text-[#F06078]" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, moodTracks))}
                      className={`block w-full truncate text-left text-[13px] font-medium ${
                        isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                      }`}
                    >
                      {track.title}
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate({ view: 'artist', artistName: track.artist })}
                      className="block max-w-full truncate text-left text-[11.5px] text-[#7e7e88] hover:text-[#B8B8C0]"
                    >
                      {track.artist}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Popular Artists row */}
        <div className="pt-2">
          <h2 className="mb-4 font-display text-[20px] font-semibold tracking-tight text-[#FCFCFC]">
            Popular Artists
          </h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-8">
            {POPULAR_ARTISTS.map((name, idx) => {
              const hues = [
                'from-[#3a1220] to-[#170c12]',
                'from-[#241432] to-[#100c18]',
                'from-[#1c2330] to-[#0e1118]',
                'from-[#381818] to-[#160e0e]',
              ];
              const imageUrl = !failedArtistImages[name] ? artistImages[name] : undefined;
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => onNavigate({ view: 'artist', artistName: name })}
                  className="group flex flex-col items-center rounded-xl p-2.5 text-center transition-colors hover:bg-[#14141b]"
                >
                  <div className="relative h-20 w-20 overflow-hidden rounded-full bg-[#16161d] shadow-[0_6px_18px_rgba(0,0,0,0.45)] transition-transform duration-200 group-hover:scale-105 sm:h-[88px] sm:w-[88px]">
                    {imageUrl ? (
                      <img
                        src={imageUrl}
                        alt={name}
                        loading="lazy"
                        onError={() =>
                          setFailedArtistImages((prev) => ({ ...prev, [name]: true }))
                        }
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      <span
                        className={`flex h-full w-full items-center justify-center bg-gradient-to-br ${hues[idx % hues.length]} font-display text-[17px] font-semibold tracking-wide text-[#FCFCFC] group-hover:text-[#F06078]`}
                        aria-hidden="true"
                      >
                        {getArtistInitials(name)}
                      </span>
                    )}
                  </div>
                  <span className="mt-2.5 w-full truncate text-[12.5px] font-medium text-[#D8D8E0] group-hover:text-[#FCFCFC]">
                    {name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Quiet single-line Unmatched banner (only when unmatched tracks exist) */}
      {unmatchedTracks.length > 0 && (
        <section
          aria-label="Unmatched tracks"
          className="flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.06] pt-6"
        >
          <div className="min-w-0">
            <p className="text-[14px] font-medium text-[#FCFCFC]">
              {unmatchedTracks.length} imported {unmatchedTracks.length === 1 ? 'track needs' : 'tracks need'} a playable match
            </p>
            <p className="mt-0.5 text-[12.5px] text-[#7e7e88]">
              Match them automatically against playable streams or review them manually in Library.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            {onAutoMatchAll && (
              <button
                type="button"
                disabled={matchingBusy}
                onClick={onAutoMatchAll}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-60 whitespace-nowrap"
              >
                {matchingBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {matchingBusy
                    ? `Matching ${autoMatchProgress?.done ?? 0}/${autoMatchProgress?.total ?? unmatchedTracks.length}…`
                    : 'Auto-Match All'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate({ view: 'library', sourceFilter: 'unmatched' })}
              className="inline-flex h-9 items-center rounded-full bg-[#16161d] px-4 text-[12.5px] font-medium text-[#D8D8E0] transition-colors hover:bg-[#23232c] hover:text-[#FCFCFC] whitespace-nowrap"
            >
              Review
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
