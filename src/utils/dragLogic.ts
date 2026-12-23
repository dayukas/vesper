export const VESPER_TRACK_DRAG_MIME = 'application/x-vesper-track';

export type DropPosition = 'before' | 'after';

export interface DraggedTrackPayload {
  trackId: string;
  source: 'table' | 'queue';
  index: number;
  playlistId?: string;
}

/**
 * Serializes a Vesper internal track drag payload safely.
 */
export function serializeTrackDragPayload(payload: DraggedTrackPayload): string {
  return JSON.stringify({
    trackId: payload.trackId,
    source: payload.source,
    index: payload.index,
    ...(payload.playlistId ? { playlistId: payload.playlistId } : {}),
  });
}

/**
 * Safely parses an internal track drag payload, rejecting malformed or untrusted data.
 */
export function parseTrackDragPayload(raw: string | null | undefined): DraggedTrackPayload | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DraggedTrackPayload>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.trackId !== 'string' || !parsed.trackId.trim()) return null;
    if (parsed.source !== 'table' && parsed.source !== 'queue') return null;
    if (typeof parsed.index !== 'number' || !Number.isInteger(parsed.index) || parsed.index < 0) {
      return null;
    }
    return {
      trackId: parsed.trackId.trim(),
      source: parsed.source,
      index: parsed.index,
      ...(typeof parsed.playlistId === 'string' && parsed.playlistId.trim()
        ? { playlistId: parsed.playlistId.trim() }
        : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Checks whether a DataTransfer carries real external OS files (not internal app drag data).
 */
export function hasDraggedFiles(dt: Pick<DataTransfer, 'types'> | null | undefined): boolean {
  if (!dt?.types) return false;
  const types = Array.from(dt.types);
  if (types.includes(VESPER_TRACK_DRAG_MIME)) return false;
  return types.includes('Files');
}

/**
 * Checks whether a DataTransfer carries an internal Vesper track drag payload.
 */
export function hasDraggedVesperTrack(dt: Pick<DataTransfer, 'types'> | null | undefined): boolean {
  if (!dt?.types) return false;
  return Array.from(dt.types).includes(VESPER_TRACK_DRAG_MIME);
}

/**
 * Determines whether a cursor over a row should insert 'before' or 'after' that row.
 */
export function computeDropPosition(
  clientY: number,
  rectTop: number,
  rectHeight: number
): DropPosition {
  if (!Number.isFinite(rectHeight) || rectHeight <= 0) return 'before';
  const midY = rectTop + rectHeight / 2;
  return clientY >= midY ? 'after' : 'before';
}

/**
 * Computes the exact destination index for `Array.splice(fromIndex, 1)` followed by
 * `Array.splice(toIndex, 0, moved)`, returning `null` if the drop would be a no-op.
 *
 * Examples for `[A, B, C, D]`:
 * - Drag A (0) before B (1) -> null (stays 0)
 * - Drag A (0) after  B (1) -> 1    ([B, A, C, D])
 * - Drag C (2) before B (1) -> 1    ([A, C, B, D])
 * - Drag C (2) after  B (1) -> null (stays 2)
 */
export function computeReorderedIndex(
  fromIndex: number,
  targetIndex: number,
  position: DropPosition,
  listLength: number
): number | null {
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(targetIndex) ||
    !Number.isInteger(listLength) ||
    listLength <= 1
  ) {
    return null;
  }
  if (fromIndex < 0 || fromIndex >= listLength) return null;
  if (targetIndex < 0 || targetIndex >= listLength) return null;
  if (fromIndex === targetIndex) return null;

  // Compute the insertion slot in the ORIGINAL array (0..listLength)
  const rawSlot = position === 'after' ? targetIndex + 1 : targetIndex;
  // Removing fromIndex shifts slots after fromIndex left by 1
  const adjustedIndex = fromIndex < rawSlot ? rawSlot - 1 : rawSlot;
  const clamped = Math.max(0, Math.min(listLength - 1, adjustedIndex));
  return clamped === fromIndex ? null : clamped;
}

/**
 * Pure helper mirroring `musicService.reorderQueue` for testing and reuse.
 */
export function reorderArrayItems<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number
): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return items.slice();
  }
  const next = items.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Computes a smooth vertical auto-scroll velocity when dragging near the top or bottom edge
 * of a scrollable container.
 */
export function computeAutoScrollDelta(
  clientY: number,
  containerTop: number,
  containerBottom: number,
  edgeThresholdPx = 56,
  maxSpeedPx = 14
): number {
  if (
    !Number.isFinite(clientY) ||
    !Number.isFinite(containerTop) ||
    !Number.isFinite(containerBottom) ||
    containerBottom <= containerTop ||
    edgeThresholdPx <= 0
  ) {
    return 0;
  }
  const topDist = clientY - containerTop;
  const bottomDist = containerBottom - clientY;
  if (topDist >= 0 && topDist < edgeThresholdPx) {
    const ratio = (edgeThresholdPx - topDist) / edgeThresholdPx;
    return -Math.round(ratio * maxSpeedPx * 10) / 10;
  }
  if (bottomDist >= 0 && bottomDist < edgeThresholdPx) {
    const ratio = (edgeThresholdPx - bottomDist) / edgeThresholdPx;
    return Math.round(ratio * maxSpeedPx * 10) / 10;
  }
  return 0;
}

/**
 * Tracks nested dragenter/dragleave events cleanly so overlays never flicker over child elements.
 */
export function nextDragDepth(current: number, delta: 1 | -1): number {
  return Math.max(0, current + delta);
}

/**
 * Returns the nearest vertically scrollable ancestor of an element (used for drag auto-scroll).
 */
export function findScrollableAncestor(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement ?? null;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 2) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}
