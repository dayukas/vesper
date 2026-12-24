import type { EQSettings, Playlist, RepeatMode, Track } from '../types/music';
import type { StartScreen } from '../utils/playbackTools';
import { normalizePlaylistSyncInterval } from '../utils/playlistSync';
import {
  decodeArtworkMotifFromCloud,
  encodeArtworkMotifForCloud,
  VALID_ARTWORK_MOTIFS,
} from '../utils/playlistBuilder';

// Blueprint-synchronized constants (must mirror firebase-blueprint.json & firestore.rules)
export const BLUEPRINT_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export const BLUEPRINT_LIMITS = {
  idMax: 128,
  displayNameMax: 80,
  photoUrlMax: 500,
  emailMax: 160,
  likedTrackIdsMax: 500,
  recentlyPlayedIdsMax: 50,
  followedArtistsMax: 200,
  blockedArtistNamesMax: 100,
  blockedTrackIdsMax: 200,
  playlistNameMax: 120,
  playlistDescriptionMax: 500,
  playlistTrackIdsMax: 1000,
  artworkImageUrlMax: 600,
  artworkMotifMax: 24,
  artworkMonogramMax: 8,
  trackTitleMax: 200,
  trackArtistMax: 200,
  trackAlbumMax: 200,
  trackDurationMaxSec: 36000,
  trackSourceMax: 24,
  youtubeVideoIdMax: 32,
  spotifyUriMax: 128,
  isrcMax: 32,
  streamUrlMax: 1200,
  formatLabelMax: 80,
  genreMax: 80,
  artworkUrlMax: 800,
  playlistSourceUrlMax: 300,
  playlistLastSyncedMax: 64,
} as const;

export interface CloudUserInfo {
  uid: string;
  displayName: string;
  email: string;
  photoUrl: string;
  emailVerified: boolean;
  username?: string;
}

export interface SerializedCloudSettings {
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  crossfadeSec: number;
  normalizeVolume: boolean;
  autoPlayNext: boolean;
  preferredAudioQuality: 'high' | 'standard';
  playbackRate: number;
  youtubeMiniPlayer: boolean;
  offlineMode: boolean;
  startScreen: StartScreen;
  lyricsOffsetSec: number;
  playlistSyncIntervalMin: number;
}

export interface SerializedCloudEq {
  low: number;
  mid: number;
  high: number;
  preamp: number;
  preset: string;
}

export interface SerializedCloudLibraryState {
  ownerId: string;
  likedTrackIds: string[];
  recentlyPlayedIds: string[];
  followedArtists: string[];
  blockedArtistNames: string[];
  blockedTrackIds: string[];
  eq: SerializedCloudEq;
  settings: SerializedCloudSettings;
}

export interface SerializedCloudPlaylist {
  ownerId: string;
  playlistId: string;
  name: string;
  description: string;
  origin: 'curated' | 'user' | 'exportify' | 'spotify_link';
  trackIds: string[];
  artworkImageUrl: string;
  artworkPalette: [string, string, string];
  artworkMotif: string;
  artworkMonogram: string;
  sourceUrl: string;
  autoSync: boolean;
  lastSyncedAt: string;
}

export interface SerializedCloudTrack {
  ownerId: string;
  trackId: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  source: string;
  playable: boolean;
  youtubeVideoId: string;
  spotifyUri: string;
  isrc: string;
  streamUrl: string;
  formatLabel: string;
  genre: string;
  year: number;
  isPreview: boolean;
  artworkUrl: string;
  artworkPalette: [string, string, string];
  artworkMotif: string;
  artworkMonogram: string;
}

export function truncateStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

/**
 * Deterministic ID sanitizer conforming strictly to `^[a-zA-Z0-9_-]+$` and `<= 128` chars.
 */
