import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignLeft,
  Disc3,
  ExternalLink,
  Ghost,
  GripHorizontal,
  Heart,
  ListMusic,
  Palette,
  Pause,
  Pin,
  PinOff,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { LyricLine, MiniPlayerThemeId, RepeatMode, Track } from '../types/music';
import {
  getActiveLyricIndex,
  getActiveLyricProgress,
  getInstrumentalGapInfo,
  sanitizeLyricsForDuration,
} from '../utils/lyrics';
import { formatDisplayArtist, formatDisplayTitle, formatTime } from '../utils/formatters';
import { formatLyricsOffset } from '../utils/playbackTools';
import {
  getAmbientRgbFromArtwork,
  getCachedAmbientPalette,
  sampleAmbientPaletteFromImage,
} from '../utils/accentColor';
import {
  DEFAULT_MINI_PLAYER_THEME,
  MINI_PLAYER_THEME_OPTIONS,
  normalizeMiniPlayerTheme,
} from '../utils/theme';
import {
  clampMiniPlayerRect,
  computeKaraokeSweepMask,
  computeResizedMiniPlayerRect,
  formatRemainingTime,
  getGhostLyricWindow,
  getMiniPlayerLyricScale,
  GHOST_LYRIC_TEXT_SHADOW,
  loadMiniPlayerState,
  saveMiniPlayerState,
  switchMiniPlayerTabWithResize,
  type MiniPlayerResizeEdge,
  type MiniPlayerState,
  type MiniPlayerTab,
} from '../utils/lyricsMiniPlayer';
import { Artwork } from './Artwork';
import { getTrackFallbackArtworkUrl, reportBrokenTrackArtwork } from '../utils/artworkCandidates';

interface DocumentPiPAPI {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>;
}

function getDocumentPiP(): DocumentPiPAPI | null {
  if (typeof window === 'undefined') return null;
  const api = (window as unknown as { documentPictureInPicture?: DocumentPiPAPI }).documentPictureInPicture;
  return api && typeof api.requestWindow === 'function' ? api : null;
}

function copyStylesToWindow(targetDoc: Document): void {
  targetDoc.head.querySelectorAll('[data-vesper-pip-style="true"]').forEach((el) => el.remove());

  Array.from(document.styleSheets).forEach((sheet) => {
    try {
      const rules = Array.from(sheet.cssRules)
        .map((r) => r.cssText)
        .join('\n');
      const style = targetDoc.createElement('style');
      style.setAttribute('data-vesper-pip-style', 'true');
      style.textContent = rules;
      targetDoc.head.appendChild(style);
    } catch {
      if (sheet.href) {
        const link = targetDoc.createElement('link');
        link.rel = 'stylesheet';
        link.href = sheet.href;
        link.setAttribute('data-vesper-pip-style', 'true');
        targetDoc.head.appendChild(link);
      }
    }
  });

  // Preserve custom fonts, theme & accent variables inside the OS PiP window
  targetDoc.documentElement.className = document.documentElement.className;
  [
    'theme',
    'glassAccent',
    'accentOverride',
    'fontPreset',
    'cornerRadius',
    'surfaceDepth',
    'artworkStyle',
    'density',
    'reduceMotion',
  ].forEach((key) => {
    const val = document.documentElement.dataset[key];
    if (val) targetDoc.documentElement.dataset[key] = val;
    else delete targetDoc.documentElement.dataset[key];
  });
  [
    '--vesper-glass-accent',
    '--vesper-glass-accent-soft',
    '--vesper-glass-accent-deep',
    '--vesper-glass-rgb',
    '--vesper-glass-secondary-rgb',
    '--vesper-accent',
    '--vesper-accent-deep',
    '--vesper-accent-soft',
    '--vesper-accent-rgb',
    '--vesper-accent-deep-rgb',
    '--vesper-radius-card',
    '--vesper-radius-control',
    '--vesper-radius-artwork',
    '--vesper-font-display',
    '--vesper-font-body',
  ].forEach((prop) => {
    const val = document.documentElement.style.getPropertyValue(prop);
    if (val) targetDoc.documentElement.style.setProperty(prop, val);
    else targetDoc.documentElement.style.removeProperty(prop);
  });
  targetDoc.body.style.margin = '0';
  targetDoc.body.style.padding = '0';
  targetDoc.body.style.backgroundColor = '#070709';
  targetDoc.body.style.color = '#fcfcfc';
  targetDoc.body.style.overflow = 'hidden';
  targetDoc.body.style.height = '100vh';
}

function isMutedRgb(rgbStr: string): boolean {
  const parts = rgbStr.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return true;
  const [r, g, b] = parts;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max > 0 ? (max - min) / max : 0;
  return sat < 0.25 || max < 55;
}

export interface MiniPlayerProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTimeSec: number;
  durationSec: number;
  lyrics: LyricLine[];
  queueTracks: Track[];
  smartShuffle: boolean;
  repeatMode: RepeatMode;
  continuationStartIndex?: number | null;
  continuationLabel?: string | null;
  lyricsOffsetSec?: number;
  miniPlayerTheme?: MiniPlayerThemeId;
  miniPlayerStyle?: {
    opacity: number;
    blurPx: number;
    lyricScale: number;
    lyricAlign: 'left' | 'center';
    showAmbientGlow: boolean;
    showBorderGlow: boolean;
  };
  onMiniPlayerThemeChange?: (theme: MiniPlayerThemeId) => void;
  onAdjustLyricsOffset?: (deltaSec: number) => void;
  onResetLyricsOffset?: () => void;
  isLiked?: boolean;
  onToggleLike?: () => void;
  volume?: number;
  muted?: boolean;
  onVolumeChange?: (vol: number) => void;
  onToggleMute?: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleSmartShuffle: () => void;
  onCycleRepeat: () => void;
  onPlayFromQueue: (track: Track) => void;
  onRemoveQueueItem: (index: number) => void;
  onClearQueue: () => void;
  onClose: () => void;
  nativeWindow?: boolean;
  alwaysOnTop?: boolean;
  onToggleAlwaysOnTop?: () => void;
  clickThrough?: boolean;
  onToggleClickThrough?: () => void;
  onNativeStartDrag?: () => void;
  onNativeStartResize?: (edge: MiniPlayerResizeEdge) => void;
  onNativeResizeWindow?: (width: number, height: number) => void;
  onNativeFocusMain?: () => void;
  onAfterInteract?: () => void;
}

