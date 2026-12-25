import type { ExportifyRow, Playlist, Track } from '../types/music';
import { normalizeText } from './formatters';
import { normalizeMatchKey } from './trackMatcher';

export type PlaylistSyncIntervalMin = 0 | 15 | 30 | 60;

export const PLAYLIST_OPEN_RECHECK_COOLDOWN_MS = 2 * 60_000;
export const PLAYLIST_SYNC_FAILURE_BACKOFF_MS = 5 * 60_000;

export function normalizePlaylistSyncInterval(raw: unknown): PlaylistSyncIntervalMin {
  if (raw === 0 || raw === 15 || raw === 30 || raw === 60) {
    return raw;
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw <= 0) return 0;
    if (raw <= 15) return 15;
    if (raw <= 30) return 30;
    return 60;
  }
  return 30;
}

function stripDiacritics(raw: string): string {
  return (raw || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Accepts any public Spotify playlist URL or URI format (including `intl-*`,
 * `/embed/playlist/`, `/user/{user}/playlist/`, and `spotify:playlist:...`).
 */
export function isSpotifyPlaylistSourceUrl(sourceUrl?: string | null): boolean {
  if (typeof sourceUrl !== 'string') return false;
  const trimmed = sourceUrl.trim();
  if (!trimmed) return false;
  if (/^spotify:playlist:[A-Za-z0-9]{15,30}$/.test(trimmed)) return true;

  const candidate = trimmed.startsWith('open.spotify.com/')
    ? `https://${trimmed}`
    : trimmed.startsWith('http://open.spotify.com/')
    ? trimmed.replace(/^http:/i, 'https:')
    : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'open.spotify.com') {
      return false;
    }
    const segments = parsed.pathname.split('/').filter(Boolean);
    let idx = 0;
    if (segments[idx] && /^intl-[a-z]{2}(?:-[a-z]{2})?$/i.test(segments[idx])) idx += 1;
    if (segments[idx] === 'embed') idx += 1;
    if (segments[idx]?.toLowerCase() === 'user' && segments[idx + 2]?.toLowerCase() === 'playlist') {
      idx += 2;
    }
    return (
      segments[idx]?.toLowerCase() === 'playlist' &&
      Boolean(segments[idx + 1]) &&
      /^[A-Za-z0-9]{15,30}$/.test(segments[idx + 1])
    );
  } catch {
    return false;
  }
}

export function normalizeSyncRowKey(title: string, artist: string): string {
  const cleanTitle = stripDiacritics(normalizeMatchKey(title))
    .replace(/\b(feat|ft|featuring)\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const primaryArtist = artist.split(/[,;&]|\bfeat\.?\b|\bft\.?\b/i)[0]?.trim() || artist;
  const cleanArtist = stripDiacritics(
    normalizeText(primaryArtist).replace(/\s*-\s*topic$/i, '')
  )
    .replace(/\s+/g, ' ')
    .trim();
  return `${cleanTitle}::${cleanArtist}`;
}

function splitRowArtistSet(artist: string): string[] {
  return artist
    .split(/[,;&]|\bfeat\.?\b|\bft\.?\b/i)
    .map((part) => stripDiacritics(normalizeText(part.replace(/\s*-\s*topic$/i, ''))).trim())
    .filter((part) => part.length >= 2);
}

/**
 * Returns only incoming rows from an updated external playlist that are not
 * already represented in the existing playlist tracks (matched by Spotify URI,
 * ISRC, normalized edition-stripped title + primary artist, or YouTube-channel
 * title + overlapping artist). Also deduplicates within incoming rows.
 */
export function diffImportedPlaylistRows(
  rows: ExportifyRow[],
  existingTracks: Track[]
): ExportifyRow[] {
  const seenUris = new Set<string>();
  const seenIsrcs = new Set<string>();
  const seenKeys = new Set<string>();
  const seenTitleArtists: Array<{ title: string; artists: Set<string> }> = [];

  const registerTitleArtist = (title: string, artist: string) => {
    const cleanTitle = stripDiacritics(normalizeMatchKey(title))
      .replace(/\b(feat|ft|featuring)\b.*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleanTitle) return;
    const artists = new Set(splitRowArtistSet(artist));
    if (artists.size > 0) {
      seenTitleArtists.push({ title: cleanTitle, artists });
    }
  };

  for (const t of existingTracks) {
    if (t.spotifyUri) seenUris.add(t.spotifyUri.trim().toLowerCase());
    if (t.isrc) seenIsrcs.add(t.isrc.trim().toUpperCase());
    const key = normalizeSyncRowKey(t.title, t.artist);
    if (key !== '::') seenKeys.add(key);
    registerTitleArtist(t.title, t.artist);
  }

  const additions: ExportifyRow[] = [];
  for (const row of rows) {
    const uri = row.trackUri?.trim().toLowerCase();
    if (uri && seenUris.has(uri)) continue;

    const isrc = row.isrc?.trim().toUpperCase();
    if (isrc && seenIsrcs.has(isrc)) continue;

    const key = normalizeSyncRowKey(row.trackName, row.artistNames);
    if (key !== '::' && seenKeys.has(key)) continue;

    const cleanRowTitle = stripDiacritics(normalizeMatchKey(row.trackName))
      .replace(/\b(feat|ft|featuring)\b.*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    const rowArtists = splitRowArtistSet(row.artistNames);
    const hasArtistOverlapMatch =
      cleanRowTitle.length >= 2 &&
      rowArtists.length > 0 &&
      seenTitleArtists.some(
        (entry) =>
          entry.title === cleanRowTitle &&
          rowArtists.some((a) => entry.artists.has(a))
      );
    if (hasArtistOverlapMatch) continue;

    if (uri) seenUris.add(uri);
    if (isrc) seenIsrcs.add(isrc);
    if (key !== '::') seenKeys.add(key);
    registerTitleArtist(row.trackName, row.artistNames);
    additions.push(row);
  }

  return additions;
}

export function mergeSyncedPlaylistTracks(existingIds: string[], addedIds: string[]): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const id of [...existingIds, ...addedIds]) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    merged.push(id);
  }
  return merged;
}