export function toSafeFirestoreId(rawId: string, fallbackPrefix = 'item'): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, BLUEPRINT_LIMITS.idMax);
  if (!cleaned || !BLUEPRINT_ID_REGEX.test(cleaned)) {
    return `${fallbackPrefix}_${Date.now().toString(36)}`.slice(0, BLUEPRINT_LIMITS.idMax);
  }
  return cleaned;
}

function boundStringList(items: string[], maxItems: number, maxLen: number = BLUEPRINT_LIMITS.idMax): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxLen);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizePalette(palette?: [string, string, string]): [string, string, string] {
  if (!Array.isArray(palette) || palette.length < 3) {
    return ['#121218', '#2a111a', '#D01840'];
  }
  return [
    truncateStr(palette[0], 32) || '#121218',
    truncateStr(palette[1], 32) || '#2a111a',
    truncateStr(palette[2], 32) || '#D01840',
  ];
}

function clampNum(val: number, min: number, max: number, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val)
    ? Math.max(min, Math.min(max, val))
    : fallback;
}

export function sanitizeHttpUrlForCloud(url: string | undefined, maxLen: number): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (
    !trimmed ||
    trimmed.length > maxLen ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:') ||
    /[\u0000-\u001f\u007f\\]/.test(trimmed)
  ) {
    return '';
  }
  if (
    trimmed.startsWith('/api/') &&
    !trimmed.startsWith('//') &&
    !trimmed.includes('..') &&
    !/%2e/i.test(trimmed)
  ) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.username || parsed.password) return '';
      return parsed.toString().slice(0, maxLen);
    } catch {
      return '';
    }
  }
  return '';
}

export function sanitizeAvatarUrlForCloud(raw: string | undefined, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > maxLen) return '';
  if (/^avatar:[a-z0-9_-]+$/.test(trimmed)) return trimmed;
  if (!trimmed.startsWith('https://')) return '';
  return sanitizeHttpUrlForCloud(trimmed, maxLen);
}

export function buildUserPublicProfilePayload(user: {
  uid: string;
  displayName?: string | null;
  photoUrl?: string | null;
  username?: string | null;
}) {
  const uid = toSafeFirestoreId(user.uid, 'user');
  const displayName = truncateStr(user.displayName, BLUEPRINT_LIMITS.displayNameMax) || 'Vesper Listener';
  const photoUrl = sanitizeAvatarUrlForCloud(user.photoUrl ?? undefined, BLUEPRINT_LIMITS.photoUrlMax);
  const rawUsername = typeof user.username === 'string'
    ? user.username.trim().toLowerCase().replace(/^@+/, '')
    : undefined;
  const username =
    rawUsername === undefined
      ? undefined
      : rawUsername === '' || /^[a-z0-9_.]{3,24}$/.test(rawUsername)
      ? rawUsername
      : undefined;
  return {
    uid,
    displayName,
    photoUrl,
    ...(username !== undefined ? { username } : {}),
  };
}

export function buildUserPrivateAccountPayload(user: {
  uid: string;
  email?: string | null;
}) {
  return {
    uid: toSafeFirestoreId(user.uid, 'user'),
    email: truncateStr(user.email, BLUEPRINT_LIMITS.emailMax),
  };
}

