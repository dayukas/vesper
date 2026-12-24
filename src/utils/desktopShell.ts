export type DesktopTrayAction = 'show' | 'toggle_play' | 'next' | 'toggle_mini_click_through';

export const CLOSE_TO_TRAY_STORAGE_KEY = 'vesper_desktop_close_to_tray_v1';
export const DEFAULT_CLOSE_TO_TRAY = true;

interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadCloseToTrayPreference(storage?: StorageLike | null): boolean {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return DEFAULT_CLOSE_TO_TRAY;
  try {
    const raw = store.getItem(CLOSE_TO_TRAY_STORAGE_KEY);
    if (raw === 'false' || raw === '0') return false;
    if (raw === 'true' || raw === '1') return true;
    return DEFAULT_CLOSE_TO_TRAY;
  } catch {
    return DEFAULT_CLOSE_TO_TRAY;
  }
}

export function saveCloseToTrayPreference(
  enabled: boolean,
  storage?: StorageLike | null
): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(CLOSE_TO_TRAY_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function isValidTrayAction(value: unknown): value is DesktopTrayAction {
  return (
    value === 'show' ||
    value === 'toggle_play' ||
    value === 'next' ||
    value === 'toggle_mini_click_through'
  );
}

export function getTrayPlayPauseLabel(isPlaying: boolean): 'Pause' | 'Play' {
  return isPlaying ? 'Pause' : 'Play';
}

export function getTrayMiniClickThroughLabel(locked: boolean): string {
  return locked ? 'Unlock Lyrics (Click-Through)' : 'Lock Lyrics (Click-Through)';
}

export function formatTrayTooltip(info: {
  isPlaying: boolean;
  trackTitle?: string | null;
  trackArtist?: string | null;
}): string {
  const title = info.trackTitle?.trim() || '';
  const artist = info.trackArtist?.trim() || '';
  let full = 'Vesper';
  if (info.isPlaying && title) {
    full = artist ? `Vesper — ${title} · ${artist}` : `Vesper — ${title}`;
  }
  return full.length > 120 ? `${full.slice(0, 119).trimEnd()}…` : full;
}

export const DISCORD_RPC_STORAGE_KEY = 'vesper_desktop_discord_rpc_v1';
export const DEFAULT_DISCORD_RPC_ENABLED = true;

export function loadDiscordRpcPreference(storage?: StorageLike | null): boolean {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return DEFAULT_DISCORD_RPC_ENABLED;
  try {
    const raw = store.getItem(DISCORD_RPC_STORAGE_KEY);
    if (raw === 'false' || raw === '0') return false;
    if (raw === 'true' || raw === '1') return true;
    return DEFAULT_DISCORD_RPC_ENABLED;
  } catch {
    return DEFAULT_DISCORD_RPC_ENABLED;
  }
}

export type DiscordDisplayMode = 'track' | 'artist' | 'app';

export const DISCORD_DISPLAY_MODE_STORAGE_KEY = 'vesper_desktop_discord_display_mode_v1';
export const DEFAULT_DISCORD_DISPLAY_MODE: DiscordDisplayMode = 'track';

export function isValidDiscordDisplayMode(value: unknown): value is DiscordDisplayMode {
  return value === 'track' || value === 'artist' || value === 'app';
}

export function loadDiscordDisplayModePreference(
  storage?: StorageLike | null
): DiscordDisplayMode {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return DEFAULT_DISCORD_DISPLAY_MODE;
  try {
    const raw = store.getItem(DISCORD_DISPLAY_MODE_STORAGE_KEY);
    return isValidDiscordDisplayMode(raw) ? raw : DEFAULT_DISCORD_DISPLAY_MODE;
  } catch {
    return DEFAULT_DISCORD_DISPLAY_MODE;
  }
}

export function saveDiscordDisplayModePreference(
  mode: DiscordDisplayMode,
  storage?: StorageLike | null
): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(
      DISCORD_DISPLAY_MODE_STORAGE_KEY,
      isValidDiscordDisplayMode(mode) ? mode : DEFAULT_DISCORD_DISPLAY_MODE
    );
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export type DiscordPauseBehavior = 'clear' | 'show_paused';

export const DISCORD_PAUSE_BEHAVIOR_STORAGE_KEY = 'vesper_desktop_discord_pause_behavior_v1';
export const DEFAULT_DISCORD_PAUSE_BEHAVIOR: DiscordPauseBehavior = 'clear';

export function isValidDiscordPauseBehavior(value: unknown): value is DiscordPauseBehavior {
  return value === 'clear' || value === 'show_paused';
}

export function loadDiscordPauseBehaviorPreference(
  storage?: StorageLike | null
): DiscordPauseBehavior {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return DEFAULT_DISCORD_PAUSE_BEHAVIOR;
  try {
    const raw = store.getItem(DISCORD_PAUSE_BEHAVIOR_STORAGE_KEY);
    return isValidDiscordPauseBehavior(raw) ? raw : DEFAULT_DISCORD_PAUSE_BEHAVIOR;
  } catch {
    return DEFAULT_DISCORD_PAUSE_BEHAVIOR;
  }
}

export function saveDiscordPauseBehaviorPreference(
  behavior: DiscordPauseBehavior,
  storage?: StorageLike | null
): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(
      DISCORD_PAUSE_BEHAVIOR_STORAGE_KEY,
      isValidDiscordPauseBehavior(behavior) ? behavior : DEFAULT_DISCORD_PAUSE_BEHAVIOR
    );
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function saveDiscordRpcPreference(
  enabled: boolean,
  storage?: StorageLike | null
): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(DISCORD_RPC_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function sanitizeDiscordArtworkUrl(raw?: string | null): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > 256) return null;
  if (!trimmed.startsWith('https://')) return null;
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return null;
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('tauri.localhost') ||
    lower.startsWith('https://localhost') ||
    lower.startsWith('https://127.0.0.1')
  ) {
    return null;
  }
  return trimmed;
}

