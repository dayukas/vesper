import { isTauriDesktopRuntime } from './desktopUpdater';

export const DEFAULT_DESKTOP_API_BASE_URL = 'https://vesper.ds-yukas.workers.dev';

/**
 * Public read-only free tier key documented by TheAudioDB for keyless client fallback.
 * Never store private API keys in client code.
 */
export const THEAUDIODB_PUBLIC_KEY = '123';

let backendApiAvailable: boolean | null = null;

/**
 * Records whether the current `/api/*` backend actually responded with JSON
 * (as opposed to returning `index.html` on a static SPA host or failing on `tauri.localhost`).
 */
export function setBackendApiAvailable(available: boolean | null): void {
  backendApiAvailable = available;
}

export function isBackendApiAvailable(): boolean | null {
  return backendApiAvailable;
}

/**
 * Validates and normalizes an API base URL (strips trailing slashes).
 * Allows HTTPS origins everywhere and HTTP only for localhost/loopback dev servers.
 */
export function normalizeApiBaseUrl(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (parsed.protocol !== 'https:' && !isLocalHttp) return '';
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

export function getConfiguredApiBaseUrl(): string {
  try {
    const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
    return normalizeApiBaseUrl(env?.VITE_API_BASE_URL);
  } catch {
    return '';
  }
}

/**
 * Resolves the API base URL for the active runtime:
 * - Explicit `VITE_API_BASE_URL` wins on every platform.
 * - Inside Tauri v2 desktop, defaults to `https://vesper.ds-yukas.workers.dev`
 *   so requests never hit `http://tauri.localhost/api/...`.
 * - On web/PWA/Express dev, returns `''` (same-origin relative `/api/...`).
 */
export function getApiBaseUrl(options?: {
  isDesktop?: boolean;
  configuredBase?: string;
}): string {
  const configured =
    options?.configuredBase !== undefined
      ? normalizeApiBaseUrl(options.configuredBase)
      : getConfiguredApiBaseUrl();
  if (configured) return configured;

  const isDesktop =
    options?.isDesktop !== undefined ? options.isDesktop : isTauriDesktopRuntime();
  if (isDesktop) return DEFAULT_DESKTOP_API_BASE_URL;

  return '';
}

/**
 * Resolves a relative `/api/...` path against `getApiBaseUrl()`.
 * Leaves absolute HTTP(S), `blob:`, and `data:` URLs untouched.
 */
export function resolveApiUrl(
  path: string,
  options?: { isDesktop?: boolean; configuredBase?: string }
): string {
  const trimmed = String(path || '').trim();
  if (!trimmed) return trimmed;
  if (/^(?:https?:|blob:|data:)/i.test(trimmed)) return trimmed;
  const base = getApiBaseUrl(options);
  if (!base) return trimmed;
  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${base}${normalizedPath}`;
}

/**
 * Resolves a WebSocket path (e.g. `/ws/party`) against the active API base URL
 * or the current browser origin when running on the web.
 */
export function resolveWsUrl(
  path: string,
  options?: {
    isDesktop?: boolean;
    configuredBase?: string;
    locationProtocol?: string;
    locationHost?: string;
  }
): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getApiBaseUrl(options);
  if (base) {
    try {
      const parsed = new URL(base);
      const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${wsProtocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, '')}${normalizedPath}`;
    } catch {
      // Fall through to browser location fallback
    }
  }
  const proto =
    options?.locationProtocol ??
    (typeof window !== 'undefined' ? window.location.protocol : 'https:');
  const host =
    options?.locationHost ??
    (typeof window !== 'undefined' ? window.location.host : 'localhost');
  const wsProtocol = proto === 'https:' ? 'wss:' : 'ws:';
  return `${wsProtocol}//${host}${normalizedPath}`;
}

/**
 * Returns true only when the response is HTTP 2xx and carries a JSON content-type.
 * Protects against static SPA hosts (e.g., Cloudflare Workers Assets) returning `200 text/html`
 * for unknown `/api/*` paths.
 */
export function isJsonApiResponse(res: Pick<Response, 'ok' | 'headers'>): boolean {
  if (!res.ok) return false;
  const ct = res.headers?.get?.('content-type') || '';
  return ct.toLowerCase().includes('application/json');
}

/**
 * When running inside Tauri without a verified JSON backend (or after `/api/providers/status`
 * explicitly reported no JSON backend), prefer direct keyless CORS APIs and direct image CDNs
 * ahead of `/api/*` proxy routes to avoid wasted round-trips.
 */
export function shouldPreferDirectKeylessApi(options?: {
  isDesktop?: boolean;
  configuredBase?: string;
  backendAvailable?: boolean | null;
}): boolean {
  const available =
    options?.backendAvailable !== undefined ? options.backendAvailable : backendApiAvailable;
  if (available === false) return true;
  if (available === true) return false;

  const isDesktop =
    options?.isDesktop !== undefined ? options.isDesktop : isTauriDesktopRuntime();
  const configured =
    options?.configuredBase !== undefined
      ? normalizeApiBaseUrl(options.configuredBase)
      : getConfiguredApiBaseUrl();
  return isDesktop && !configured;
}

/**
 * Produces a clear, actionable message for Google Sign-In errors,
 * including `auth/unauthorized-domain` on Tauri desktop origins (`tauri.localhost`).
 */
export function formatGoogleSignInError(
  errorCode: string,
  options?: { isDesktop?: boolean }
): string {
  const isDesktop =
    options?.isDesktop !== undefined ? options.isDesktop : isTauriDesktopRuntime();
  if (errorCode === 'auth/unauthorized-domain' && isDesktop) {
    return 'Google sign-in blocked for desktop origin (tauri.localhost). Add "tauri.localhost" in Firebase Console → Authentication → Settings → Authorized domains.';
  }
  if (errorCode === 'auth/unauthorized-domain') {
    return 'This domain is not authorized for Google sign-in in Firebase Console.';
  }
  if (errorCode === 'auth/popup-closed-by-user') {
    return 'Google sign-in window was closed before completing.';
  }
  if (errorCode === 'auth/network-request-failed') {
    return 'Network error while contacting Google sign-in. Check your connection and try again.';
  }
  return `Google sign-in failed (${errorCode}).`;
}