/**
 * Counts tracks in a local playlist that are NOT present in the remote Spotify playlist
 * (e.g., songs the user manually added after importing). Sync never removes these tracks.
 */
export function countCustomTracksPreserved(
  existingTracks: Track[],
  remoteRows: ExportifyRow[]
): number {
  if (existingTracks.length === 0 || remoteRows.length === 0) return 0;
  const remoteUris = new Set<string>();
  const remoteIsrcs = new Set<string>();
  const remoteKeys = new Set<string>();
  const remoteTitleArtists: Array<{ title: string; artists: Set<string> }> = [];

  for (const row of remoteRows) {
    const uri = row.trackUri?.trim().toLowerCase();
    if (uri) remoteUris.add(uri);
    const isrc = row.isrc?.trim().toUpperCase();
    if (isrc) remoteIsrcs.add(isrc);
    const key = normalizeSyncRowKey(row.trackName, row.artistNames);
    if (key !== '::') remoteKeys.add(key);
    const cleanTitle = stripDiacritics(normalizeMatchKey(row.trackName))
      .replace(/\b(feat|ft|featuring)\b.*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    const artists = new Set(splitRowArtistSet(row.artistNames));
    if (cleanTitle && artists.size > 0) {
      remoteTitleArtists.push({ title: cleanTitle, artists });
    }
  }

  let preserved = 0;
  for (const t of existingTracks) {
    const uri = t.spotifyUri?.trim().toLowerCase();
    if (uri && remoteUris.has(uri)) continue;
    const isrc = t.isrc?.trim().toUpperCase();
    if (isrc && remoteIsrcs.has(isrc)) continue;
    const key = normalizeSyncRowKey(t.title, t.artist);
    if (key !== '::' && remoteKeys.has(key)) continue;

    const cleanTitle = stripDiacritics(normalizeMatchKey(t.title))
      .replace(/\b(feat|ft|featuring)\b.*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    const artists = splitRowArtistSet(t.artist);
    const overlap =
      cleanTitle.length >= 2 &&
      artists.length > 0 &&
      remoteTitleArtists.some(
        (entry) => entry.title === cleanTitle && artists.some((a) => entry.artists.has(a))
      );
    if (overlap) continue;

    preserved += 1;
  }

  return preserved;
}

export function isPlaylistDueForSync(
  playlist: Pick<Playlist, 'sourceUrl' | 'autoSync' | 'lastSyncedAt'>,
  nowMs: number,
  intervalMin: number
): boolean {
  if (!isSpotifyPlaylistSourceUrl(playlist.sourceUrl)) return false;
  if (playlist.autoSync === false) return false;
  if (!Number.isFinite(intervalMin) || intervalMin <= 0) return false;

  if (!playlist.lastSyncedAt) return true;
  const lastMs = Date.parse(playlist.lastSyncedAt);
  if (!Number.isFinite(lastMs)) return true;
  return nowMs - lastMs >= intervalMin * 60_000;
}

/**
 * Triggers a light automatic recheck when opening a Spotify-imported playlist
 * if the last successful check is older than `cooldownMs` (default 2 min).
 */
export function isPlaylistDueForOpenRecheck(
  playlist: Pick<Playlist, 'origin' | 'sourceUrl' | 'autoSync' | 'lastSyncedAt'>,
  nowMs: number,
  cooldownMs: number = PLAYLIST_OPEN_RECHECK_COOLDOWN_MS
): boolean {
  if (playlist.origin !== 'spotify_link') return false;
  if (!isSpotifyPlaylistSourceUrl(playlist.sourceUrl)) return false;
  if (playlist.autoSync === false) return false;
  if (!playlist.lastSyncedAt) return true;
  const lastMs = Date.parse(playlist.lastSyncedAt);
  if (!Number.isFinite(lastMs)) return true;
  return nowMs - lastMs >= cooldownMs;
}

export function shouldBackoffPlaylistSync(
  lastFailedAtMs: number | undefined,
  nowMs: number,
  backoffMs: number = PLAYLIST_SYNC_FAILURE_BACKOFF_MS
): boolean {
  if (!lastFailedAtMs || !Number.isFinite(lastFailedAtMs)) return false;
  return nowMs - lastFailedAtMs < backoffMs;
}

export function formatLastSyncedLabel(iso?: string, nowMs = Date.now()): string {
  if (!iso) return 'Not checked yet';
  const parsedMs = Date.parse(iso);
  if (!Number.isFinite(parsedMs)) return 'Not checked yet';
  const diffSec = Math.max(0, Math.floor((nowMs - parsedMs) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

