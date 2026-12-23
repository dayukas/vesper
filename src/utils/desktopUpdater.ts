export type DesktopUpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'installing'
  | 'error';

export interface DesktopUpdateInfo {
  version: string;
  currentVersion: string;
  date?: string;
  body?: string;
}

export interface DesktopUpdateState {
  status: DesktopUpdateStatus;
  currentVersion: string | null;
  availableUpdate: DesktopUpdateInfo | null;
  downloadedBytes: number;
  totalBytes: number | null;
  progressPct: number | null;
  errorMessage: string | null;
  lastCheckedAt: number | null;
}

export const UPDATE_CHECK_STORAGE_KEY = 'vesper_last_update_check_v1';
export const AUTO_UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

export function createInitialDesktopUpdateState(): DesktopUpdateState {
  return {
    status: 'idle',
    currentVersion: null,
    availableUpdate: null,
    downloadedBytes: 0,
    totalBytes: null,
    progressPct: null,
    errorMessage: null,
    lastCheckedAt: null,
  };
}

/**
 * Returns true inside any Tauri v2 native WebView runtime (desktop, Android, or iOS).
 * Always false on Cloudflare Pages/Workers, normal browsers, PWAs, and Node tests.
 */
export function isTauriRuntime(
  win?: { __TAURI_INTERNALS__?: unknown } | null
): boolean {
  const target =
    win !== undefined
      ? win
      : typeof window !== 'undefined'
        ? (window as unknown as { __TAURI_INTERNALS__?: unknown })
        : null;
  return Boolean(
    target && typeof target === 'object' && '__TAURI_INTERNALS__' in target && target.__TAURI_INTERNALS__
  );
}

function getNavigatorUserAgent(explicitUa?: string): string {
  if (explicitUa !== undefined) return explicitUa;
  if (typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string') {
    return navigator.userAgent;
  }
  return '';
}

/**
 * Returns true strictly inside the Tauri v2 Android WebView runtime.
 */
export function isTauriAndroidRuntime(
  win?: { __TAURI_INTERNALS__?: unknown } | null,
  userAgent?: string
): boolean {
  if (!isTauriRuntime(win)) return false;
  return /\bandroid\b/i.test(getNavigatorUserAgent(userAgent));
}

/**
 * Returns true strictly inside the Tauri v2 desktop WebView runtime (Windows/macOS/Linux).
 * Returns false on Android/iOS Tauri, Cloudflare Pages/Workers, browsers, PWAs, and Node tests.
 */
export function isTauriDesktopRuntime(
  win?: { __TAURI_INTERNALS__?: unknown } | null,
  userAgent?: string
): boolean {
  if (!isTauriRuntime(win)) return false;
  const ua = getNavigatorUserAgent(userAgent);
  if (ua && /\b(?:android|iphone|ipad|ipod)\b/i.test(ua)) {
    return false;
  }
  return true;
}

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function isValidSemverVersion(version: string): boolean {
  return SEMVER_RE.test(String(version || '').trim());
}

/**
 * Compares two semantic version strings (optional leading "v").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareVersions(a: string, b: string): number {
  const ma = String(a || '').trim().match(SEMVER_RE);
  const mb = String(b || '').trim().match(SEMVER_RE);
  if (!ma || !mb) return 0;

  for (let i = 1; i <= 3; i++) {
    const na = Number(ma[i]);
    const nb = Number(mb[i]);
    if (na > nb) return 1;
    if (na < nb) return -1;
  }

  const pa = ma[4] || '';
  const pb = mb[4] || '';
  if (!pa && !pb) return 0;
  if (!pa && pb) return 1;
  if (pa && !pb) return -1;

  const partsA = pa.split('.');
  const partsB = pb.split('.');
  const maxLen = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < maxLen; i++) {
    const segA = partsA[i];
    const segB = partsB[i];
    if (segA === undefined) return -1;
    if (segB === undefined) return 1;
    const numA = /^\d+$/.test(segA) ? Number(segA) : null;
    const numB = /^\d+$/.test(segB) ? Number(segB) : null;
    if (numA !== null && numB !== null) {
      if (numA > numB) return 1;
      if (numA < numB) return -1;
    } else if (segA !== segB) {
      return segA > segB ? 1 : -1;
    }
  }
  return 0;
}

export function shouldAutoCheckForUpdates(params: {
  isDesktop: boolean;
  isOnline: boolean;
  offlineMode: boolean;
  lastCheckedAt: number | null;
  now?: number;
  minIntervalMs?: number;
}): boolean {
  if (!params.isDesktop || !params.isOnline || params.offlineMode) return false;
  if (!params.lastCheckedAt || !Number.isFinite(params.lastCheckedAt)) return true;
  const now = params.now ?? Date.now();
  const interval = params.minIntervalMs ?? AUTO_UPDATE_CHECK_INTERVAL_MS;
  return now - params.lastCheckedAt >= interval;
}

export function computeDownloadProgressPct(
  downloadedBytes: number,
  totalBytes: number | null
): number | null {
  if (!totalBytes || !Number.isFinite(totalBytes) || totalBytes <= 0) return null;
  const safeDone = Number.isFinite(downloadedBytes) ? Math.max(0, downloadedBytes) : 0;
  return Math.min(100, Math.max(0, Math.round((safeDone / totalBytes) * 100)));
}

export function formatUpdateErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Unable to check for updates right now.';
  const lower = raw.toLowerCase();

  if (lower.includes('pubkey') || lower.includes('public key') || lower.includes('decode')) {
    return 'Signed auto-updates are not configured in this build yet.';
  }
  if (lower.includes('signature')) {
    return 'Update signature check failed — download cancelled for safety.';
  }
  if (lower.includes('404') || lower.includes('not found') || lower.includes('latest.json')) {
    return 'No signed desktop release is published yet.';
  }
  if (lower.includes('network') || lower.includes('fetch') || lower.includes('timeout') || lower.includes('dns')) {
    return 'Could not reach GitHub Releases. Check your connection and try again.';
  }
  return raw.length > 140 ? `${raw.slice(0, 137)}…` : raw;
}

export function formatUpdateNotesPreview(body?: string, maxLength = 120): string | null {
  if (!body) return null;
  const singleLine = body
    .replace(/[#*_`>[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!singleLine) return null;
  return singleLine.length > maxLength ? `${singleLine.slice(0, maxLength - 1).trimEnd()}…` : singleLine;
}
