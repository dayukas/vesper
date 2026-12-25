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
  /** Non-PII badge enforced by Firestore rules strictly for verified app owners. */
  ownerBadge?: 'owner' | '';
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

export function isOfficialOwnerCommunityDoc(
  doc: Pick<PublicPlaylistDoc, 'ownerBadge'> | null | undefined
): boolean {
  return doc?.ownerBadge === 'owner';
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

export interface PublishAuthStatus {
  allowed: boolean;
  reason: 'sign_in_required' | 'email_verification_required' | null;
  message: string;
}

export function getPublishAuthStatus(
  user: { uid?: string | null; emailVerified?: boolean | null } | null | undefined,
  firebaseAuthUid?: string | null
): PublishAuthStatus {
  const uid = typeof user?.uid === 'string' ? user.uid.trim() : '';
  if (!uid) {
    return {
      allowed: false,
      reason: 'sign_in_required',
      message: 'Sign in with Google to publish a playlist to Darbe.',
    };
  }
  if (typeof firebaseAuthUid === 'string' && firebaseAuthUid.trim() !== uid) {
    return {
      allowed: false,
      reason: 'sign_in_required',
      message: 'Your Google session changed — sign in again to publish.',
    };
  }
  if (firebaseAuthUid === null) {
    return {
      allowed: false,
      reason: 'sign_in_required',
      message: 'Sign in with Google to publish a playlist to Darbe.',
    };
  }
  if (!user?.emailVerified) {
    return {
      allowed: false,
      reason: 'email_verification_required',
      message: 'Verify your Google email address before publishing playlists.',
    };
  }
  return {
    allowed: true,
    reason: null,
    message: '',
  };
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
  isAppOwner?: boolean;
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
    ownerBadge: params.isAppOwner ? 'owner' : '',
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

export interface CommunityTasteSignal {
  hasSignal: boolean;
  topGenres: string[];
  topTags: string[];
  topArtists: string[];
}

export interface RankedCommunityPlaylist {
  doc: PublicPlaylistDoc;
  score: number;
  reason: string;
}

/**
 * Returns distinct non-empty genre labels present across community playlists, ordered by frequency.
 */
export function extractCommunityGenres(
  items: PublicPlaylistDoc[],
  max = 6
): string[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const item of items) {
    if (!item || !item.isPublic) continue;
    const raw = (item.genre || '').trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, { label: raw, count: 1 });
    }
  }
  return Array.from(counts.values())
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, max)
    .map((entry) => entry.label);
}

/**
 * Formats a compact relative freshness label for community playlist cards.
 */
export function formatCommunityFreshness(
  updatedAt: unknown,
  createdAt?: unknown,
  nowMs: number = Date.now()
): string {
  const ts = timestampToMs(updatedAt) || timestampToMs(createdAt);
  if (ts <= 0) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 3600) return 'New';
  const diffHours = Math.floor(diffSec / 3600);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return '1d ago';
  if (diffDays < 7) return `${diffDays}d ago`;
  const diffWeeks = Math.floor(diffDays / 7);
  if (diffWeeks < 5) return `${diffWeeks}w ago`;
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return `${diffMonths}mo ago`;
  return `${Math.floor(diffDays / 365)}y ago`;
}

/**
 * Ranks public Mini Community playlists using taste overlap (genre, tags, artists in title/description),
 * track completeness, artwork readiness, and freshness decay.
 */
