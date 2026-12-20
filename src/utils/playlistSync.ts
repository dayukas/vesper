import type { ExportifyRow, Playlist, Track } from '../types/music';
import { normalizeText } from './formatters';

export type PlaylistSyncIntervalMin = 0 | 15 | 30 | 60;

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

export function normalizeSyncRowKey(title: string, artist: string): string {
  const cleanTitle = normalizeText(title)
    .replace(/\b(feat|ft|featuring)\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const primaryArtist = artist.split(',')[0]?.trim() || artist;
  const cleanArtist = normalizeText(primaryArtist).replace(/\s+/g, ' ').trim();
  return `${cleanTitle}::${cleanArtist}`;
}

/**
 * Returns only incoming rows from an updated external playlist that are not
 * already represented in the existing playlist tracks (matched by Spotify URI,
 * ISRC, or normalized title+primary-artist key). Also deduplicates within rows.
 */
export function diffImportedPlaylistRows(
  rows: ExportifyRow[],
  existingTracks: Track[]
): ExportifyRow[] {
  const seenUris = new Set<string>();
  const seenIsrcs = new Set<string>();
  const seenKeys = new Set<string>();

  for (const t of existingTracks) {
    if (t.spotifyUri) seenUris.add(t.spotifyUri.trim().toLowerCase());
    if (t.isrc) seenIsrcs.add(t.isrc.trim().toUpperCase());
    const key = normalizeSyncRowKey(t.title, t.artist);
    if (key !== '::') seenKeys.add(key);
  }

  const additions: ExportifyRow[] = [];
  for (const row of rows) {
    const uri = row.trackUri?.trim().toLowerCase();
    if (uri && seenUris.has(uri)) continue;

    const isrc = row.isrc?.trim().toUpperCase();
    if (isrc && seenIsrcs.has(isrc)) continue;

    const key = normalizeSyncRowKey(row.trackName, row.artistNames);
    if (key !== '::' && seenKeys.has(key)) continue;

    if (uri) seenUris.add(uri);
    if (isrc) seenIsrcs.add(isrc);
    if (key !== '::') seenKeys.add(key);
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

export function isPlaylistDueForSync(
  playlist: Pick<Playlist, 'sourceUrl' | 'autoSync' | 'lastSyncedAt'>,
  nowMs: number,
  intervalMin: number
): boolean {
  if (!playlist.sourceUrl || !playlist.sourceUrl.trim()) return false;
  if (!playlist.sourceUrl.includes('/playlist/')) return false;
  if (playlist.autoSync === false) return false;
  if (!Number.isFinite(intervalMin) || intervalMin <= 0) return false;

  if (!playlist.lastSyncedAt) return true;
  const lastMs = Date.parse(playlist.lastSyncedAt);
  if (!Number.isFinite(lastMs)) return true;
  return nowMs - lastMs >= intervalMin * 60_000;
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
