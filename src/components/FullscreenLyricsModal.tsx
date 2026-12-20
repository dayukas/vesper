import { useEffect, useMemo, useRef } from 'react';
import {
  Heart,
  Minimize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import type { LyricLine, Track } from '../types/music';
import { getActiveLyricIndex, sanitizeLyricsForDuration } from '../utils/lyrics';
import { formatLyricsOffset } from '../utils/playbackTools';
import { formatTime } from '../utils/formatters';
import { ArtistLinks } from './ArtistLinks';
import { Artwork } from './Artwork';
import { SourceTag } from './SourceTag';

interface FullscreenLyricsModalProps {
  currentTrack: Track;
  isPlaying: boolean;
  currentTimeSec: number;
  lyrics: LyricLine[];
  isLiked: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleLike: () => void;
  onOpenArtist: (artistName: string) => void;
  onClose: () => void;
  lyricsOffsetSec?: number;
  onAdjustLyricsOffset?: (deltaSec: number) => void;
  onResetLyricsOffset?: () => void;
}

export function FullscreenLyricsModal({
  currentTrack,
  isPlaying,
  currentTimeSec,
  lyrics,
  isLiked,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleLike,
  onOpenArtist,
  onClose,
  lyricsOffsetSec = 0,
  onAdjustLyricsOffset,
  onResetLyricsOffset,
}: FullscreenLyricsModalProps) {
  const safeLyrics = useMemo(
    () => sanitizeLyricsForDuration(lyrics, currentTrack.durationSec),
    [lyrics, currentTrack.durationSec]
  );

  const activeLyricIdx = getActiveLyricIndex(safeLyrics, currentTimeSec + lyricsOffsetSec);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!activeLineRef.current || !scrollContainerRef.current) return;
    const container = scrollContainerRef.current;
    const el = activeLineRef.current;
    const targetTop = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  }, [activeLyricIdx, currentTrack.id]);

  const progressPct = currentTrack.isLive
    ? 100
    : currentTrack.durationSec > 0
    ? Math.min(100, Math.max(0, (currentTimeSec / currentTrack.durationSec) * 100))
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#070709]"
      role="dialog"
      aria-modal="true"
      aria-label="Fullscreen lyrics view"
    >
      {/* Blurred Album Glow Background */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {currentTrack.artwork.imageUrl ? (
          <img
            src={currentTrack.artwork.imageUrl}
            alt=""
            referrerPolicy="no-referrer"
            className="h-full w-full scale-125 object-cover opacity-35 blur-[110px]"
          />
        ) : (
          <div
            className="h-full w-full opacity-55 blur-[100px]"
            style={{
              background: `radial-gradient(circle at 30% 35%, ${currentTrack.artwork.palette[2]}, ${currentTrack.artwork.palette[1]} 45%, #070709 80%)`,
            }}
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(7,7,9,0.72) 0%, rgba(7,7,9,0.48) 45%, rgba(7,7,9,0.88) 100%)',
          }}
        />
      </div>

      {/* Top Bar */}
      <div className="relative z-10 flex h-[64px] shrink-0 items-center justify-between px-7">
        <div className="flex items-center gap-3">
          <span className="text-[12.5px] font-semibold tracking-wide text-[#F06078] uppercase">
            Now Playing
          </span>
          <SourceTag source={currentTrack.source} playable={currentTrack.playable} />
        </div>

        <div className="flex items-center gap-2.5">
          {safeLyrics.length > 0 && onAdjustLyricsOffset && (
            <div
              className="flex items-center gap-0.5 rounded-full border border-white/15 bg-black/40 px-1.5 py-1 backdrop-blur-md"
              title="Adjust synced lyrics timing offset"
            >
              <button
                type="button"
                onClick={() => onAdjustLyricsOffset(-0.5)}
                aria-label="Shift lyrics 0.5 seconds earlier"
                className="rounded-full px-2 py-0.5 font-mono text-[11.5px] text-white/80 hover:bg-white/15 hover:text-white"
              >
                −0.5s
              </button>
              <button
                type="button"
                onClick={() => onResetLyricsOffset?.()}
                title="Reset lyrics timing offset"
                className={`px-1.5 font-mono text-[11px] tabular-nums ${
                  Math.abs(lyricsOffsetSec) >= 0.05 ? 'text-[#F06078]' : 'text-white/60'
                }`}
              >
                {formatLyricsOffset(lyricsOffsetSec)}
              </button>
              <button
                type="button"
                onClick={() => onAdjustLyricsOffset(0.5)}
                aria-label="Shift lyrics 0.5 seconds later"
                className="rounded-full px-2 py-0.5 font-mono text-[11.5px] text-white/80 hover:bg-white/15 hover:text-white"
              >
                +0.5s
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Exit fullscreen lyrics"
            className="inline-flex h-9 items-center gap-2 rounded-full border border-white/15 bg-black/40 px-4 text-[12.5px] font-medium text-[#FCFCFC] backdrop-blur-md transition-colors hover:bg-white/15"
          >
            <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Exit</span>
            <X className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="relative z-10 mx-auto grid min-h-0 w-full max-w-[1260px] flex-1 grid-cols-[minmax(280px,380px)_1fr] items-center gap-12 px-8 pb-6">
        {/* Left: Cover & Track Info */}
        <div className="flex flex-col items-start">
          <Artwork
            artwork={currentTrack.artwork}
            alt={currentTrack.album}
            sizeClass="w-full max-w-[340px] aspect-square"
            roundedClass="rounded-2xl"
            className="border border-white/15 shadow-2xl"
          />

          <h1 className="mt-6 text-balance font-display text-[30px] leading-tight font-bold tracking-tight text-[#FCFCFC]">
            {currentTrack.title}
          </h1>
          <div className="mt-1.5 text-left text-[17px] font-medium text-[#B8B8C0]">
            <ArtistLinks
              artist={currentTrack.artist}
              onOpenArtist={(name) => {
                onOpenArtist(name);
                onClose();
              }}
              linkClassName="transition-colors hover:text-[#F06078] hover:underline focus-visible:text-[#F06078] focus-visible:underline focus-visible:outline-none"
            />
          </div>
          <p className="mt-1 text-[13.5px] text-[#707070]">
            {currentTrack.album}
            {currentTrack.year ? ` · ${currentTrack.year}` : ''}
          </p>
        </div>

        {/* Right: Synced Lyrics Stage */}
        <div
          ref={scrollContainerRef}
          className="h-full max-h-[72vh] overflow-y-auto pr-4"
        >
          {safeLyrics.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <p className="font-display text-[26px] font-bold text-[#FCFCFC]/90">
                Enjoy the music
              </p>
              <p className="mt-2 max-w-md text-[15px] text-[#B8B8C0]">
                No time-synced lyrics found for this track yet.
              </p>
            </div>
          ) : (
            <div className="space-y-4 py-[22vh]">
              {safeLyrics.map((line, idx) => {
                const isActive = idx === activeLyricIdx;
                const isPast = activeLyricIdx !== -1 && idx < activeLyricIdx;
                return (
                  <button
                    key={`${line.timeSec}-${idx}`}
                    ref={isActive ? activeLineRef : null}
                    type="button"
                    onClick={() => onSeek(line.timeSec)}
                    className={`group flex w-full items-baseline justify-between gap-4 rounded-xl px-3 py-2 text-left transition-all duration-200 ${
                      isActive
                        ? 'text-[#FCFCFC]'
                        : isPast
                        ? 'text-white/40 hover:text-white/80'
                        : 'text-white/58 hover:text-white/95'
                    }`}
                  >
                    <span
                      className={`font-display leading-[1.28] tracking-tight ${
                        isActive
                          ? 'text-[34px] font-bold text-[#FCFCFC]'
                          : 'text-[26px] font-semibold'
                      }`}
                    >
                      {line.text}
                    </span>
                    <span
                      className={`shrink-0 font-mono text-[12px] tabular-nums transition-opacity ${
                        isActive
                          ? 'text-[#F06078] opacity-100'
                          : 'text-white/45 opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {formatTime(line.timeSec)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Minimal Transport */}
      <div className="relative z-10 shrink-0 border-t border-white/10 bg-black/35 px-8 py-4 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[920px] flex-col gap-2.5">
          <div className="flex items-center gap-3">
            <span className="w-10 text-right font-mono text-[11.5px] text-[#B8B8C0] tabular-nums">
              {currentTrack.isLive ? 'LIVE' : formatTime(currentTimeSec)}
            </span>
            <div className="group/range relative flex h-4 flex-1 items-center">
              <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
                <div
                  className="h-full rounded-full transition-[width] duration-150"
                  style={{
                    width: `${progressPct}%`,
                    background: 'linear-gradient(90deg, #D01840, #F06078)',
                  }}
                />
              </div>
              {!currentTrack.isLive && (
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, currentTrack.durationSec)}
                  step={0.5}
                  value={Math.min(currentTimeSec, currentTrack.durationSec)}
                  onChange={(e) => onSeek(Number(e.target.value))}
                  aria-label="Seek track position"
                  className="vesper-range absolute inset-0 h-full w-full"
                />
              )}
            </div>
            <span className="w-10 font-mono text-[11.5px] text-[#B8B8C0] tabular-nums">
              {currentTrack.isLive ? 'On Air' : formatTime(currentTrack.durationSec)}
            </span>
          </div>

          <div className="flex items-center justify-center gap-5">
            <button
              type="button"
              onClick={onToggleLike}
              aria-label={isLiked ? 'Remove from favorites' : 'Add to favorites'}
              className={`rounded-full p-2 transition-colors ${
                isLiked ? 'text-[#F06078] hover:bg-white/10' : 'text-white/70 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Heart className={`h-5 w-5 ${isLiked ? 'fill-current' : ''}`} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onPrev}
              aria-label="Previous track"
              className="rounded-full p-2 text-white/85 transition-colors hover:bg-white/10 hover:text-white"
            >
              <SkipBack className="h-5 w-5 fill-current" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FCFCFC] text-[#070709] shadow-xl transition-transform hover:scale-105 hover:bg-[#F06078] hover:text-[#FCFCFC]"
            >
              {isPlaying ? (
                <Pause className="h-5 w-5 fill-current" aria-hidden="true" />
              ) : (
                <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="Next track"
              className="rounded-full p-2 text-white/85 transition-colors hover:bg-white/10 hover:text-white"
            >
              <SkipForward className="h-5 w-5 fill-current" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
