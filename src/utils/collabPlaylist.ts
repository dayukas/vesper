import type { ArtworkVariant, Playlist, Track } from '../types/music';
import {
  BLUEPRINT_LIMITS,
  sanitizeHttpUrlForCloud,
  toSafeFirestoreId,
  truncateStr,
} from './cloudSync';
import {
  decodeArtworkMotifFromCloud,
  encodeArtworkMotifForCloud,
  VALID_ARTWORK_MOTIFS,
} from './playlistBuilder';
import { normalizeUsername, sanitizeAvatarChoice } from './userProfile';

export const COLLAB_MAX_MEMBERS = 25;
export const COLLAB_INVITE_TTL_DAYS = 7;
export const COLLAB_INVITE_TTL_MS = COLLAB_INVITE_TTL_DAYS * 24 * 60 * 60 * 1000;
export const COLLAB_WEB_ORIGIN = 'https://vesper.ds-yukas.workers.dev';
export const COLLAB_INVITE_CODE_REGEX = /^[A-Z0-9]{6,16}$/;
const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface CollabPlaylistDoc {
  collabId: string;
  ownerId: string;
  ownerName: string;
  name: string;
  description: string;
  artworkImageUrl: string;
  artworkPalette: [string, string, string];
  artworkMotif: string;
  artworkMonogram: string;
  inviteCode: string;
  invitesEnabled: boolean;
  memberIds: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CollabMemberDoc {
  uid: string;
  displayName: string;
  username: string;
  photoUrl: string;
  role: 'owner' | 'collaborator';
  joinedAt?: unknown;
}

export interface CollabTrackContributor {
  uid: string;
  displayName: string;
  username: string;
  photoUrl: string;
}

export interface CollabTrackDoc {
  collabId: string;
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
  addedByUid: string;
  addedByName: string;
  addedByUsername: string;
  addedByPhotoUrl: string;
  order: number;
  addedAt?: unknown;
}

export interface CollabInviteDoc {
  inviteCode: string;
  collabId: string;
  ownerId: string;
  ownerName: string;
  name: string;
  description: string;
  artworkImageUrl: string;
  artworkPalette: [string, string, string];
  artworkMotif: string;
  artworkMonogram: string;
  enabled: boolean;
  expiresAt?: unknown;
  createdAt?: unknown;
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

export function generateCollabInviteCode(length = 8): string {
  const safeLen = Math.max(6, Math.min(16, Math.round(length)));
  let out = '';
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(safeLen);
      crypto.getRandomValues(bytes);
      for (let i = 0; i < safeLen; i++) {
        out += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
      }
      return out;
    }
  } catch {
    // Fallback below
  }
  for (let i = 0; i < safeLen; i++) {
    out += INVITE_ALPHABET[Math.floor(Math.random() * INVITE_ALPHABET.length)];
  }
  return out;
}

export function normalizeCollabInviteCode(raw?: string | null): string | null {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!COLLAB_INVITE_CODE_REGEX.test(cleaned)) return null;
  return cleaned;
}

export function buildCollabInviteUrl(inviteCode: string, origin: string = COLLAB_WEB_ORIGIN): string {
  const normalized = normalizeCollabInviteCode(inviteCode) || '';
  if (!normalized) return origin;
  const base = origin.replace(/[?#].*$/, '').replace(/\/+$/, '');
  return `${base}/c/${encodeURIComponent(normalized)}`;
}

export function extractCollabCodeFromPath(pathname: string): string | null {
  try {
    const match = String(pathname || '').match(/^\/(?:c|collab)\/([A-Za-z0-9-]+)\/?$/);
    if (!match) return null;
    return normalizeCollabInviteCode(match[1]);
  } catch {
    return null;
  }
}

export function extractCollabCodeFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('collab');
    return normalizeCollabInviteCode(raw);
  } catch {
    return null;
  }
}