export function rankCommunityPlaylistsForTaste(
  items: PublicPlaylistDoc[],
  taste: CommunityTasteSignal | null | undefined,
  options?: {
    sort?: 'for_you' | 'newest';
    genreFilter?: string | null;
    ownerUid?: string | null;
    nowMs?: number;
  }
): RankedCommunityPlaylist[] {
  const sortMode = options?.sort ?? 'for_you';
  const nowMs = options?.nowMs ?? Date.now();
  const normalizedFilter = (options?.genreFilter || '').trim().toLowerCase();
  const ownerUid = options?.ownerUid || null;

  const filtered = items.filter((item) => {
    if (!item || item.isPublic !== true) return false;
    if (normalizedFilter && (item.genre || '').trim().toLowerCase() !== normalizedFilter) {
      return false;
    }
    return true;
  });

  if (sortMode === 'newest') {
    return sortCommunityPlaylists(filtered).map((doc) => ({
      doc,
      score: timestampToMs(doc.updatedAt) || timestampToMs(doc.createdAt),
      reason: ownerUid && doc.ownerId === ownerUid ? 'Your playlist' : '',
    }));
  }

  const userGenres = (taste?.topGenres ?? []).map((g) => g.trim()).filter(Boolean);
  const userTags = (taste?.topTags ?? []).map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 3);
  const userArtists = (taste?.topArtists ?? []).map((a) => a.trim()).filter((a) => a.length >= 2);

  const ranked = filtered.map((doc) => {
    let score = 0;
    let reason = '';

    const docGenreRaw = (doc.genre || '').trim();
    const docGenreLower = docGenreRaw.toLowerCase();
    const haystack = `${doc.name || ''} ${doc.description || ''} ${docGenreRaw}`.toLowerCase();

    if (ownerUid && doc.ownerId === ownerUid) {
      reason = 'Your playlist';
      score += 4;
    }

    if (taste?.hasSignal) {
      // Exact or partial genre match carries strongest discovery weight
      for (let i = 0; i < userGenres.length; i++) {
        const g = userGenres[i];
        const gl = g.toLowerCase();
        if (!docGenreLower) break;
        const exact = docGenreLower === gl;
        const partial = !exact && (docGenreLower.includes(gl) || gl.includes(docGenreLower));
        if (exact || partial) {
          score += (exact ? 36 : 24) - Math.min(10, i * 2);
          if (!reason) reason = `Matches ${docGenreRaw}`;
          break;
        }
      }

      // Mentioned favorite artist in title or description
      for (let i = 0; i < userArtists.length; i++) {
        const artist = userArtists[i];
        const al = artist.toLowerCase();
        if (al && haystack.includes(al)) {
          score += 22 - Math.min(8, i * 2);
          if (!reason) reason = `Features ${artist}`;
          break;
        }
      }

      // Tag overlap
      let tagHits = 0;
      for (const tag of userTags) {
        if (haystack.includes(tag)) {
          tagHits += 1;
          if (!reason) reason = `${tag.charAt(0).toUpperCase()}${tag.slice(1)} vibe`;
        }
      }
      score += Math.min(18, tagHits * 6);
    }

    // Quality & completeness signals
    const tracks = Math.max(0, Number(doc.trackCount) || 0);
    if (tracks >= 8) score += 10;
    else if (tracks >= 4) score += 6;
    else if (tracks >= 1) score += 2;
    if (doc.artworkImageUrl || doc.coverUrls.length >= 2) score += 6;
    if ((doc.description || '').trim().length >= 12) score += 4;

    // Gentle freshness decay so active community drops bubble up
    const ts = timestampToMs(doc.updatedAt) || timestampToMs(doc.createdAt);
    if (ts > 0) {
      const ageDays = Math.max(0, (nowMs - ts) / 86_400_000);
      score += Math.max(0, 14 - ageDays * 0.45);
    }

    return { doc, score, reason };
  });

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const tsDiff =
      (timestampToMs(b.doc.updatedAt) || timestampToMs(b.doc.createdAt)) -
      (timestampToMs(a.doc.updatedAt) || timestampToMs(a.doc.createdAt));
    if (tsDiff !== 0) return tsDiff;
    return a.doc.name.localeCompare(b.doc.name);
  });

  return ranked;
}

/**
 * Produces a deterministic digest of a playlist's publishable state (metadata + ordered
 * online tracks) so background Darbe auto-sync skips no-op writes and respects quota.
 */
export function buildPublishedSyncFingerprint(
  playlist: Pick<Playlist, 'name' | 'description' | 'artwork'>,
  orderedTracks: Track[]
): string {
  const filtered = filterPublishableTracks(orderedTracks);
  const trackParts = filtered.tracks.map(
    (t) => `${toSafeFirestoreId(t.id, 'trk')}:${t.title}:${t.artist}:${Math.round(t.durationSec || 0)}`
  );
  const artUrl = sanitizeHttpsUrlForCommunity(
    playlist.artwork?.imageUrl,
    COMMUNITY_LIMITS.artworkImageUrlMax
  );
  const palette = Array.isArray(playlist.artwork?.palette)
    ? playlist.artwork.palette.slice(0, 3).join(',')
    : '';
  return [
    truncateStr(playlist.name, COMMUNITY_LIMITS.nameMax),
    truncateStr(playlist.description, COMMUNITY_LIMITS.descriptionMax),
    artUrl,
    palette,
    truncateStr(playlist.artwork?.monogram || '', COMMUNITY_LIMITS.artworkMonogramMax),
    trackParts.join('|'),
  ].join('\n');
}

export function shouldAutoSyncPublishedPlaylist(params: {
  lastSyncedFingerprint: string | undefined;
  nextFingerprint: string;
  publishableTrackCount: number;
}): { shouldSync: boolean; reason: 'baseline' | 'unchanged' | 'no_tracks' | 'sync' } {
  if (params.lastSyncedFingerprint === undefined) {
    return { shouldSync: false, reason: 'baseline' };
  }
  if (params.nextFingerprint === params.lastSyncedFingerprint) {
    return { shouldSync: false, reason: 'unchanged' };
  }
  if (params.publishableTrackCount === 0) {
    return { shouldSync: false, reason: 'no_tracks' };
  }
  return { shouldSync: true, reason: 'sync' };
}
