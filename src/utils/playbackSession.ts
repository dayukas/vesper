import type { Track } from '../types/music';

export const PLAYBACK_SESSION_KEY = 'vesper_playback_session_v1';
export const MAX_SESSION_QUEUE_IDS = 150;
export const MAX_SESSION_TRACKS = 150;

export interface PlaybackContinuationSnapshot {
  startTrackId: string | null;
  label: string | null;
}

export interface PlaybackSessionSnapshot {
  version: 1;
  savedAt: number;
  currentTrackId: string | null;
  currentTimeSec: number;
  queueIds: string[];
  queueContextLabel: string;
  continuationState: PlaybackContinuationSnapshot;
  activeCollectionKey: string | null;
  tracks: Track[];
}

export interface SavePlaybackSessionInput {
  currentTrackId: string | null;
  currentTimeSec: number;
  queueIds: string[];
  queueContextLabel: string;
  continuationState: PlaybackContinuationSnapshot;
  activeCollectionKey: string | null;
  trackById: Map<string, Track>;
}

function isSafeSessionUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/api/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function clampNonNegativeTime(value: unknown, maxDuration?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
  if (typeof maxDuration === 'number' && Number.isFinite(maxDuration) && maxDuration > 0) {
    return Math.min(value, maxDuration);
  }
  return value;
}

/**
 * Strips ephemeral session-only fields (blob URLs, offline byte flags) and unsafe URLs
 * so playback metadata can safely survive reloads without caching any audio bytes.
 * Jamendo remains strictly stream-only (metadata + stream URL only, never cached audio).
 */
export function sanitizeSessionTrack(track: Track): Track | null {
  if (!track || typeof track.id !== 'string' || !track.id.trim()) return null;
  if (typeof track.title !== 'string' || typeof track.artist !== 'string') return null;

  const {
    blobUrl: _blobUrl,
    offlineCached: _offlineCached,
    offlineSizeBytes: _offlineSizeBytes,
    offlineIsPreview: _offlineIsPreview,
    offlineSavedAt: _offlineSavedAt,
    streamUrl,
    artwork,
    ...rest
  } = track;

  const safeStreamUrl = isSafeSessionUrl(streamUrl) ? streamUrl : undefined;
  const safeImageUrl =
    artwork?.imageUrl && isSafeSessionUrl(artwork.imageUrl) ? artwork.imageUrl : undefined;

  return {
    ...rest,
    ...(safeStreamUrl ? { streamUrl: safeStreamUrl } : {}),
    durationSec:
      typeof rest.durationSec === 'number' && Number.isFinite(rest.durationSec) && rest.durationSec >= 0
        ? rest.durationSec
        : 0,
    plays: typeof rest.plays === 'number' && Number.isFinite(rest.plays) && rest.plays >= 0 ? rest.plays : 0,
    artwork: {
      palette:
        Array.isArray(artwork?.palette) && artwork.palette.length === 3
          ? artwork.palette
          : ['#141418', '#D01840', '#F06078'],
      motif: artwork?.motif ?? 'rings',
      ...(artwork?.monogram ? { monogram: artwork.monogram } : {}),
      ...(safeImageUrl ? { imageUrl: safeImageUrl } : {}),
    },
  };
}

