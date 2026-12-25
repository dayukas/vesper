import type { Playlist, Track } from '../types/music';
import { BLUEPRINT_LIMITS } from './cloudSync';
import { normalizeText } from './formatters';
import { getCoreTrackKey } from './officialArtwork';

export type PlaylistSortKey = 'title' | 'artist' | 'duration' | 'year' | 'plays' | 'source';
export type PlaylistSortDirection = 'asc' | 'desc';

export interface PlaylistHealthReport {
  playlistId: string;
  name: string;
  totalRefs: number;
  resolvedCount: number;
  playableCount: number;
  unplayableCount: number;
  previewOnlyCount: number;
  offlineCachedCount: number;
  duplicateCount: number;
  danglingCount: number;
  uniqueArtistsCount: number;
  totalDurationSec: number;
  needsRepair: boolean;
  score: number; // 0..100
  status: 'healthy' | 'attention' | 'broken';
}

export interface PlaylistRepairResult {
  playlist: Playlist;
  removedDuplicates: number;
  removedDangling: number;
  trimmedOverflow: number;
  changed: boolean;
}

/**
 * Generates a collision-resistant playlist ID matching `BLUEPRINT_ID_REGEX`.
 */
export function createSafePlaylistId(
  prefix = 'pl',
  existingIds?: ReadonlySet<string>,
  nowMs = Date.now()
): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'pl';
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const rand = Math.random().toString(36).slice(2, 7);
    const candidate = `${safePrefix}-${nowMs.toString(36)}-${rand}`.slice(
      0,
      BLUEPRINT_LIMITS.idMax
    );
    if (!existingIds || !existingIds.has(candidate)) {
      return candidate;
    }
  }
  return `${safePrefix}-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 10)}`.slice(
    0,
    BLUEPRINT_LIMITS.idMax
  );
}

function getTrackDedupKey(track: Track | undefined, trackId: string): string {
  if (!track) return `id:${trackId}`;
  const isrc = track.isrc?.trim().toUpperCase();
  if (isrc) return `isrc:${isrc}`;
  const core = getCoreTrackKey(track);
  if (core && core !== '::' && core !== '|' && core !== '-') return `core:${core}`;
  const title = normalizeText(track.title);
  const artist = normalizeText(track.artist);
  if (title || artist) return `ta:${title}::${artist}`;
  return `id:${trackId}`;
}

/**
 * Deduplicates track IDs by exact ID and matching track identity (ISRC / normalized title+artist),
 * clamping safely to Firestore's `playlistTrackIdsMax` bound.
 */
export function dedupePlaylistTrackIds(
  trackIds: readonly string[],
  trackById?: ReadonlyMap<string, Track>,
  maxItems: number = BLUEPRINT_LIMITS.playlistTrackIdsMax
): {
  trackIds: string[];
  removedDuplicates: number;
  trimmedOverflow: number;
} {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const out: string[] = [];
  let removedDuplicates = 0;
  let trimmedOverflow = 0;

  for (const rawId of trackIds) {
    const id = typeof rawId === 'string' ? rawId.trim() : '';
    if (!id) {
      removedDuplicates += 1;
      continue;
    }
    if (seenIds.has(id)) {
      removedDuplicates += 1;
      continue;
    }
    const track = trackById?.get(id);
    const key = trackById ? getTrackDedupKey(track, id) : `id:${id}`;
    if (seenKeys.has(key)) {
      removedDuplicates += 1;
      continue;
    }
    if (out.length >= maxItems) {
      trimmedOverflow += 1;
      continue;
    }
    seenIds.add(id);
    seenKeys.add(key);
    out.push(id);
  }

  return { trackIds: out, removedDuplicates, trimmedOverflow };
}

/**
 * Computes health diagnostics for a single playlist.
 */
