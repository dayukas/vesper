export type DesktopTrayAction = 'show' | 'toggle_play' | 'next';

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
  return value === 'show' || value === 'toggle_play' || value === 'next';
}

export function getTrayPlayPauseLabel(isPlaying: boolean): 'Pause' | 'Play' {
  return isPlaying ? 'Pause' : 'Play';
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
  partyUrl?: string | null;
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
    info.partyUrl || '',
    Math.round(Number.isFinite(info.durationSec) ? Number(info.durationSec) : 0),
  ]);
}

/**
 * Returns true when Discord IPC should be refreshed:
 * - first update or metadata/play-state changed
 * - playback seek drifted >= 3s from the wall-clock position predicted from the last update
 */
export function shouldPushDiscordPresenceUpdate(
  prev: DiscordPresenceSnapshot | null,
  next: { key: string; isPlaying: boolean; positionSec: number; nowMs: number },
  driftThresholdSec = 3
): boolean {
  if (!prev || prev.key !== next.key) return true;
  if (!next.isPlaying) return false;
  const elapsedSec = Math.max(0, (next.nowMs - prev.sentAtMs) / 1000);
  const predictedPos = prev.positionSec + elapsedSec;
  return Math.abs(next.positionSec - predictedPos) >= driftThresholdSec;
}

