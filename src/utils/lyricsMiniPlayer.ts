export type MiniPlayerTab = 'player' | 'lyrics' | 'queue';

export type MiniPlayerResizeEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export interface MiniPlayerRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MiniPlayerState extends MiniPlayerRect {
  tab: MiniPlayerTab;
  savedHeight?: number;
}

export type MiniPlayerScale = 'compact' | 'regular' | 'expanded';

export const MINI_PLAYER_STORAGE_KEY = 'vesper_mini_player_state_v1';
export const DEFAULT_MINI_WIDTH = 344;
export const DEFAULT_MINI_HEIGHT = 540;
export const COMPACT_MINI_HEIGHT = 176;
export const MIN_MINI_WIDTH = 264;
export const MAX_MINI_WIDTH = 620;
export const MIN_MINI_HEIGHT = 148;
export const MAX_MINI_HEIGHT = 820;
export const MINI_VIEWPORT_MARGIN = 12;

export function normalizeMiniPlayerTab(raw: unknown): MiniPlayerTab {
  if (raw === 'player' || raw === 'lyrics' || raw === 'queue') {
    return raw;
  }
  return 'lyrics';
}

export function clampMiniPlayerRect(
  rect: MiniPlayerRect,
  viewportW: number,
  viewportH: number
): MiniPlayerRect {
  const safeVW = Math.max(MIN_MINI_WIDTH + MINI_VIEWPORT_MARGIN * 2, Math.round(viewportW));
  const safeVH = Math.max(MIN_MINI_HEIGHT + MINI_VIEWPORT_MARGIN * 2, Math.round(viewportH));

  const maxAllowedW = Math.max(MIN_MINI_WIDTH, Math.min(MAX_MINI_WIDTH, safeVW - MINI_VIEWPORT_MARGIN * 2));
  const maxAllowedH = Math.max(MIN_MINI_HEIGHT, Math.min(MAX_MINI_HEIGHT, safeVH - MINI_VIEWPORT_MARGIN * 2));

  const width = Math.max(MIN_MINI_WIDTH, Math.min(maxAllowedW, Math.round(rect.width)));
  const height = Math.max(MIN_MINI_HEIGHT, Math.min(maxAllowedH, Math.round(rect.height)));

  const maxX = Math.max(MINI_VIEWPORT_MARGIN, safeVW - width - MINI_VIEWPORT_MARGIN);
  const maxY = Math.max(MINI_VIEWPORT_MARGIN, safeVH - height - MINI_VIEWPORT_MARGIN);

  const x = Math.max(MINI_VIEWPORT_MARGIN, Math.min(maxX, Math.round(rect.x)));
  const y = Math.max(MINI_VIEWPORT_MARGIN, Math.min(maxY, Math.round(rect.y)));

  return { x, y, width, height };
}

/**
 * Computes a new Mini Player rectangle while resizing from any edge or corner.
 * Anchors the opposite edge firmly so dragging West/North never jitters or drifts.
 */
export function computeResizedMiniPlayerRect(
  start: MiniPlayerRect,
  edge: MiniPlayerResizeEdge,
  dx: number,
  dy: number,
  viewportW: number,
  viewportH: number
): MiniPlayerRect {
  const safeVW = Math.max(MIN_MINI_WIDTH + MINI_VIEWPORT_MARGIN * 2, Math.round(viewportW));
  const safeVH = Math.max(MIN_MINI_HEIGHT + MINI_VIEWPORT_MARGIN * 2, Math.round(viewportH));

  const maxAllowedW = Math.max(MIN_MINI_WIDTH, Math.min(MAX_MINI_WIDTH, safeVW - MINI_VIEWPORT_MARGIN * 2));
  const maxAllowedH = Math.max(MIN_MINI_HEIGHT, Math.min(MAX_MINI_HEIGHT, safeVH - MINI_VIEWPORT_MARGIN * 2));

  let left = start.x;
  let right = start.x + start.width;
  let top = start.y;
  let bottom = start.y + start.height;

  if (edge.includes('e')) {
    const rawW = start.width + dx;
    const clampedW = Math.max(MIN_MINI_WIDTH, Math.min(maxAllowedW, Math.min(safeVW - MINI_VIEWPORT_MARGIN - left, rawW)));
    right = left + clampedW;
  }
  if (edge.includes('w')) {
    const rawW = start.width - dx;
    const clampedW = Math.max(MIN_MINI_WIDTH, Math.min(maxAllowedW, Math.min(right - MINI_VIEWPORT_MARGIN, rawW)));
    left = right - clampedW;
  }
  if (edge.includes('s')) {
    const rawH = start.height + dy;
    const clampedH = Math.max(MIN_MINI_HEIGHT, Math.min(maxAllowedH, Math.min(safeVH - MINI_VIEWPORT_MARGIN - top, rawH)));
    bottom = top + clampedH;
  }
  if (edge.includes('n')) {
    const rawH = start.height - dy;
    const clampedH = Math.max(MIN_MINI_HEIGHT, Math.min(maxAllowedH, Math.min(bottom - MINI_VIEWPORT_MARGIN, rawH)));
    top = bottom - clampedH;
  }

  return {
    x: Math.round(left),
    y: Math.round(top),
    width: Math.round(right - left),
    height: Math.round(bottom - top),
  };
}