export const VESPER_DISCORD_WEB_URL = 'https://vesper.ds-yukas.workers.dev';

export function sanitizeDiscordButtonUrl(raw?: string | null): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > 512) return null;
  if (!trimmed.startsWith('https://')) return null;
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return null;
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('tauri.localhost') ||
    lower.startsWith('https://localhost') ||
    lower.startsWith('https://127.0.0.1')
  ) {
    return null;
  }
  if (
    lower !== VESPER_DISCORD_WEB_URL &&
    !lower.startsWith(`${VESPER_DISCORD_WEB_URL}/`) &&
    !lower.startsWith(`${VESPER_DISCORD_WEB_URL}?`)
  ) {
    return null;
  }
  return trimmed;
}

export function buildDiscordTrackUrl(info: {
  trackTitle?: string | null;
  trackArtist?: string | null;
}): string | null {
  const title = String(info.trackTitle || '').trim();
  if (!title) return null;
  const artist = String(info.trackArtist || '').trim();
  const query = artist ? `${title} ${artist}` : title;
  const url = `${VESPER_DISCORD_WEB_URL}/?q=${encodeURIComponent(query.slice(0, 120))}`;
  return sanitizeDiscordButtonUrl(url);
}

export function buildDiscordPartyUrl(partyCode?: string | null): string | null {
  const cleaned = String(partyCode || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  if (!/^[A-Z0-9]{4,8}$/.test(cleaned)) return null;
  return sanitizeDiscordButtonUrl(`${VESPER_DISCORD_WEB_URL}/?party=${encodeURIComponent(cleaned)}`);
}

export function buildDiscordArtistUrl(artistName?: string | null): string | null {
  const artist = String(artistName || '').trim();
  if (!artist) return null;
  const primaryArtist = artist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]?.trim() || artist;
  const url = `${VESPER_DISCORD_WEB_URL}/?q=${encodeURIComponent(primaryArtist.slice(0, 100))}`;
  return sanitizeDiscordButtonUrl(url);
}

export interface DiscordPresenceSnapshot {
  key: string;
  isPlaying: boolean;
  positionSec: number;
  sentAtMs: number;
}

export function buildDiscordPresenceKey(info: {
  isPlaying: boolean;
  trackId?: string | null;
  trackTitle?: string | null;
  trackArtist?: string | null;
  trackAlbum?: string | null;
  artworkUrl?: string | null;
  trackUrl?: string | null;
  artistUrl?: string | null;
  partyUrl?: string | null;
  partyId?: string | null;
  partySize?: number | null;
  partyMax?: number | null;
  listenerName?: string | null;
  displayMode?: DiscordDisplayMode | null;
  pauseBehavior?: DiscordPauseBehavior | null;
  durationSec?: number | null;
}): string {
  return JSON.stringify([
    info.isPlaying ? 1 : 0,
    info.trackId || '',
    info.trackTitle || '',
    info.trackArtist || '',
    info.trackAlbum || '',
    info.artworkUrl || '',
    info.trackUrl || '',
    info.artistUrl || '',
    info.partyUrl || '',
    info.partyId || '',
    Number.isFinite(info.partySize) ? Number(info.partySize) : 0,
    Number.isFinite(info.partyMax) ? Number(info.partyMax) : 0,
    info.listenerName || '',
    info.displayMode || DEFAULT_DISCORD_DISPLAY_MODE,
    info.pauseBehavior || DEFAULT_DISCORD_PAUSE_BEHAVIOR,
    Math.round(Number.isFinite(info.durationSec) ? Number(info.durationSec) : 0),
  ]);
}

