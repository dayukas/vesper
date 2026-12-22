export const DESKTOP_AUTH_EVENTS = {
  callback: 'vesper://desktop-auth-callback',
  cancelled: 'vesper://desktop-auth-cancelled',
} as const;

export const DEFAULT_DESKTOP_AUTH_BRIDGE_ORIGIN = 'https://vesper.ds-yukas.workers.dev';

export const ALLOWED_DESKTOP_AUTH_BRIDGE_ORIGINS = [
  'https://vesper.ds-yukas.workers.dev',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
] as const;

export const DESKTOP_AUTH_TIMEOUT_MS = 180_000;
export const DESKTOP_AUTH_BRIDGE_STORAGE_KEY = 'vesper_desktop_auth_bridge_v1';

const STATE_RE = /^[A-Za-z0-9_-]{32,128}$/;
const MAX_TOKEN_LEN = 8192;

interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface DesktopAuthBridgeContext {
  port: number;
  state: string;
  callbackUrl: string;
  expiresAt: number;
}

export interface DesktopAuthCallbackPayload {
  state: string;
  idToken: string | null;
  accessToken: string | null;
}

export interface DesktopAuthCancelledPayload {
  state: string;
  reason: string;
}

function getDefaultSessionStorage(): StorageLike | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
  } catch {
    return null;
  }
}

export function isValidDesktopAuthState(raw: unknown): raw is string {
  return typeof raw === 'string' && STATE_RE.test(raw);
}

export function isValidDesktopAuthPort(raw: unknown): boolean {
  return parseDesktopAuthPort(raw) !== null;
}

export function parseDesktopAuthPort(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw >= 1024 && raw <= 65535 ? raw : null;
  }
  if (typeof raw === 'string' && /^\d{4,5}$/.test(raw.trim())) {
    const num = Number(raw.trim());
    return Number.isInteger(num) && num >= 1024 && num <= 65535 ? num : null;
  }
  return null;
}

/**
 * Generates a 256-bit cryptographically random URL-safe state nonce for the
 * one-time desktop browser sign-in handshake.
 */
export function generateDesktopAuthState(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Chooses the trusted HTTPS web origin used for Google Sign-In in the system browser.
 * Localhost dev origins are permitted solely during local `tauri dev` sessions.
 */
export function resolveDesktopAuthBridgeOrigin(currentOrigin?: string): string {
  const candidate = String(
    currentOrigin ?? (typeof window !== 'undefined' ? window.location.origin : '')
  )
    .trim()
    .replace(/\/+$/, '');

  for (const allowed of ALLOWED_DESKTOP_AUTH_BRIDGE_ORIGINS) {
    if (candidate.toLowerCase() === allowed.toLowerCase() && allowed.startsWith('http://')) {
      return allowed;
    }
  }
  return DEFAULT_DESKTOP_AUTH_BRIDGE_ORIGIN;
}

/**
 * Builds the strict loopback callback URL from a validated port number.
 * Never accepts arbitrary callback URLs from query parameters.
 */
export function buildDesktopAuthCallbackUrl(port: number): string {
  if (!isValidDesktopAuthPort(port)) {
    throw new Error('Invalid desktop sign-in callback port.');
  }
  return `http://127.0.0.1:${port}/auth/callback`;
}

export function parseDesktopAuthBridgeParams(
  search?: string,
  now = Date.now()
): DesktopAuthBridgeContext | null {
  const rawSearch =
    search !== undefined
      ? search
      : typeof window !== 'undefined'
        ? window.location.search
        : '';
  if (!rawSearch) return null;

  try {
    const params = new URLSearchParams(rawSearch);
    if (params.get('desktopAuth') !== '1') return null;
    const port = parseDesktopAuthPort(params.get('port'));
    const state = params.get('state');
    if (port === null || !isValidDesktopAuthState(state)) return null;
    return {
      port,
      state,
      callbackUrl: buildDesktopAuthCallbackUrl(port),
      expiresAt: now + DESKTOP_AUTH_TIMEOUT_MS,
    };
  } catch {
    return null;
  }
}

export function savePendingDesktopAuthBridge(
  context: DesktopAuthBridgeContext,
  storage?: StorageLike | null
): void {
  const store = storage === undefined ? getDefaultSessionStorage() : storage;
  if (!store) return;
  try {
    store.setItem(
      DESKTOP_AUTH_BRIDGE_STORAGE_KEY,
      JSON.stringify({
        port: context.port,
        state: context.state,
        expiresAt: context.expiresAt,
      })
    );
  } catch {
    // Ignore restricted sessionStorage errors
  }
}

export function readPendingDesktopAuthBridge(
  storage?: StorageLike | null,
  now = Date.now()
): DesktopAuthBridgeContext | null {
  const store = storage === undefined ? getDefaultSessionStorage() : storage;
  if (!store) return null;
  try {
    const raw = store.getItem(DESKTOP_AUTH_BRIDGE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<{
      port: unknown;
      state: unknown;
      expiresAt: unknown;
    }>;
    const port = parseDesktopAuthPort(parsed?.port);
    const expiresAt = typeof parsed?.expiresAt === 'number' ? parsed.expiresAt : 0;
    if (port === null || !isValidDesktopAuthState(parsed?.state) || !Number.isFinite(expiresAt) || expiresAt <= now) {
      store.removeItem(DESKTOP_AUTH_BRIDGE_STORAGE_KEY);
      return null;
    }
    return {
      port,
      state: parsed.state,
      callbackUrl: buildDesktopAuthCallbackUrl(port),
      expiresAt,
    };
  } catch {
    try {
      store.removeItem(DESKTOP_AUTH_BRIDGE_STORAGE_KEY);
    } catch {
      // Ignore cleanup errors
    }
    return null;
  }
}

export function clearPendingDesktopAuthBridge(storage?: StorageLike | null): void {
  const store = storage === undefined ? getDefaultSessionStorage() : storage;
  if (!store) return;
  try {
    store.removeItem(DESKTOP_AUTH_BRIDGE_STORAGE_KEY);
  } catch {
    // Ignore cleanup errors
  }
}

export function consumePendingDesktopAuthBridge(
  storage?: StorageLike | null,
  now = Date.now()
): DesktopAuthBridgeContext | null {
  const pending = readPendingDesktopAuthBridge(storage, now);
  clearPendingDesktopAuthBridge(storage);
  return pending;
}

export function isDesktopAuthBridgeRequest(
  search?: string,
  storage?: StorageLike | null,
  now = Date.now()
): boolean {
  if (parseDesktopAuthBridgeParams(search, now)) return true;
  if (readPendingDesktopAuthBridge(storage, now)) return true;
  return false;
}

function normalizeSafeToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_TOKEN_LEN) return null;
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x21 || code > 0x7e) return null;
  }
  return trimmed;
}

