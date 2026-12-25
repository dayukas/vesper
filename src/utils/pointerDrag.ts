import {
  computeAutoScrollDelta,
  computeDropPosition,
  findScrollableAncestor,
  type DropPosition,
} from './dragLogic';

export type PointerDragPayload =
  | {
      kind: 'track';
      trackId: string;
      source: 'table' | 'queue' | 'player';
      index: number;
      listId?: string;
      label: string;
      sublabel?: string;
      imageUrl?: string;
    }
  | {
      kind: 'library-item';
      itemKey: string;
      label: string;
      sublabel?: string;
      imageUrl?: string;
    };

export interface PointerDropTarget {
  zone: 'table-row' | 'queue-row' | 'library-item';
  key: string;
  index?: number;
  position: DropPosition;
  listId?: string;
  /** True when dropping a track onto a sidebar library target to add/like/save offline */
  action: 'reorder' | 'assign';
}

export interface ActivePointerDragState {
  payload: PointerDragPayload;
  clientX: number;
  clientY: number;
  target: PointerDropTarget | null;
}

export interface PointerDragCommitEvent {
  payload: PointerDragPayload;
  target: PointerDropTarget;
}

type StateListener = (state: ActivePointerDragState | null) => void;
type CommitListener = (event: PointerDragCommitEvent) => void;

const DRAG_THRESHOLD_PX = 5;

let activeState: ActivePointerDragState | null = null;
let pendingCleanup: (() => void) | null = null;
let suppressNextClickUntil = 0;

const stateListeners = new Set<StateListener>();
const commitListeners = new Set<CommitListener>();

function emitState() {
  for (const listener of stateListeners) {
    listener(activeState);
  }
}

export function getActivePointerDrag(): ActivePointerDragState | null {
  return activeState;
}

export function subscribePointerDragState(listener: StateListener): () => void {
  stateListeners.add(listener);
  listener(activeState);
  return () => {
    stateListeners.delete(listener);
  };
}

export function subscribePointerDragCommit(listener: CommitListener): () => void {
  commitListeners.add(listener);
  return () => {
    commitListeners.delete(listener);
  };
}

/**
 * Returns true immediately after a completed pointer drag so the synthetic click
 * fired on pointerup does not open/play the dragged row.
 */
export function shouldSuppressClickAfterDrag(): boolean {
  return Date.now() < suppressNextClickUntil;
}

export function hasCrossedDragThreshold(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  thresholdPx = DRAG_THRESHOLD_PX
): boolean {
  return Math.hypot(currentX - startX, currentY - startY) >= thresholdPx;
}

/**
 * Checks whether a pointerdown started inside an interactive child control that should
 * keep its own click behavior (buttons, inputs, links, etc.) unless explicitly marked
 * with `data-drag-handle="true"`.
 */
export function shouldIgnorePointerDragStart(
  target: EventTarget | null,
  currentTarget: EventTarget | null
): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('[data-drag-handle="true"]')) return false;
  const interactive = target.closest(
    'input, textarea, select, [contenteditable="true"], [data-no-drag="true"]'
  );
  if (interactive && interactive !== currentTarget) return true;
  // Allow dragging directly from the outer button itself (e.g. Sidebar row),
  // but block nested action buttons/links inside a row (like Delete/Like/Play/Artist link).
  const nestedAction = target.closest('button, a, [role="menuitem"]');
  if (nestedAction && nestedAction !== currentTarget) {
    return true;
  }
  return false;
}

function resolveDropTargetAtPoint(
  clientX: number,
  clientY: number,
  payload: PointerDragPayload
): PointerDropTarget | null {
  if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') {
    return null;
  }
  const elements = document.elementsFromPoint(clientX, clientY);
  for (const el of elements) {
    if (!(el instanceof HTMLElement)) continue;
    const zone = el.dataset.vesperDropZone as PointerDropTarget['zone'] | undefined;
    if (!zone) continue;

    if (payload.kind === 'library-item') {
      if (zone !== 'library-item') continue;
      const key = el.dataset.vesperDropKey;
      if (!key) continue;
      const rect = el.getBoundingClientRect();
      return {
        zone: 'library-item',
        key,
        position: computeDropPosition(clientY, rect.top, rect.height),
        action: 'reorder',
      };
    }

    // payload.kind === 'track'
    if (zone === 'library-item') {
      const key = el.dataset.vesperDropKey;
      if (!key) continue;
      return {
        zone: 'library-item',
        key,
        position: 'before',
        action: 'assign',
      };
    }

    if (zone === 'table-row' && payload.source === 'table') {
      const listId = el.dataset.vesperDropList;
      if (payload.listId && listId && payload.listId !== listId) continue;
      const index = Number(el.dataset.vesperDropIndex);
      if (!Number.isInteger(index) || index < 0) continue;
      const rect = el.getBoundingClientRect();
      return {
        zone: 'table-row',
        key: el.dataset.vesperDropKey || String(index),
        index,
        listId,
        position: computeDropPosition(clientY, rect.top, rect.height),
        action: 'reorder',
      };
    }

    if (zone === 'queue-row' && payload.source === 'queue') {
      const index = Number(el.dataset.vesperDropIndex);
      if (!Number.isInteger(index) || index < 0) continue;
      const rect = el.getBoundingClientRect();
      return {
        zone: 'queue-row',
        key: el.dataset.vesperDropKey || String(index),
        index,
        position: computeDropPosition(clientY, rect.top, rect.height),
        action: 'reorder',
      };
    }
  }
  return null;
}