export function computePlaylistHealth(
  playlist: Playlist,
  trackById: ReadonlyMap<string, Track>
): PlaylistHealthReport {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const artists = new Set<string>();

  let resolvedCount = 0;
  let playableCount = 0;
  let unplayableCount = 0;
  let previewOnlyCount = 0;
  let offlineCachedCount = 0;
  let duplicateCount = 0;
  let danglingCount = 0;
  let totalDurationSec = 0;

  for (const rawId of playlist.trackIds) {
    const id = typeof rawId === 'string' ? rawId.trim() : '';
    const track = id ? trackById.get(id) : undefined;
    if (!id || !track) {
      danglingCount += 1;
      continue;
    }
    const key = getTrackDedupKey(track, id);
    if (seenIds.has(id) || seenKeys.has(key)) {
      duplicateCount += 1;
      continue;
    }
    seenIds.add(id);
    seenKeys.add(key);
    resolvedCount += 1;
    if (track.playable) {
      playableCount += 1;
    } else {
      unplayableCount += 1;
    }
    if (track.isPreview) previewOnlyCount += 1;
    if (track.offlineCached) offlineCachedCount += 1;
    if (track.durationSec > 0 && Number.isFinite(track.durationSec)) {
      totalDurationSec += track.durationSec;
    }
    const artistKey = normalizeText(track.artist);
    if (artistKey) artists.add(artistKey);
  }

  const totalRefs = playlist.trackIds.length;
  const needsRepair =
    duplicateCount > 0 ||
    danglingCount > 0 ||
    totalRefs > BLUEPRINT_LIMITS.playlistTrackIdsMax;

  let score = 100;
  if (totalRefs > 0) {
    const danglingPenalty = Math.min(45, Math.round((danglingCount / totalRefs) * 60));
    const dupPenalty = Math.min(25, Math.round((duplicateCount / totalRefs) * 40));
    const unplayablePenalty = Math.min(
      35,
      Math.round((unplayableCount / Math.max(1, resolvedCount)) * 40)
    );
    const previewPenalty = Math.min(
      15,
      Math.round((previewOnlyCount / Math.max(1, resolvedCount)) * 20)
    );
    score = Math.max(0, 100 - danglingPenalty - dupPenalty - unplayablePenalty - previewPenalty);
  }

  const status: PlaylistHealthReport['status'] =
    danglingCount > 0 || (resolvedCount > 0 && playableCount === 0) || score < 60
      ? 'broken'
      : duplicateCount > 0 || unplayableCount > 0 || score < 85
        ? 'attention'
        : 'healthy';

  return {
    playlistId: playlist.id,
    name: playlist.name,
    totalRefs,
    resolvedCount,
    playableCount,
    unplayableCount,
    previewOnlyCount,
    offlineCachedCount,
    duplicateCount,
    danglingCount,
    uniqueArtistsCount: artists.size,
    totalDurationSec: Math.round(totalDurationSec),
    needsRepair,
    score,
    status,
  };
}

/**
 * Cleans dangling references, deduplicates tracks, clamps trackIds, and safely trims metadata.
 */
export function sanitizeAndRepairPlaylist(
  playlist: Playlist,
  trackById: ReadonlyMap<string, Track>,
  nowIso: string = new Date().toISOString()
): PlaylistRepairResult {
  const existingIds: string[] = [];
  let removedDangling = 0;

  for (const rawId of playlist.trackIds) {
    const id = typeof rawId === 'string' ? rawId.trim() : '';
    if (!id || !trackById.has(id)) {
      removedDangling += 1;
      continue;
    }
    existingIds.push(id);
  }

  const deduped = dedupePlaylistTrackIds(existingIds, trackById);
  const safeName =
    playlist.name.trim().slice(0, BLUEPRINT_LIMITS.playlistNameMax) || 'Untitled Playlist';
  const safeDescription = playlist.description
    .trim()
    .slice(0, BLUEPRINT_LIMITS.playlistDescriptionMax);

  const changed =
    removedDangling > 0 ||
    deduped.removedDuplicates > 0 ||
    deduped.trimmedOverflow > 0 ||
    safeName !== playlist.name ||
    safeDescription !== playlist.description;

  return {
    playlist: changed
      ? {
          ...playlist,
          name: safeName,
          description: safeDescription,
          trackIds: deduped.trackIds,
          updatedAt: nowIso,
        }
      : playlist,
    removedDuplicates: deduped.removedDuplicates,
    removedDangling,
    trimmedOverflow: deduped.trimmedOverflow,
    changed,
  };
}

/**
 * Non-mutating deterministic track ID sort preserving unresolvable IDs at the end.
 */
