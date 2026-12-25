import type { LyricLine, MiniPlayerThemeId, RepeatMode, Track } from '../types/music';
import {
  DEFAULT_MINI_HEIGHT,
  DEFAULT_MINI_WIDTH,
  MAX_MINI_HEIGHT,
  MAX_MINI_WIDTH,
  MIN_MINI_HEIGHT,
  MIN_MINI_WIDTH,
} from './lyricsMiniPlayer';
import { MINI_PLAYER_THEME_OPTIONS } from './theme';

export const MINI_PLAYER_WINDOW_LABEL = 'miniplayer';

export const MINI_PLAYER_EVENTS = {
  ready: 'vesper://miniplayer-ready',
  state: 'vesper://miniplayer-state',
  time: 'vesper://miniplayer-time',
  action: 'vesper://miniplayer-action',
  closed: 'vesper://miniplayer-closed',
  clickThrough: 'vesper://miniplayer-click-through',
} as const;

export interface DesktopMiniPlayerStatePayload {
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTimeSec: number;
  durationSec: number;
  lyrics: LyricLine[];
  queueTracks: Track[];
  smartShuffle: boolean;
  repeatMode: RepeatMode;
  continuationStartIndex: number | null;
  continuationLabel: string | null;
  lyricsOffsetSec: number;
  miniPlayerTheme: MiniPlayerThemeId;
  miniPlayerStyle?: {
    opacity: number;
    blurPx: number;
    lyricScale: number;
    lyricAlign: 'left' | 'center';
    showAmbientGlow: boolean;
    showBorderGlow: boolean;
  };
  alwaysOnTop: boolean;
  clickThrough?: boolean;
  isLiked?: boolean;
  volume?: number;
  muted?: boolean;
}

export interface DesktopMiniPlayerTimePayload {
  isPlaying: boolean;
  currentTimeSec: number;
  durationSec: number;
}

export type DesktopMiniPlayerAction =
  | { type: 'toggle_play' }
  | { type: 'prev' }
  | { type: 'next' }
  | { type: 'seek'; sec: number }
  | { type: 'toggle_smart_shuffle' }
  | { type: 'cycle_repeat' }
  | { type: 'toggle_like' }
  | { type: 'set_volume'; volume: number }
  | { type: 'toggle_mute' }
  | { type: 'play_from_queue'; trackId: string }
  | { type: 'remove_queue_item'; index: number }
  | { type: 'clear_queue' }
  | { type: 'adjust_lyrics_offset'; deltaSec: number }
  | { type: 'reset_lyrics_offset' }
  | { type: 'set_theme'; theme: MiniPlayerThemeId }
  | { type: 'toggle_always_on_top' }
  | { type: 'set_click_through'; enabled: boolean }
  | { type: 'focus_main' }
  | { type: 'close' };

export interface DetachedMiniPlayerBounds {
  width: number;
  height: number;
  x?: number;
  y?: number;
}

export function isDetachedMiniPlayerWindow(search?: string): boolean {
  const rawSearch =
    search !== undefined
      ? search
      : typeof window !== 'undefined'
      ? window.location.search
      : '';
  if (!rawSearch) return false;
  try {
    return new URLSearchParams(rawSearch).get('window') === MINI_PLAYER_WINDOW_LABEL;
  } catch {
    return false;
  }
}

export function computeDetachedMiniPlayerBounds(options?: {
  savedWidth?: number;
  savedHeight?: number;
  availWidth?: number;
  availHeight?: number;
  availLeft?: number;
  availTop?: number;
}): DetachedMiniPlayerBounds {
  const rawW =
    typeof options?.savedWidth === 'number' && Number.isFinite(options.savedWidth)
      ? options.savedWidth
      : DEFAULT_MINI_WIDTH;
  const rawH =
    typeof options?.savedHeight === 'number' && Number.isFinite(options.savedHeight)
      ? options.savedHeight
      : DEFAULT_MINI_HEIGHT;

  const width = Math.max(MIN_MINI_WIDTH, Math.min(MAX_MINI_WIDTH, Math.round(rawW)));
  const height = Math.max(MIN_MINI_HEIGHT, Math.min(MAX_MINI_HEIGHT, Math.round(rawH)));

  const availW = options?.availWidth;
  const availH = options?.availHeight;
  if (
    typeof availW === 'number' &&
    typeof availH === 'number' &&
    Number.isFinite(availW) &&
    Number.isFinite(availH) &&
    availW >= width + 24 &&
    availH >= height + 24
  ) {
    const leftOffset =
      typeof options?.availLeft === 'number' && Number.isFinite(options.availLeft)
        ? options.availLeft
        : 0;
    const topOffset =
      typeof options?.availTop === 'number' && Number.isFinite(options.availTop)
        ? options.availTop
        : 0;
    return {
      width,
      height,
      x: Math.round(leftOffset + availW - width - 28),
      y: Math.round(topOffset + availH - height - 48),
    };
  }

  return { width, height };
}

function isValidThemeId(raw: unknown): raw is MiniPlayerThemeId {
  return typeof raw === 'string' && MINI_PLAYER_THEME_OPTIONS.some((opt) => opt.id === raw);
}

export function isValidMiniPlayerAction(raw: unknown): raw is DesktopMiniPlayerAction {
  if (!raw || typeof raw !== 'object') return false;
  const candidate = raw as Record<string, unknown>;
  switch (candidate.type) {
    case 'toggle_play':
    case 'prev':
    case 'next':
    case 'toggle_smart_shuffle':
    case 'cycle_repeat':
    case 'toggle_like':
    case 'toggle_mute':
    case 'clear_queue':
    case 'reset_lyrics_offset':
    case 'toggle_always_on_top':
    case 'focus_main':
    case 'close':
      return true;
    case 'seek':
      return typeof candidate.sec === 'number' && Number.isFinite(candidate.sec) && candidate.sec >= 0;
    case 'set_volume':
      return (
        typeof candidate.volume === 'number' &&
        Number.isFinite(candidate.volume) &&
        candidate.volume >= 0 &&
        candidate.volume <= 1
      );
    case 'play_from_queue':
      return typeof candidate.trackId === 'string' && candidate.trackId.length > 0 && candidate.trackId.length <= 200;
    case 'remove_queue_item':
      return (
        typeof candidate.index === 'number' &&
        Number.isInteger(candidate.index) &&
        candidate.index >= 0 &&
        candidate.index <= 5000
      );
    case 'adjust_lyrics_offset':
      return (
        typeof candidate.deltaSec === 'number' &&
        Number.isFinite(candidate.deltaSec) &&
        Math.abs(candidate.deltaSec) <= 10
      );
    case 'set_theme':
      return isValidThemeId(candidate.theme);
    case 'set_click_through':
      return typeof candidate.enabled === 'boolean';
    default:
      return false;
  }
}
