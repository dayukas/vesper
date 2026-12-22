import { isTauriDesktopRuntime } from '../utils/desktopUpdater';
import {
  buildDesktopAuthBridgeUrl,
  DESKTOP_AUTH_EVENTS,
  DESKTOP_AUTH_TIMEOUT_MS,
  formatDesktopAuthPairingCode,
  generateDesktopAuthState,
  isValidDesktopAuthCallbackPayload,
  isValidDesktopAuthCancelledPayload,
  resolveDesktopAuthBridgeOrigin,
  type DesktopAuthCallbackPayload,
  type DesktopAuthSessionInfo,
} from '../utils/desktopAuth';

export type DesktopGoogleAuthResult =
  | { status: 'success'; credential: DesktopAuthCallbackPayload }
  | { status: 'cancelled'; reason: string };

export interface RunDesktopGoogleAuthOptions {
  onSessionReady?: (session: DesktopAuthSessionInfo) => void;
}

let activeCancelFn: (() => void) | null = null;

/**
 * Cancels any pending desktop system-browser Google Sign-In handshake.
 * Safe no-op when no sign-in is active or on web builds.
 */
export async function cancelDesktopGoogleAuthFlow(): Promise<void> {
  const localCancel = activeCancelFn;
  activeCancelFn = null;
  if (localCancel) {
    localCancel();
  }
  if (!isTauriDesktopRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('cancel_desktop_google_auth');
  } catch {
    // Non-fatal if already closed
  }
}

/**
 * Re-opens the user's default system browser with the active sign-in session URL
 * without invalidating or restarting the running loopback listener.
 */
export async function reopenDesktopGoogleAuthBrowser(): Promise<boolean> {
  if (!isTauriDesktopRuntime()) return false;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('reopen_desktop_google_auth');
    return true;
  } catch {
    return false;
  }
}

/**
 * Opens the user's default system browser to complete Google Sign-In on Vesper's
 * authorized HTTPS origin, and waits for a single-use CSRF-protected loopback POST
 * callback from Rust containing the Google OAuth credential.
 *
 * Tokens never appear in URLs, query strings, logs, or browser history.
 */
export async function runDesktopGoogleAuthFlow(
  options?: RunDesktopGoogleAuthOptions
): Promise<DesktopGoogleAuthResult> {
  if (!isTauriDesktopRuntime()) {
    throw new Error('Desktop system-browser sign-in is only available in the desktop app.');
  }

  // Cancel any superseded attempt cleanly before registering new listeners
  await cancelDesktopGoogleAuthFlow();

  const state = generateDesktopAuthState();
  const bridgeOrigin = resolveDesktopAuthBridgeOrigin();

  const [{ invoke }, { listen }] = await Promise.all([
    import('@tauri-apps/api/core'),
    import('@tauri-apps/api/event'),
  ]);

  let settled = false;
  let unlistenCallback: (() => void) | null = null;
  let unlistenCancelled: (() => void) | null = null;
  let safetyTimer: number | null = null;

  const cleanup = () => {
    if (safetyTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    if (unlistenCallback) {
      unlistenCallback();
      unlistenCallback = null;
    }
    if (unlistenCancelled) {
      unlistenCancelled();
      unlistenCancelled = null;
    }
  };

  return new Promise<DesktopGoogleAuthResult>((resolve, reject) => {
    const finish = (result: DesktopGoogleAuthResult) => {
      if (settled) return;
      settled = true;
      activeCancelFn = null;
      cleanup();
      resolve(result);
    };

    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      activeCancelFn = null;
      cleanup();
      reject(err);
    };

    activeCancelFn = () => {
      finish({ status: 'cancelled', reason: 'cancelled' });
    };

    // Guard against dropped IPC events so the UI can never hang indefinitely.
    if (typeof window !== 'undefined') {
      safetyTimer = window.setTimeout(() => {
        finish({ status: 'cancelled', reason: 'timeout' });
      }, DESKTOP_AUTH_TIMEOUT_MS + 4_000);
    }

    Promise.all([
      listen<unknown>(DESKTOP_AUTH_EVENTS.callback, (event) => {
        if (isValidDesktopAuthCallbackPayload(event.payload, state)) {
          finish({ status: 'success', credential: event.payload });
        }
      }),
      listen<unknown>(DESKTOP_AUTH_EVENTS.cancelled, (event) => {
        if (isValidDesktopAuthCancelledPayload(event.payload, state)) {
          finish({ status: 'cancelled', reason: event.payload.reason });
        }
      }),
    ])
      .then(async ([offCb, offCancel]) => {
        if (settled) {
          offCb();
          offCancel();
          return;
        }
        unlistenCallback = offCb;
        unlistenCancelled = offCancel;

        try {
          const port = await invoke<number>('start_desktop_google_auth', {
            state,
            bridgeOrigin,
          });
          if (settled) return;
          const bridgeUrl = buildDesktopAuthBridgeUrl(bridgeOrigin, port, state);
          options?.onSessionReady?.({
            port,
            state,
            bridgeOrigin,
            bridgeUrl,
            pairingCode: formatDesktopAuthPairingCode(state),
            expiresAt: Date.now() + DESKTOP_AUTH_TIMEOUT_MS,
          });
        } catch (err) {
          fail(err instanceof Error ? err : new Error(String(err)));
        }
      })
      .catch((err) => {
        fail(err instanceof Error ? err : new Error(String(err)));
      });
  });
}