export function extractCollabCodeFromLocation(loc: { pathname?: string; search?: string }): string | null {
  return (
    extractCollabCodeFromPath(loc.pathname || '') ||
    extractCollabCodeFromSearch(loc.search || '')
  );
}

export function extractCollabCodeFromInput(rawInput?: string | null): string | null {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const fromPath = extractCollabCodeFromPath(url.pathname);
      if (fromPath) return fromPath;
      const fromQuery = extractCollabCodeFromSearch(url.search);
      if (fromQuery) return fromQuery;
      const lastSeg = url.pathname.split('/').filter(Boolean).pop();
      return normalizeCollabInviteCode(lastSeg);
    } catch {
      return null;
    }
  }
  const queryMatch = /[?&]collab=([A-Za-z0-9]+)/i.exec(trimmed);
  if (queryMatch) {
    return normalizeCollabInviteCode(queryMatch[1]);
  }
  return normalizeCollabInviteCode(trimmed);
}

export function isCollabOwner(
  collab: Pick<CollabPlaylistDoc, 'ownerId'> | null | undefined,
  uid: string | null | undefined
): boolean {
  if (!collab || !uid) return false;
  return collab.ownerId === toSafeFirestoreId(uid, 'user');
}

export function canMemberRemoveCollabTrack(params: {
  ownerId?: string | null;
  addedByUid?: string | null;
  userUid?: string | null;
}): boolean {
  if (!params.userUid) return false;
  const safeUid = toSafeFirestoreId(params.userUid, 'user');
  if (params.ownerId && params.ownerId === safeUid) return true;
  if (params.addedByUid && params.addedByUid === safeUid) return true;
  return false;
}

export function buildCollabReorderUpdates<T extends { trackId: string; order: number }>(
  trackDocs: readonly T[],
  fromIndex: number,
  toIndex: number
): { nextDocs: T[]; updates: Array<{ trackId: string; order: number }> } {
  if (
    fromIndex < 0 ||
    fromIndex >= trackDocs.length ||
    toIndex < 0 ||
    toIndex >= trackDocs.length ||
    fromIndex === toIndex
  ) {
    return { nextDocs: [...trackDocs], updates: [] };
  }
  const next = [...trackDocs];
  const [moved] = next.splice(fromIndex, 1);
  if (!moved) return { nextDocs: [...trackDocs], updates: [] };
  next.splice(toIndex, 0, moved);

  const baseOrder = 1000;
  const nextDocs = next.map((docItem, idx) => ({
    ...docItem,
    order: baseOrder + idx,
  }));
  const updates = nextDocs.map((docItem) => ({
    trackId: docItem.trackId,
    order: docItem.order,
  }));
  return { nextDocs, updates };
}

export function extractTimestampMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (value && typeof value === 'object') {
    const maybe = value as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') {
      const ms = maybe.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof maybe.seconds === 'number' && Number.isFinite(maybe.seconds)) {
      return maybe.seconds * 1000;
    }
  }
  return null;
}

export function isCollabInviteExpired(expiresAt: unknown, nowMs: number = Date.now()): boolean {
  const ms = extractTimestampMs(expiresAt);
  if (ms === null) return false;
  return ms <= nowMs;
}

export function formatCollabExpiryLabel(expiresAt: unknown, nowMs: number = Date.now()): string {
  const ms = extractTimestampMs(expiresAt);
  if (ms === null) return 'Expires in 7 days';
  const diffMs = ms - nowMs;
  if (diffMs <= 0) return 'Expired';
  const hours = Math.floor(diffMs / (60 * 60 * 1000));
  if (hours < 1) return 'Expires in under 1 hour';
  if (hours < 24) return `Expires in ${hours}h`;
  const days = Math.ceil(hours / 24);
  return `Expires in ${days} ${days === 1 ? 'day' : 'days'}`;
}