export function buildPlaybackSessionSnapshot(
  input: SavePlaybackSessionInput
): PlaybackSessionSnapshot | null {
  const currentId =
    typeof input.currentTrackId === 'string' && input.currentTrackId.trim()
      ? input.currentTrackId
      : null;

  const dedupedQueueIds: string[] = [];
  const seen = new Set<string>();
  for (const id of input.queueIds) {
    if (typeof id !== 'string' || !id.trim() || seen.has(id)) continue;
    seen.add(id);
    dedupedQueueIds.push(id);
    if (dedupedQueueIds.length >= MAX_SESSION_QUEUE_IDS) break;
  }

  // Ensure the active track is never dropped if queue was capped
  if (currentId && !seen.has(currentId)) {
    dedupedQueueIds.unshift(currentId);
    if (dedupedQueueIds.length > MAX_SESSION_QUEUE_IDS) {
      dedupedQueueIds.pop();
    }
  }

  if (!currentId && dedupedQueueIds.length === 0) {
    return null;
  }

  const orderedTrackIds = currentId
    ? [currentId, ...dedupedQueueIds.filter((id) => id !== currentId)]
    : dedupedQueueIds;

  const tracks: Track[] = [];
  const addedTrackIds = new Set<string>();
  for (const id of orderedTrackIds) {
    if (addedTrackIds.has(id)) continue;
    const raw = input.trackById.get(id);
    if (!raw) continue;
    const clean = sanitizeSessionTrack(raw);
    if (!clean) continue;
    addedTrackIds.add(id);
    tracks.push(clean);
    if (tracks.length >= MAX_SESSION_TRACKS) break;
  }

  const currentTrack = currentId ? input.trackById.get(currentId) : undefined;
  const currentTimeSec =
    currentTrack && !currentTrack.isLive
      ? Math.round(clampNonNegativeTime(input.currentTimeSec, currentTrack.durationSec) * 10) / 10
      : 0;

  return {
    version: 1,
    savedAt: Date.now(),
    currentTrackId: currentId,
    currentTimeSec,
    queueIds: dedupedQueueIds,
    queueContextLabel:
      typeof input.queueContextLabel === 'string' && input.queueContextLabel.trim()
        ? input.queueContextLabel
        : 'Your Library',
    continuationState: {
      startTrackId:
        typeof input.continuationState?.startTrackId === 'string'
          ? input.continuationState.startTrackId
          : null,
      label:
        typeof input.continuationState?.label === 'string'
          ? input.continuationState.label
          : null,
    },
    activeCollectionKey:
      typeof input.activeCollectionKey === 'string' && input.activeCollectionKey.trim()
        ? input.activeCollectionKey
        : null,
    tracks,
  };
}

export function savePlaybackSession(input: SavePlaybackSessionInput): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    const snapshot = buildPlaybackSessionSnapshot(input);
    if (!snapshot) {
      window.localStorage.removeItem(PLAYBACK_SESSION_KEY);
      return true;
    }
    window.localStorage.setItem(PLAYBACK_SESSION_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

export function parsePlaybackSession(raw: string | null): PlaybackSessionSnapshot | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PlaybackSessionSnapshot> | null;
    if (!parsed || typeof parsed !== 'object') return null;

    const currentTrackId =
      typeof parsed.currentTrackId === 'string' && parsed.currentTrackId.trim()
        ? parsed.currentTrackId
        : null;

    const rawQueue = Array.isArray(parsed.queueIds) ? parsed.queueIds : [];
    const queueIds: string[] = [];
    const seenQueue = new Set<string>();
    for (const id of rawQueue) {
      if (typeof id !== 'string' || !id.trim() || seenQueue.has(id)) continue;
      seenQueue.add(id);
      queueIds.push(id);
      if (queueIds.length >= MAX_SESSION_QUEUE_IDS) break;
    }

    const rawTracks = Array.isArray(parsed.tracks) ? parsed.tracks : [];
    const tracks: Track[] = [];
    const seenTracks = new Set<string>();
    for (const item of rawTracks) {
      const clean = sanitizeSessionTrack(item as Track);
      if (!clean || seenTracks.has(clean.id)) continue;
      seenTracks.add(clean.id);
      tracks.push(clean);
      if (tracks.length >= MAX_SESSION_TRACKS) break;
    }

    if (!currentTrackId && queueIds.length === 0) return null;

    const restoredCurrent = currentTrackId
      ? tracks.find((t) => t.id === currentTrackId)
      : undefined;

    return {
      version: 1,
      savedAt:
        typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt)
          ? parsed.savedAt
          : Date.now(),
      currentTrackId,
      currentTimeSec: restoredCurrent?.isLive
        ? 0
        : clampNonNegativeTime(parsed.currentTimeSec, restoredCurrent?.durationSec),
      queueIds,
      queueContextLabel:
        typeof parsed.queueContextLabel === 'string' && parsed.queueContextLabel.trim()
          ? parsed.queueContextLabel
          : 'Your Library',
      continuationState: {
        startTrackId:
          typeof parsed.continuationState?.startTrackId === 'string'
            ? parsed.continuationState.startTrackId
            : null,
        label:
          typeof parsed.continuationState?.label === 'string'
            ? parsed.continuationState.label
            : null,
      },
      activeCollectionKey:
        typeof parsed.activeCollectionKey === 'string' && parsed.activeCollectionKey.trim()
          ? parsed.activeCollectionKey
          : null,
      tracks,
    };
  } catch {
    return null;
  }
}

export function loadPlaybackSession(): PlaybackSessionSnapshot | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    return parsePlaybackSession(window.localStorage.getItem(PLAYBACK_SESSION_KEY));
  } catch {
    return null;
  }
}

export function clearPlaybackSession(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(PLAYBACK_SESSION_KEY);
  } catch {
    // Ignore storage access errors
  }
}
