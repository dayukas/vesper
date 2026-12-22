import { isTauriDesktopRuntime } from '../utils/desktopUpdater';
import { isValidTrayAction, type DesktopTrayAction } from '../utils/desktopShell';

/**
 * Syncs the user's "Close to System Tray" preference to the Tauri Rust backend.
 * Complete no-op on web / Cloudflare builds.
 */
export async function syncCloseToTraySetting(enabled: boolean): Promise<void> {
  if (!isTauriDesktopRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_close_to_tray', { enabled });
  } catch {
    // Non-fatal if backend command is unavailable
  }
}

/**
 * Updates the system tray tooltip and Play/Pause menu item label.
 * Complete no-op on web / Cloudflare builds.
 */
export async function syncTrayPlaybackState(payload: {
  isPlaying: boolean;
  trackTitle?: string | null;
  trackArtist?: string | null;
}): Promise<void> {
  if (!isTauriDesktopRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('update_tray_playback_state', {
      isPlaying: payload.isPlaying,
      trackTitle: payload.trackTitle ?? null,
      trackArtist: payload.trackArtist ?? null,
    });
  } catch {
    // Non-fatal if tray is unavailable
  }
}

/**
 * Subscribes to playback/window events triggered from the native system tray menu.
 * Returns an unsubscribe callback (no-op on web / Cloudflare builds).
 */
export async function subscribeToTrayActions(
  onAction: (action: DesktopTrayAction) => void
): Promise<() => void> {
  if (!isTauriDesktopRuntime()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    const unlisten = await listen<unknown>('vesper://tray-action', (event) => {
      if (isValidTrayAction(event.payload)) {
        onAction(event.payload);
      }
    });
    return unlisten;
  } catch {
    return () => {};
  }
}
