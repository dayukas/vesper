import { isTauriDesktopRuntime } from '../utils/desktopUpdater';
import {
  DESKTOP_AUTH_EVENTS,
  generateDesktopAuthState,
  isValidDesktopAuthCallbackPayload,
  isValidDesktopAuthCancelledPayload,
  resolveDesktopAuthBridgeOrigin,
  type DesktopAuthCallbackPayload,
} from '../utils/desktopAuth';

export type DesktopGoogleAuthResult =
  | { status: 'success'; credential: DesktopAuthCallbackPayload }
  | { status: 'cancelled'; reason: string };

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
 * Opens the user's default system browser to complete Google Sign-In on Vesper's
 * authorized HTTPS origin, and waits for a single-use CSRF-protected loopback POST
 * callback from Rust containing the Google OAuth credential.
 *
 * Tokens never appear in URLs, query strings, logs, or browser history.
 */
export async function runDesktopGoogleAuthFlow(): Promise<DesktopGoogleAuthResult> {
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

  const cleanup = () => {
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
          await invoke<number>('start_desktop_google_auth', {
            state,
            bridgeOrigin,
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