function autoScrollAtPoint(clientX: number, clientY: number) {
  if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') {
    return;
  }
  const topEl = document.elementsFromPoint(clientX, clientY).find((n) => n instanceof HTMLElement) as
    | HTMLElement
    | undefined;
  if (!topEl) return;
  const scroller = findScrollableAncestor(topEl);
  if (!scroller) return;
  const sRect = scroller.getBoundingClientRect();
  const delta = computeAutoScrollDelta(clientY, sRect.top, sRect.bottom, 58, 15);
  if (delta !== 0) {
    scroller.scrollTop += delta;
  }
}

export function cancelActivePointerDrag(): void {
  if (pendingCleanup) {
    pendingCleanup();
    pendingCleanup = null;
  }
  if (activeState) {
    activeState = null;
    emitState();
  }
  if (typeof document !== 'undefined') {
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
  }
}

/**
 * Starts a pointer-driven internal drag gesture that works identically across
 * browsers, touchscreens, and Windows Tauri v2 WebView2 (even with native
 * `dragDropEnabled: true` left on for OS file imports).
 */
export function startPointerDragCandidate(
  e: {
    button?: number;
    pointerId?: number;
    pointerType?: string;
    clientX: number;
    clientY: number;
    target: EventTarget | null;
    currentTarget: EventTarget | null;
  },
  payload: PointerDragPayload,
  options?: {
    /** Require a drag handle or allow anywhere on row */
    disabled?: boolean;
    /** Optional override for click threshold */
    thresholdPx?: number;
  }
): void {
  if (options?.disabled) return;
  // Primary mouse button only (allow touch/pen)
  if ((e.pointerType === 'mouse' || !e.pointerType) && typeof e.button === 'number' && e.button !== 0) {
    return;
  }
  if (shouldIgnorePointerDragStart(e.target, e.currentTarget)) return;

  cancelActivePointerDrag();

  const startX = e.clientX;
  const startY = e.clientY;
  const pointerId = e.pointerId;
  const thresholdPx = options?.thresholdPx ?? DRAG_THRESHOLD_PX;
  let dragging = false;
  let lastX = startX;
  let lastY = startY;
  let scrollRafId: number | null = null;

  const stopScrollLoop = () => {
    if (scrollRafId !== null) {
      cancelAnimationFrame(scrollRafId);
      scrollRafId = null;
    }
  };

  const runScrollTick = () => {
    if (!dragging || !activeState) {
      scrollRafId = null;
      return;
    }
    autoScrollAtPoint(lastX, lastY);
    const nextTarget = resolveDropTargetAtPoint(lastX, lastY, payload);
    const prev = activeState.target;
    const targetChanged =
      prev?.zone !== nextTarget?.zone ||
      prev?.key !== nextTarget?.key ||
      prev?.index !== nextTarget?.index ||
      prev?.position !== nextTarget?.position ||
      prev?.action !== nextTarget?.action;
    if (targetChanged) {
      activeState = { payload, clientX: lastX, clientY: lastY, target: nextTarget };
      emitState();
    }
    scrollRafId = requestAnimationFrame(runScrollTick);
  };

  const onMove = (ev: PointerEvent) => {
    if (typeof pointerId === 'number' && ev.pointerId !== pointerId) return;
    lastX = ev.clientX;
    lastY = ev.clientY;

    if (!dragging) {
      if (!hasCrossedDragThreshold(startX, startY, lastX, lastY, thresholdPx)) return;
      dragging = true;
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'grabbing';
      try {
        window.getSelection()?.removeAllRanges();
      } catch {
        // Ignore
      }
      if (scrollRafId === null) {
        scrollRafId = requestAnimationFrame(runScrollTick);
      }
    }

    ev.preventDefault();
    const target = resolveDropTargetAtPoint(lastX, lastY, payload);
    activeState = {
      payload,
      clientX: lastX,
      clientY: lastY,
      target,
    };
    emitState();
  };

  const finish = (commit: boolean) => {
    const finalState = activeState;
    stopScrollLoop();
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('blur', onBlur);
    pendingCleanup = null;
    document.body.style.userSelect = '';
    document.body.style.cursor = '';

    if (dragging) {
      suppressNextClickUntil = Date.now() + 260;
      activeState = null;
      emitState();
      if (commit && finalState?.target) {
        const event: PointerDragCommitEvent = {
          payload: finalState.payload,
          target: finalState.target,
        };
        for (const listener of commitListeners) {
          listener(event);
        }
      }
    }
  };

  const onUp = (ev: PointerEvent) => {
    if (typeof pointerId === 'number' && ev.pointerId !== pointerId) return;
    finish(true);
  };

  const onCancel = () => finish(false);
  const onBlur = () => finish(false);
  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && dragging) {
      ev.preventDefault();
      ev.stopPropagation();
      finish(false);
    }
  };

  pendingCleanup = () => finish(false);
  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('blur', onBlur);
}
