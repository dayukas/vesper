import type { MiniPlayerCorner, YouTubeMiniPlayerMode } from '../types/music';

export interface Point2D {
  x: number;
  y: number;
}

export interface Size2D {
  width: number;
  height: number;
}

export interface MiniPlayerDimensions {
  width: number;
  videoHeight: number;
  chromeHeight: number;
  totalHeight: number;
}

export const MINI_PLAYER_EDGE_GAP_PX = 16;
export const PLAYER_BAR_HEIGHT_PX = 84;
export const RIGHT_PANEL_WIDTH_PX = 350;

export function normalizeYouTubeMiniPlayerMode(value: unknown): YouTubeMiniPlayerMode {
  if (value === 'compact' || value === 'expanded' || value === 'audio') {
    return value;
  }
  return 'audio';
}

export function normalizeMiniPlayerCorner(value: unknown): MiniPlayerCorner {
  if (value === 'bottom-left' || value === 'bottom-right') {
    return value;
  }
  return 'bottom-right';
}

export function getMiniPlayerDimensions(mode: YouTubeMiniPlayerMode): MiniPlayerDimensions {
  if (mode === 'expanded') {
    const width = 460;
    const videoHeight = 259;
    const chromeHeight = 40;
    return { width, videoHeight, chromeHeight, totalHeight: videoHeight + chromeHeight };
  }
  const width = 320;
  const videoHeight = 180;
  const chromeHeight = 40;
  return { width, videoHeight, chromeHeight, totalHeight: videoHeight + chromeHeight };
}

export function clampMiniPlayerPosition(
  pos: Point2D,
  size: Size2D,
  viewport: Size2D,
  rightInsetPx = 0
): Point2D {
  const maxX = Math.max(
    MINI_PLAYER_EDGE_GAP_PX,
    viewport.width - rightInsetPx - size.width - MINI_PLAYER_EDGE_GAP_PX
  );
  const maxY = Math.max(
    MINI_PLAYER_EDGE_GAP_PX,
    viewport.height - PLAYER_BAR_HEIGHT_PX - size.height - MINI_PLAYER_EDGE_GAP_PX
  );
  return {
    x: Math.round(Math.max(MINI_PLAYER_EDGE_GAP_PX, Math.min(maxX, pos.x))),
    y: Math.round(Math.max(MINI_PLAYER_EDGE_GAP_PX, Math.min(maxY, pos.y))),
  };
}

export function buildYouTubePlayerVars(
  autoPlay: boolean,
  origin?: string
): Record<string, string | number> {
  let safeOrigin: string | undefined;
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        safeOrigin = parsed.origin;
      }
    } catch {
      safeOrigin = undefined;
    }
  }
  return {
    autoplay: autoPlay ? 1 : 0,
    controls: 0,
    iv_load_policy: 3,
    cc_load_policy: 0,
    fs: 0,
    disablekb: 1,
    modestbranding: 1,
    playsinline: 1,
    rel: 0,
    ...(safeOrigin ? { origin: safeOrigin } : {}),
  };
}
