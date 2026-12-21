import type { LibrarySourceFilter, Playlist, Track } from '../types/music';

export type LibraryPrimaryTab = 'recent' | 'liked' | 'offline' | 'unmatched';

export const LIBRARY_PRIMARY_TABS: readonly LibraryPrimaryTab[] = [
  'recent',
  'liked',
  'offline',
  'unmatched',
] as const;

/**
 * Normalizes a library source filter into the active Library tab.
 * Legacy `'all'` or omitted filters land on `'recent'` now that Tracks
 * and Albums are no longer top-level Library tabs.
 */
export function normalizeLibraryTab(filter?: LibrarySourceFilter): LibraryPrimaryTab | 'albums' {
  if (filter === 'albums') return 'albums';
  if (filter === 'liked') return 'liked';
  if (filter === 'offline') return 'offline';
  if (filter === 'unmatched') return 'unmatched';
  return 'recent';
}

/**
 * Returns whether the incoming filter represents a specific provider/origin
 * filter (for example after adding local files) rather than one of the four
 * primary Library tabs or the Albums view.
 */
export function isSecondaryLibraryFilter(filter?: LibrarySourceFilter): boolean {
  if (!filter || filter === 'all') return false;
  return (
    filter !== 'recent' &&
    filter !== 'liked' &&
    filter !== 'offline' &&
    filter !== 'unmatched' &&
    filter !== 'albums'
  );
}

/**
 * Removes a single track ID from an ordered ID list (such as Recently Played)
 * without mutating the input array.
 */
export function removeTrackIdFromList(ids: string[], idToRemove: string): string[] {
  return ids.filter((id) => id !== idToRemove);
}

/**
 * Removes tracks matching `idsToRemove` from the track catalog and strips any
 * dangling references from playlists' `trackIds`. Returns removed track objects
 * and playlist snapshots so callers can offer an instant Undo toast.
 */
export function removeIdsFromTracksAndPlaylists(
  tracks: Track[],
  playlists: Playlist[],
  idsToRemove: Set<string>
): {
  tracks: Track[];
  playlists: Playlist[];
  removedTracks: Track[];
  removedFromPlaylists: Array<{ playlistId: string; trackIds: string[] }>;
} {
  if (idsToRemove.size === 0) {
    return { tracks, playlists, removedTracks: [], removedFromPlaylists: [] };
  }

  const removedTracks: Track[] = [];
  const nextTracks: Track[] = [];
  for (const track of tracks) {
    if (idsToRemove.has(track.id)) {
      removedTracks.push(track);
    } else {
      nextTracks.push(track);
    }
  }

  const removedFromPlaylists: Array<{ playlistId: string; trackIds: string[] }> = [];
  const nextPlaylists = playlists.map((pl) => {
    const hasMatch = pl.trackIds.some((id) => idsToRemove.has(id));
    if (!hasMatch) return pl;
    removedFromPlaylists.push({ playlistId: pl.id, trackIds: pl.trackIds });
    return {
      ...pl,
      trackIds: pl.trackIds.filter((id) => !idsToRemove.has(id)),
    };
  });

  return {
    tracks: nextTracks,
    playlists: nextPlaylists,
    removedTracks,
    removedFromPlaylists,
  };
}

/**
 * Restores previously removed tracks and playlist track orders after an Undo.
 */
export function restoreRemovedTracksAndPlaylists(
  tracks: Track[],
  playlists: Playlist[],
  removedTracks: Track[],
  removedFromPlaylists: Array<{ playlistId: string; trackIds: string[] }>
): { tracks: Track[]; playlists: Playlist[] } {
  const existingIds = new Set(tracks.map((t) => t.id));
  const toRestore = removedTracks.filter((t) => !existingIds.has(t.id));
  const nextTracks = toRestore.length > 0 ? [...tracks, ...toRestore] : tracks;

  const restoreMap = new Map(removedFromPlaylists.map((entry) => [entry.playlistId, entry.trackIds]));
  const nextPlaylists =
    restoreMap.size === 0
      ? playlists
      : playlists.map((pl) => {
          const prevTrackIds = restoreMap.get(pl.id);
          if (!prevTrackIds) return pl;
          return { ...pl, trackIds: prevTrackIds };
        });

  return { tracks: nextTracks, playlists: nextPlaylists };
}