export function sortPlaylistTrackIds(
  trackIds: readonly string[],
  trackById: ReadonlyMap<string, Track>,
  sortBy: PlaylistSortKey,
  direction: PlaylistSortDirection = 'asc'
): string[] {
  const dir = direction === 'desc' ? -1 : 1;
  const indexed = trackIds.map((id, idx) => ({ id, idx, track: trackById.get(id) }));

  indexed.sort((a, b) => {
    if (!a.track && !b.track) return a.idx - b.idx;
    if (!a.track) return 1;
    if (!b.track) return -1;

    let cmp = 0;
    switch (sortBy) {
      case 'title':
        cmp = a.track.title.localeCompare(b.track.title, undefined, { sensitivity: 'base' });
        break;
      case 'artist':
        cmp = a.track.artist.localeCompare(b.track.artist, undefined, { sensitivity: 'base' });
        if (cmp === 0) {
          cmp = a.track.title.localeCompare(b.track.title, undefined, { sensitivity: 'base' });
        }
        break;
      case 'duration':
        cmp = (a.track.durationSec || 0) - (b.track.durationSec || 0);
        break;
      case 'year':
        cmp = (a.track.year || 0) - (b.track.year || 0);
        break;
      case 'plays':
        cmp = (a.track.plays || 0) - (b.track.plays || 0);
        break;
      case 'source':
        cmp = a.track.source.localeCompare(b.track.source);
        break;
    }

    if (cmp !== 0) return cmp * dir;
    return a.idx - b.idx;
  });

  return indexed.map((item) => item.id);
}

/**
 * Builds a unique copy name such as "Night Drive (Copy)" or "Night Drive (Copy 2)".
 */
export function createDuplicatePlaylistName(
  baseName: string,
  existingNames: readonly string[]
): string {
  const used = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  const trimmed = baseName.trim().slice(0, BLUEPRINT_LIMITS.playlistNameMax - 12) || 'Playlist';
  const first = `${trimmed} (Copy)`.slice(0, BLUEPRINT_LIMITS.playlistNameMax);
  if (!used.has(first.toLowerCase())) return first;
  for (let i = 2; i <= 99; i += 1) {
    const candidate = `${trimmed} (Copy ${i})`.slice(0, BLUEPRINT_LIMITS.playlistNameMax);
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `${trimmed} (${Date.now().toString(36).slice(-4)})`.slice(
    0,
    BLUEPRINT_LIMITS.playlistNameMax
  );
}

/**
 * Creates a clean deep copy of a playlist with a collision-safe ID and deduplicated trackIds.
 */
export function duplicatePlaylistRecord(
  source: Playlist,
  existingPlaylists: readonly Playlist[],
  trackById?: ReadonlyMap<string, Track>,
  nowIso: string = new Date().toISOString()
): Playlist {
  const existingIds = new Set(existingPlaylists.map((p) => p.id));
  const id = createSafePlaylistId('pl', existingIds);
  const name = createDuplicatePlaylistName(
    source.name,
    existingPlaylists.map((p) => p.name)
  );
  const deduped = dedupePlaylistTrackIds(source.trackIds, trackById);

  return {
    id,
    name,
    description: source.description.slice(0, BLUEPRINT_LIMITS.playlistDescriptionMax),
    trackIds: deduped.trackIds,
    createdAt: nowIso,
    updatedAt: nowIso,
    origin: 'user',
    artwork: {
      ...source.artwork,
      palette: [...source.artwork.palette] as [string, string, string],
    },
    useAutoCollage: source.useAutoCollage,
    pinned: false,
  };
}

/**
 * Removes the first occurrence of a track ID and returns its original index for exact Undo restoration.
 */
export function removeTrackAtIndex(
  trackIds: readonly string[],
  trackId: string
): { nextTrackIds: string[]; removedIndex: number } {
  const removedIndex = trackIds.indexOf(trackId);
  if (removedIndex === -1) {
    return { nextTrackIds: [...trackIds], removedIndex: -1 };
  }
  return {
    nextTrackIds: [...trackIds.slice(0, removedIndex), ...trackIds.slice(removedIndex + 1)],
    removedIndex,
  };
}

/**
 * Restores a track ID at its exact original index without creating duplicates.
 */
export function restoreTrackAtIndex(
  trackIds: readonly string[],
  trackId: string,
  originalIndex: number
): string[] {
  if (trackIds.includes(trackId)) return [...trackIds];
  const clamped = Math.max(0, Math.min(originalIndex, trackIds.length));
  return [...trackIds.slice(0, clamped), trackId, ...trackIds.slice(clamped)];
}