/**
 * Transitions smoothly between Compact Player HUD (`player`) and tall Lyrics/Queue modes,
 * preserving the user's preferred tall height across toggles and keeping the rect inside viewport.
 */
export function switchMiniPlayerTabWithResize(
  current: MiniPlayerState,
  nextTab: MiniPlayerTab,
  viewportW: number,
  viewportH: number
): MiniPlayerState {
  if (current.tab === nextTab) return current;

  const currentExpandedHeight =
    typeof current.savedHeight === 'number' &&
    Number.isFinite(current.savedHeight) &&
    current.savedHeight >= 280
      ? current.savedHeight
      : DEFAULT_MINI_HEIGHT;

  if (nextTab === 'player') {
    const preservedHeight =
      current.tab !== 'player' && current.height >= 260
        ? current.height
        : currentExpandedHeight;
    const nextRect = clampMiniPlayerRect(
      {
        x: current.x,
        y: current.y,
        width: current.width,
        height: COMPACT_MINI_HEIGHT,
      },
      viewportW,
      viewportH
    );
    return {
      ...nextRect,
      tab: 'player',
      savedHeight: preservedHeight,
    };
  }

  // Moving from Compact Player HUD back to Lyrics or Queue restores preferred tall height
  if (current.tab === 'player') {
    const targetHeight = Math.max(300, currentExpandedHeight);
    const nextRect = clampMiniPlayerRect(
      {
        x: current.x,
        y: current.y,
        width: current.width,
        height: targetHeight,
      },
      viewportW,
      viewportH
    );
    return {
      ...nextRect,
      tab: nextTab,
      savedHeight: currentExpandedHeight,
    };
  }

  return {
    ...current,
    tab: nextTab,
    savedHeight: current.height >= 260 ? current.height : currentExpandedHeight,
  };
}

export function getMiniPlayerLyricScale(width: number, height: number): MiniPlayerScale {
  if (width >= 420 && height >= 500) return 'expanded';
  if (width < 305 || height < 390) return 'compact';
  return 'regular';
}

export function getDefaultMiniPlayerState(viewportW = 1280, viewportH = 800): MiniPlayerState {
  const height = Math.min(DEFAULT_MINI_HEIGHT, Math.max(MIN_MINI_HEIGHT, viewportH - 168));
  const rect = clampMiniPlayerRect(
    {
      x: viewportW - DEFAULT_MINI_WIDTH - 24,
      y: Math.max(72, viewportH - height - 96),
      width: DEFAULT_MINI_WIDTH,
      height,
    },
    viewportW,
    viewportH
  );
  return { ...rect, tab: 'lyrics', savedHeight: rect.height };
}