export function MiniPlayer({
  currentTrack,
  isPlaying,
  currentTimeSec,
  durationSec,
  lyrics,
  queueTracks,
  smartShuffle,
  repeatMode,
  continuationStartIndex = null,
  continuationLabel = null,
  lyricsOffsetSec = 0,
  miniPlayerTheme,
  miniPlayerStyle,
  onMiniPlayerThemeChange,
  onAdjustLyricsOffset,
  onResetLyricsOffset,
  isLiked = false,
  onToggleLike,
  volume = 0.72,
  muted = false,
  onVolumeChange,
  onToggleMute,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleSmartShuffle,
  onCycleRepeat,
  onPlayFromQueue,
  onRemoveQueueItem,
  onClearQueue,
  onClose,
  nativeWindow = false,
  alwaysOnTop = true,
  onToggleAlwaysOnTop,
  clickThrough = false,
  onToggleClickThrough,
  onNativeStartDrag,
  onNativeStartResize,
  onNativeResizeWindow,
  onNativeFocusMain,
  onAfterInteract,
}: MiniPlayerProps) {
  const [state, setState] = useState<MiniPlayerState>(() => loadMiniPlayerState());
  const [localTheme, setLocalTheme] = useState<MiniPlayerThemeId>(DEFAULT_MINI_PLAYER_THEME);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [volumeMenuOpen, setVolumeMenuOpen] = useState(false);
  const [showRemainingTime, setShowRemainingTime] = useState(true);
  const [isInteracting, setIsInteracting] = useState(false);
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [ambientRgb, setAmbientRgb] = useState('158, 18, 44');
  const [ambientSecondaryRgb, setAmbientSecondaryRgb] = useState('92, 18, 46');
  const [pipSupported, setPipSupported] = useState(false);
  const [pipNotice, setPipNotice] = useState<string | null>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocusWithin, setIsFocusWithin] = useState(false);
  const [touchControlsOpen, setTouchControlsOpen] = useState(false);

  const activeMiniTheme: MiniPlayerThemeId = normalizeMiniPlayerTheme(
    miniPlayerTheme ?? localTheme
  );

  const triggerAfterInteract = useCallback(
    (e?: { detail?: number; currentTarget?: EventTarget | null }) => {
      if (e?.detail && e.detail > 0 && e.currentTarget instanceof HTMLElement) {
        e.currentTarget.blur();
      }
      onAfterInteract?.();
    },
    [onAfterInteract]
  );

  const handleSelectMiniTheme = useCallback(
    (next: MiniPlayerThemeId) => {
      setLocalTheme(next);
      onMiniPlayerThemeChange?.(next);
      setThemeMenuOpen(false);
      onAfterInteract?.();
    },
    [onAfterInteract, onMiniPlayerThemeChange]
  );

  const rafRef = useRef<number | null>(null);
  const interactionRef = useRef<{
    kind: 'drag' | 'resize';
    edge?: MiniPlayerResizeEdge;
    startClientX: number;
    startClientY: number;
    startRect: MiniPlayerState;
  } | null>(null);

  const lyricsScrollRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const userScrolledUntilRef = useRef(0);
  const latestStateRef = useRef(state);
  latestStateRef.current = state;

  const [nativeViewport, setNativeViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 344,
    h: typeof window !== 'undefined' ? window.innerHeight : 540,
  }));

  useEffect(() => {
    setPipSupported(nativeWindow ? false : Boolean(getDocumentPiP()));
  }, [nativeWindow]);

  // Persist position, size, and active tab cleanly (skip intermediate drag frames)
  useEffect(() => {
    if (isInteracting) return;
    if (nativeWindow) {
      saveMiniPlayerState({
        ...latestStateRef.current,
        width: nativeViewport.w,
        height: nativeViewport.h,
      });
      return;
    }
    saveMiniPlayerState(state);
  }, [state, isInteracting, nativeWindow, nativeViewport.w, nativeViewport.h]);

  // Keep inside viewport whenever browser window resizes (or track native window size for lyric scaling)
  useEffect(() => {
    const onResize = () => {
      if (nativeWindow) {
        setNativeViewport({ w: window.innerWidth, h: window.innerHeight });
        return;
      }
      setState((prev) => ({
        ...prev,
        ...clampMiniPlayerRect(prev, window.innerWidth, window.innerHeight),
      }));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [nativeWindow]);

  // Escape closes open popovers first, then closes floating mini player cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (volumeMenuOpen) {
        setVolumeMenuOpen(false);
        return;
      }
      if (themeMenuOpen) {
        setThemeMenuOpen(false);
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, themeMenuOpen, volumeMenuOpen]);

  // Close theme / volume popovers on pointerdown outside
  useEffect(() => {
    if (!themeMenuOpen && !volumeMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (themeMenuOpen && !target?.closest('[data-mini-theme-picker="true"]')) {
        setThemeMenuOpen(false);
      }
      if (volumeMenuOpen && !target?.closest('[data-mini-volume-picker="true"]')) {
        setVolumeMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [themeMenuOpen, volumeMenuOpen]);

  const pipWindowRef = useRef<Window | null>(null);
  pipWindowRef.current = pipWindow;

  // Clean up OS Document PiP window on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      const win = pipWindowRef.current;
      if (win && !win.closed) {
        try {
          win.close();
        } catch {
          // Ignore close errors
        }
      }
    };
  }, []);

  // Sample cached dual-tone cover palette for zero-flash, rich ambient glow matching Fullscreen Lyrics
  useEffect(() => {
    if (!currentTrack) {
      setAmbientRgb('158, 18, 44');
      setAmbientSecondaryRgb('92, 18, 46');
      return;
    }
    const imageUrl = currentTrack.artwork?.imageUrl;
    const cached = getCachedAmbientPalette(imageUrl);
    if (cached && !cached.isMonochrome) {
      setAmbientRgb(cached.primaryRgb);
      setAmbientSecondaryRgb(cached.secondaryRgb);
      return;
    }
    const fallback = getAmbientRgbFromArtwork(currentTrack.artwork);
    setAmbientRgb(isMutedRgb(fallback) ? '148, 22, 48' : fallback);
    setAmbientSecondaryRgb('88, 20, 48');
    if (!imageUrl) return;
    const controller = new AbortController();
    void sampleAmbientPaletteFromImage(imageUrl, controller.signal).then((pal) => {
      if (!controller.signal.aborted && pal && !pal.isMonochrome) {
        setAmbientRgb(pal.primaryRgb);
        setAmbientSecondaryRgb(pal.secondaryRgb);
      }
    });
    return () => controller.abort();
  }, [currentTrack?.id, currentTrack?.artwork?.imageUrl]);

  const safeLyrics = useMemo(
    () => sanitizeLyricsForDuration(lyrics, currentTrack?.durationSec),
    [lyrics, currentTrack?.durationSec]
  );
  const adjustedLyricsTime = Math.max(0, currentTimeSec + lyricsOffsetSec);
  const activeLyricIdx = getActiveLyricIndex(safeLyrics, adjustedLyricsTime);
  const activeLyricProgress = getActiveLyricProgress(
    safeLyrics,
    activeLyricIdx,
    adjustedLyricsTime,
    currentTrack?.durationSec
  );
  const gapInfo = useMemo(
    () => getInstrumentalGapInfo(safeLyrics, adjustedLyricsTime),
    [safeLyrics, adjustedLyricsTime]
  );

  // Smooth auto-scroll to active lyric (respecting manual user scrolling for 3.5s)
  useEffect(() => {
    if (state.tab !== 'lyrics') return;
    if (Date.now() < userScrolledUntilRef.current) return;
    const container = lyricsScrollRef.current;
    const el = activeLineRef.current;
    if (!container || !el) return;
    const targetTop = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: isInteracting ? 'auto' : 'smooth',
    });
  }, [activeLyricIdx, state.tab, currentTrack?.id, pipWindow, state.height, state.width, nativeViewport.h, nativeViewport.w, isInteracting]);

  // Reset scroll pause whenever track or tab changes
  useEffect(() => {
    userScrolledUntilRef.current = 0;
  }, [currentTrack?.id, state.tab]);

  const isGhostMode = Boolean(clickThrough);
  const ghostLines = useMemo(
    () => (isGhostMode ? getGhostLyricWindow(safeLyrics, activeLyricIdx, 2) : []),
    [isGhostMode, safeLyrics, activeLyricIdx]
  );

  // When entering click-through Ghost Mode, ensure Lyrics view is selected cleanly
  useEffect(() => {
    if (isGhostMode && state.tab !== 'lyrics') {
      setState((prev) => ({ ...prev, tab: 'lyrics' }));
    }
  }, [isGhostMode, state.tab]);

  const isLyricsOnlyCapable =
    state.tab === 'lyrics' && Boolean(currentTrack) && safeLyrics.length > 0;
  const chromeVisible =
    !isGhostMode &&
    (!isLyricsOnlyCapable ||
      isHovered ||
      isInteracting ||
      isFocusWithin ||
      touchControlsOpen ||
      themeMenuOpen ||
      volumeMenuOpen);

  const mpOpacity = Math.max(0.25, Math.min(1, (miniPlayerStyle?.opacity ?? 82) / 100));
  const mpBlurPx = Math.max(0, Math.min(28, miniPlayerStyle?.blurPx ?? 14));
  const mpLyricScale = Math.max(0.85, Math.min(1.3, (miniPlayerStyle?.lyricScale ?? 100) / 100));
  const mpLyricAlign = miniPlayerStyle?.lyricAlign ?? 'center';
  const mpShowAmbientGlow = miniPlayerStyle?.showAmbientGlow ?? true;
  const mpShowBorderGlow = miniPlayerStyle?.showBorderGlow ?? true;

  const isSeeThrough = isGhostMode || activeMiniTheme !== 'obsidian';
  const isPureClear = isGhostMode || activeMiniTheme === 'clear' || activeMiniTheme === 'minimal';
  const shellSurfaceStyle: React.CSSProperties =
    isGhostMode || activeMiniTheme === 'clear'
      ? {
          background: 'transparent',
          backdropFilter: 'none',
          WebkitBackdropFilter: 'none',
          borderColor:
            !isGhostMode && chromeVisible && mpShowBorderGlow
              ? 'rgba(255, 255, 255, 0.16)'
              : 'transparent',
          boxShadow: 'none',
        }
      : activeMiniTheme === 'minimal'
      ? {
          background: `linear-gradient(180deg, rgba(0, 0, 0, ${(mpOpacity * 0.18).toFixed(2)}) 0%, rgba(0, 0, 0, ${(mpOpacity * 0.56).toFixed(2)}) 100%)`,
          backdropFilter: 'none',
          WebkitBackdropFilter: 'none',
          borderColor: 'transparent',
          boxShadow: 'none',
        }
      : activeMiniTheme === 'glass'
      ? {
          background: `linear-gradient(165deg, rgba(16, 22, 36, ${(mpOpacity * 0.42).toFixed(2)}) 0%, rgba(10, 14, 24, ${(mpOpacity * 0.34).toFixed(2)}) 55%, rgba(8, 11, 20, ${(mpOpacity * 0.48).toFixed(2)}) 100%)`,
          backdropFilter: `blur(${mpBlurPx}px) saturate(145%)`,
          WebkitBackdropFilter: `blur(${mpBlurPx}px) saturate(145%)`,
          borderColor: mpShowBorderGlow ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.06)',
          boxShadow:
            'inset 0 1px 0 rgba(255, 255, 255, 0.22), 0 26px 70px -16px rgba(0, 0, 0, 0.72)',
        }
      : activeMiniTheme === 'frosted'
      ? {
          background: `linear-gradient(160deg, rgba(18, 20, 30, ${(mpOpacity * 0.76).toFixed(2)}) 0%, rgba(9, 10, 16, ${(mpOpacity * 0.84).toFixed(2)}) 100%)`,
          backdropFilter: `blur(${Math.max(14, mpBlurPx)}px) saturate(165%)`,
          WebkitBackdropFilter: `blur(${Math.max(14, mpBlurPx)}px) saturate(165%)`,
          borderColor: mpShowBorderGlow ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.06)',
          boxShadow:
            'inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 26px 70px -16px rgba(0, 0, 0, 0.78)',
        }
      : activeMiniTheme === 'tinted'
      ? {
          background: `linear-gradient(155deg, rgba(var(--vesper-accent-rgb, 240, 96, 120), ${(mpOpacity * 0.34).toFixed(2)}) 0%, rgba(10, 12, 20, ${(mpOpacity * 0.78).toFixed(2)}) 100%)`,
          backdropFilter: `blur(${mpBlurPx}px) saturate(155%)`,
          WebkitBackdropFilter: `blur(${mpBlurPx}px) saturate(155%)`,
          borderColor: mpShowBorderGlow
            ? 'rgba(var(--vesper-accent-rgb, 240, 96, 120), 0.42)'
            : 'rgba(255, 255, 255, 0.08)',
          boxShadow:
            'inset 0 1px 0 rgba(255, 255, 255, 0.18), 0 26px 70px -16px rgba(0, 0, 0, 0.78)',
        }
      : activeMiniTheme === 'ambient'
      ? {
          background: `radial-gradient(ellipse at 18% 8%, rgba(${ambientRgb}, ${(mpOpacity * 0.42).toFixed(2)}) 0%, transparent 62%), radial-gradient(ellipse at 86% 92%, rgba(${ambientSecondaryRgb}, ${(mpOpacity * 0.36).toFixed(2)}) 0%, transparent 64%), linear-gradient(165deg, rgba(10, 12, 20, ${(mpOpacity * 0.68).toFixed(2)}) 0%, rgba(6, 8, 14, ${(mpOpacity * 0.76).toFixed(2)}) 100%)`,
          backdropFilter: `blur(${mpBlurPx}px) saturate(155%)`,
          WebkitBackdropFilter: `blur(${mpBlurPx}px) saturate(155%)`,
          borderColor: mpShowBorderGlow ? `rgba(${ambientRgb}, 0.38)` : 'rgba(255, 255, 255, 0.08)',
          boxShadow: `inset 0 1px 0 rgba(255, 255, 255, 0.2), 0 26px 72px -16px rgba(0, 0, 0, 0.78), 0 0 32px -12px rgba(${ambientRgb}, 0.44)`,
        }
      : {
          background: `rgba(7, 7, 9, ${miniPlayerStyle ? Math.max(0.55, mpOpacity).toFixed(2) : '1'})`,
          backdropFilter: miniPlayerStyle && mpOpacity < 0.98 ? `blur(${mpBlurPx}px)` : undefined,
          WebkitBackdropFilter:
            miniPlayerStyle && mpOpacity < 0.98 ? `blur(${mpBlurPx}px)` : undefined,
          borderColor: mpShowBorderGlow ? 'rgba(255, 255, 255, 0.12)' : 'rgba(255, 255, 255, 0.05)',
          boxShadow: '0 28px 80px -14px rgba(0, 0, 0, 0.96)',
        };

  const lyricShadowStyle: React.CSSProperties | undefined = isGhostMode
    ? { textShadow: GHOST_LYRIC_TEXT_SHADOW }
    : isPureClear
    ? { textShadow: GHOST_LYRIC_TEXT_SHADOW }
    : isSeeThrough
    ? { textShadow: '0 1px 8px rgba(0, 0, 0, 0.92), 0 0 4px rgba(0, 0, 0, 0.82)' }
    : undefined;

  const currentIdx = currentTrack ? queueTracks.findIndex((t) => t.id === currentTrack.id) : -1;
  const upNext = currentIdx >= 0 ? queueTracks.slice(currentIdx + 1) : queueTracks;
  const realOffset = currentIdx >= 0 ? currentIdx + 1 : 0;

  const isLive = Boolean(currentTrack?.isLive);
  const effectiveDuration = durationSec > 0 ? durationSec : currentTrack?.durationSec ?? 0;
  const progressPct = isLive
    ? 100
    : effectiveDuration > 0
    ? Math.min(100, Math.max(0, (currentTimeSec / effectiveDuration) * 100))
    : 0;

  const scale = getMiniPlayerLyricScale(
    nativeWindow ? nativeViewport.w : pipWindow ? pipWindow.innerWidth || state.width : state.width,
    nativeWindow ? nativeViewport.h : pipWindow ? pipWindow.innerHeight || state.height : state.height
  );

  const setTab = useCallback(
    (tab: MiniPlayerTab) => {
      setVolumeMenuOpen(false);
      setThemeMenuOpen(false);
      setState((prev) => {
        const baseRect: MiniPlayerState = nativeWindow
          ? {
              ...prev,
              width: nativeViewport.w,
              height: nativeViewport.h,
            }
          : prev;
        const availW = nativeWindow
          ? window.screen?.availWidth || 1920
          : pipWindow
          ? pipWindow.innerWidth || 1280
          : window.innerWidth;
        const availH = nativeWindow
          ? window.screen?.availHeight || 1080
          : pipWindow
          ? pipWindow.innerHeight || 800
          : window.innerHeight;
        const next = switchMiniPlayerTabWithResize(baseRect, tab, availW, availH);
        if (nativeWindow && next.height !== baseRect.height) {
          onNativeResizeWindow?.(next.width, next.height);
        }
        return next;
      });
    },
    [nativeViewport.h, nativeViewport.w, nativeWindow, onNativeResizeWindow, pipWindow]
  );

  const effectiveVolume = muted ? 0 : Math.max(0, Math.min(1, volume));
  const VolumeIcon =
    effectiveVolume <= 0.01 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2;

  const seekByDelta = useCallback(
    (deltaSec: number) => {
      if (!currentTrack || isLive) return;
      const maxTime = effectiveDuration > 0 ? effectiveDuration : Number.MAX_SAFE_INTEGER;
      const nextPos = Math.max(0, Math.min(maxTime, currentTimeSec + deltaSec));
      userScrolledUntilRef.current = 0;
      onSeek(nextPos);
    },
    [currentTimeSec, currentTrack, effectiveDuration, isLive, onSeek]
  );

  const endInteraction = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    interactionRef.current = null;
    setIsInteracting(false);
    saveMiniPlayerState(latestStateRef.current);
  }, []);

  const bindPointerDragOrResize = useCallback(
    (
      e: React.PointerEvent<HTMLElement>,
      kind: 'drag' | 'resize',
      edge?: MiniPlayerResizeEdge
    ) => {
      if (pipWindow || nativeWindow) return;
      if (kind === 'drag' && (e.target as HTMLElement).closest('button, [role="menu"]')) return;
      e.preventDefault();
      e.stopPropagation();

      const handleEl = e.currentTarget;
      try {
        handleEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture unsupported
      }

      interactionRef.current = {
        kind,
        edge,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startRect: { ...latestStateRef.current },
      };
      setIsInteracting(true);

      const onMove = (ev: PointerEvent) => {
        const active = interactionRef.current;
        if (!active) return;
        const dx = ev.clientX - active.startClientX;
        const dy = ev.clientY - active.startClientY;

        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          if (active.kind === 'drag') {
            const nextRect = clampMiniPlayerRect(
              {
                x: active.startRect.x + dx,
                y: active.startRect.y + dy,
                width: active.startRect.width,
                height: active.startRect.height,
              },
              window.innerWidth,
              window.innerHeight
            );
            setState((prev) => ({ ...prev, ...nextRect }));
          } else if (active.edge) {
            const nextRect = computeResizedMiniPlayerRect(
              active.startRect,
              active.edge,
              dx,
              dy,
              window.innerWidth,
              window.innerHeight
            );
            setState((prev) => ({ ...prev, ...nextRect }));
          }
        });
      };

      const onUp = () => {
        try {
          handleEl.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        window.removeEventListener('blur', onUp);
        endInteraction();
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      window.addEventListener('blur', onUp);
    },
    [endInteraction, pipWindow, nativeWindow]
  );

  const handleToggleDocumentPiP = useCallback(async () => {
    if (pipWindow) {
      try {
        pipWindow.close();
      } catch {
        // Ignore
      }
      setPipWindow(null);
      return;
    }
    const api = getDocumentPiP();
    if (!api) return;
    try {
      const win = await api.requestWindow({
        width: latestStateRef.current.width,
        height: latestStateRef.current.height,
      });
      copyStylesToWindow(win.document);
      win.document.title = currentTrack
        ? `${formatDisplayTitle(currentTrack.title, currentTrack.artist)} · Vesper`
        : 'Vesper Mini Player';
      win.addEventListener('pagehide', () => {
        setPipWindow(null);
      });
      setPipWindow(win);
    } catch {
      // Blocked by iframe permissions or browser policy — stay cleanly in floating in-app mode with feedback
      setPipSupported(false);
      setPipNotice('Pop-out window is blocked here — staying docked in Vesper.');
      window.setTimeout(() => setPipNotice(null), 3200);
    }
  }, [currentTrack, pipWindow]);

  useEffect(() => {
    if (!pipWindow || pipWindow.closed) return;
    pipWindow.document.title = currentTrack
      ? `${formatDisplayTitle(currentTrack.title, currentTrack.artist)} · Vesper`
      : 'Vesper Mini Player';
  }, [currentTrack, pipWindow]);

  const titleLine = currentTrack
    ? `${formatDisplayTitle(currentTrack.title, currentTrack.artist)} · ${formatDisplayArtist(currentTrack.artist)}`
    : 'Vesper Mini Player';

  const activeLyricBasePx = scale === 'expanded' ? 23 : scale === 'compact' ? 17 : 20;
  const inactiveLyricBasePx = scale === 'expanded' ? 19 : scale === 'compact' ? 14.5 : 16.5;
  const activeLyricClass = 'leading-[1.28]';
  const inactiveLyricClass = 'leading-[1.32]';
  const activeLyricFontStyle: React.CSSProperties = {
    fontSize: `${Math.round(activeLyricBasePx * mpLyricScale * 10) / 10}px`,
  };
  const inactiveLyricFontStyle: React.CSSProperties = {
    fontSize: `${Math.round(inactiveLyricBasePx * mpLyricScale * 10) / 10}px`,
  };
  const lyricAlignContainerClass =
    mpLyricAlign === 'left' ? 'items-start text-left' : 'items-center text-center';
  const lyricAlignTextClass = mpLyricAlign === 'left' ? 'text-left' : 'text-center';

  const hoverFocusProps = {
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType !== 'touch') setIsHovered(true);
    },
    onPointerLeave: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType !== 'touch') {
        setIsHovered(false);
        setTouchControlsOpen(false);
        setIsFocusWithin(false);
        setThemeMenuOpen(false);
      }
    },
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      try {
        if ((e.target as HTMLElement).matches(':focus-visible')) {
          setIsFocusWithin(true);
        }
      } catch {
        setIsFocusWithin(true);
      }
    },
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        setIsFocusWithin(false);
      }
    },
  };

  const playerBody = (
    <div
      {...(pipWindow ? hoverFocusProps : {})}
      onClick={(e) => {
        if (!isLyricsOnlyCapable) return;
        const nativeEvt = e.nativeEvent as PointerEvent;
        if (nativeEvt.pointerType === 'mouse') return;
        const target = e.target as HTMLElement;
        if (target.closest('button') || target.closest('input') || target.closest('[role="separator"]')) return;
        setTouchControlsOpen((prev) => !prev);
      }}
      className={`relative flex h-full w-full flex-col overflow-hidden bg-transparent text-[#FCFCFC] ${
        isInteracting ? 'select-none' : ''
      }`}
    >
      {/* Dual-tone cover ambient wash behind lyrics/queue (hidden in Crystal Clear & Ghost Mode) */}
      {!isPureClear && mpShowAmbientGlow && (
        <div
          className={`pointer-events-none absolute inset-0 transition-opacity duration-700 ${
            activeMiniTheme === 'ambient' ? 'opacity-42' : 'opacity-24'
          }`}
          style={{
            background: `radial-gradient(ellipse at 50% 0%, rgb(${ambientRgb}) 0%, transparent 66%), radial-gradient(ellipse at 85% 95%, rgb(${ambientSecondaryRgb}) 0%, transparent 62%)`,
          }}
          aria-hidden="true"
        />
      )}

      {pipNotice && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute top-11 left-3 right-3 z-40 rounded-lg border border-white/[0.12] bg-[#14141d]/92 px-2.5 py-1.5 text-center text-[11px] font-medium text-[#e6e6f0] shadow-lg backdrop-blur-md"
        >
          {pipNotice}
        </div>
      )}

      {/* Minimal Header Chrome (6-dot drag grip · Title · Theme · Pop-out · Close) */}
      <div
        onMouseDown={(e) => {
          if (!nativeWindow || e.button !== 0) return;
          if ((e.target as HTMLElement).closest('button, [role="menu"], [data-mini-theme-picker="true"]')) return;
          e.preventDefault();
          onNativeStartDrag?.();
        }}
        onPointerDown={(e) => bindPointerDragOrResize(e, 'drag')}
        className={`${
          isLyricsOnlyCapable
            ? isPureClear
              ? 'absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/62 via-black/30 to-transparent'
              : isSeeThrough
              ? 'absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/60 via-black/30 to-transparent'
              : 'absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-[#070709]/92 via-[#070709]/70 to-transparent'
            : 'relative z-20'
        } flex ${state.tab === 'player' ? 'h-8' : 'h-10'} shrink-0 items-center justify-between gap-2 px-3 transition-opacity ${
          chromeVisible
            ? 'opacity-100 duration-150'
            : 'pointer-events-none opacity-0 duration-200'
        } ${
          pipWindow ? '' : isInteracting && interactionRef.current?.kind === 'drag' ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        style={{ touchAction: 'none' }}
      >
        <div className="flex shrink-0 items-center gap-1 text-[#b8b8c8]/80">
          {!pipWindow && (
            <GripHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
        </div>

        <p
          className="min-w-0 flex-1 truncate text-center text-[12px] font-medium tracking-tight text-[#ececf4]"
          style={lyricShadowStyle}
          title={titleLine}
        >
          {state.tab === 'player' ? 'Vesper' : titleLine}
        </p>

        <div data-mini-theme-picker="true" className="relative flex shrink-0 items-center gap-0.5">
          {onToggleClickThrough && !pipWindow && state.tab !== 'player' && (
            <button
              type="button"
              onClick={(e) => {
                setTab('lyrics');
                setThemeMenuOpen(false);
                onToggleClickThrough();
                triggerAfterInteract(e);
              }}
              aria-pressed={isGhostMode}
              aria-label="Enable click-through lyrics overlay"
              title="Click-through lyrics overlay for games (Ctrl+Shift+L)"
              className="flex h-6 w-6 items-center justify-center rounded-full text-[#c2c2d0] transition-colors hover:bg-white/[0.14] hover:text-[#F06078]"
            >
              <Ghost className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              setVolumeMenuOpen(false);
              setThemeMenuOpen((o) => !o);
              triggerAfterInteract(e);
            }}
            aria-expanded={themeMenuOpen}
            aria-label="Change mini player theme"
            title="Mini player theme"
            className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
              themeMenuOpen
                ? 'bg-white/[0.14] text-[#F06078]'
                : 'text-[#c2c2d0] hover:bg-white/[0.12] hover:text-[#FCFCFC]'
            }`}
          >
            <Palette className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          {nativeWindow && onToggleAlwaysOnTop && (
            <button
              type="button"
              onClick={(e) => {
                onToggleAlwaysOnTop();
                triggerAfterInteract(e);
              }}
              aria-pressed={alwaysOnTop}
              aria-label={alwaysOnTop ? 'Disable always on top' : 'Keep mini player on top'}
              title={alwaysOnTop ? 'Pinned on top of other windows' : 'Allow other windows above mini player'}
              className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors ${
                alwaysOnTop
                  ? 'bg-white/[0.12] text-[#F06078] hover:bg-white/[0.18]'
                  : 'text-[#c2c2d0] hover:bg-white/[0.12] hover:text-[#FCFCFC]'
              }`}
            >
              {alwaysOnTop ? (
                <Pin className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          )}
          {nativeWindow && onNativeFocusMain && (
            <button
              type="button"
              onClick={onNativeFocusMain}
              aria-label="Show main Vesper window"
              title="Show Vesper"
              className="flex h-6 w-6 items-center justify-center rounded-full text-[#c2c2d0] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC]"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {!nativeWindow && pipSupported && (
            <button
              type="button"
              onClick={() => void handleToggleDocumentPiP()}
              aria-label={pipWindow ? 'Return mini player to app' : 'Pop out always-on-top mini player'}
              title={pipWindow ? 'Dock back into Vesper' : 'Pop out always-on-top window'}
              className="flex h-6 w-6 items-center justify-center rounded-full text-[#c2c2d0] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC]"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (pipWindow && !pipWindow.closed) {
                try {
                  pipWindow.close();
                } catch {
                  // Ignore
                }
                setPipWindow(null);
              }
              onClose();
            }}
            aria-label="Close mini player"
            title="Close mini player"
            className="flex h-6 w-6 items-center justify-center rounded-full text-[#c2c2d0] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>

          {themeMenuOpen && (
            <div
              role="menu"
              aria-label="Mini player themes"
              className={`absolute top-8 right-0 z-40 w-44 rounded-xl border border-white/[0.16] bg-[#0d1019]/92 p-1.5 shadow-2xl backdrop-blur-xl ${
                state.tab === 'player' ? 'vesper-sidebar-scroll max-h-[128px] overflow-y-auto' : ''
              }`}
            >
              <p className="px-2 py-1 text-[10.5px] font-semibold text-[#9a9aaa]">Mini player look</p>
              {MINI_PLAYER_THEME_OPTIONS.map((opt) => {
                const selected = activeMiniTheme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => handleSelectMiniTheme(opt.id)}
                    className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[12px] font-medium transition-colors ${
                      selected
                        ? 'bg-white/[0.14] text-[#FCFCFC]'
                        : 'text-[#B8B8C0] hover:bg-white/[0.08] hover:text-[#FCFCFC]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {selected && (
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: 'var(--vesper-accent)' }}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Main Content Stage: Ghost Click-Through Lyrics, Compact Player HUD, Synced Lyrics, or Queue */}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden">
        {isGhostMode ? (
          <div
            data-testid="mini-player-ghost-stage"
            className={`flex h-full w-full flex-col justify-center gap-2.5 px-5 py-4 antialiased ${lyricAlignContainerClass}`}
          >
            {!currentTrack ? (
              <p
                style={lyricShadowStyle}
                className="font-display text-[15px] font-semibold text-[#f4f4fa]/90"
              >
                Vesper Lyrics
              </p>
            ) : safeLyrics.length === 0 ? (
              <div className="space-y-1">
                <p
                  style={{ ...lyricShadowStyle, ...activeLyricFontStyle }}
                  className={`${activeLyricClass} font-display font-bold tracking-[-0.02em] text-[#FCFCFC]`}
                >
                  {formatDisplayTitle(currentTrack.title, currentTrack.artist)}
                </p>
                <p
                  style={lyricShadowStyle}
                  className="text-[13px] font-medium text-[#f0f0f8]/80"
                >
                  {formatDisplayArtist(currentTrack.artist)}
                </p>
              </div>
            ) : (
              <>
                {gapInfo?.kind === 'intro' && (
                  <div className="mb-0.5 inline-flex items-center gap-1.5" aria-hidden="true">
                    {[0, 1, 2].map((dotIdx) => {
                      const fill = Math.min(1, Math.max(0, (gapInfo.progress - dotIdx / 3) * 3));
                      return (
                        <span
                          key={dotIdx}
                          className="block h-1.5 w-1.5 rounded-full transition-all duration-150"
                          style={{
                            backgroundColor: isPlaying && fill > 0.1 ? '#FCFCFC' : 'rgba(255,255,255,0.42)',
                            boxShadow: '0 0 6px rgba(0,0,0,0.9)',
                            opacity: 0.45 + fill * 0.55,
                          }}
                        />
                      );
                    })}
                  </div>
                )}
                {ghostLines.map((entry) => {
                  const isActive = entry.role === 'active';
                  const isPast = entry.role === 'past';
                  const showKaraokeSweep = Boolean(isActive && isPlaying && activeLyricProgress);
                  const fillPct =
                    showKaraokeSweep && activeLyricProgress
                      ? Math.min(100, Math.max(0, Math.round(activeLyricProgress.progress * 1000) / 10))
                      : 100;
                  return (
                    <p
                      key={`${entry.timeSec}-${entry.index}`}
                      style={{
                        ...lyricShadowStyle,
                        ...(isActive ? activeLyricFontStyle : inactiveLyricFontStyle),
                      }}
                      className={`max-w-full font-display font-bold tracking-[-0.02em] transition-[color,opacity,transform] duration-200 ${lyricAlignTextClass} ${
                        isActive
                          ? `${activeLyricClass} scale-[1.03] text-[#FCFCFC] ${mpLyricAlign === 'left' ? 'origin-left' : 'origin-center'}`
                          : isPast
                          ? `${inactiveLyricClass} text-[#e8e8f4]/58`
                          : `${inactiveLyricClass} text-[#f4f4fc]/78`
                      }`}
                    >
                      {showKaraokeSweep ? (
                        <span className="relative inline-block max-w-full align-top">
                          <span
                            aria-hidden="true"
                            className="pointer-events-none block select-none text-transparent"
                            style={{ textShadow: GHOST_LYRIC_TEXT_SHADOW }}
                          >
                            {entry.text}
                          </span>
                          <span
                            className="absolute inset-0 block text-white/58"
                            style={{ textShadow: 'none' }}
                          >
                            {entry.text}
                          </span>
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0 block text-[#FCFCFC]"
                            style={{
                              textShadow: 'none',
                              WebkitMaskImage: computeKaraokeSweepMask(fillPct),
                              maskImage: computeKaraokeSweepMask(fillPct),
                            }}
                          >
                            {entry.text}
                          </span>
                        </span>
                      ) : (
                        entry.text
                      )}
                    </p>
                  );
                })}
                {gapInfo?.kind === 'interlude' && (
                  <div className="mt-0.5 inline-flex items-center gap-1.5" aria-hidden="true">
                    {[0, 1, 2].map((dotIdx) => {
                      const fill = Math.min(1, Math.max(0, (gapInfo.progress - dotIdx / 3) * 3));
                      return (
                        <span
                          key={dotIdx}
                          className="block h-1.5 w-1.5 rounded-full transition-all duration-150"
                          style={{
                            backgroundColor: isPlaying && fill > 0.1 ? '#FCFCFC' : 'rgba(255,255,255,0.42)',
                            boxShadow: '0 0 6px rgba(0,0,0,0.9)',
                            opacity: 0.45 + fill * 0.55,
                          }}
                        />
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        ) : state.tab === 'player' ? (
          <div
            data-testid="mini-player-compact-stage"
            className="flex flex-1 flex-col justify-center px-3.5"
          >
            {!currentTrack ? (
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-[#8a8a98]">
                  <Disc3 className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-[#ececf4]">Nothing playing yet</p>
                  <p className="truncate text-[11px] text-[#8a8a98]">Start a song to control it here</p>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg shadow-md">
                  <Artwork
                    artwork={currentTrack.artwork}
                    alt={currentTrack.album}
                    sizeClass="h-10 w-10"
                    roundedClass="rounded-lg"
                    priority
                    fallbackImageUrl={getTrackFallbackArtworkUrl(currentTrack)}
                    onPrimaryFailed={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
                    onImageExhausted={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
                  />
                </div>
                <div className="min-w-0 flex-1" style={lyricShadowStyle}>
                  <p className="truncate font-display text-[13.5px] font-semibold tracking-tight text-[#FCFCFC]">
                    {formatDisplayTitle(currentTrack.title, currentTrack.artist)}
                  </p>
                  <p className="truncate text-[11.5px] text-[#a4a4b4]">
                    {formatDisplayArtist(currentTrack.artist)}
                  </p>
                </div>
                {onToggleLike && (
                  <button
                    type="button"
                    onClick={(e) => {
                      onToggleLike();
                      triggerAfterInteract(e);
                    }}
                    aria-pressed={isLiked}
                    aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
                    title={isLiked ? 'Liked' : 'Like song'}
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                      isLiked
                        ? 'text-[#F06078] hover:bg-white/[0.08]'
                        : 'text-[#b4b4c4] hover:bg-white/[0.08] hover:text-[#FCFCFC]'
                    }`}
                  >
                    <Heart className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
        ) : state.tab === 'lyrics' ? (
          <div
            ref={lyricsScrollRef}
            onWheel={() => {
              userScrolledUntilRef.current = Date.now() + 3500;
            }}
            onTouchMove={() => {
              userScrolledUntilRef.current = Date.now() + 3500;
            }}
            className={`relative flex-1 overflow-y-auto overscroll-contain px-5 ${
              isLyricsOnlyCapable ? 'pt-14 pb-36' : 'py-4'
            } ${chromeVisible ? 'vesper-sidebar-scroll' : 'no-scrollbar'}`}
            style={{
              WebkitMaskImage:
                safeLyrics.length > 0
                  ? chromeVisible && isLyricsOnlyCapable
                    ? 'linear-gradient(to bottom, transparent 0px, transparent 36px, #000 58px, #000 calc(100% - 142px), transparent calc(100% - 114px), transparent 100%)'
                    : 'linear-gradient(to bottom, transparent 0px, #000 28px, #000 calc(100% - 28px), transparent 100%)'
                  : undefined,
              maskImage:
                safeLyrics.length > 0
                  ? chromeVisible && isLyricsOnlyCapable
                    ? 'linear-gradient(to bottom, transparent 0px, transparent 36px, #000 58px, #000 calc(100% - 142px), transparent calc(100% - 114px), transparent 100%)'
                    : 'linear-gradient(to bottom, transparent 0px, #000 28px, #000 calc(100% - 28px), transparent 100%)'
                  : undefined,
            }}
          >
            {!currentTrack ? (
              <div
                style={lyricShadowStyle}
                className="flex h-full flex-col items-center justify-center gap-2 text-center"
              >
                <p className="font-display text-[14px] font-semibold text-[#d4d4de]">Nothing playing yet</p>
                <p className="max-w-[24ch] text-[12px] text-[#7c7c8a]">
                  Play any song to follow synced lyrics and control your queue here.
                </p>
              </div>
            ) : safeLyrics.length === 0 ? (
              <div
                style={lyricShadowStyle}
                className="flex h-full flex-col items-center justify-center gap-3.5 text-center"
              >
                <Artwork
                  artwork={currentTrack.artwork}
                  alt={currentTrack.album}
                  sizeClass={scale === 'compact' ? 'h-24 w-24' : 'h-32 w-32'}
                  roundedClass="rounded-xl"
                  priority
                  fallbackImageUrl={getTrackFallbackArtworkUrl(currentTrack)}
                  onPrimaryFailed={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
                  onImageExhausted={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
                />
                <div className="space-y-1">
                  <p className="font-display text-[14.5px] font-semibold text-[#FCFCFC]">
                    No synced lyrics yet
                  </p>
                  <p className="max-w-[26ch] text-[12px] leading-relaxed text-[#7e7e8c]">
                    Enjoy the track or hop to your upcoming queue.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('queue')}
                  className="rounded-full bg-white/[0.12] px-3.5 py-1.5 text-[12px] font-semibold text-[#FCFCFC] transition-colors hover:bg-white/[0.2]"
                >
                  Open queue
                </button>
              </div>
            ) : (
              <div className={`flex flex-col gap-3 py-6 ${lyricAlignContainerClass}`}>
                {onAdjustLyricsOffset && (
                  <div
                    className={`mb-1 flex items-center gap-1 rounded-full bg-white/[0.04] px-1.5 py-0.5 transition-opacity ${
                      !chromeVisible
                        ? 'pointer-events-none opacity-0 duration-200'
                        : Math.abs(lyricsOffsetSec) >= 0.05
                        ? 'opacity-100 duration-150'
                        : 'opacity-45 hover:opacity-100 duration-150'
                    }`}
                    title="Adjust lyrics timing"
                  >
                    <button
                      type="button"
                      onClick={() => onAdjustLyricsOffset(-0.5)}
                      aria-label="Shift lyrics 0.5 seconds earlier"
                      className="rounded-full px-1.5 py-0.5 font-mono text-[10px] text-[#B8B8C0] hover:bg-white/[0.1] hover:text-[#FCFCFC]"
                    >
                      −
                    </button>
                    <button
                      type="button"
                      onClick={() => onResetLyricsOffset?.()}
                      className={`font-mono text-[10px] tabular-nums ${
                        Math.abs(lyricsOffsetSec) >= 0.05 ? 'text-[#F06078]' : 'text-[#848492]'
                      }`}
                    >
                      {formatLyricsOffset(lyricsOffsetSec)}
                    </button>
                    <button
                      type="button"
                      onClick={() => onAdjustLyricsOffset(0.5)}
                      aria-label="Shift lyrics 0.5 seconds later"
                      className="rounded-full px-1.5 py-0.5 font-mono text-[10px] text-[#B8B8C0] hover:bg-white/[0.1] hover:text-[#FCFCFC]"
                    >
                      +
                    </button>
                  </div>
                )}

                {gapInfo?.kind === 'intro' && (
                  <button
                    type="button"
                    onClick={() => onSeek(gapInfo.nextTimeSec)}
                    aria-label={`Vocals enter at ${formatTime(gapInfo.nextTimeSec)}`}
                    className="inline-flex items-center gap-1.5 rounded-full px-2 py-1"
                  >
                    {[0, 1, 2].map((dotIdx) => {
                      const fill = Math.min(1, Math.max(0, (gapInfo.progress - dotIdx / 3) * 3));
                      return (
                        <span
                          key={dotIdx}
                          className="block h-2 w-2 rounded-full transition-all duration-150"
                          style={{
                            backgroundColor: isPlaying && fill > 0.1 ? '#FCFCFC' : 'rgba(255,255,255,0.28)',
                            opacity: 0.35 + fill * 0.65,
                            transform: `scale(${0.86 + fill * 0.25})`,
                          }}
                          aria-hidden="true"
                        />
                      );
                    })}
                  </button>
                )}

                {safeLyrics.map((line, idx) => {
                  const isActive = idx === activeLyricIdx;
                  const isPast = activeLyricIdx !== -1 && idx < activeLyricIdx;
                  const fillPct =
                    isActive && activeLyricProgress
                      ? Math.round(activeLyricProgress.progress * 1000) / 10
                      : 100;
                  const showKaraokeSweep = Boolean(isActive && isPlaying && activeLyricProgress);
                  const clampedFillPct = Math.min(100, Math.max(0, fillPct));

                  return (
                    <div key={`${line.timeSec}-${idx}`} className={`flex w-full flex-col ${mpLyricAlign === 'left' ? 'items-start' : 'items-center'}`}>
                      <button
                        ref={isActive ? activeLineRef : null}
                        type="button"
                        onClick={() => {
                          userScrolledUntilRef.current = 0;
                          onSeek(line.timeSec);
                        }}
                        style={{
                          ...lyricShadowStyle,
                          ...(isActive ? activeLyricFontStyle : inactiveLyricFontStyle),
                        }}
                        className={`max-w-full cursor-pointer rounded-md px-2 py-0.5 font-display font-bold tracking-[-0.02em] transition-[color,opacity,transform] duration-200 ${lyricAlignTextClass} ${
                          isActive
                            ? `${activeLyricClass} scale-[1.02] text-[#FCFCFC] ${mpLyricAlign === 'left' ? 'origin-left' : 'origin-center'}`
                            : isPast
                            ? `${inactiveLyricClass} ${
                                isSeeThrough
                                  ? 'text-[#e2e2ee]/62 hover:text-[#FCFCFC]/90'
                                  : 'text-[#646472] hover:text-[#c4c4d0]'
                              }`
                            : `${inactiveLyricClass} ${
                                isSeeThrough
                                  ? 'text-[#f0f0f8]/78 hover:text-[#FCFCFC]'
                                  : 'text-[#8f8fa0] hover:text-[#FCFCFC]'
                              }`
                        }`}
                      >
                        {showKaraokeSweep ? (
                          <span className="relative inline-block max-w-full align-top">
                            <span
                              aria-hidden="true"
                              className="pointer-events-none block select-none text-transparent"
                              style={{
                                textShadow: isSeeThrough ? GHOST_LYRIC_TEXT_SHADOW : 'none',
                              }}
                            >
                              {line.text}
                            </span>
                            <span
                              className="absolute inset-0 block text-white/55"
                              style={{ textShadow: 'none' }}
                            >
                              {line.text}
                            </span>
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 block text-[#FCFCFC]"
                              style={{
                                textShadow: 'none',
                                WebkitMaskImage: computeKaraokeSweepMask(clampedFillPct),
                                maskImage: computeKaraokeSweepMask(clampedFillPct),
                              }}
                            >
                              {line.text}
                            </span>
                          </span>
                        ) : (
                          line.text
                        )}
                      </button>
                      {isActive && gapInfo?.kind === 'interlude' && (
                        <button
                          type="button"
                          onClick={() => onSeek(gapInfo.nextTimeSec)}
                          aria-label={`Vocals resume at ${formatTime(gapInfo.nextTimeSec)}`}
                          className="mt-2 inline-flex items-center gap-1.5 rounded-full px-2 py-1"
                        >
                          {[0, 1, 2].map((dotIdx) => {
                            const fill = Math.min(1, Math.max(0, (gapInfo.progress - dotIdx / 3) * 3));
                            return (
                              <span
                                key={dotIdx}
                                className="block h-2 w-2 rounded-full transition-all duration-150"
                                style={{
                                  backgroundColor: isPlaying && fill > 0.1 ? '#FCFCFC' : 'rgba(255,255,255,0.28)',
                                  opacity: 0.35 + fill * 0.65,
                                  transform: `scale(${0.86 + fill * 0.25})`,
                                }}
                                aria-hidden="true"
                              />
                            );
                          })}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div
            style={lyricShadowStyle}
            className="vesper-sidebar-scroll flex-1 overflow-y-auto overscroll-contain px-3.5 py-2.5"
          >
            {currentTrack && (
              <div className="mb-3.5">
                <p className="mb-1.5 px-1.5 text-[11px] font-semibold tracking-tight text-[#8a8a98]">
                  Now playing
                </p>
                <div className="flex items-center gap-2.5 rounded-lg bg-white/[0.04] px-2 py-1.5">
                  <Artwork
                    artwork={currentTrack.artwork}
                    alt={currentTrack.album}
                    sizeClass="h-9 w-9 shrink-0"
                    roundedClass="rounded"
                    fallbackImageUrl={getTrackFallbackArtworkUrl(currentTrack)}
                    onPrimaryFailed={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
                    onImageExhausted={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-[#F06078]">
                      {formatDisplayTitle(currentTrack.title, currentTrack.artist)}
                    </p>
                    <p className="truncate text-[11.5px] text-[#9898a6]">
                      {formatDisplayArtist(currentTrack.artist)}
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div className="mb-1.5 flex items-center justify-between px-1.5">
              <p className="text-[11px] font-semibold tracking-tight text-[#8a8a98]">
                Up next{upNext.length > 0 ? ` · ${upNext.length}` : ''}
              </p>
              {upNext.length > 0 && (
                <button
                  type="button"
                  onClick={onClearQueue}
                  className="text-[11px] font-medium text-[#848492] transition-colors hover:text-[#F85038]"
                >
                  Clear
                </button>
              )}
            </div>

            {upNext.length === 0 ? (
              <div className="px-3 py-10 text-center">
                <p className="text-[12.5px] text-[#7c7c8a]">
                  Queue is empty. Play a song or playlist to fill it up.
                </p>
              </div>
            ) : (
              <div className="space-y-0.5 pb-2">
                {upNext.map((track, idx) => {
                  const realIndex = idx + realOffset;
                  const showContinuationHeader =
                    continuationStartIndex !== null &&
                    continuationStartIndex >= 0 &&
                    idx === continuationStartIndex;
                  return (
                    <div key={`${track.id}-${idx}`}>
                      {showContinuationHeader && (
                        <div className="mt-3 mb-1.5 flex items-center gap-1.5 border-t border-white/[0.06] px-1.5 pt-2.5">
                          <Sparkles className="h-3 w-3 shrink-0 text-[#F06078]" aria-hidden="true" />
                          <p className="truncate text-[11px] font-semibold text-[#d4d4de]">
                            {continuationLabel || 'Similar vibe'}
                          </p>
                        </div>
                      )}
                      <div className="group flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-white/[0.06]">
                        <button
                          type="button"
                          onClick={() => onPlayFromQueue(track)}
                          className="relative h-9 w-9 shrink-0 overflow-hidden rounded"
                          aria-label={`Play ${track.title}`}
                        >
                          <Artwork
                            artwork={track.artwork}
                            alt={track.album}
                            sizeClass="h-9 w-9"
                            roundedClass="rounded"
                            fallbackImageUrl={getTrackFallbackArtworkUrl(track)}
                            onPrimaryFailed={(failedUrl) => reportBrokenTrackArtwork(track.id, failedUrl)}
                            onImageExhausted={(failedUrl) => reportBrokenTrackArtwork(track.id, failedUrl)}
                          />
                          <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-[#FCFCFC] opacity-0 transition-opacity group-hover:opacity-100">
                            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onPlayFromQueue(track)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-[12.5px] font-medium text-[#FCFCFC] group-hover:text-[#F06078]">
                            {formatDisplayTitle(track.title, track.artist)}
                          </p>
                          <p className="truncate text-[11px] text-[#848492]">
                            {formatDisplayArtist(track.artist)}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveQueueItem(realIndex)}
                          aria-label={`Remove ${track.title} from queue`}
                          className="shrink-0 rounded-full p-1 text-[#70707c] opacity-0 transition-opacity hover:bg-white/[0.08] hover:text-[#F85038] group-hover:opacity-100 focus-visible:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Transport Deck (Scrub bar · Controls · Mode switcher) */}
      <div
        className={`${
          isLyricsOnlyCapable
            ? isPureClear
              ? 'absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/76 via-black/46 to-transparent pt-6'
              : isSeeThrough
              ? 'absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/70 via-black/38 to-transparent pt-6'
              : 'absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-[#070709]/96 via-[#070709]/88 to-transparent pt-6'
            : state.tab === 'player'
            ? 'relative z-10 pt-0.5'
            : 'relative z-10 pt-2'
        } shrink-0 px-3.5 ${state.tab === 'player' ? 'pb-1.5' : 'pb-2.5'} transition-opacity ${
          chromeVisible
            ? 'opacity-100 duration-150'
            : 'pointer-events-none opacity-0 duration-200'
        }`}
      >
        {/* Scrub Bar with crisp visible thumb & toggleable remaining/total time */}
        <div className="flex items-center gap-2">
          <span
            className={`w-8 text-right font-mono text-[10.5px] tabular-nums ${
              isSeeThrough ? 'text-[#d8d8e4]' : 'text-[#8a8a98]'
            }`}
            style={lyricShadowStyle}
          >
            {isLive ? 'LIVE' : formatTime(currentTimeSec)}
          </span>
          <div className="group/range relative flex h-4 flex-1 items-center">
            <div className="relative h-[3.5px] w-full overflow-hidden rounded-full bg-white/[0.16]">
              <div
                className="h-full rounded-full bg-[#FCFCFC] transition-[width] duration-150 group-hover/range:bg-[#F06078]"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            {!isLive && (
              <input
                type="range"
                min={0}
                max={Math.max(1, effectiveDuration)}
                step={0.25}
                value={Math.min(currentTimeSec, effectiveDuration)}
                onChange={(e) => {
                  userScrolledUntilRef.current = 0;
                  onSeek(Number(e.target.value));
                }}
                onPointerUp={(e) => {
                  e.currentTarget.blur();
                  onAfterInteract?.();
                }}
                aria-label="Seek track position"
                className="vesper-range vesper-range-visible absolute inset-0 h-full w-full"
              />
            )}
          </div>
          <button
            type="button"
            disabled={isLive}
            onClick={(e) => {
              setShowRemainingTime((v) => !v);
              triggerAfterInteract(e);
            }}
            aria-label={showRemainingTime ? 'Showing remaining time, click for total duration' : 'Showing total duration, click for remaining time'}
            className={`w-9 text-left font-mono text-[10.5px] tabular-nums transition-colors ${
              isSeeThrough ? 'text-[#d8d8e4]' : 'text-[#8a8a98]'
            } ${!isLive ? 'cursor-pointer hover:text-[#FCFCFC]' : ''}`}
            style={lyricShadowStyle}
          >
            {isLive
              ? 'LIVE'
              : showRemainingTime
              ? formatRemainingTime(currentTimeSec, effectiveDuration)
              : formatTime(effectiveDuration)}
          </button>
        </div>

        {/* Transport Buttons */}
        <div
          className={`${state.tab === 'player' ? 'mt-1' : 'mt-2'} relative flex items-center justify-center ${
            scale === 'compact' || state.tab === 'player' ? 'gap-1.5' : 'gap-2.5'
          }`}
        >
          {state.tab !== 'player' && onToggleLike ? (
            <button
              type="button"
              disabled={!currentTrack}
              onClick={(e) => {
                onToggleLike();
                triggerAfterInteract(e);
              }}
              aria-pressed={isLiked}
              aria-label={isLiked ? 'Remove from Liked Songs' : 'Save to Liked Songs'}
              title={isLiked ? 'Liked' : 'Like song'}
              className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors disabled:opacity-35 ${
                isLiked
                  ? 'text-[#F06078] hover:bg-white/[0.07]'
                  : 'text-[#a2a2b0] hover:bg-white/[0.07] hover:text-[#FCFCFC]'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${isLiked ? 'fill-current' : ''}`} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                onToggleSmartShuffle();
                triggerAfterInteract(e);
              }}
              aria-pressed={smartShuffle}
              aria-label={smartShuffle ? 'Disable shuffle' : 'Enable shuffle'}
              className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                smartShuffle ? 'text-[#F06078] hover:bg-white/[0.07]' : 'text-[#a2a2b0] hover:bg-white/[0.07] hover:text-[#FCFCFC]'
              }`}
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          {state.tab === 'player' ? (
            <button
              type="button"
              disabled={!currentTrack || isLive}
              onClick={(e) => {
                seekByDelta(-10);
                triggerAfterInteract(e);
              }}
              aria-label="Rewind 10 seconds"
              title="Back 10s"
              className="flex h-7 items-center justify-center gap-0.5 rounded-full px-1.5 font-mono text-[10px] font-medium tabular-nums text-[#c4c4d2] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC] disabled:opacity-35"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>10</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                onToggleSmartShuffle();
                triggerAfterInteract(e);
              }}
              aria-pressed={smartShuffle}
              aria-label={smartShuffle ? 'Disable shuffle' : 'Enable shuffle'}
              className={`relative flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                smartShuffle ? 'text-[#F06078] hover:bg-white/[0.07]' : 'text-[#a2a2b0] hover:bg-white/[0.07] hover:text-[#FCFCFC]'
              }`}
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              onPrev();
              triggerAfterInteract(e);
            }}
            disabled={!currentTrack}
            aria-label="Previous track"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#d4d4de] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC] disabled:opacity-35"
          >
            <SkipBack className="h-[17px] w-[17px] fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              onTogglePlay();
              triggerAfterInteract(e);
            }}
            disabled={!currentTrack}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className={`flex items-center justify-center rounded-full bg-[#FCFCFC] text-[#070709] transition-all duration-150 hover:scale-105 hover:bg-[#F06078] hover:text-[#FCFCFC] active:scale-95 disabled:opacity-35 ${
              state.tab === 'player'
                ? 'h-9 w-9'
                : scale === 'compact'
                ? 'h-10 w-10'
                : 'h-11 w-11'
            }`}
          >
            {isPlaying ? (
              <Pause className={`${state.tab === 'player' || scale === 'compact' ? 'h-[16px] w-[16px]' : 'h-5 w-5'} fill-current`} aria-hidden="true" />
            ) : (
              <Play className={`ml-0.5 ${state.tab === 'player' || scale === 'compact' ? 'h-[16px] w-[16px]' : 'h-5 w-5'} fill-current`} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={(e) => {
              onNext();
              triggerAfterInteract(e);
            }}
            disabled={!currentTrack}
            aria-label="Next track"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#d4d4de] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC] disabled:opacity-35"
          >
            <SkipForward className="h-[17px] w-[17px] fill-current" aria-hidden="true" />
          </button>

          {state.tab === 'player' ? (
            <button
              type="button"
              disabled={!currentTrack || isLive}
              onClick={(e) => {
                seekByDelta(10);
                triggerAfterInteract(e);
              }}
              aria-label="Forward 10 seconds"
              title="Forward 10s"
              className="flex h-7 items-center justify-center gap-0.5 rounded-full px-1.5 font-mono text-[10px] font-medium tabular-nums text-[#c4c4d2] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC] disabled:opacity-35"
            >
              <span>10</span>
              <RotateCw className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                onCycleRepeat();
                triggerAfterInteract(e);
              }}
              aria-label={`Repeat mode ${repeatMode}`}
              title={`Repeat: ${repeatMode}`}
              className={`relative flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                repeatMode !== 'off'
                  ? 'text-[#F06078] hover:bg-white/[0.07]'
                  : 'text-[#a2a2b0] hover:bg-white/[0.07] hover:text-[#FCFCFC]'
              }`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          )}

          {onVolumeChange ? (
            <button
              type="button"
              data-mini-volume-picker="true"
              onClick={(e) => {
                setThemeMenuOpen(false);
                setVolumeMenuOpen((o) => !o);
                triggerAfterInteract(e);
              }}
              aria-expanded={volumeMenuOpen}
              aria-label="Adjust volume"
              title={`Volume ${Math.round(effectiveVolume * 100)}%`}
              className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                volumeMenuOpen || muted
                  ? 'bg-white/[0.1] text-[#F06078]'
                  : 'text-[#a2a2b0] hover:bg-white/[0.07] hover:text-[#FCFCFC]'
              }`}
            >
              <VolumeIcon className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : state.tab === 'player' ? (
            <button
              type="button"
              onClick={(e) => {
                onCycleRepeat();
                triggerAfterInteract(e);
              }}
              aria-label={`Repeat mode ${repeatMode}`}
              title={`Repeat: ${repeatMode}`}
              className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
                repeatMode !== 'off'
                  ? 'text-[#F06078] hover:bg-white/[0.07]'
                  : 'text-[#a2a2b0] hover:bg-white/[0.07] hover:text-[#FCFCFC]'
              }`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          ) : null}

          {onVolumeChange && volumeMenuOpen && (
            <div
              data-mini-volume-picker="true"
              role="dialog"
              aria-label="Mini player volume"
              className="absolute right-0 bottom-10 z-40 flex w-48 items-center gap-2 rounded-xl border border-white/[0.16] bg-[#0d1019]/[0.98] px-2.5 py-2 shadow-2xl backdrop-blur-xl"
            >
              <button
                type="button"
                onClick={(e) => {
                  onToggleMute?.();
                  triggerAfterInteract(e);
                }}
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#d4d4de] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC]"
              >
                <VolumeIcon className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <div className="relative flex h-4 flex-1 items-center">
                <div className="relative h-1 w-full overflow-hidden rounded-full bg-white/[0.18]">
                  <div
                    className="h-full rounded-full bg-[#F06078]"
                    style={{ width: `${Math.round(effectiveVolume * 100)}%` }}
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={effectiveVolume}
                  onChange={(e) => onVolumeChange(Number(e.target.value))}
                  onPointerUp={(e) => {
                    e.currentTarget.blur();
                    onAfterInteract?.();
                  }}
                  aria-label="Volume slider"
                  className="vesper-range vesper-range-visible absolute inset-0 h-full w-full"
                />
              </div>
              <span className="w-7 text-right font-mono text-[10px] text-[#b4b4c4] tabular-nums">
                {Math.round(effectiveVolume * 100)}%
              </span>
            </div>
          )}
        </div>

        {/* Bottom Mode Switcher: Compact HUD | Lyrics | Queue */}
        <div
          className={`${state.tab === 'player' ? 'mt-1' : 'mt-2'} flex items-center justify-center gap-5`}
          role="tablist"
          aria-label="Mini player views"
        >
          <button
            type="button"
            role="tab"
            aria-selected={state.tab === 'player'}
            aria-label="Compact player"
            title="Compact player"
            onClick={(e) => {
              setTab('player');
              triggerAfterInteract(e);
            }}
            className={`relative flex ${state.tab === 'player' ? 'h-7 w-9' : 'h-8 w-10'} items-center justify-center rounded-md transition-colors ${
              state.tab === 'player'
                ? 'text-[#F06078]'
                : 'text-[#9a9aa8] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
            }`}
          >
            <Disc3 className="h-[17px] w-[17px]" aria-hidden="true" />
            {state.tab === 'player' && (
              <span
                aria-hidden="true"
                className="absolute bottom-0.5 left-1/2 h-[2px] w-4 -translate-x-1/2 rounded-full bg-[#F06078]"
              />
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={state.tab === 'lyrics'}
            aria-label="Lyrics"
            title="Synced lyrics"
            onClick={(e) => {
              setTab('lyrics');
              triggerAfterInteract(e);
            }}
            className={`relative flex ${state.tab === 'player' ? 'h-7 w-9' : 'h-8 w-10'} items-center justify-center rounded-md transition-colors ${
              state.tab === 'lyrics'
                ? 'text-[#F06078]'
                : 'text-[#9a9aa8] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
            }`}
          >
            <AlignLeft className="h-[17px] w-[17px]" aria-hidden="true" />
            {state.tab === 'lyrics' && (
              <span
                aria-hidden="true"
                className="absolute bottom-0.5 left-1/2 h-[2px] w-4 -translate-x-1/2 rounded-full bg-[#F06078]"
              />
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={state.tab === 'queue'}
            aria-label="Queue"
            title="Play queue"
            onClick={(e) => {
              setTab('queue');
              triggerAfterInteract(e);
            }}
            className={`relative flex ${state.tab === 'player' ? 'h-7 w-9' : 'h-8 w-10'} items-center justify-center rounded-md transition-colors ${
              state.tab === 'queue'
                ? 'text-[#F06078]'
                : 'text-[#9a9aa8] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
            }`}
          >
            <ListMusic className="h-[17px] w-[17px]" aria-hidden="true" />
            {state.tab === 'queue' && (
              <span
                aria-hidden="true"
                className="absolute bottom-0.5 left-1/2 h-[2px] w-4 -translate-x-1/2 rounded-full bg-[#F06078]"
              />
            )}
          </button>
        </div>
      </div>
    </div>
  );

  // If popped out into an OS always-on-top Document PiP window, render via portal inside it
  if (pipWindow && !pipWindow.closed) {
    return createPortal(
      <div
        data-mini-theme={activeMiniTheme}
        style={shellSurfaceStyle}
        className="h-full w-full overflow-hidden"
      >
        {playerBody}
      </div>,
      pipWindow.document.body
    );
  }

  const bindResizeEdge = (edge: MiniPlayerResizeEdge) => ({
    onMouseDown: (e: React.MouseEvent<HTMLElement>) => {
      if (!nativeWindow || e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      onNativeStartResize?.(edge);
    },
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (nativeWindow) return;
      bindPointerDragOrResize(e, 'resize', edge);
    },
  });

  const resizeHandles = (
    <>
      <div
        role="separator"
        aria-label="Resize mini player top edge"
        {...bindResizeEdge('n')}
        className="absolute inset-x-3 top-0 z-20 h-1.5 cursor-ns-resize"
        style={{ touchAction: 'none' }}
      />
      <div
        role="separator"
        aria-label="Resize mini player bottom edge"
        {...bindResizeEdge('s')}
        className="absolute inset-x-3 bottom-0 z-20 h-1.5 cursor-ns-resize"
        style={{ touchAction: 'none' }}
      />
      <div
        role="separator"
        aria-label="Resize mini player left edge"
        {...bindResizeEdge('w')}
        className="absolute inset-y-3 left-0 z-20 w-1.5 cursor-ew-resize"
        style={{ touchAction: 'none' }}
      />
      <div
        role="separator"
        aria-label="Resize mini player right edge"
        {...bindResizeEdge('e')}
        className="absolute inset-y-3 right-0 z-20 w-1.5 cursor-ew-resize"
        style={{ touchAction: 'none' }}
      />
      <div
        role="separator"
        aria-label="Resize mini player top-left corner"
        {...bindResizeEdge('nw')}
        className="absolute top-0 left-0 z-30 h-3.5 w-3.5 cursor-nwse-resize"
        style={{ touchAction: 'none' }}
      />
      <div
        role="separator"
        aria-label="Resize mini player top-right corner"
        {...bindResizeEdge('ne')}
        className="absolute top-0 right-0 z-30 h-3.5 w-3.5 cursor-nesw-resize"
        style={{ touchAction: 'none' }}
      />
      <div
        role="separator"
        aria-label="Resize mini player bottom-left corner"
        {...bindResizeEdge('sw')}
        className="absolute bottom-0 left-0 z-30 h-3.5 w-3.5 cursor-nesw-resize"
        style={{ touchAction: 'none' }}
      />
      <div
        role="separator"
        aria-label="Resize mini player bottom-right corner"
        title="Drag to resize"
        {...bindResizeEdge('se')}
        className={`absolute right-0 bottom-0 z-30 flex h-5 w-5 cursor-nwse-resize items-end justify-end p-1 text-[#686876] transition-opacity hover:text-[#F06078] ${
          chromeVisible ? 'opacity-100 duration-150' : 'opacity-0 duration-200'
        }`}
        style={{ touchAction: 'none' }}
      >
        <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" aria-hidden="true">
          <path d="M11 3L3 11M11 7L7 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </div>
    </>
  );

  if (nativeWindow) {
    return (
      <div
        role="region"
        aria-label="Vesper Mini Player"
        data-mini-theme={isGhostMode ? 'ghost' : activeMiniTheme}
        data-click-through={isGhostMode ? 'true' : 'false'}
        {...hoverFocusProps}
        style={
          isGhostMode
            ? {
                background: 'transparent',
                borderColor: 'transparent',
                boxShadow: 'none',
              }
            : activeMiniTheme === 'obsidian'
            ? {
                background: '#070709',
                borderColor: 'rgba(255, 255, 255, 0.12)',
                boxShadow: 'none',
              }
            : {
                ...shellSurfaceStyle,
                boxShadow: 'none',
              }
        }
        className={`relative h-full w-full overflow-hidden rounded-2xl border transition-[background,border-color] duration-200 ${
          isGhostMode ? 'pointer-events-none select-none' : ''
        }`}
      >
        {playerBody}
        {!isGhostMode && resizeHandles}
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="Vesper Mini Player"
      aria-modal="false"
      data-mini-theme={isGhostMode ? 'ghost' : activeMiniTheme}
      data-click-through={isGhostMode ? 'true' : 'false'}
      {...hoverFocusProps}
      style={{
        left: `${state.x}px`,
        top: `${state.y}px`,
        width: `${state.width}px`,
        height: `${state.height}px`,
        maxWidth: 'calc(100vw - 16px)',
        maxHeight: 'calc(100dvh - 128px)',
        willChange: isInteracting ? 'left, top, width, height' : 'auto',
        ...shellSurfaceStyle,
      }}
      className={`fixed z-50 overflow-hidden rounded-2xl border transition-[background,border-color,box-shadow] duration-200 ${
        isGhostMode ? 'pointer-events-none select-none' : ''
      }`}
    >
      {playerBody}
      {!isGhostMode && resizeHandles}
    </div>
  );
}