export function buildCloudLibraryStatePayload(params: {
  uid: string;
  likedTrackIds: string[];
  recentlyPlayedIds: string[];
  followedArtists: string[];
  blockedArtistNames: string[];
  blockedTrackIds: string[];
  eq: EQSettings;
  volume: number;
  smartShuffle: boolean;
  repeatMode: RepeatMode;
  crossfadeSec: number;
  normalizeVolume: boolean;
  autoplay: boolean;
  playbackRate: number;
  youtubeMiniPlayer: boolean;
  offlineMode: boolean;
  startScreen: StartScreen;
  lyricsOffsetSec: number;
  playlistSyncIntervalMin?: number;
}): SerializedCloudLibraryState {
  const ownerId = toSafeFirestoreId(params.uid, 'user');
  const repeat: RepeatMode =
    params.repeatMode === 'all' || params.repeatMode === 'one' ? params.repeatMode : 'off';
  const startScreen: StartScreen =
    params.startScreen === 'library' || params.startScreen === 'favorites'
      ? params.startScreen
      : 'home';

  return {
    ownerId,
    likedTrackIds: boundStringList(params.likedTrackIds, BLUEPRINT_LIMITS.likedTrackIdsMax),
    recentlyPlayedIds: boundStringList(params.recentlyPlayedIds, BLUEPRINT_LIMITS.recentlyPlayedIdsMax),
    followedArtists: boundStringList(params.followedArtists, BLUEPRINT_LIMITS.followedArtistsMax, 120),
    blockedArtistNames: boundStringList(params.blockedArtistNames, BLUEPRINT_LIMITS.blockedArtistNamesMax, 120),
    blockedTrackIds: boundStringList(params.blockedTrackIds, BLUEPRINT_LIMITS.blockedTrackIdsMax),
    eq: {
      low: clampNum(params.eq.bassDb, -24, 24, 0),
      mid: clampNum(params.eq.midDb, -24, 24, 0),
      high: clampNum(params.eq.trebleDb, -24, 24, 0),
      preamp: params.eq.enabled ? 0 : -24,
      preset: truncateStr(params.eq.preset, 32) || 'Flat',
    },
    settings: {
      volume: clampNum(params.volume, 0, 1, 0.72),
      shuffle: Boolean(params.smartShuffle),
      repeat,
      crossfadeSec: clampNum(params.crossfadeSec, 0, 12, 3),
      normalizeVolume: Boolean(params.normalizeVolume),
      autoPlayNext: Boolean(params.autoplay),
      preferredAudioQuality: 'high',
      playbackRate: clampNum(params.playbackRate, 0.5, 2, 1),
      youtubeMiniPlayer: Boolean(params.youtubeMiniPlayer),
      offlineMode: Boolean(params.offlineMode),
      startScreen,
      lyricsOffsetSec: clampNum(params.lyricsOffsetSec, -15, 15, 0),
      playlistSyncIntervalMin: normalizePlaylistSyncInterval(params.playlistSyncIntervalMin),
    },
  };
}

export function buildCloudPlaylistPayload(uid: string, playlist: Playlist): SerializedCloudPlaylist {
  const ownerId = toSafeFirestoreId(uid, 'user');
  const playlistId = toSafeFirestoreId(playlist.id, 'pl');
  const validOrigin =
    playlist.origin === 'curated' ||
    playlist.origin === 'exportify' ||
    playlist.origin === 'spotify_link'
      ? playlist.origin
      : 'user';

  return {
    ownerId,
    playlistId,
    name: truncateStr(playlist.name, BLUEPRINT_LIMITS.playlistNameMax) || 'Untitled Playlist',
    description: truncateStr(playlist.description, BLUEPRINT_LIMITS.playlistDescriptionMax),
    origin: validOrigin,
    trackIds: boundStringList(
      playlist.trackIds.map((id) => toSafeFirestoreId(id, 'trk')),
      BLUEPRINT_LIMITS.playlistTrackIdsMax
    ),
    artworkImageUrl: sanitizeHttpUrlForCloud(
      playlist.artwork?.imageUrl,
      BLUEPRINT_LIMITS.artworkImageUrlMax
    ),
    artworkPalette: sanitizePalette(playlist.artwork?.palette),
    artworkMotif: encodeArtworkMotifForCloud(playlist.artwork?.motif, playlist.useAutoCollage),
    artworkMonogram: truncateStr(
      playlist.artwork?.monogram || playlist.name.slice(0, 2).toUpperCase(),
      BLUEPRINT_LIMITS.artworkMonogramMax
    ),
    sourceUrl: sanitizeHttpUrlForCloud(playlist.sourceUrl, BLUEPRINT_LIMITS.playlistSourceUrlMax),
    autoSync: Boolean(playlist.autoSync),
    lastSyncedAt: truncateStr(playlist.lastSyncedAt, BLUEPRINT_LIMITS.playlistLastSyncedMax),
  };
}