export function loadMiniPlayerState(
  viewportW = typeof window !== 'undefined' ? window.innerWidth : 1280,
  viewportH = typeof window !== 'undefined' ? window.innerHeight : 800
): MiniPlayerState {
  const fallback = getDefaultMiniPlayerState(viewportW, viewportH);
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(MINI_PLAYER_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<MiniPlayerState>;
    const tab = normalizeMiniPlayerTab(parsed.tab);
    const savedHeight =
      typeof parsed.savedHeight === 'number' &&
      Number.isFinite(parsed.savedHeight) &&
      parsed.savedHeight >= 260 &&
      parsed.savedHeight <= MAX_MINI_HEIGHT
        ? Math.round(parsed.savedHeight)
        : undefined;
    if (
      typeof parsed.x !== 'number' ||
      typeof parsed.y !== 'number' ||
      typeof parsed.width !== 'number' ||
      typeof parsed.height !== 'number' ||
      !Number.isFinite(parsed.x) ||
      !Number.isFinite(parsed.y) ||
      !Number.isFinite(parsed.width) ||
      !Number.isFinite(parsed.height)
    ) {
      return { ...fallback, tab, ...(savedHeight ? { savedHeight } : {}) };
    }
    const clamped = clampMiniPlayerRect(
      { x: parsed.x, y: parsed.y, width: parsed.width, height: parsed.height },
      viewportW,
      viewportH
    );
    return {
      ...clamped,
      tab,
      savedHeight: savedHeight ?? (tab !== 'player' && clamped.height >= 260 ? clamped.height : DEFAULT_MINI_HEIGHT),
    };
  } catch {
    return fallback;
  }
}

export function saveMiniPlayerState(state: MiniPlayerState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(MINI_PLAYER_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatRemainingTime(currentTimeSec: number, durationSec: number): string {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return '-0:00';
  const safeCurrent = Number.isFinite(currentTimeSec) ? Math.max(0, currentTimeSec) : 0;
  const remaining = Math.max(0, Math.round(durationSec - safeCurrent));
  const mins = Math.floor(remaining / 60);
  const secs = remaining % 60;
  return `-${mins}:${String(secs).padStart(2, '0')}`;
}

export interface GhostLyricEntry {
  index: number;
  timeSec: number;
  text: string;
  role: 'past' | 'active' | 'next';
}

/**
 * Selects a focused, distraction-free lyric window for click-through gaming overlays:
 * 1 subtle previous line, the active line, and up to 2 upcoming lines.
 */
export function getGhostLyricWindow(
  lines: ReadonlyArray<{ timeSec: number; text: string }>,
  activeIdx: number,
  maxUpcoming = 2
): GhostLyricEntry[] {
  if (!lines.length) return [];
  const entries: GhostLyricEntry[] = [];
  if (activeIdx < 0) {
    const count = Math.min(lines.length, Math.max(1, maxUpcoming));
    for (let i = 0; i < count; i++) {
      entries.push({
        index: i,
        timeSec: lines[i].timeSec,
        text: lines[i].text,
        role: 'next',
      });
    }
    return entries;
  }

  if (activeIdx > 0) {
    const prev = lines[activeIdx - 1];
    entries.push({
      index: activeIdx - 1,
      timeSec: prev.timeSec,
      text: prev.text,
      role: 'past',
    });
  }

  const current = lines[activeIdx];
  entries.push({
    index: activeIdx,
    timeSec: current.timeSec,
    text: current.text,
    role: 'active',
  });

  const end = Math.min(lines.length, activeIdx + 1 + Math.max(0, maxUpcoming));
  for (let i = activeIdx + 1; i < end; i++) {
    entries.push({
      index: i,
      timeSec: lines[i].timeSec,
      text: lines[i].text,
      role: 'next',
    });
  }
  return entries;
}

/**
 * Multi-directional dark outline + ambient halo so floating lyrics remain crisp
 * over bright explosions, snow, dark corridors, or transparent game overlays.
 */
export const GHOST_LYRIC_TEXT_SHADOW =
  '0 1px 2px rgba(0, 0, 0, 0.98), 0 0 6px rgba(0, 0, 0, 0.94), 0 2px 14px rgba(0, 0, 0, 0.88), 1px 0 3px rgba(0, 0, 0, 0.9), -1px 0 3px rgba(0, 0, 0, 0.9)';

/**
 * Computes the CSS mask-image value for the karaoke lyric sweep layer.
 * Avoids premature glow at 0% and faded trailing characters at 100%.
 */
export function computeKaraokeSweepMask(fillPct: number): string {
  const pct = Number.isFinite(fillPct) ? Math.min(100, Math.max(0, fillPct)) : 0;
  if (pct <= 0.1) {
    return 'linear-gradient(to right, transparent 0%, transparent 100%)';
  }
  if (pct >= 99.5) {
    return 'none';
  }
  const edgeStart = Math.max(0, Math.round((pct - 3) * 10) / 10);
  const edgeEnd = Math.min(100, Math.round((pct + 3) * 10) / 10);
  return `linear-gradient(to right, #000 ${edgeStart}%, transparent ${edgeEnd}%)`;
}