export interface DiscordDeepLink {
  query: string;
  listenAlong: boolean;
  autoplay: boolean;
  startAtSec: number | null;
  targetPositionSec: number | null;
}

const MAX_DEEP_LINK_AGE_SEC = 1800;
const MAX_DEEP_LINK_SEEK_SEC = 3600;

export function parseDiscordDeepLink(
  search: string,
  nowSec: number = Date.now() / 1000
): DiscordDeepLink | null {
  try {
    const params = new URLSearchParams(search);
    const query = (params.get('q') || '').trim().slice(0, 120);
    if (!query) return null;

    const listenAlong = params.get('listen') === '1';
    const autoplay = params.get('autoplay') === '1';

    let startAtSec: number | null = null;
    const rawAt = params.get('at');
    if (rawAt && /^\d+$/.test(rawAt)) {
      const parsedAt = Number(rawAt);
      const ageSec = nowSec - parsedAt;
      if (Number.isFinite(parsedAt) && parsedAt > 0 && ageSec >= -5 && ageSec <= MAX_DEEP_LINK_AGE_SEC) {
        startAtSec = parsedAt;
      }
    }

    let targetPositionSec: number | null = null;
    const rawT = params.get('t');
    if (rawT && /^\d+$/.test(rawT)) {
      const parsedT = Number(rawT);
      if (Number.isFinite(parsedT) && parsedT >= 0 && parsedT <= MAX_DEEP_LINK_SEEK_SEC) {
        targetPositionSec = parsedT;
      }
    }

    return {
      query,
      listenAlong,
      autoplay,
      startAtSec,
      targetPositionSec,
    };
  } catch {
    return null;
  }
}

export function computeDiscordDeepLinkSeekSec(
  deepLink: Pick<DiscordDeepLink, 'startAtSec' | 'targetPositionSec'>,
  durationSec?: number | null,
  nowSec: number = Date.now() / 1000
): number {
  const safeDuration =
    typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
      ? durationSec
      : null;

  let desired = 0;
  if (deepLink.startAtSec !== null && Number.isFinite(deepLink.startAtSec)) {
    desired = Math.max(0, Math.floor(nowSec - deepLink.startAtSec));
  } else if (deepLink.targetPositionSec !== null && Number.isFinite(deepLink.targetPositionSec)) {
    desired = Math.max(0, Math.floor(deepLink.targetPositionSec));
  }

  if (safeDuration !== null) {
    const maxSeek = Math.max(0, Math.floor(safeDuration) - 2);
    // If the live song has already ended by the time a friend clicks, restart cleanly at 0:00.
    if (deepLink.startAtSec !== null && desired >= maxSeek) {
      return 0;
    }
    return Math.min(desired, maxSeek);
  }
  return Math.min(desired, MAX_DEEP_LINK_SEEK_SEC);
}

export function formatSyncTimestamp(sec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

/**
 * Returns true when Discord IPC should be refreshed:
 * - first update or metadata/play-state changed
 * - playback seek drifted >= 3s from the wall-clock position predicted from the last update
 * - paused seek jumped >= 3s (updates the Listen Along ?t= link without spamming when idle)
 */
export function shouldPushDiscordPresenceUpdate(
  prev: DiscordPresenceSnapshot | null,
  next: { key: string; isPlaying: boolean; positionSec: number; nowMs: number },
  driftThresholdSec = 3
): boolean {
  if (!prev || prev.key !== next.key) return true;
  if (!next.isPlaying) {
    return Math.abs(next.positionSec - prev.positionSec) >= driftThresholdSec;
  }
  const elapsedSec = Math.max(0, (next.nowMs - prev.sentAtMs) / 1000);
  const predictedPos = prev.positionSec + elapsedSec;
  return Math.abs(next.positionSec - predictedPos) >= driftThresholdSec;
}
