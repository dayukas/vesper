import type { ArtworkVariant, Playlist, Track } from '../types/music';
import {
  sanitizeAvatarUrlForCloud,
  sanitizeHttpUrlForCloud,
  toSafeFirestoreId,
  truncateStr,
} from './cloudSync';
import {
  decodeArtworkMotifFromCloud,
  encodeArtworkMotifForCloud,
  VALID_ARTWORK_MOTIFS,
} from './playlistBuilder';
import { normalizeUsername } from './userProfile';

// Blueprint-synchronized constants for /publicPlaylists (must mirror firebase-blueprint.json & firestore.rules)
export const COMMUNITY_LIMITS = {
  idMax: 128,
  ownerNameMax: 80,
  ownerUsernameMax: 24,
  ownerPhotoUrlMax: 500,
  nameMax: 120,
  descriptionMax: 500,
  genreMax: 40,
  artworkImageUrlMax: 600,
  coverUrlsMax: 4,
  maxTracks: 100,
  listLimit: 24,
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
  trackGenreMax: 80,
  artworkUrlMax: 800,
  artworkMotifMax: 24,
  artworkMonogramMax: 8,
} as const;

export const COMMUNITY_GENRE_OPTIONS = [
  'Mix',
  'Hip-Hop / Rap',
  'Pop',
  'R&B',
  'Electronic',
  'Indie',
  'Rock',
  'Afrobeats',
  'Latin',
  'Chill',
  'Workout',
  'Late Night',
] as const;

export interface PublicPlaylistDoc {
  publicId: string;
  sourcePlaylistId: string;
  ownerId: string;
  ownerName: string;
  ownerUsername: string;
  ownerPhotoUrl: string;
  name: string;
  description: string;
  genre: string;
  artworkImageUrl: string;
  coverUrls: string[];
  artworkPalette: [string, string, string];
  artworkMotif: string;
  artworkMonogram: string;
  trackCount: number;
  isPublic: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicPlaylistTrackDoc {
  publicId: string;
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
  order: number;
  addedAt?: unknown;
}

export interface PublishableTracksResult {
  tracks: Track[];
  skippedLocal: number;
  skippedUnplayable: number;
  truncatedCount: number;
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

export function sanitizeHttpsUrlForCommunity(url: string | undefined, maxLen: number): string {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (
    !trimmed ||
    trimmed.length > maxLen ||
    !trimmed.startsWith('https://') ||
    /[\u0000-\u001f\u007f\\]/.test(trimmed)
  ) {
    return '';
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
    return parsed.toString().slice(0, maxLen);
  } catch {
    return '';
  }
}

export function sanitizeStreamUrlForCommunity(url: string | undefined, maxLen: number): string {
  return sanitizeHttpUrlForCloud(url, maxLen);
}

export function buildPublicPlaylistId(ownerUid: string, sourcePlaylistId: string): string {
  const uidPart = toSafeFirestoreId(ownerUid.slice(0, 12), 'user').slice(0, 12);
  const plPart = toSafeFirestoreId(sourcePlaylistId, 'pl').slice(0, 96);
  return toSafeFirestoreId(`pub_${uidPart}_${plPart}`, 'pub');
}

export function filterPublishableTracks(tracks: Track[]): PublishableTracksResult {
  const accepted: Track[] = [];
  const seenIds = new Set<string>();
  let skippedLocal = 0;
  let skippedUnplayable = 0;
  let truncatedCount = 0;

  for (const track of tracks) {
    if (!track || !track.id) continue;
    const isLocalBlob =
      track.source === 'local' ||
      (typeof track.streamUrl === 'string' && track.streamUrl.startsWith('blob:'));
    if (isLocalBlob) {
      skippedLocal += 1;
      continue;
    }
    const hasRemotePlayback =
      Boolean(track.youtubeVideoId) ||
      Boolean(sanitizeStreamUrlForCommunity(track.streamUrl, COMMUNITY_LIMITS.streamUrlMax));
    if (!track.playable || !hasRemotePlayback) {
      skippedUnplayable += 1;
      continue;
    }
    const safeId = toSafeFirestoreId(track.id, 'trk');
    if (seenIds.has(safeId)) continue;
    seenIds.add(safeId);
    if (accepted.length >= COMMUNITY_LIMITS.maxTracks) {
      truncatedCount += 1;
      continue;
    }
    accepted.push(track);
  }

  return {
    tracks: accepted,
    skippedLocal,
    skippedUnplayable,
    truncatedCount,
  };
}

export function extractCommunityCoverUrls(tracks: Track[], max = COMMUNITY_LIMITS.coverUrlsMax): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of tracks) {
    const safeUrl = sanitizeHttpsUrlForCommunity(t.artwork?.imageUrl, COMMUNITY_LIMITS.artworkImageUrlMax);
    if (safeUrl && !seen.has(safeUrl)) {
      seen.add(safeUrl);
      out.push(safeUrl);
      if (out.length >= max) break;
    }
  }
  return out;
}

