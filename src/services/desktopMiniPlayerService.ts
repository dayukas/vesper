import { isTauriDesktopRuntime } from '../utils/desktopUpdater';
import {
  computeDetachedMiniPlayerBounds,
  isValidMiniPlayerAction,
  MINI_PLAYER_EVENTS,
  MINI_PLAYER_WINDOW_LABEL,
  type DesktopMiniPlayerAction,
  type DesktopMiniPlayerStatePayload,
  type DesktopMiniPlayerTimePayload,
} from '../utils/desktopMiniPlayer';
import { loadMiniPlayerState } from '../utils/lyricsMiniPlayer';
import type { MiniPlayerResizeEdge } from '../utils/lyricsMiniPlayer';

const RESIZE_DIRECTION_MAP: Record<
  MiniPlayerResizeEdge,
  'North' | 'South' | 'East' | 'West' | 'NorthEast' | 'NorthWest' | 'SouthEast' | 'SouthWest'
> = {
  n: 'North',
  s: 'South',
  e: 'East',
  w: 'West',
  ne: 'NorthEast',
  nw: 'NorthWest',
  se: 'SouthEast',
  sw: 'SouthWest',
};

export async function openDetachedMiniPlayerWindow(): Promise<boolean> {
  if (!isTauriDesktopRuntime()) return false;
  try {
    const saved = loadMiniPlayerState();
    const scr = typeof window !== 'undefined' ? window.screen : undefined;
    const bounds = computeDetachedMiniPlayerBounds({
      savedWidth: saved.width,
      savedHeight: saved.height,
      availWidth: scr?.availWidth,
      availHeight: scr?.availHeight,
      availLeft: (scr as Screen & { availLeft?: number } | undefined)?.availLeft,
      availTop: (scr as Screen & { availTop?: number } | undefined)?.availTop,
    });
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_mini_player_window', {
      width: bounds.width,
      height: bounds.height,
      x: bounds.x ?? null,
      y: bounds.y ?? null,
    });
    return true;
  } catch {
    return false;
  }
}

export async function closeDetachedMiniPlayerWindow(): Promise<void> {
  if (!isTauriDesktopRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('close_mini_player_window');
  } catch {
    // Non-fatal
  }
}

export async function focusMainDesktopWindow(): Promise<void> {
  if (!isTauriDesktopRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('focus_main_window');
  } catch {
    // Non-fatal
  }
}

export async function captureMiniPlayerReturnTarget(): Promise<void> {
  if (!isTauriDesktopRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('capture_mini_player_return_target');
  } catch {
    // Non-fatal
  }
}

export async function restoreMiniPlayerReturnTarget(): Promise<void> {
  if (!isTauriDesktopRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('restore_mini_player_return_target');
  } catch {
    // Non-fatal
  }
}

export async function resizeDetachedMiniPlayerWindow(width: number, height: number): Promise<void> {
  if (!isTauriDesktopRuntime()) return;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('resize_mini_player_window', { width, height });
  } catch {
    // Non-fatal
  }
}

export async function setDetachedMiniPlayerAlwaysOnTop(enabled: boolean): Promise<void> {
  if (!isTauriDesktopRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_mini_player_always_on_top', { enabled });
  } catch {
    // Non-fatal
  }
}

export async function setDetachedMiniPlayerClickThrough(enabled: boolean): Promise<void> {
  if (!isTauriDesktopRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_mini_player_click_through', { enabled });
  } catch {
    // Non-fatal
  }
}

export async function subscribeToMiniPlayerClickThrough(
  onChange: (enabled: boolean) => void
): Promise<() => void> {
  if (!isTauriDesktopRuntime()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    return await listen<unknown>(MINI_PLAYER_EVENTS.clickThrough, (event) => {
      if (typeof event.payload === 'boolean') {
        onChange(event.payload);
      }
    });
  } catch {
    return () => {};
  }
}

