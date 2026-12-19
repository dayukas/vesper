import type { MiniPlayerCorner, YouTubeMiniPlayerMode } from '../types/music';

export const PLAYER_BAR_HEIGHT_PX = 84;
export const MINI_PLAYER_EDGE_GAP_PX = 16;
export const MINI_PLAYER_HEADER_HEIGHT_PX = 40;
export const RIGHT_PANEL_WIDTH_PX = 350;

export interface MiniPlayerDimensions {
  width: number;
  videoHeight: number;
  totalHeight: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export function normalizeYouTubeMiniPlayerMode(raw: unknown): YouTubeMiniPlayerMode {
  if (raw === 'compact' || raw === 'expanded' || raw === 'audio') return raw;
  return 'audio';
}

export function normalizeMiniPlayerCorner(raw: unknown): MiniPlayerCorner {
  if (raw === 'bottom-left' || raw === 'bottom-right') return raw;
  return 'bottom-right';
}

export function getMiniPlayerDimensions(mode: YouTubeMiniPlayerMode): MiniPlayerDimensions {
  if (mode === 'expanded') {
    const width = 420;
    const videoHeight = 236;
    return { width, videoHeight, totalHeight: videoHeight + MINI_PLAYER_HEADER_HEIGHT_PX };
  }
  if (mode === 'compact') {
    const width = 280;
    const videoHeight = 158;
    return { width, videoHeight, totalHeight: videoHeight + MINI_PLAYER_HEADER_HEIGHT_PX };
  }
  // Safe in-viewport background host size for uninterrupted audio-only playback
  return { width: 224, videoHeight: 126, totalHeight: 126 };
}

/**
 * Clamp a dragged floating mini-player position so it remains fully inside
 * the desktop viewport and clear of the bottom PlayerBar (and optional RightPanel).
 */
export function clampMiniPlayerPosition(
  pos: Point2D,
  size: { width: number; height: number },
  viewport: ViewportSize,
  rightInsetPx = 0
): Point2D {
  const gap = MINI_PLAYER_EDGE_GAP_PX;
  const maxX = Math.max(gap, viewport.width - rightInsetPx - size.width - gap);
  const maxY = Math.max(gap, viewport.height - PLAYER_BAR_HEIGHT_PX - size.height - gap);

  return {
    x: Math.round(Math.min(maxX, Math.max(gap, pos.x))),
    y: Math.round(Math.min(maxY, Math.max(gap, pos.y))),
  };
}

/**
 * Build YouTube IFrame playerVars configured for a clean, distraction-free
 * embedded surface synced to Vesper's own transport bar.
 */
export function buildYouTubePlayerVars(
  autoPlay: boolean,
  origin?: string
): Record<string, string | number> {
  const vars: Record<string, string | number> = {
    autoplay: autoPlay ? 1 : 0,
    controls: 0,
    rel: 0,
    iv_load_policy: 3,
    cc_load_policy: 0,
    fs: 0,
    disablekb: 1,
    playsinline: 1,
    enablejsapi: 1,
  };
  if (origin && /^https?:\/\//i.test(origin)) {
    vars.origin = origin;
  }
  return vars;
}