export function buildCollabPlaylistPayload(params: {
  collabId: string;
  ownerId: string;
  ownerName: string;
  name: string;
  description: string;
  artwork?: ArtworkVariant;
  useAutoCollage?: boolean;
  inviteCode: string;
  invitesEnabled?: boolean;
  memberIds: string[];
}): Omit<CollabPlaylistDoc, 'createdAt' | 'updatedAt'> {
  const ownerId = toSafeFirestoreId(params.ownerId, 'user');
  const memberIds = Array.from(
    new Set([ownerId, ...params.memberIds.map((id) => toSafeFirestoreId(id, 'user'))])
  ).slice(0, COLLAB_MAX_MEMBERS);

  return {
    collabId: toSafeFirestoreId(params.collabId, 'collab'),
    ownerId,
    ownerName: truncateStr(params.ownerName, BLUEPRINT_LIMITS.displayNameMax) || 'Vesper Listener',
    name: truncateStr(params.name, BLUEPRINT_LIMITS.playlistNameMax) || 'Shared Playlist',
    description: truncateStr(params.description, BLUEPRINT_LIMITS.playlistDescriptionMax),
    artworkImageUrl: sanitizeHttpUrlForCloud(
      params.artwork?.imageUrl,
      BLUEPRINT_LIMITS.artworkImageUrlMax
    ),
    artworkPalette: sanitizePalette(params.artwork?.palette),
    artworkMotif: encodeArtworkMotifForCloud(params.artwork?.motif, params.useAutoCollage),
    artworkMonogram: truncateStr(
      params.artwork?.monogram || params.name.slice(0, 2).toUpperCase(),
      BLUEPRINT_LIMITS.artworkMonogramMax
    ),
    inviteCode: normalizeCollabInviteCode(params.inviteCode) || generateCollabInviteCode(8),
    invitesEnabled: params.invitesEnabled !== false,
    memberIds,
  };
}

export function buildCollabTrackPayload(params: {
  collabId: string;
  track: Track;
  addedBy: {
    uid: string;
    displayName: string;
    username?: string | null;
    photoUrl?: string | null;
  };
  order: number;
}): Omit<CollabTrackDoc, 'addedAt'> {
  const collabId = toSafeFirestoreId(params.collabId, 'collab');
  const trackId = toSafeFirestoreId(params.track.id, 'trk');
  const addedByUid = toSafeFirestoreId(params.addedBy.uid, 'user');
  const safeDuration =
    typeof params.track.durationSec === 'number' && Number.isFinite(params.track.durationSec)
      ? Math.max(0, Math.min(BLUEPRINT_LIMITS.trackDurationMaxSec, Math.round(params.track.durationSec)))
      : 0;
  const safeOrder =
    typeof params.order === 'number' && Number.isFinite(params.order)
      ? Math.max(0, Math.min(10000000000000, Math.round(params.order)))
      : Date.now();

  return {
    collabId,
    trackId,
    title: truncateStr(params.track.title, BLUEPRINT_LIMITS.trackTitleMax) || 'Untitled Track',
    artist: truncateStr(params.track.artist, BLUEPRINT_LIMITS.trackArtistMax) || 'Unknown Artist',
    album: truncateStr(params.track.album, BLUEPRINT_LIMITS.trackAlbumMax),
    durationSec: safeDuration,
    source: truncateStr(params.track.source, BLUEPRINT_LIMITS.trackSourceMax) || 'youtube',
    playable: Boolean(params.track.playable),
    youtubeVideoId: truncateStr(params.track.youtubeVideoId, BLUEPRINT_LIMITS.youtubeVideoIdMax),
    spotifyUri: truncateStr(params.track.spotifyUri, BLUEPRINT_LIMITS.spotifyUriMax),
    isrc: truncateStr(params.track.isrc, BLUEPRINT_LIMITS.isrcMax),
    streamUrl: sanitizeHttpUrlForCloud(params.track.streamUrl, BLUEPRINT_LIMITS.streamUrlMax),
    formatLabel: truncateStr(params.track.formatLabel, BLUEPRINT_LIMITS.formatLabelMax) || 'Audio',
    genre: truncateStr(params.track.genre, BLUEPRINT_LIMITS.genreMax) || 'Music',
    year:
      typeof params.track.year === 'number' && Number.isFinite(params.track.year)
        ? Math.max(0, Math.min(2100, Math.round(params.track.year)))
        : 0,
    isPreview: Boolean(params.track.isPreview),
    artworkUrl: sanitizeHttpUrlForCloud(params.track.artwork?.imageUrl, BLUEPRINT_LIMITS.artworkUrlMax),
    artworkPalette: sanitizePalette(params.track.artwork?.palette),
    artworkMotif: truncateStr(params.track.artwork?.motif || 'waves', BLUEPRINT_LIMITS.artworkMotifMax),
    artworkMonogram: truncateStr(
      params.track.artwork?.monogram || params.track.title.slice(0, 2).toUpperCase(),
      BLUEPRINT_LIMITS.artworkMonogramMax
    ),
    addedByUid,
    addedByName: truncateStr(params.addedBy.displayName, BLUEPRINT_LIMITS.displayNameMax) || 'Listener',
    addedByUsername: normalizeUsername(params.addedBy.username),
    addedByPhotoUrl: sanitizeAvatarChoice(params.addedBy.photoUrl),
    order: safeOrder,
  };
}