export function buildCloudTrackPayload(uid: string, track: Track): SerializedCloudTrack {
  const ownerId = toSafeFirestoreId(uid, 'user');
  const trackId = toSafeFirestoreId(track.id, 'trk');

  return {
    ownerId,
    trackId,
    title: truncateStr(track.title, BLUEPRINT_LIMITS.trackTitleMax) || 'Untitled Track',
    artist: truncateStr(track.artist, BLUEPRINT_LIMITS.trackArtistMax) || 'Unknown Artist',
    album: truncateStr(track.album, BLUEPRINT_LIMITS.trackAlbumMax),
    durationSec: Math.round(clampNum(track.durationSec, 0, BLUEPRINT_LIMITS.trackDurationMaxSec, 0)),
    source: truncateStr(track.source, BLUEPRINT_LIMITS.trackSourceMax) || 'local',
    playable: Boolean(track.playable),
    youtubeVideoId: truncateStr(track.youtubeVideoId, BLUEPRINT_LIMITS.youtubeVideoIdMax),
    spotifyUri: truncateStr(track.spotifyUri, BLUEPRINT_LIMITS.spotifyUriMax),
    isrc: truncateStr(track.isrc, BLUEPRINT_LIMITS.isrcMax),
    streamUrl: sanitizeHttpUrlForCloud(track.streamUrl, BLUEPRINT_LIMITS.streamUrlMax),
    formatLabel: truncateStr(track.formatLabel, BLUEPRINT_LIMITS.formatLabelMax) || 'Audio',
    genre: truncateStr(track.genre, BLUEPRINT_LIMITS.genreMax) || 'Music',
    year:
      typeof track.year === 'number' && Number.isFinite(track.year)
        ? Math.max(0, Math.min(2100, Math.round(track.year)))
        : 0,
    isPreview: Boolean(track.isPreview),
    artworkUrl: sanitizeHttpUrlForCloud(track.artwork?.imageUrl, BLUEPRINT_LIMITS.artworkUrlMax),
    artworkPalette: sanitizePalette(track.artwork?.palette),
    artworkMotif: truncateStr(track.artwork?.motif || 'waves', BLUEPRINT_LIMITS.artworkMotifMax),
    artworkMonogram: truncateStr(
      track.artwork?.monogram || track.title.slice(0, 2).toUpperCase(),
      BLUEPRINT_LIMITS.artworkMonogramMax
    ),
  };
}

export function cloudPlaylistToPlaylist(doc: SerializedCloudPlaylist): Playlist {
  const { motif, useAutoCollage } = decodeArtworkMotifFromCloud(doc.artworkMotif);
  return {
    id: doc.playlistId,
    name: doc.name,
    description: doc.description,
    origin: doc.origin,
    trackIds: Array.isArray(doc.trackIds) ? doc.trackIds : [],
    createdAt: new Date().toISOString().slice(0, 10),
    updatedAt: new Date().toISOString().slice(0, 10),
    artwork: {
      imageUrl: doc.artworkImageUrl || undefined,
      palette: sanitizePalette(doc.artworkPalette),
      motif,
      monogram: doc.artworkMonogram || doc.name.slice(0, 2).toUpperCase(),
    },
    ...(useAutoCollage === false ? { useAutoCollage: false } : {}),
    sourceUrl: doc.sourceUrl || undefined,
    autoSync: doc.sourceUrl ? Boolean(doc.autoSync) : undefined,
    lastSyncedAt: doc.lastSyncedAt || undefined,
  };
}