export function isValidDesktopAuthCallbackPayload(
  raw: unknown,
  expectedState: string
): raw is DesktopAuthCallbackPayload {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.state !== 'string' || obj.state !== expectedState) return false;
  const idToken = normalizeSafeToken(obj.idToken);
  const accessToken = normalizeSafeToken(obj.accessToken);
  return Boolean(idToken || accessToken);
}

export function isValidDesktopAuthCancelledPayload(
  raw: unknown,
  expectedState: string
): raw is DesktopAuthCancelledPayload {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.state !== 'string' || obj.state !== expectedState) return false;
  return typeof obj.reason === 'string';
}

export interface DesktopAuthSessionInfo {
  port: number;
  state: string;
  bridgeOrigin: string;
  bridgeUrl: string;
  pairingCode: string;
  expiresAt: number;
}

/**
 * Derives a short human-readable verification code from the real 256-bit CSRF
 * handshake state so the user can confirm the browser sign-in page matches their
 * desktop app instance.
 */
export function formatDesktopAuthPairingCode(state: string): string {
  const cleaned = String(state || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (cleaned.length < 8) return '';
  return `${cleaned.slice(0, 4)} · ${cleaned.slice(-4)}`;
}

/**
 * Builds the validated browser sign-in bridge URL for the desktop handoff.
 */
export function buildDesktopAuthBridgeUrl(
  bridgeOrigin: string,
  port: number,
  state: string
): string {
  const normalizedOrigin = String(bridgeOrigin || '').trim().replace(/\/+$/, '');
  const isAllowedOrigin = ALLOWED_DESKTOP_AUTH_BRIDGE_ORIGINS.some(
    (allowed) => allowed.toLowerCase() === normalizedOrigin.toLowerCase()
  );
  if (!isAllowedOrigin) {
    throw new Error('Unsupported desktop sign-in bridge origin.');
  }
  if (!isValidDesktopAuthPort(port)) {
    throw new Error('Invalid desktop sign-in callback port.');
  }
  if (!isValidDesktopAuthState(state)) {
    throw new Error('Invalid desktop sign-in state.');
  }
  return `${normalizedOrigin}/?desktopAuth=1&port=${port}&state=${state}`;
}

/**
 * Formats remaining desktop sign-in wait seconds as m:ss for tabular display.
 */
export function formatDesktopAuthCountdown(secondsLeft: number): string {
  const clamped = Math.max(0, Math.floor(Number.isFinite(secondsLeft) ? secondsLeft : 0));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatDesktopAuthError(reason: string): string {
  const lower = String(reason || '').toLowerCase();
  if (lower === 'timeout') {
    return 'Browser sign-in timed out. Click Try again to start a fresh link.';
  }
  if (
    lower === 'cancelled' ||
    lower === 'canceled' ||
    lower === 'auth/popup-closed-by-user' ||
    lower === 'auth/cancelled-popup-request'
  ) {
    return 'Google sign-in was cancelled.';
  }
  if (lower === 'auth/unauthorized-domain') {
    return 'This web sign-in domain is not authorized in Firebase Console.';
  }
  if (lower === 'auth/network-request-failed') {
    return 'Network error while contacting Google sign-in. Check your connection and try again.';
  }
  if (lower === 'auth/popup-blocked') {
    return 'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.';
  }
  return 'Could not complete browser sign-in. Please try again.';
}
