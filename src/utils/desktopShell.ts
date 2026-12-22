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