export function sanitizeCommunityUsername(raw: string | undefined): string {
  const normalized = normalizeUsername(raw ?? '');
  if (!normalized || normalized.length < 3) return '';
  return truncateStr(normalized, COMMUNITY_LIMITS.ownerUsernameMax);
}

export function sanitizeCommunityOwnerName(displayName: string | undefined, username?: string): string {
  const trimmed = (displayName ?? '').trim();
  if (trimmed) return truncateStr(trimmed, COMMUNITY_LIMITS.ownerNameMax);
  const cleanUser = sanitizeCommunityUsername(username);
  if (cleanUser) return `@${cleanUser}`;
  return 'Vesper Listener';
}

export function buildPublicPlaylistPayload(params: {
  publicId: string;
  sourcePlaylistId: string;
  ownerId: string;
  ownerName: string;
  ownerUsername?: string;
  ownerPhotoUrl?: string;
  name: string;
  description?: string;
  genre?: string;
  artwork?: ArtworkVariant;
  publishableTracks: Track[];
}): Omit<PublicPlaylistDoc, 'createdAt' | 'updatedAt'> {
  const safePublicId = toSafeFirestoreId(params.publicId, 'pub');
  const safeSourceId = toSafeFirestoreId(params.sourcePlaylistId, 'pl');
  const safeOwnerId = toSafeFirestoreId(params.ownerId, 'user');
  const safeUsername = sanitizeCommunityUsername(params.ownerUsername);
  const safeOwnerName = sanitizeCommunityOwnerName(params.ownerName, safeUsername);
  const safeOwnerPhotoUrl = sanitizeAvatarUrlForCloud(
    params.ownerPhotoUrl,
    COMMUNITY_LIMITS.ownerPhotoUrlMax
  );
  const safeName = truncateStr(params.name.trim(), COMMUNITY_LIMITS.nameMax) || 'Untitled Playlist';
  const safeDescription = truncateStr((params.description ?? '').trim(), COMMUNITY_LIMITS.descriptionMax);
  const safeGenre = truncateStr((params.genre ?? '').trim(), COMMUNITY_LIMITS.genreMax);
  const safeArtworkImageUrl = sanitizeHttpsUrlForCommunity(
    params.artwork?.imageUrl,
    COMMUNITY_LIMITS.artworkImageUrlMax
  );
  const coverUrls = safeArtworkImageUrl
    ? [safeArtworkImageUrl]
    : extractCommunityCoverUrls(params.publishableTracks, COMMUNITY_LIMITS.coverUrlsMax);
  const safeTrackCount = Math.max(
    1,
    Math.min(COMMUNITY_LIMITS.maxTracks, params.publishableTracks.length)
  );

  return {
    publicId: safePublicId,
    sourcePlaylistId: safeSourceId,
    ownerId: safeOwnerId,
    ownerName: safeOwnerName,
    ownerUsername: safeUsername,
    ownerPhotoUrl: safeOwnerPhotoUrl,
    name: safeName,
    description: safeDescription,
    genre: safeGenre,
    artworkImageUrl: safeArtworkImageUrl,
    coverUrls,
    artworkPalette: sanitizePalette(params.artwork?.palette),
    artworkMotif: truncateStr(
      encodeArtworkMotifForCloud(params.artwork?.motif),
      COMMUNITY_LIMITS.artworkMotifMax
    ),
    artworkMonogram: truncateStr(
      params.artwork?.monogram || safeName.slice(0, 2).toUpperCase(),
      COMMUNITY_LIMITS.artworkMonogramMax
    ),
    trackCount: safeTrackCount,
    isPublic: true,
  };
}