export async function startNativeMiniPlayerDrag(): Promise<void> {
  if (!isTauriDesktopRuntime()) return;
  try {
    const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    await getCurrentWebviewWindow().startDragging();
  } catch {
    // Non-fatal
  }
}

export async function startNativeMiniPlayerResize(edge: MiniPlayerResizeEdge): Promise<void> {
  if (!isTauriDesktopRuntime()) return;
  try {
    const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    await getCurrentWebviewWindow().startResizeDragging(RESIZE_DIRECTION_MAP[edge]);
  } catch {
    // Non-fatal
  }
}

export async function pushMiniPlayerState(
  payload: DesktopMiniPlayerStatePayload
): Promise<void> {
  if (!isTauriDesktopRuntime()) return;
  try {
    const { emitTo } = await import('@tauri-apps/api/event');
    await emitTo(MINI_PLAYER_WINDOW_LABEL, MINI_PLAYER_EVENTS.state, payload);
  } catch {
    // Window may already be closing
  }
}

export async function pushMiniPlayerTime(
  payload: DesktopMiniPlayerTimePayload
): Promise<void> {
  if (!isTauriDesktopRuntime()) return;
  try {
    const { emitTo } = await import('@tauri-apps/api/event');
    await emitTo(MINI_PLAYER_WINDOW_LABEL, MINI_PLAYER_EVENTS.time, payload);
  } catch {
    // Window may already be closing
  }
}

export async function emitMiniPlayerReady(): Promise<void> {
  if (!isTauriDesktopRuntime()) return;
  try {
    const { emitTo } = await import('@tauri-apps/api/event');
    await emitTo('main', MINI_PLAYER_EVENTS.ready, null);
  } catch {
    // Non-fatal
  }
}

export async function emitMiniPlayerAction(action: DesktopMiniPlayerAction): Promise<void> {
  if (!isTauriDesktopRuntime()) return;
  try {
    const { emitTo } = await import('@tauri-apps/api/event');
    await emitTo('main', MINI_PLAYER_EVENTS.action, action);
  } catch {
    // Non-fatal
  }
}

export async function subscribeToMiniPlayerReady(onReady: () => void): Promise<() => void> {
  if (!isTauriDesktopRuntime()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    return await listen(MINI_PLAYER_EVENTS.ready, () => onReady());
  } catch {
    return () => {};
  }
}

export async function subscribeToMiniPlayerClosed(onClosed: () => void): Promise<() => void> {
  if (!isTauriDesktopRuntime()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    return await listen(MINI_PLAYER_EVENTS.closed, () => onClosed());
  } catch {
    return () => {};
  }
}

export async function subscribeToMiniPlayerActions(
  onAction: (action: DesktopMiniPlayerAction) => void
): Promise<() => void> {
  if (!isTauriDesktopRuntime()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    return await listen<unknown>(MINI_PLAYER_EVENTS.action, (event) => {
      if (isValidMiniPlayerAction(event.payload)) {
        onAction(event.payload);
      }
    });
  } catch {
    return () => {};
  }
}

export async function subscribeToMiniPlayerState(
  onState: (state: DesktopMiniPlayerStatePayload) => void
): Promise<() => void> {
  if (!isTauriDesktopRuntime()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    return await listen<DesktopMiniPlayerStatePayload>(MINI_PLAYER_EVENTS.state, (event) => {
      if (event.payload && typeof event.payload === 'object') {
        onState(event.payload);
      }
    });
  } catch {
    return () => {};
  }
}

export async function subscribeToMiniPlayerTime(
  onTime: (time: DesktopMiniPlayerTimePayload) => void
): Promise<() => void> {
  if (!isTauriDesktopRuntime()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    return await listen<DesktopMiniPlayerTimePayload>(MINI_PLAYER_EVENTS.time, (event) => {
      if (event.payload && typeof event.payload === 'object') {
        onTime(event.payload);
      }
    });
  } catch {
    return () => {};
  }
}
