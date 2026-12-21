import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Heart,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import type { LyricLine, Track } from '../types/music';
import {
  getActiveLyricIndex,
  getActiveLyricProgress,
  getInstrumentalGapInfo,
  sanitizeLyricsForDuration,
} from '../utils/lyrics';
import { formatLyricsOffset } from '../utils/playbackTools';
import { formatDisplayArtist, formatDisplayTitle, formatTime } from '../utils/formatters';
import { getTrackFallbackArtworkUrl, reportBrokenTrackArtwork } from '../utils/artworkCandidates';
import { getAmbientRgbFromArtwork, sampleAmbientRgbFromImage } from '../utils/accentColor';
import { ArtistLinks } from './ArtistLinks';
import { Artwork } from './Artwork';
import { ResilientCoverImg } from './ResilientCoverImg';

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

function isMutedRgb(rgbStr: string): boolean {
  const parts = rgbStr.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return true;
  const [r, g, b] = parts;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max > 0 ? (max - min) / max : 0;
  return sat < 0.22 || max < 52;
}

function InstrumentalDots({
  progress,
  isPlaying,
  label,
  onClick,
}: {
  progress: number;
  isPlaying: boolean;
  label: string;
  onClick?: () => void;
}) {
  const clamped = Math.min(1, Math.max(0, progress));
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="group inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-left transition-opacity hover:opacity-100"
    >
      {[0, 1, 2].map((dotIdx) => {
        const threshold = dotIdx / 3;
        const localFill = Math.min(1, Math.max(0, (clamped - threshold) * 3));
        const activeDot = isPlaying && localFill > 0.08;
        return (
          <span
            key={dotIdx}
            className="block h-2.5 w-2.5 rounded-full transition-all duration-150"
            style={{
              backgroundColor: activeDot ? '#FCFCFC' : 'rgba(255, 255, 255, 0.28)',
              opacity: 0.32 + localFill * 0.68,
              transform: `scale(${0.86 + localFill * 0.28})`,
              boxShadow:
                activeDot && localFill > 0.65
                  ? '0 0 12px rgba(var(--vesper-accent-rgb), 0.7)'
                  : undefined,
            }}
            aria-hidden="true"
          />
        );
      })}
    </button>
  );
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

  const adjustedTime = Math.max(0, currentTimeSec + lyricsOffsetSec);
  const activeLyricIdx = getActiveLyricIndex(safeLyrics, adjustedTime);
  const activeProgress = getActiveLyricProgress(
    safeLyrics,
    activeLyricIdx,
    adjustedTime,
    currentTrack.durationSec
  );
  const gapInfo = useMemo(
    () => getInstrumentalGapInfo(safeLyrics, adjustedTime),
    [safeLyrics, adjustedTime]
  );

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const introCueRef = useRef<HTMLDivElement | null>(null);
  const userScrollLockUntilRef = useRef(0);
  const idleTimerRef = useRef<number | null>(null);

  const [coverRgb, setCoverRgb] = useState<string | null>(null);
  const [chromeActive, setChromeActive] = useState(true);
  const [manualScrollPaused, setManualScrollPaused] = useState(false);
  const [hoverSeek, setHoverSeek] = useState<{ pct: number; sec: number } | null>(null);

  const displayTitle = useMemo(
    () => formatDisplayTitle(currentTrack.title, currentTrack.artist),
    [currentTrack.title, currentTrack.artist]
  );

  // Sample vivid chromatic cover color when present; fall back cleanly to Vesper's theme accent for monochrome covers
  useEffect(() => {
    const fallback = getAmbientRgbFromArtwork(currentTrack.artwork);
    setCoverRgb(isMutedRgb(fallback) ? null : fallback);
    if (!currentTrack.artwork?.imageUrl) return;
    const controller = new AbortController();
    void sampleAmbientRgbFromImage(currentTrack.artwork.imageUrl, controller.signal).then((rgb) => {
      if (!controller.signal.aborted && rgb && !isMutedRgb(rgb)) {
        setCoverRgb(rgb);
      }
    });
    return () => controller.abort();
  }, [currentTrack.id, currentTrack.artwork]);

  // Reset scroll pause whenever track changes
  useEffect(() => {
    userScrollLockUntilRef.current = 0;
    setManualScrollPaused(false);
  }, [currentTrack.id]);

  // Gentle auto-dim chrome after pointer inactivity while playing
  const bumpChromeActivity = useCallback(() => {
    setChromeActive(true);
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = window.setTimeout(() => {
      setChromeActive(false);
    }, 3200);
  }, []);

  useEffect(() => {
    bumpChromeActivity();
    return () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
      }
    };
  }, [bumpChromeActivity, isPlaying]);

  // Keyboard shortcuts inside fullscreen lyrics
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) {
        if (e.key === 'Escape') onClose();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        onTogglePlay();
        bumpChromeActivity();
      } else if (e.key === 'ArrowLeft' && !currentTrack.isLive) {
        e.preventDefault();
        onSeek(Math.max(0, currentTimeSec - 5));
        bumpChromeActivity();
      } else if (e.key === 'ArrowRight' && !currentTrack.isLive) {
        e.preventDefault();
        onSeek(Math.min(currentTrack.durationSec, currentTimeSec + 5));
        bumpChromeActivity();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    onClose,
    onTogglePlay,
    onSeek,
    currentTimeSec,
    currentTrack.durationSec,
    currentTrack.isLive,
    bumpChromeActivity,
  ]);

  const scrollToActiveLine = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const targetEl = activeLineRef.current ?? introCueRef.current;
    if (!targetEl) return;
    const targetTop = targetEl.offsetTop - container.clientHeight * 0.42 + targetEl.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, targetTop), behavior });
  }, []);

  // Auto-scroll active lyric smoothly to reading sweet spot unless user is manually scrolling
  useEffect(() => {
    if (Date.now() < userScrollLockUntilRef.current) return;
    scrollToActiveLine('smooth');
  }, [activeLyricIdx, currentTrack.id, scrollToActiveLine]);

  const handleManualScroll = () => {
    userScrollLockUntilRef.current = Date.now() + 3600;
    setManualScrollPaused(true);
    window.setTimeout(() => {
      if (Date.now() >= userScrollLockUntilRef.current) {
        setManualScrollPaused(false);
      }
    }, 3650);
  };

  const handleSeekAndSnap = (sec: number) => {
    userScrollLockUntilRef.current = 0;
    setManualScrollPaused(false);
    onSeek(sec);
    bumpChromeActivity();
  };

  const progressPct = currentTrack.isLive
    ? 100
    : currentTrack.durationSec > 0
    ? Math.min(100, Math.max(0, (currentTimeSec / currentTrack.durationSec) * 100))
    : 0;

  const showBrightChrome = chromeActive || !isPlaying || Math.abs(lyricsOffsetSec) >= 0.05;

  const primaryWashRgb = coverRgb ?? 'var(--vesper-accent-deep-rgb)';

  return (
    <div
      onMouseMove={bumpChromeActivity}
      onPointerDown={bumpChromeActivity}
      className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#070709]"
      role="dialog"
      aria-modal="true"
      aria-label="Fullscreen lyrics view"
    >
      {/* Cover-Reactive Atmospheric Backdrop flowing smoothly into Vesper's Obsidian & Accent Style */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {currentTrack.artwork.imageUrl ? (
          <div
            className={`h-full w-full transition-opacity duration-1000 ${
              isPlaying ? 'opacity-55' : 'opacity-38'
            }`}
            style={{
              WebkitMaskImage:
                'radial-gradient(ellipse 82% 84% at 28% 48%, rgba(0, 0, 0, 0.96) 0%, rgba(0, 0, 0, 0.48) 48%, transparent 86%)',
              maskImage:
                'radial-gradient(ellipse 82% 84% at 28% 48%, rgba(0, 0, 0, 0.96) 0%, rgba(0, 0, 0, 0.48) 48%, transparent 86%)',
            }}
          >
            <ResilientCoverImg
              src={currentTrack.artwork.imageUrl}
              alt=""
              decorative
              priority
              targetPx={160}
              className="h-full w-full scale-[1.34] object-cover object-center blur-[88px] saturate-[1.35] brightness-[0.84] transform-gpu"
              fallback={
                <div
                  className="h-full w-full opacity-90 blur-[88px] transform-gpu"
                  style={{
                    background: `radial-gradient(circle at 26% 46%, rgba(${primaryWashRgb}, 0.68), ${currentTrack.artwork.palette[1]} 46%, #070709 84%)`,
                  }}
                />
              }
            />
          </div>
        ) : (
          <div
            className="h-full w-full opacity-70 blur-[88px] transform-gpu"
            style={{
              background: `radial-gradient(circle at 26% 46%, rgba(${primaryWashRgb}, 0.62), ${currentTrack.artwork.palette[1]} 46%, #070709 84%)`,
            }}
          />
        )}

        {/* Smooth wide cover glow sweeping cleanly into Vesper's obsidian + signature accent */}
        <div
          className="absolute inset-0 transition-opacity duration-1000"
          style={{
            background: coverRgb
              ? `
                radial-gradient(110% 95% at 18% 46%, rgba(${coverRgb}, ${isPlaying ? 0.36 : 0.22}) 0%, rgba(${coverRgb}, ${isPlaying ? 0.12 : 0.06}) 42%, transparent 74%),
                radial-gradient(95% 85% at 88% 18%, rgba(var(--vesper-accent-deep-rgb), ${isPlaying ? 0.2 : 0.12}) 0%, rgba(var(--vesper-accent-rgb), 0.05) 46%, transparent 78%),
                linear-gradient(132deg, rgba(7, 7, 9, 0.16) 0%, rgba(7, 7, 9, 0.56) 52%, rgba(7, 7, 9, 0.92) 100%)
              `
              : `
                radial-gradient(110% 95% at 18% 46%, rgba(var(--vesper-accent-deep-rgb), ${isPlaying ? 0.3 : 0.18}) 0%, rgba(var(--vesper-accent-rgb), ${isPlaying ? 0.1 : 0.05}) 44%, transparent 76%),
                radial-gradient(95% 85% at 90% 16%, rgba(var(--vesper-accent-rgb), ${isPlaying ? 0.14 : 0.08}) 0%, transparent 74%),
                linear-gradient(132deg, rgba(7, 7, 9, 0.2) 0%, rgba(7, 7, 9, 0.58) 54%, rgba(7, 7, 9, 0.92) 100%)
              `,
          }}
        />
      </div>

      {/* Whisper-Quiet Top Chrome (zero source pill/YouTube label) */}
      <header
        data-fullscreen-chrome="true"
        className={`relative z-20 flex h-14 shrink-0 items-center justify-between px-6 md:px-10 transition-opacity duration-300 ${
          showBrightChrome ? 'opacity-100' : 'opacity-45 hover:opacity-100'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[12.5px] font-medium text-white/60">
            {displayTitle}
          </span>
          {currentTrack.artist && (
            <>
              <span aria-hidden="true" className="hidden text-white/30 sm:inline">·</span>
              <span className="hidden truncate text-[12.5px] text-white/42 sm:inline">
                {formatDisplayArtist(currentTrack.artist)}
              </span>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {safeLyrics.length > 0 && onAdjustLyricsOffset && (
            <div
              className={`flex items-center gap-0.5 rounded-full bg-white/[0.06] px-1.5 py-0.5 backdrop-blur-md transition-opacity ${
                Math.abs(lyricsOffsetSec) >= 0.05
                  ? 'opacity-100'
                  : 'opacity-70 hover:opacity-100'
              }`}
              title="Fine-tune synced lyrics timing"
            >
              <button
                type="button"
                onClick={() => onAdjustLyricsOffset(-0.5)}
                aria-label="Shift lyrics 0.5 seconds earlier"
                className="rounded-full px-2 py-0.5 font-mono text-[11px] text-white/75 transition-colors hover:bg-white/[0.12] hover:text-white"
              >
                −0.5s
              </button>
              <button
                type="button"
                onClick={() => onResetLyricsOffset?.()}
                title="Reset lyrics timing offset"
                className={`px-1 font-mono text-[11px] tabular-nums transition-colors ${
                  Math.abs(lyricsOffsetSec) >= 0.05
                    ? 'text-[#F06078]'
                    : 'text-white/50 hover:text-white/80'
                }`}
              >
                {formatLyricsOffset(lyricsOffsetSec)}
              </button>
              <button
                type="button"
                onClick={() => onAdjustLyricsOffset(0.5)}
                aria-label="Shift lyrics 0.5 seconds later"
                className="rounded-full px-2 py-0.5 font-mono text-[11px] text-white/75 transition-colors hover:bg-white/[0.12] hover:text-white"
              >
                +0.5s
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Exit fullscreen lyrics"
            title="Exit fullscreen lyrics (Esc)"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.08] text-white/85 backdrop-blur-md transition-all hover:scale-105 hover:bg-white/[0.16] hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Main Content Grid (bounded cleanly inside remaining viewport height so nothing ever clips) */}
      <div className="relative z-10 mx-auto grid min-h-0 w-full max-w-[1260px] flex-1 grid-cols-1 items-center gap-8 px-6 pb-2 md:grid-cols-[minmax(250px,360px)_1fr] md:gap-14 md:px-10">
        {/* Left: Artwork & Track Info (viewport-height-safe sizing fixes artist clipping) */}
        <div className="hidden min-h-0 flex-col items-start justify-center md:flex">
          <div
            className="overflow-hidden rounded-2xl transition-shadow duration-700"
            style={{
              boxShadow: `0 28px 84px -18px rgba(${primaryWashRgb}, ${isPlaying ? 0.5 : 0.26}), 0 20px 44px -12px rgba(0, 0, 0, 0.78)`,
            }}
          >
            <Artwork
              artwork={currentTrack.artwork}
              alt={currentTrack.album}
              sizeClass="w-[min(340px,38vh,30vw)] aspect-square"
              roundedClass="rounded-2xl"
              className="border border-white/[0.1]"
              priority
              fallbackImageUrl={getTrackFallbackArtworkUrl(currentTrack)}
              onPrimaryFailed={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
              onImageExhausted={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
            />
          </div>

          <div className="mt-5 w-full max-w-[360px]">
            <h1 className="line-clamp-2 text-balance font-display text-[clamp(22px,2.4vw,30px)] leading-[1.16] font-bold tracking-tight text-[#FCFCFC]">
              {displayTitle}
            </h1>
            <div className="mt-1.5 truncate text-left text-[16px] font-medium text-[#C8C8D2]">
              <ArtistLinks
                artist={currentTrack.artist}
                onOpenArtist={(name) => {
                  onOpenArtist(name);
                  onClose();
                }}
                linkClassName="transition-colors hover:text-[#F06078] hover:underline focus-visible:text-[#F06078] focus-visible:underline focus-visible:outline-none"
              />
            </div>
            {(currentTrack.album || currentTrack.year) && (
              <p className="mt-1 truncate text-[13px] text-white/48">
                {currentTrack.album}
                {currentTrack.year ? ` · ${currentTrack.year}` : ''}
              </p>
            )}
          </div>
        </div>

        {/* Compact mobile/narrow header inside stage */}
        <div className="flex shrink-0 items-center gap-3.5 md:hidden">
          <Artwork
            artwork={currentTrack.artwork}
            alt={currentTrack.album}
            sizeClass="h-14 w-14 shrink-0"
            roundedClass="rounded-xl"
            className="border border-white/[0.12]"
            priority
            fallbackImageUrl={getTrackFallbackArtworkUrl(currentTrack)}
            onPrimaryFailed={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
            onImageExhausted={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
          />
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-display text-[17px] font-bold text-[#FCFCFC]">
              {displayTitle}
            </h1>
            <div className="truncate text-[13px] text-[#C8C8D2]">
              <ArtistLinks
                artist={currentTrack.artist}
                onOpenArtist={(name) => {
                  onOpenArtist(name);
                  onClose();
                }}
                linkClassName="hover:text-[#F06078]"
              />
            </div>
          </div>
        </div>

        {/* Right: Synced Lyrics Stage (scrollbar-free + top/bottom fade mask) */}
        <div className="relative flex h-full min-h-0 flex-col">
          <div
            ref={scrollContainerRef}
            onWheel={handleManualScroll}
            onTouchMove={handleManualScroll}
            className="no-scrollbar relative h-full overflow-y-auto overscroll-contain pr-2"
            style={{
              WebkitMaskImage:
                safeLyrics.length > 0
                  ? 'linear-gradient(to bottom, transparent 0%, #000 13%, #000 84%, transparent 100%)'
                  : undefined,
              maskImage:
                safeLyrics.length > 0
                  ? 'linear-gradient(to bottom, transparent 0%, #000 13%, #000 84%, transparent 100%)'
                  : undefined,
            }}
          >
            {safeLyrics.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <p className="font-display text-[26px] font-bold text-[#FCFCFC]/90">
                  Enjoy the music
                </p>
                <p className="mt-2 max-w-md text-[14.5px] text-white/55">
                  No time-synced lyrics found for this track yet.
                </p>
              </div>
            ) : (
              <div className="space-y-3 py-[24vh]">
                {/* Vocal Intro Cue */}
                {gapInfo?.kind === 'intro' && (
                  <div ref={introCueRef} className="px-3 py-2">
                    <InstrumentalDots
                      progress={gapInfo.progress}
                      isPlaying={isPlaying}
                      label={`Vocals enter at ${formatTime(gapInfo.nextTimeSec)}`}
                      onClick={() => handleSeekAndSnap(gapInfo.nextTimeSec)}
                    />
                  </div>
                )}

                {safeLyrics.map((line, idx) => {
                  const isActive = idx === activeLyricIdx;
                  const isPast = activeLyricIdx !== -1 && idx < activeLyricIdx;
                  const isNextUp = activeLyricIdx !== -1 && idx === activeLyricIdx + 1;
                  const distance =
                    activeLyricIdx === -1 ? idx : Math.abs(idx - activeLyricIdx);
                  const fillPct =
                    isActive && activeProgress
                      ? Math.round(activeProgress.progress * 1000) / 10
                      : 100;
                  const showInterludeAfter =
                    isActive && gapInfo?.kind === 'interlude';

                  return (
                    <div key={`${line.timeSec}-${idx}`}>
                      <button
                        ref={isActive ? activeLineRef : null}
                        type="button"
                        onClick={() => handleSeekAndSnap(line.timeSec)}
                        className={`group flex w-full items-baseline justify-between gap-4 rounded-xl px-3 py-1.5 text-left transition-all duration-300 ${
                          isActive
                            ? 'translate-x-1 opacity-100'
                            : isPast
                            ? `text-white/28 hover:text-white/78 ${
                                distance >= 5 ? 'opacity-55 hover:opacity-100' : 'opacity-100'
                              }`
                            : isNextUp
                            ? 'text-white/64 hover:text-white/95'
                            : `text-white/44 hover:text-white/92 ${
                                distance >= 5 ? 'opacity-65 hover:opacity-100' : 'opacity-100'
                              }`
                        }`}
                      >
                        <span
                          className={`font-display tracking-tight transition-[font-size,transform,color] duration-300 ${
                            isActive
                              ? 'text-[clamp(26px,2.8vw,35px)] leading-[1.24] font-bold text-[#FCFCFC]'
                              : 'text-[clamp(20px,2vw,25px)] leading-[1.34] font-semibold'
                          }`}
                          style={
                            isActive && isPlaying && activeProgress
                              ? {
                                  backgroundImage: `linear-gradient(90deg, #FCFCFC ${fillPct}%, rgba(255, 255, 255, 0.56) ${Math.min(
                                    100,
                                    fillPct + 14
                                  )}%)`,
                                  WebkitBackgroundClip: 'text',
                                  backgroundClip: 'text',
                                  WebkitTextFillColor: 'transparent',
                                  filter: 'drop-shadow(0 2px 18px rgba(0, 0, 0, 0.5))',
                                }
                              : isActive
                              ? {
                                  filter: 'drop-shadow(0 2px 18px rgba(0, 0, 0, 0.5))',
                                }
                              : undefined
                          }
                        >
                          {line.text}
                        </span>

                        <span className="shrink-0 font-mono text-[11.5px] text-white/45 tabular-nums opacity-0 transition-opacity duration-200 group-hover:opacity-80">
                          {formatTime(line.timeSec)}
                        </span>
                      </button>

                      {showInterludeAfter && gapInfo && (
                        <div className="px-3 pt-2 pb-1">
                          <InstrumentalDots
                            progress={gapInfo.progress}
                            isPlaying={isPlaying}
                            label={`Vocals resume at ${formatTime(gapInfo.nextTimeSec)}`}
                            onClick={() => handleSeekAndSnap(gapInfo.nextTimeSec)}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Subtle snap-back prompt if user scrolled away manually */}
          {manualScrollPaused && activeLyricIdx >= 0 && safeLyrics.length > 0 && (
            <button
              type="button"
              onClick={() => {
                userScrollLockUntilRef.current = 0;
                setManualScrollPaused(false);
                scrollToActiveLine('smooth');
              }}
              className="absolute right-4 bottom-3 z-20 rounded-full bg-white/[0.12] px-3.5 py-1.5 text-[12px] font-semibold text-[#FCFCFC] shadow-xl backdrop-blur-md transition-all hover:bg-white/[0.2]"
            >
              Sync to current line
            </button>
          )}
        </div>
      </div>

      {/* Seamless Borderless Bottom Transport */}
      <footer
        className={`relative z-20 shrink-0 bg-gradient-to-t from-[#070709]/88 via-[#070709]/40 to-transparent px-6 pt-8 pb-5 md:px-10 transition-opacity duration-300 ${
          showBrightChrome ? 'opacity-100' : 'opacity-45 hover:opacity-100'
        }`}
      >
        <div className="mx-auto flex max-w-[780px] flex-col gap-3">
          {/* Scrub Row with live hover timestamp tooltip */}
          <div className="flex items-center gap-3">
            <span className="w-10 text-right font-mono text-[11.5px] text-white/60 tabular-nums">
              {currentTrack.isLive ? 'LIVE' : formatTime(currentTimeSec)}
            </span>
            <div
              className="group/range relative flex h-5 flex-1 items-center"
              onMouseMove={(e) => {
                if (currentTrack.isLive || currentTrack.durationSec <= 0) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
                setHoverSeek({ pct: pct * 100, sec: pct * currentTrack.durationSec });
              }}
              onMouseLeave={() => setHoverSeek(null)}
            >
              {hoverSeek && !currentTrack.isLive && (
                <span
                  aria-hidden="true"
                  style={{ left: `${hoverSeek.pct}%` }}
                  className="pointer-events-none absolute -top-6 -translate-x-1/2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-white tabular-nums backdrop-blur-sm"
                >
                  {formatTime(hoverSeek.sec)}
                </span>
              )}
              <div className="h-[3.5px] w-full overflow-hidden rounded-full bg-white/[0.16]">
                <div
                  className="h-full rounded-full transition-[width] duration-100"
                  style={{
                    width: `${progressPct}%`,
                    background:
                      'linear-gradient(90deg, var(--vesper-accent-deep), var(--vesper-accent))',
                  }}
                />
              </div>
              {!currentTrack.isLive && (
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, currentTrack.durationSec)}
                  step={0.25}
                  value={Math.min(currentTimeSec, currentTrack.durationSec)}
                  onChange={(e) => handleSeekAndSnap(Number(e.target.value))}
                  aria-label="Seek track position"
                  className="vesper-range absolute inset-0 h-full w-full"
                />
              )}
            </div>
            <span className="w-10 font-mono text-[11.5px] text-white/60 tabular-nums">
              {currentTrack.isLive ? 'On Air' : formatTime(currentTrack.durationSec)}
            </span>
          </div>

          {/* Transport Controls */}
          <div className="flex items-center justify-center gap-6">
            <button
              type="button"
              onClick={onToggleLike}
              aria-label={isLiked ? 'Remove from favorites' : 'Add to favorites'}
              className={`rounded-full p-2 transition-colors ${
                isLiked
                  ? 'text-[#F06078] hover:bg-white/[0.08]'
                  : 'text-white/65 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <Heart className={`h-[19px] w-[19px] ${isLiked ? 'fill-current' : ''}`} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onPrev}
              aria-label="Previous track"
              className="rounded-full p-2 text-white/85 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <SkipBack className="h-5 w-5 fill-current" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FCFCFC] text-[#070709] transition-all duration-150 hover:scale-105 hover:bg-[#F06078] hover:text-[#FCFCFC] active:scale-95"
              style={
                isPlaying
                  ? {
                      boxShadow:
                        '0 10px 30px -6px rgba(var(--vesper-accent-rgb), 0.55), 0 4px 14px rgba(0,0,0,0.6)',
                    }
                  : { boxShadow: '0 8px 24px rgba(0,0,0,0.55)' }
              }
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
              className="rounded-full p-2 text-white/85 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <SkipForward className="h-5 w-5 fill-current" aria-hidden="true" />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
