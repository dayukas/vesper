import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  HardDriveDownload,
  Headphones,
  Heart,
  Loader2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Settings2,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { EQSettings, LyricLine, RepeatMode, Track } from '../types/music';
import {
  getActiveLyricIndex,
  getActiveLyricProgress,
  getInstrumentalGapInfo,
  sanitizeLyricsForDuration,
} from '../utils/lyrics';
import {
  formatLyricsOffset,
  type ShuffleMode,
  type SleepTimerMode,
} from '../utils/playbackTools';
import { formatDisplayArtist, formatDisplayTitle, formatTime } from '../utils/formatters';
import { getTrackFallbackArtworkUrl, reportBrokenTrackArtwork } from '../utils/artworkCandidates';
import {
  deriveCoverControlsPalette,
  getAmbientRgbFromArtwork,
  getCachedAmbientPalette,
  sampleAmbientPaletteFromImage,
  type AmbientCoverPalette,
} from '../utils/accentColor';
import {
  computeSwipeDismissState,
  detectHorizontalSkipSwipe,
} from '../utils/mobileLayout';
import { ArtistLinks } from './ArtistLinks';
import { Artwork } from './Artwork';
import { EqualizerPopover } from './EqualizerPopover';
import { PlaybackToolsPopover } from './PlaybackToolsPopover';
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
  queueTracks?: Track[];
  continuationStartIndex?: number | null;
  continuationLabel?: string | null;
  smartShuffle?: boolean;
  repeatMode?: RepeatMode;
  playbackRate?: number;
  sleepMode?: SleepTimerMode;
  sleepRemainingSec?: number | null;
  loopA?: number | null;
  loopB?: number | null;
  shuffleMode?: ShuffleMode;
  eq?: EQSettings;
  backgroundPlayback?: boolean;
  onToggleSmartShuffle?: () => void;
  onCycleRepeat?: () => void;
  onEqChange?: (eq: EQSettings) => void;
  onSetSleepMinutes?: (minutes: number | null) => void;
  onSetSleepEndOfTrack?: () => void;
  onSetPlaybackRate?: (rate: number) => void;
  onSetLoopA?: (sec: number) => void;
  onSetLoopB?: (sec: number) => void;
  onClearLoop?: () => void;
  onSetShuffleMode?: (mode: ShuffleMode) => void;
  onBlockCurrentTrack?: () => void;
  onBlockCurrentArtist?: (artistName?: string) => void;
  onToggleBackgroundPlayback?: () => void;
  onPlayFromQueue?: (track: Track) => void;
  onRemoveQueueItem?: (index: number) => void;
  onClearQueue?: () => void;
  onShareTrack?: (track: Track) => void;
  onMoreLikeThis?: () => void;
  onSaveTrackOffline?: (track: Track) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  downloadingTrackId?: string | null;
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
                  ? '0 0 12px rgba(var(--vesper-fs-accent-rgb, var(--vesper-accent-rgb)), 0.7)'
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
  queueTracks = [],
  continuationStartIndex = null,
  continuationLabel = null,
  smartShuffle = true,
  repeatMode = 'off',
  playbackRate = 1,
  sleepMode = 'off',
  sleepRemainingSec = null,
  loopA = null,
  loopB = null,
  shuffleMode = 'smart',
  eq,
  backgroundPlayback = true,
  onToggleSmartShuffle,
  onCycleRepeat,
  onEqChange,
  onSetSleepMinutes,
  onSetSleepEndOfTrack,
  onSetPlaybackRate,
  onSetLoopA,
  onSetLoopB,
  onClearLoop,
  onSetShuffleMode,
  onBlockCurrentTrack,
  onBlockCurrentArtist,
  onToggleBackgroundPlayback,
  onPlayFromQueue,
  onRemoveQueueItem,
  onClearQueue,
  onShareTrack,
  onMoreLikeThis,
  onSaveTrackOffline,
  onRemoveOfflineTrack,
  downloadingTrackId = null,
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
  const dismissTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const coverSwipeStartRef = useRef<{ x: number; y: number; timeMs: number } | null>(null);

  const [coverPalette, setCoverPalette] = useState<AmbientCoverPalette | null>(null);
  const [chromeActive, setChromeActive] = useState(true);
  const [manualScrollPaused, setManualScrollPaused] = useState(false);
  const [hoverSeek, setHoverSeek] = useState<{ pct: number; sec: number } | null>(null);
  const [mobileTab, setMobileTab] = useState<'now' | 'lyrics' | 'queue'>('now');
  const [dismissOffsetY, setDismissOffsetY] = useState(0);
  const [mobileEqOpen, setMobileEqOpen] = useState(false);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [desktopToolsOpen, setDesktopToolsOpen] = useState(false);

  const displayTitle = useMemo(
    () => formatDisplayTitle(currentTrack.title, currentTrack.artist),
    [currentTrack.title, currentTrack.artist]
  );

  const cleanAlbum = useMemo(() => {
    const raw = (currentTrack.album || '').replace(/\s+/g, ' ').trim();
    if (!raw || raw === 'YouTube Music' || raw === 'Single') return '';
    if (/^[\s,.;:!?•·|/&+\-–—_]+$/.test(raw)) return '';
    return raw;
  }, [currentTrack.album]);

  const currentIdx = queueTracks.findIndex((t) => t.id === currentTrack.id);
  const upNext = currentIdx >= 0 ? queueTracks.slice(currentIdx + 1) : queueTracks;
  const realOffset = currentIdx >= 0 ? currentIdx + 1 : 0;

  const eqActive = Boolean(
    eq?.enabled &&
      (Math.abs(eq.bassDb) > 0.05 || Math.abs(eq.midDb) > 0.05 || Math.abs(eq.trebleDb) > 0.05)
  );
  const toolsActive =
    sleepMode !== 'off' ||
    Math.abs(playbackRate - 1) > 0.01 ||
    (loopA !== null && loopB !== null);

  // Extract dual-tone dominant + secondary colors from cover art (chromatic or silver/slate monochrome)
  useEffect(() => {
    const imgUrl = currentTrack.artwork?.imageUrl;
    const cached = getCachedAmbientPalette(imgUrl);
    if (cached) {
      setCoverPalette(cached);
      return;
    }

    const fallback = getAmbientRgbFromArtwork(currentTrack.artwork);
    const isGenericCrimson =
      fallback === '208, 24, 64' || fallback === '240, 96, 120' || isMutedRgb(fallback);
    if (!imgUrl) {
      setCoverPalette(
        isGenericCrimson
          ? null
          : {
              primaryRgb: fallback,
              secondaryRgb: fallback,
              glowRgb: fallback,
              isMonochrome: false,
            }
      );
      return;
    }

    setCoverPalette(
      isGenericCrimson
        ? null
        : {
            primaryRgb: fallback,
            secondaryRgb: fallback,
            glowRgb: fallback,
            isMonochrome: false,
          }
    );

    const controller = new AbortController();
    void sampleAmbientPaletteFromImage(imgUrl, controller.signal).then((palette) => {
      if (!controller.signal.aborted && palette) {
        setCoverPalette(palette);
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
        if (desktopToolsOpen) {
          setDesktopToolsOpen(false);
        } else if (mobileToolsOpen || mobileEqOpen) {
          setMobileToolsOpen(false);
          setMobileEqOpen(false);
        } else {
          onClose();
        }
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
    desktopToolsOpen,
    mobileToolsOpen,
    mobileEqOpen,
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

  const primaryWashRgb = coverPalette?.primaryRgb ?? 'var(--vesper-accent-deep-rgb)';
  const secondaryWashRgb = coverPalette?.secondaryRgb ?? 'var(--vesper-accent-rgb)';
  const glowWashRgb = coverPalette?.glowRgb ?? primaryWashRgb;
  const controlsPalette = useMemo(
    () => deriveCoverControlsPalette(coverPalette),
    [coverPalette]
  );

  const swipeDismiss = computeSwipeDismissState(
    dismissOffsetY,
    typeof window !== 'undefined' ? window.innerHeight : 844
  );

  const adaptiveVars: Record<string, string> = controlsPalette
    ? {
        '--vesper-fs-accent-rgb': controlsPalette.accentRgb,
        '--vesper-fs-accent': `rgb(${controlsPalette.accentRgb})`,
        '--vesper-fs-accent-deep': `rgb(${controlsPalette.accentDeepRgb})`,
        '--vesper-fs-bar-bg': controlsPalette.barGradient,
        '--vesper-fs-play-bg': controlsPalette.playButtonBg,
        '--vesper-fs-play-hover-bg': controlsPalette.playButtonHoverBg,
        '--vesper-fs-play-fg': controlsPalette.playButtonFg,
        '--vesper-accent': `rgb(${controlsPalette.accentRgb})`,
        '--vesper-accent-deep': `rgb(${controlsPalette.accentDeepRgb})`,
        '--vesper-accent-rgb': controlsPalette.accentRgb,
      }
    : {};

  return (
    <div
      data-fullscreen-lyrics="true"
      data-cover-adaptive={controlsPalette ? 'true' : 'false'}
      onMouseMove={bumpChromeActivity}
      onPointerDown={bumpChromeActivity}
      style={{
        ...adaptiveVars,
        ...(dismissOffsetY > 0
          ? {
              transform: `translateY(${swipeDismiss.offsetPx}px)`,
              opacity: swipeDismiss.opacity,
            }
          : {}),
      } as React.CSSProperties}
      className={`vesper-safe-top vesper-safe-bottom fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#070709] ${
        dismissOffsetY > 0 ? 'transition-none' : 'transition-[transform,opacity] duration-200'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Fullscreen now playing and lyrics"
    >
      {/* Cover-Reactive Dual-Tone Backdrop harmonized cleanly into Vesper's Obsidian Style */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {currentTrack.artwork.imageUrl ? (
          <div
            className={`h-full w-full transition-opacity duration-1000 ${
              isPlaying ? 'opacity-72' : 'opacity-58'
            }`}
            style={{
              WebkitMaskImage:
                'radial-gradient(ellipse 105% 108% at 38% 46%, rgba(0, 0, 0, 0.96) 0%, rgba(0, 0, 0, 0.68) 54%, rgba(0, 0, 0, 0.24) 94%)',
              maskImage:
                'radial-gradient(ellipse 105% 108% at 38% 46%, rgba(0, 0, 0, 0.96) 0%, rgba(0, 0, 0, 0.68) 54%, rgba(0, 0, 0, 0.24) 94%)',
            }}
          >
            <ResilientCoverImg
              src={currentTrack.artwork.imageUrl}
              alt=""
              decorative
              priority
              targetPx={180}
              className={`h-full w-full scale-[1.42] object-cover object-center blur-[98px] transform-gpu transition-[filter,opacity] duration-1000 ${
                coverPalette?.isMonochrome
                  ? 'saturate-[0.12] contrast-[1.08] brightness-[0.82]'
                  : 'saturate-[1.52] brightness-[0.86]'
              }`}
              fallback={
                <div
                  className="h-full w-full opacity-92 blur-[88px] transform-gpu transition-[background] duration-1000"
                  style={{
                    background: `radial-gradient(circle at 24% 46%, rgba(${primaryWashRgb}, 0.8), rgba(${secondaryWashRgb}, 0.52) 52%, #070709 88%)`,
                  }}
                />
              }
            />
          </div>
        ) : (
          <div
            className="h-full w-full opacity-82 blur-[88px] transform-gpu transition-[background] duration-1000"
            style={{
              background: `radial-gradient(circle at 24% 46%, rgba(${primaryWashRgb}, 0.72), rgba(${secondaryWashRgb}, 0.44) 50%, #070709 88%)`,
            }}
          />
        )}

        {/* Balanced dual-tone atmospheric mesh over Vesper obsidian (#070709) — preserves genuine cover hue & sharp lyric legibility */}
        <div
          className="absolute inset-0 transition-[background,opacity] duration-1000"
          style={{
            background: coverPalette
              ? `
                radial-gradient(96% 88% at 16% 42%, rgba(${primaryWashRgb}, ${isPlaying ? 0.5 : 0.36}) 0%, rgba(${primaryWashRgb}, ${isPlaying ? 0.22 : 0.14}) 40%, transparent 74%),
                radial-gradient(92% 86% at 86% 18%, rgba(${secondaryWashRgb}, ${isPlaying ? 0.44 : 0.32}) 0%, rgba(${secondaryWashRgb}, ${isPlaying ? 0.16 : 0.1}) 46%, transparent 78%),
                radial-gradient(74% 64% at 58% 92%, rgba(${glowWashRgb}, ${isPlaying ? 0.22 : 0.14}) 0%, transparent 72%),
                radial-gradient(58% 48% at 24% 88%, rgba(${secondaryWashRgb}, ${isPlaying ? 0.18 : 0.1}) 0%, transparent 70%),
                linear-gradient(180deg, rgba(7, 7, 9, 0.22) 0%, rgba(7, 7, 9, 0.38) 48%, rgba(7, 7, 9, 0.82) 100%),
                linear-gradient(90deg, rgba(7, 7, 9, 0.12) 0%, rgba(7, 7, 9, 0.36) 56%, rgba(7, 7, 9, 0.58) 100%)
              `
              : `
                radial-gradient(108% 92% at 18% 46%, rgba(var(--vesper-accent-deep-rgb), ${isPlaying ? 0.36 : 0.24}) 0%, rgba(var(--vesper-accent-rgb), ${isPlaying ? 0.15 : 0.09}) 44%, transparent 76%),
                radial-gradient(92% 82% at 88% 18%, rgba(var(--vesper-accent-rgb), ${isPlaying ? 0.2 : 0.12}) 0%, transparent 74%),
                linear-gradient(132deg, rgba(7, 7, 9, 0.16) 0%, rgba(7, 7, 9, 0.48) 54%, rgba(7, 7, 9, 0.88) 100%)
              `,
          }}
        />
      </div>

      {/* Mobile Swipe-Down Drag Handle + Top Chrome */}
      <header
        data-fullscreen-chrome="true"
        onTouchStart={(e) => {
          const touch = e.touches[0];
          if (!touch) return;
          dismissTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
        }}
        onTouchMove={(e) => {
          const start = dismissTouchStartRef.current;
          const touch = e.touches[0];
          if (!start || !touch) return;
          const dy = touch.clientY - start.y;
          const dx = Math.abs(touch.clientX - start.x);
          if (dy > 8 && dy > dx) {
            setDismissOffsetY(Math.min(260, dy));
          }
        }}
        onTouchEnd={() => {
          if (
            computeSwipeDismissState(
              dismissOffsetY,
              typeof window !== 'undefined' ? window.innerHeight : 844
            ).shouldDismiss
          ) {
            onClose();
          }
          setDismissOffsetY(0);
          dismissTouchStartRef.current = null;
        }}
        className={`relative z-20 flex shrink-0 flex-col px-4 pt-2 pb-1 md:h-14 md:flex-row md:items-center md:justify-between md:px-10 md:py-0 transition-opacity duration-300 ${
          showBrightChrome ? 'opacity-100' : 'md:opacity-45 md:hover:opacity-100'
        }`}
      >
        {/* Subtle mobile drag indicator */}
        <div className="mb-1.5 flex justify-center md:hidden" aria-hidden="true">
          <span className="h-1 w-9 rounded-full bg-white/25" />
        </div>

        <div className="flex w-full items-center justify-between gap-2">
          {/* Mobile Collapse Chevron + Title (Desktop shows Track · Artist) */}
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              aria-label="Minimize now playing"
              className="flex h-11 w-11 -ml-1.5 shrink-0 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/[0.08] md:hidden"
            >
              <ChevronDown className="h-6 w-6" aria-hidden="true" />
            </button>
            <span className="hidden truncate text-[12.5px] font-medium text-white/60 md:inline">
              {displayTitle}
            </span>
            {currentTrack.artist && (
              <>
                <span aria-hidden="true" className="hidden text-white/30 md:inline">·</span>
                <span className="hidden truncate text-[12.5px] text-white/42 md:inline">
                  {formatDisplayArtist(currentTrack.artist)}
                </span>
              </>
            )}
          </div>

          {/* Mobile Segmented Tabs: Now · Lyrics · Queue */}
          <div
            className="flex items-center gap-1 rounded-full bg-white/[0.08] p-1 backdrop-blur-md md:hidden"
            role="tablist"
            aria-label="Mobile player sections"
          >
            {(
              [
                { id: 'now', label: 'Now' },
                { id: 'lyrics', label: 'Lyrics' },
                { id: 'queue', label: upNext.length > 0 ? `Queue (${upNext.length})` : 'Queue' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={mobileTab === t.id}
                onClick={() => setMobileTab(t.id)}
                className={`min-h-[32px] rounded-full px-3 text-[12px] font-semibold whitespace-nowrap transition-colors ${
                  mobileTab === t.id
                    ? 'bg-[#FCFCFC] text-[#070709]'
                    : 'text-white/70 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {safeLyrics.length > 0 && onAdjustLyricsOffset && (
              <div
                className={`items-center gap-0.5 rounded-full bg-white/[0.06] px-1.5 py-0.5 backdrop-blur-md transition-opacity ${
                  mobileTab === 'lyrics' ? 'flex' : 'hidden md:flex'
                } ${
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
              className="hidden h-9 w-9 items-center justify-center rounded-full bg-white/[0.08] text-white/85 backdrop-blur-md transition-all hover:scale-105 hover:bg-white/[0.16] hover:text-white md:flex"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Grid */}
      <div className="relative z-10 mx-auto grid min-h-0 w-full max-w-[1260px] flex-1 grid-cols-1 items-center gap-4 px-5 pb-1 md:grid-cols-[minmax(250px,360px)_1fr] md:gap-14 md:px-10 md:pb-2">
        {/* Left: Artwork & Track Info (Desktop always visible; Mobile visible on 'now' tab with cover swipe to skip) */}
        <div
          className={`${
            mobileTab === 'now' ? 'flex' : 'hidden md:flex'
          } min-h-0 flex-col items-center justify-center md:items-start`}
        >
          <div
            onTouchStart={(e) => {
              const touch = e.touches[0];
              if (!touch) return;
              coverSwipeStartRef.current = { x: touch.clientX, y: touch.clientY, timeMs: Date.now() };
            }}
            onTouchEnd={(e) => {
              const start = coverSwipeStartRef.current;
              const touch = e.changedTouches[0];
              coverSwipeStartRef.current = null;
              if (!start || !touch) return;
              const dir = detectHorizontalSkipSwipe(
                touch.clientX - start.x,
                touch.clientY - start.y,
                56
              );
              if (dir === 'next') onNext();
              else if (dir === 'prev') onPrev();
            }}
            className="overflow-hidden rounded-2xl transition-shadow duration-700"
            style={{
              boxShadow: `0 30px 92px -16px rgba(${glowWashRgb}, ${isPlaying ? 0.62 : 0.42}), 0 20px 44px -12px rgba(0, 0, 0, 0.82)`,
            }}
          >
            <Artwork
              artwork={currentTrack.artwork}
              alt={currentTrack.album}
              sizeClass="w-[min(300px,74vw,36dvh)] md:w-[min(340px,38vh,30vw)] aspect-square"
              roundedClass="rounded-2xl"
              className="border border-white/[0.1]"
              priority
              fallbackImageUrl={getTrackFallbackArtworkUrl(currentTrack)}
              onPrimaryFailed={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
              onImageExhausted={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
            />
          </div>

          <div className="mt-4 w-full max-w-[340px] text-center md:mt-5 md:max-w-[360px] md:text-left">
            <h1 className="line-clamp-2 text-balance font-display text-[22px] leading-[1.16] font-bold tracking-tight text-[#FCFCFC] md:text-[clamp(22px,2.4vw,30px)]">
              {displayTitle}
            </h1>
            <div className="mt-1.5 truncate text-[15px] font-medium text-[#C8C8D2] md:text-[16px]">
              <ArtistLinks
                artist={currentTrack.artist}
                onOpenArtist={(name) => {
                  onOpenArtist(name);
                  onClose();
                }}
                linkClassName="transition-colors hover:text-[#F06078] hover:underline focus-visible:text-[#F06078] focus-visible:underline focus-visible:outline-none"
              />
            </div>
            {(cleanAlbum || currentTrack.year) && (
              <p className="mt-1 truncate text-[12.5px] text-white/48 md:text-[13px]">
                {cleanAlbum}
                {cleanAlbum && currentTrack.year ? ' · ' : ''}
                {currentTrack.year || ''}
              </p>
            )}

            {/* Mobile: quick switch to synced lyrics / active background audio indicator */}
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 md:hidden">
              {safeLyrics.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMobileTab('lyrics')}
                  className="max-w-full truncate rounded-full border border-white/[0.12] bg-white/[0.06] px-3 py-1 text-[11.5px] font-medium text-white/85"
                >
                  {activeLyricIdx >= 0 && safeLyrics[activeLyricIdx]
                    ? `“${safeLyrics[activeLyricIdx].text}”`
                    : 'View synced lyrics'}
                </button>
              )}
              {backgroundPlayback && (
                <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 text-[10.5px] font-medium text-[#70d69c]">
                  <Headphones className="h-3 w-3" aria-hidden="true" />
                  <span>BG Play On</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Compact mobile/narrow header inside Lyrics / Queue stage */}
        {mobileTab !== 'now' && (
          <div className="flex shrink-0 items-center gap-3.5 md:hidden">
            <Artwork
              artwork={currentTrack.artwork}
              alt={currentTrack.album}
              sizeClass="h-12 w-12 shrink-0"
              roundedClass="rounded-xl"
              className="border border-white/[0.12]"
              priority
              fallbackImageUrl={getTrackFallbackArtworkUrl(currentTrack)}
              onPrimaryFailed={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
              onImageExhausted={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
            />
            <div className="min-w-0 flex-1">
              <h1 className="truncate font-display text-[16px] font-bold text-[#FCFCFC]">
                {displayTitle}
              </h1>
              <div className="truncate text-[12.5px] text-[#C8C8D2]">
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
        )}

        {/* Mobile Queue Tab View */}
        {mobileTab === 'queue' && (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:hidden">
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <p className="text-[13px] font-semibold text-white/80">
                Up Next {upNext.length > 0 ? `(${upNext.length})` : ''}
              </p>
              {onClearQueue && upNext.length > 0 && (
                <button
                  type="button"
                  onClick={onClearQueue}
                  className="min-h-[34px] rounded-full px-3 text-[12px] font-medium text-white/65 hover:text-[#F85038]"
                >
                  Clear queue
                </button>
              )}
            </div>
            <div className="flex-1 space-y-1 overflow-y-auto overscroll-contain pr-1">
              {upNext.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center py-12 text-center">
                  <p className="font-display text-[16px] font-semibold text-white/85">Queue is empty</p>
                  <p className="mt-1 text-[13px] text-white/50">
                    Pick a song or playlist to fill your Up Next list.
                  </p>
                </div>
              ) : (
                upNext.map((track, idx) => {
                  const realIndex = idx + realOffset;
                  const showContinuationHeader =
                    continuationStartIndex !== null &&
                    continuationStartIndex >= 0 &&
                    idx === continuationStartIndex;
                  return (
                    <div key={`${track.id}-${idx}`}>
                      {showContinuationHeader && (
                        <div className="mt-3 mb-1.5 flex items-center gap-2 border-t border-white/[0.08] px-1 pt-2.5">
                          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
                          <p className="truncate text-[11.5px] font-semibold text-white/80">
                            {continuationLabel || 'Continuing with the same vibe'}
                          </p>
                        </div>
                      )}
                      <div className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-2.5 py-2">
                        <button
                          type="button"
                          onClick={() => onPlayFromQueue?.(track)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                        >
                          <Artwork
                            artwork={track.artwork}
                            alt={track.album}
                            sizeClass="h-10 w-10 shrink-0"
                            roundedClass="rounded-lg"
                            fallbackImageUrl={getTrackFallbackArtworkUrl(track)}
                            onPrimaryFailed={(failedUrl) => reportBrokenTrackArtwork(track.id, failedUrl)}
                            onImageExhausted={(failedUrl) => reportBrokenTrackArtwork(track.id, failedUrl)}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13.5px] font-semibold text-[#FCFCFC]">
                              {formatDisplayTitle(track.title, track.artist)}
                            </p>
                            <p className="truncate text-[12px] text-white/60">
                              {formatDisplayArtist(track.artist)}
                            </p>
                          </div>
                        </button>
                        {onRemoveQueueItem && (
                          <button
                            type="button"
                            onClick={() => onRemoveQueueItem(realIndex)}
                            aria-label={`Remove ${track.title} from queue`}
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/55 hover:bg-white/[0.1] hover:text-[#F85038]"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Right: Synced Lyrics Stage (scrollbar-free + top/bottom fade mask) */}
        <div
          className={`relative h-full min-h-0 flex-col ${
            mobileTab === 'lyrics' ? 'flex' : 'hidden md:flex'
          }`}
        >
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

      {/* Seamless Bottom Transport */}
      <footer
        className={`relative z-20 shrink-0 bg-gradient-to-t from-[#070709]/88 via-[#070709]/40 to-transparent px-5 pt-3 pb-4 md:px-10 md:pt-8 md:pb-5 transition-opacity duration-300 ${
          showBrightChrome ? 'opacity-100' : 'md:opacity-45 md:hover:opacity-100'
        }`}
      >
        <div className="mx-auto flex max-w-[780px] flex-col gap-3">
          {/* Scrub Row with live hover timestamp tooltip */}
          <div className="flex items-center gap-3">
            <span className="w-10 text-right font-mono text-[11.5px] text-white/60 tabular-nums">
              {currentTrack.isLive ? 'LIVE' : formatTime(currentTimeSec)}
            </span>
            <div
              className="group/range relative flex h-7 flex-1 items-center md:h-5"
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
                  className="pointer-events-none absolute -top-6 hidden -translate-x-1/2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] text-white tabular-nums backdrop-blur-sm md:block"
                >
                  {formatTime(hoverSeek.sec)}
                </span>
              )}
              <div className="h-[4px] w-full overflow-hidden rounded-full bg-white/[0.16] md:h-[3.5px]">
                <div
                  data-testid="fullscreen-progress-fill"
                  className="h-full rounded-full transition-[width,background] duration-300"
                  style={{
                    width: `${progressPct}%`,
                    background:
                      'var(--vesper-fs-bar-bg, linear-gradient(90deg, var(--vesper-accent-deep), var(--vesper-accent)))',
                    boxShadow: controlsPalette
                      ? `0 0 12px rgba(${controlsPalette.accentRgb}, 0.45)`
                      : undefined,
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
                  className="vesper-range vesper-range-touch-visible absolute inset-0 h-full w-full"
                />
              )}
            </div>
            <span className="w-10 font-mono text-[11.5px] text-white/60 tabular-nums">
              {currentTrack.isLive ? 'On Air' : formatTime(currentTrack.durationSec)}
            </span>
          </div>

          {/* Primary Transport Controls */}
          <div className="flex items-center justify-center gap-3 sm:gap-5 md:gap-6">
            {onToggleSmartShuffle && (
              <button
                type="button"
                onClick={onToggleSmartShuffle}
                aria-pressed={smartShuffle}
                aria-label={smartShuffle ? 'Disable shuffle' : 'Enable shuffle'}
                className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors md:hidden ${
                  smartShuffle ? 'text-[#F06078]' : 'text-white/65 hover:text-white'
                }`}
              >
                <Shuffle className="h-5 w-5" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={onToggleLike}
              aria-label={isLiked ? 'Remove from favorites' : 'Add to favorites'}
              className={`hidden h-10 w-10 items-center justify-center rounded-full transition-colors md:flex ${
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
              className="flex h-11 w-11 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <SkipBack className="h-6 w-6 fill-current md:h-5 md:w-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              data-testid="fullscreen-play-btn"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="vesper-fs-play-btn flex h-14 w-14 items-center justify-center rounded-full bg-[#FCFCFC] text-[#070709] transition-[transform,background,color,box-shadow] duration-300 hover:scale-105 active:scale-95 md:h-12 md:w-12"
              style={
                controlsPalette
                  ? {
                      boxShadow: isPlaying
                        ? `inset 0 1px 0 rgba(255,255,255,0.28), 0 10px 30px -6px rgba(${controlsPalette.accentRgb}, 0.62), 0 4px 14px rgba(0,0,0,0.6)`
                        : `inset 0 1px 0 rgba(255,255,255,0.24), 0 8px 24px -6px rgba(${controlsPalette.accentRgb}, 0.42), 0 4px 14px rgba(0,0,0,0.55)`,
                    }
                  : isPlaying
                  ? {
                      boxShadow:
                        '0 10px 30px -6px rgba(var(--vesper-accent-rgb), 0.55), 0 4px 14px rgba(0,0,0,0.6)',
                    }
                  : { boxShadow: '0 8px 24px rgba(0,0,0,0.55)' }
              }
            >
              {isPlaying ? (
                <Pause className="h-6 w-6 fill-current md:h-5 md:w-5" aria-hidden="true" />
              ) : (
                <Play className="ml-0.5 h-6 w-6 fill-current md:h-5 md:w-5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="Next track"
              className="flex h-11 w-11 items-center justify-center rounded-full text-white/85 transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <SkipForward className="h-6 w-6 fill-current md:h-5 md:w-5" aria-hidden="true" />
            </button>

            {onCycleRepeat && (
              <button
                type="button"
                onClick={onCycleRepeat}
                aria-label={`Repeat mode ${repeatMode}`}
                className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors md:hidden ${
                  repeatMode !== 'off' ? 'text-[#F06078]' : 'text-white/65 hover:text-white'
                }`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Repeat className="h-5 w-5" aria-hidden="true" />
                )}
              </button>
            )}

            {/* Symmetrical desktop Playback tools trigger beside Next (mirrors Heart on the left) */}
            {onSetSleepMinutes &&
              onSetSleepEndOfTrack &&
              onSetPlaybackRate &&
              onSetLoopA &&
              onSetLoopB &&
              onClearLoop &&
              onSetShuffleMode &&
              onBlockCurrentTrack && (
                <div className="relative hidden md:block">
                  <button
                    type="button"
                    onClick={() => {
                      setDesktopToolsOpen((o) => !o);
                      bumpChromeActivity();
                    }}
                    aria-expanded={desktopToolsOpen}
                    aria-label="Open playback tools"
                    title="Playback tools (timer, speed, loop, hide)"
                    className={`relative flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                      desktopToolsOpen
                        ? 'bg-white/[0.12] text-[var(--vesper-accent)]'
                        : toolsActive
                        ? 'text-[var(--vesper-accent)] hover:bg-white/[0.08]'
                        : 'text-white/65 hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    <Settings2 className="h-[19px] w-[19px]" aria-hidden="true" />
                    {toolsActive && !desktopToolsOpen && (
                      <span
                        aria-hidden="true"
                        className="absolute top-2 right-2 h-1.5 w-1.5 rounded-full bg-[var(--vesper-accent)]"
                      />
                    )}
                  </button>
                  {desktopToolsOpen && (
                    <PlaybackToolsPopover
                      currentTrack={currentTrack}
                      currentTimeSec={currentTimeSec}
                      durationSec={currentTrack.durationSec}
                      sleepMode={sleepMode}
                      sleepRemainingSec={sleepRemainingSec}
                      playbackRate={playbackRate}
                      loopA={loopA}
                      loopB={loopB}
                      shuffleMode={shuffleMode}
                      backgroundPlayback={backgroundPlayback}
                      onToggleBackgroundPlayback={onToggleBackgroundPlayback}
                      onSetSleepMinutes={onSetSleepMinutes}
                      onSetSleepEndOfTrack={onSetSleepEndOfTrack}
                      onSetPlaybackRate={onSetPlaybackRate}
                      onSetLoopA={onSetLoopA}
                      onSetLoopB={onSetLoopB}
                      onClearLoop={onClearLoop}
                      onSetShuffleMode={onSetShuffleMode}
                      onBlockCurrentTrack={onBlockCurrentTrack}
                      onBlockCurrentArtist={onBlockCurrentArtist}
                      onMoreLikeThis={onMoreLikeThis}
                      onClose={() => setDesktopToolsOpen(false)}
                    />
                  )}
                </div>
              )}
          </div>

          {/* Mobile Action Bar: Like, EQ, Playback Tools, Offline, Share */}
          <div className="flex items-center justify-around pt-1 md:hidden">
            <button
              type="button"
              onClick={onToggleLike}
              aria-label={isLiked ? 'Remove from favorites' : 'Add to favorites'}
              className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                isLiked ? 'text-[#F06078]' : 'text-white/70 hover:text-white'
              }`}
            >
              <Heart className={`h-5 w-5 ${isLiked ? 'fill-current' : ''}`} aria-hidden="true" />
            </button>

            {eq && onEqChange && (
              <button
                type="button"
                onClick={() => {
                  setMobileEqOpen((o) => !o);
                  setMobileToolsOpen(false);
                }}
                aria-label="Open equalizer"
                className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                  mobileEqOpen || eqActive ? 'text-[#F06078]' : 'text-white/70 hover:text-white'
                }`}
              >
                <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
              </button>
            )}

            {onSetSleepMinutes &&
              onSetSleepEndOfTrack &&
              onSetPlaybackRate &&
              onSetLoopA &&
              onSetLoopB &&
              onClearLoop &&
              onSetShuffleMode &&
              onBlockCurrentTrack && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileToolsOpen((o) => !o);
                    setMobileEqOpen(false);
                  }}
                  aria-label="Open playback tools"
                  className={`relative flex h-11 w-11 items-center justify-center rounded-xl transition-colors ${
                    mobileToolsOpen
                      ? 'bg-white/[0.12] text-[var(--vesper-accent)]'
                      : toolsActive
                      ? 'text-[var(--vesper-accent)]'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  <Settings2 className="h-5 w-5" aria-hidden="true" />
                  {toolsActive && !mobileToolsOpen && (
                    <span
                      aria-hidden="true"
                      className="absolute top-2.5 right-2.5 h-1.5 w-1.5 rounded-full bg-[var(--vesper-accent)]"
                    />
                  )}
                </button>
              )}

            {(onSaveTrackOffline || onRemoveOfflineTrack) && (
              <button
                type="button"
                onClick={() => {
                  if (currentTrack.offlineCached) {
                    onRemoveOfflineTrack?.(currentTrack.id);
                  } else {
                    onSaveTrackOffline?.(currentTrack);
                  }
                }}
                aria-label={currentTrack.offlineCached ? 'Remove offline copy' : 'Save track offline'}
                className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                  currentTrack.offlineCached ? 'text-[#70d69c]' : 'text-white/70 hover:text-white'
                }`}
              >
                {downloadingTrackId === currentTrack.id ? (
                  <Loader2 className="h-5 w-5 animate-spin text-[#F06078]" aria-hidden="true" />
                ) : currentTrack.offlineCached ? (
                  <Check className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <HardDriveDownload className="h-5 w-5" aria-hidden="true" />
                )}
              </button>
            )}

            {onShareTrack && (
              <button
                type="button"
                onClick={() => onShareTrack(currentTrack)}
                aria-label={`Share ${currentTrack.title}`}
                className="flex h-11 w-11 items-center justify-center rounded-full text-white/70 transition-colors hover:text-[#F06078]"
              >
                <Share2 className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Sheet EQ & Playback Tools inside Fullscreen Modal */}
      {mobileEqOpen && eq && onEqChange && (
        <EqualizerPopover
          eq={eq}
          onChange={onEqChange}
          onClose={() => setMobileEqOpen(false)}
        />
      )}
      {mobileToolsOpen &&
        onSetSleepMinutes &&
        onSetSleepEndOfTrack &&
        onSetPlaybackRate &&
        onSetLoopA &&
        onSetLoopB &&
        onClearLoop &&
        onSetShuffleMode &&
        onBlockCurrentTrack && (
          <PlaybackToolsPopover
            currentTrack={currentTrack}
            currentTimeSec={currentTimeSec}
            durationSec={currentTrack.durationSec}
            sleepMode={sleepMode}
            sleepRemainingSec={sleepRemainingSec}
            playbackRate={playbackRate}
            loopA={loopA}
            loopB={loopB}
            shuffleMode={shuffleMode}
            backgroundPlayback={backgroundPlayback}
            onToggleBackgroundPlayback={onToggleBackgroundPlayback}
            onSetSleepMinutes={onSetSleepMinutes}
            onSetSleepEndOfTrack={onSetSleepEndOfTrack}
            onSetPlaybackRate={onSetPlaybackRate}
            onSetLoopA={onSetLoopA}
            onSetLoopB={onSetLoopB}
            onClearLoop={onClearLoop}
            onSetShuffleMode={onSetShuffleMode}
            onBlockCurrentTrack={onBlockCurrentTrack}
            onBlockCurrentArtist={onBlockCurrentArtist}
            onMoreLikeThis={onMoreLikeThis}
            onClose={() => setMobileToolsOpen(false)}
          />
        )}
    </div>
  );
}