export function buildPublicPlaylistTrackPayload(params: {
  publicId: string;
  track: Track;
  order: number;
}): Omit<PublicPlaylistTrackDoc, 'addedAt'> {
  const { track } = params;
  const safePublicId = toSafeFirestoreId(params.publicId, 'pub');
  const safeTrackId = toSafeFirestoreId(track.id, 'trk');
  const year =
    typeof track.year === 'number' && Number.isFinite(track.year)
      ? Math.max(0, Math.min(2100, Math.round(track.year)))
      : 0;
  const durationSec =
    typeof track.durationSec === 'number' && Number.isFinite(track.durationSec)
      ? Math.max(0, Math.min(COMMUNITY_LIMITS.trackDurationMaxSec, Math.round(track.durationSec)))
      : 0;
  const safeOrder =
    typeof params.order === 'number' && Number.isFinite(params.order)
      ? Math.max(0, Math.min(10000000000000, Math.round(params.order)))
      : 0;

  return {
    publicId: safePublicId,
    trackId: safeTrackId,
    title: truncateStr(track.title, COMMUNITY_LIMITS.trackTitleMax) || 'Untitled Track',
    artist: truncateStr(track.artist, COMMUNITY_LIMITS.trackArtistMax) || 'Unknown Artist',
    album: truncateStr(track.album || '', COMMUNITY_LIMITS.trackAlbumMax),
    durationSec,
    source: truncateStr(track.source || 'online', COMMUNITY_LIMITS.trackSourceMax),
    playable: Boolean(track.playable),
    youtubeVideoId: truncateStr(track.youtubeVideoId || '', COMMUNITY_LIMITS.youtubeVideoIdMax),
    spotifyUri: truncateStr(track.spotifyUri || '', COMMUNITY_LIMITS.spotifyUriMax),
    isrc: truncateStr(track.isrc || '', COMMUNITY_LIMITS.isrcMax),
    streamUrl: sanitizeStreamUrlForCommunity(track.streamUrl, COMMUNITY_LIMITS.streamUrlMax),
    formatLabel: truncateStr(track.formatLabel || '', COMMUNITY_LIMITS.formatLabelMax),
    genre: truncateStr(track.genre || '', COMMUNITY_LIMITS.trackGenreMax),
    year,
    isPreview: Boolean(track.isPreview),
    artworkUrl: sanitizeHttpsUrlForCommunity(track.artwork?.imageUrl, COMMUNITY_LIMITS.artworkUrlMax),
    artworkPalette: sanitizePalette(track.artwork?.palette),
    artworkMotif: truncateStr(
      encodeArtworkMotifForCloud(track.artwork?.motif),
      COMMUNITY_LIMITS.artworkMotifMax
    ),
    artworkMonogram: truncateStr(track.artwork?.monogram || '', COMMUNITY_LIMITS.artworkMonogramMax),
    order: safeOrder,
  };
}

export function timestampToMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof val === 'object') {
    const obj = val as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof obj.seconds === 'number' && Number.isFinite(obj.seconds)) {
      return obj.seconds * 1000;
    }
  }
  return 0;
}

export function sortCommunityPlaylists(items: PublicPlaylistDoc[]): PublicPlaylistDoc[] {
  return [...items]
    .filter((item) => item && item.isPublic === true)
    .sort((a, b) => {
      const diff = timestampToMs(b.updatedAt) - timestampToMs(a.updatedAt);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });
}

