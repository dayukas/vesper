import type { AppSettings, EQSettings, Playlist, RepeatMode, Track } from '../types/music';
import { normalizePlaylistSyncInterval } from './playlistSync';
import { normalizeGlassAccent, normalizeMiniPlayerTheme, normalizeThemeMode } from './theme';

export const BACKUP_FORMAT_VERSION = 1;
const MAX_BACKUP_BYTES = 5 * 1024 * 1024; // 5 MB safety limit
const FOLLOWED_ARTISTS_KEY = 'vesper_followed_artists_v1';

export interface VesperBackupPayload {
  app: 'vesper';
  version: number;
  exportedAt: string;
  customTracks: Track[];
  playlists: Playlist[];
  likedTrackIds: string[];
  recentlyPlayedIds: string[];
  followedArtists: string[];
  eq?: EQSettings;
  settings?: Partial<AppSettings>;
  volume?: number;
  smartShuffle?: boolean;
  repeatMode?: RepeatMode;
}

export function loadFollowedArtistsFromStorage(): string[] {
  try {
    const raw = localStorage.getItem(FOLLOWED_ARTISTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
  } catch {
    return [];
  }
}

export function saveFollowedArtistsToStorage(names: string[]): void {
  try {
    const unique = Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)));
    localStorage.setItem(FOLLOWED_ARTISTS_KEY, JSON.stringify(unique));
  } catch {
    // Ignore storage quota errors
  }
}

function sanitizeTrackForBackup(track: Track): Track {
  const { blobUrl: _omit, ...rest } = track;
  return rest;
}

/**
 * Builds a clean, portable JSON backup of Vesper's local library state.
 * Always excludes Jamendo stream-only tracks and ephemeral browser blob URLs.
 */
export function buildBackupPayload(input: {
  customTracks: Track[];
  playlists: Playlist[];
  likedTrackIds: string[];
  recentlyPlayedIds: string[];
  followedArtists: string[];
  eq: EQSettings;
  settings: AppSettings;
  volume: number;
  smartShuffle: boolean;
  repeatMode: RepeatMode;
}): VesperBackupPayload {
  return {
    app: 'vesper',
    version: BACKUP_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    customTracks: input.customTracks
      .filter((t) => t.source !== 'jamendo' && t.source !== 'radio')
      .map(sanitizeTrackForBackup),
    playlists: input.playlists,
    likedTrackIds: Array.from(new Set(input.likedTrackIds)),
    recentlyPlayedIds: input.recentlyPlayedIds.slice(0, 50),
    followedArtists: Array.from(new Set(input.followedArtists)),
    eq: input.eq,
    settings: input.settings,
    volume: input.volume,
    smartShuffle: input.smartShuffle,
    repeatMode: input.repeatMode,
  };
}

function isSafeStringUrl(raw: unknown): boolean {
  if (raw === undefined || raw === null || raw === '') return true;
  if (typeof raw !== 'string') return false;
  return raw.startsWith('https://') || raw.startsWith('http://') || raw.startsWith('/');
}

/**
 * Safely parses and validates an uploaded Vesper JSON backup file.
 * Strips Jamendo stream-only entries, ephemeral blob URLs, and unsafe URL schemes.
 */
export function parseAndValidateBackup(
  rawJson: string
): { payload: VesperBackupPayload | null; error?: string } {
  if (typeof rawJson !== 'string' || rawJson.length === 0) {
    return { payload: null, error: 'The backup file is empty.' };
  }
  if (rawJson.length > MAX_BACKUP_BYTES) {
    return { payload: null, error: 'The backup file exceeds the 5 MB limit.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { payload: null, error: 'Invalid JSON file. Choose a valid Vesper backup.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { payload: null, error: 'Unrecognized backup format.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.app !== 'vesper') {
    return { payload: null, error: 'This file is not a Vesper library backup.' };
  }

  const rawTracks = Array.isArray(obj.customTracks) ? obj.customTracks : [];
  const customTracks: Track[] = [];
  for (const item of rawTracks) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Track;
    if (typeof t.id !== 'string' || typeof t.title !== 'string' || typeof t.artist !== 'string') continue;
    if (t.source === 'jamendo' || t.source === 'radio') continue;
    if (!isSafeStringUrl(t.streamUrl) || !isSafeStringUrl(t.artwork?.imageUrl)) continue;
    customTracks.push({
      ...t,
      blobUrl: undefined,
    });
  }

  const rawPlaylists = Array.isArray(obj.playlists) ? obj.playlists : [];
  const playlists: Playlist[] = [];
  for (const item of rawPlaylists) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Playlist;
    if (typeof p.id !== 'string' || typeof p.name !== 'string' || !Array.isArray(p.trackIds)) continue;
    playlists.push({
      ...p,
      trackIds: p.trackIds.filter((id): id is string => typeof id === 'string'),
    });
  }

  const likedTrackIds = Array.isArray(obj.likedTrackIds)
    ? Array.from(new Set(obj.likedTrackIds.filter((id): id is string => typeof id === 'string')))
    : [];

  const recentlyPlayedIds = Array.isArray(obj.recentlyPlayedIds)
    ? obj.recentlyPlayedIds.filter((id): id is string => typeof id === 'string').slice(0, 50)
    : [];

  const followedArtists = Array.isArray(obj.followedArtists)
    ? Array.from(new Set(obj.followedArtists.filter((n): n is string => typeof n === 'string' && n.trim().length > 0)))
    : [];

  return {
    payload: {
      app: 'vesper',
      version: typeof obj.version === 'number' ? obj.version : BACKUP_FORMAT_VERSION,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      customTracks,
      playlists,
      likedTrackIds,
      recentlyPlayedIds,
      followedArtists,
      eq: obj.eq && typeof obj.eq === 'object' ? (obj.eq as EQSettings) : undefined,
      settings:
        obj.settings && typeof obj.settings === 'object'
          ? {
              ...(obj.settings as Partial<AppSettings>),
              ...((obj.settings as Record<string, unknown>).playlistSyncIntervalMin !== undefined
                ? {
                    playlistSyncIntervalMin: normalizePlaylistSyncInterval(
                      (obj.settings as Record<string, unknown>).playlistSyncIntervalMin
                    ),
                  }
                : {}),
              ...((obj.settings as Record<string, unknown>).theme !== undefined
                ? { theme: normalizeThemeMode((obj.settings as Record<string, unknown>).theme) }
                : {}),
              ...((obj.settings as Record<string, unknown>).glassAccent !== undefined
                ? { glassAccent: normalizeGlassAccent((obj.settings as Record<string, unknown>).glassAccent) }
                : {}),
              ...((obj.settings as Record<string, unknown>).miniPlayerTheme !== undefined
                ? {
                    miniPlayerTheme: normalizeMiniPlayerTheme(
                      (obj.settings as Record<string, unknown>).miniPlayerTheme
                    ),
                  }
                : {}),
            }
          : undefined,
      volume: typeof obj.volume === 'number' ? Math.max(0, Math.min(1, obj.volume)) : undefined,
      smartShuffle: typeof obj.smartShuffle === 'boolean' ? obj.smartShuffle : undefined,
      repeatMode: obj.repeatMode === 'off' || obj.repeatMode === 'all' || obj.repeatMode === 'one' ? obj.repeatMode : undefined,
    },
  };
}