export function cloudTrackToTrack(doc: SerializedCloudTrack): Track {
  const motif = VALID_ARTWORK_MOTIFS.has(doc.artworkMotif as Track['artwork']['motif'])
    ? (doc.artworkMotif as Track['artwork']['motif'])
    : 'waves';
  const source = (doc.source || 'imported') as Track['source'];
  const isPlayableSource = source !== 'local' && Boolean(doc.youtubeVideoId || doc.streamUrl);

  return {
    id: doc.trackId,
    title: doc.title,
    artist: doc.artist,
    album: doc.album || 'Saved Library',
    durationSec: doc.durationSec,
    source,
    playable: doc.playable && (isPlayableSource || source !== 'local'),
    youtubeVideoId: doc.youtubeVideoId || undefined,
    spotifyUri: doc.spotifyUri || undefined,
    isrc: doc.isrc || undefined,
    streamUrl: doc.streamUrl || undefined,
    formatLabel: doc.formatLabel || 'Cloud Sync',
    genre: doc.genre || 'Music',
    year: doc.year > 0 ? doc.year : undefined,
    isPreview: doc.isPreview || undefined,
    plays: 0,
    addedAt: new Date().toISOString().slice(0, 10),
    artwork: {
      imageUrl: doc.artworkUrl || undefined,
      palette: sanitizePalette(doc.artworkPalette),
      motif,
      monogram: doc.artworkMonogram || doc.title.slice(0, 2).toUpperCase(),
    },
  };
}

/**
 * Non-destructive union merge: preserves guest session additions while pulling cloud records.
 */
export function mergeCloudAndLocalIds(cloudIds: string[], localIds: string[], maxItems: number): string[] {
  const merged: string[] = [];
  const seen = new Set<string>();
  for (const id of [...localIds, ...cloudIds]) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    merged.push(id);
    if (merged.length >= maxItems) break;
  }
  return merged;
}

/**
 * Checks whether a cached Firestore `createdAt` value is a genuine Timestamp-like
 * object (or Date) rather than a truthy primitive such as boolean `true`.
 */
export function isTimestampLike(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false;
  if (val instanceof Date) return true;
  const candidate = val as { toMillis?: unknown; seconds?: unknown };
  return (
    typeof candidate.toMillis === 'function' ||
    (typeof candidate.seconds === 'number' && Number.isFinite(candidate.seconds))
  );
}

/**
 * Extracts a concise Firestore error message from either a JSON-serialized
 * FirestoreErrorInfo wrapper or a raw Error/string.
 */
export function extractFirestoreErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
      ? error
      : typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
      ? error.message
      : String(error ?? '');
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: unknown };
      if (typeof parsed?.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim();
      }
    } catch {
      // Not valid JSON — fall through to raw message
    }
  }
  return trimmed;
}

/**
 * Returns an honest, actionable user-facing toast message for cloud sync failures
 * instead of blaming the user's network for rule/schema/auth errors.
 */
export function formatCloudSyncError(error: unknown): string {
  const msg = extractFirestoreErrorMessage(error);
  const lower = msg.toLowerCase();

  if (lower.includes('permission-denied') || lower.includes('insufficient permissions')) {
    return 'Cloud sync blocked by Firestore permissions. Ensure your account is verified and latest rules are deployed.';
  }
  if (lower.includes('unauthenticated')) {
    return 'Cloud sync paused — sign in with Google again to reconnect.';
  }
  if (lower.includes('resource-exhausted') || lower.includes('quota')) {
    return 'Cloud sync hit the Firebase quota limit. Local changes stay saved on this device.';
  }
  if (lower.includes('invalid-argument')) {
    return 'Cloud sync rejected invalid library data. Local changes stay saved on this device.';
  }
  if (
    lower.includes('unavailable') ||
    lower.includes('offline') ||
    lower.includes('network') ||
    lower.includes('failed to fetch') ||
    lower.includes('deadline-exceeded')
  ) {
    return 'Cloud sync failed. Check your connection.';
  }
  return 'Cloud sync failed. Local changes stay saved on this device.';
}