export function isCommunityPlaylistOwner(
  doc: PublicPlaylistDoc | null | undefined,
  userUid: string | null | undefined
): boolean {
  if (!doc || !userUid) return false;
  return doc.ownerId === userUid;
}

export function publicPlaylistDocToPlaylist(
  doc: PublicPlaylistDoc,
  trackIds: string[] = []
): Playlist {
  const { motif, useAutoCollage } = decodeArtworkMotifFromCloud(doc.artworkMotif);
  const validMotif = VALID_ARTWORK_MOTIFS.has(motif) ? motif : 'waves';
  const artwork: ArtworkVariant = {
    palette: sanitizePalette(doc.artworkPalette),
    motif: validMotif,
    monogram: doc.artworkMonogram || doc.name.slice(0, 2).toUpperCase(),
    imageUrl: doc.artworkImageUrl || undefined,
  };
  const updatedMs = timestampToMs(doc.updatedAt) || timestampToMs(doc.createdAt);
  const dateStr = updatedMs > 0 ? new Date(updatedMs).toISOString().slice(0, 10) : '';

  return {
    id: doc.publicId,
    name: doc.name,
    description: doc.description || '',
    origin: 'curated',
    trackIds,
    artwork,
    useAutoCollage: useAutoCollage === false ? false : !doc.artworkImageUrl && doc.coverUrls.length >= 2,
    createdAt: dateStr,
    updatedAt: dateStr,
  };
}

export function publicPlaylistTrackDocToTrack(doc: PublicPlaylistTrackDoc): Track {
  const { motif } = decodeArtworkMotifFromCloud(doc.artworkMotif);
  const validMotif = VALID_ARTWORK_MOTIFS.has(motif) ? motif : 'waves';
  const allowedSources = new Set<Track['source']>([
    'local',
    'youtube',
    'audius',
    'hearthis',
    'radio',
    'jamendo',
    'openverse',
    'ccmixter',
    'archive',
    'fma',
    'deezer',
    'preview',
    'imported',
  ]);
  const source: Track['source'] = allowedSources.has(doc.source as Track['source'])
    ? (doc.source as Track['source'])
    : 'audius';

  return {
    id: doc.trackId,
    title: doc.title,
    artist: doc.artist,
    album: doc.album || '',
    durationSec: doc.durationSec || 0,
    source,
    playable: Boolean(doc.playable),
    youtubeVideoId: doc.youtubeVideoId || undefined,
    spotifyUri: doc.spotifyUri || undefined,
    isrc: doc.isrc || undefined,
    streamUrl: doc.streamUrl || undefined,
    formatLabel: doc.formatLabel || 'Shared',
    genre: doc.genre || 'Music',
    year: doc.year > 0 ? doc.year : undefined,
    isPreview: Boolean(doc.isPreview) || undefined,
    plays: 0,
    addedAt: new Date().toISOString().slice(0, 10),
    artwork: {
      palette: sanitizePalette(doc.artworkPalette),
      motif: validMotif,
      monogram: doc.artworkMonogram || doc.title.slice(0, 2).toUpperCase(),
      imageUrl: doc.artworkUrl || undefined,
    },
  };
}

export function formatCommunityCreatorLabel(doc: Pick<PublicPlaylistDoc, 'ownerName' | 'ownerUsername'>): string {
  const name = doc.ownerName?.trim();
  if (name) return name;
  if (doc.ownerUsername) return `@${doc.ownerUsername}`;
  return 'Listener';
}

export function formatCommunityMetaLine(doc: Pick<PublicPlaylistDoc, 'ownerName' | 'ownerUsername' | 'trackCount'>): string {
  const creator = formatCommunityCreatorLabel(doc);
  const count = Math.max(0, Math.round(doc.trackCount || 0));
  return `${creator} · ${count} ${count === 1 ? 'track' : 'tracks'}`;
}