/**
 * Returns true if a track can safely be shared in a collaborative cloud playlist
 * (excludes local files, blob:/data: URLs, and unmatched/unplayable entries).
 */
export function isCollabShareableTrack(track: Track | null | undefined): boolean {
  if (!track || !track.id || !track.playable) return false;
  if (track.source === 'local') return false;
  const streamUrl = typeof track.streamUrl === 'string' ? track.streamUrl.trim() : '';
  if (streamUrl.startsWith('blob:') || streamUrl.startsWith('data:')) return false;
  return Boolean(track.youtubeVideoId || sanitizeHttpUrlForCloud(streamUrl, BLUEPRINT_LIMITS.streamUrlMax));
}

export function collabTrackToTrack(doc: CollabTrackDoc): Track {
  const motif = VALID_ARTWORK_MOTIFS.has(doc.artworkMotif as Track['artwork']['motif'])
    ? (doc.artworkMotif as Track['artwork']['motif'])
    : 'waves';
  const source = (doc.source || 'youtube') as Track['source'];
  const isRemoteSource = source !== 'local';
  const hasRemoteMedia = Boolean(doc.youtubeVideoId || doc.streamUrl);

  return {
    id: doc.trackId,
    title: doc.title,
    artist: doc.artist,
    album: doc.album || 'Collaborative Playlist',
    durationSec: doc.durationSec,
    source,
    playable: Boolean(doc.playable) && isRemoteSource && hasRemoteMedia,
    youtubeVideoId: doc.youtubeVideoId || undefined,
    spotifyUri: doc.spotifyUri || undefined,
    isrc: doc.isrc || undefined,
    streamUrl: doc.streamUrl || undefined,
    formatLabel: doc.formatLabel || 'Shared',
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

export function collabPlaylistToPlaylist(
  doc: CollabPlaylistDoc,
  orderedTrackIds: string[]
): Playlist {
  const { motif, useAutoCollage } = decodeArtworkMotifFromCloud(doc.artworkMotif);
  return {
    id: doc.collabId,
    name: doc.name,
    description: doc.description,
    origin: 'user',
    trackIds: orderedTrackIds,
    createdAt: new Date().toISOString().slice(0, 10),
    updatedAt: new Date().toISOString().slice(0, 10),
    artwork: {
      imageUrl: doc.artworkImageUrl || undefined,
      palette: sanitizePalette(doc.artworkPalette),
      motif,
      monogram: doc.artworkMonogram || doc.name.slice(0, 2).toUpperCase(),
    },
    ...(useAutoCollage === false ? { useAutoCollage: false } : {}),
  };
}
