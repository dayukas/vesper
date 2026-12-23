import type { ArtworkVariant, Playlist, Track } from '../types/music';
import { normalizeText } from './formatters';
import { getCoreTrackKey } from './officialArtwork';
import { BLUEPRINT_LIMITS, sanitizeHttpUrlForCloud } from './cloudSync';
import { isCleanMusicTrack } from './trackQuality';

export interface PlaylistCoverPreset {
  id: string;
  label: string;
  palette: [string, string, string];
  motif: ArtworkVariant['motif'];
}

export const PLAYLIST_COVER_PRESETS: readonly PlaylistCoverPreset[] = [
  { id: 'crimson-vinyl', label: 'Crimson', palette: ['#1b080f', '#4b1124', '#f06078'], motif: 'rings' },
  { id: 'midnight-ice', label: 'Midnight', palette: ['#09111c', '#142a44', '#69b8ff'], motif: 'waves' },
  { id: 'ultraviolet', label: 'Violet', palette: ['#140b22', '#311a54', '#c196ff'], motif: 'prism' },
  { id: 'emerald-tape', label: 'Emerald', palette: ['#071812', '#12392b', '#56d8a2'], motif: 'bars' },
  { id: 'amber-dusk', label: 'Amber', palette: ['#1c1108', '#442610', '#f5ab5a'], motif: 'horizon' },
  { id: 'rose-gold', label: 'Rose', palette: ['#1d0e16', '#4a2034', '#f7a3b8'], motif: 'prism' },
  { id: 'cobalt-pulse', label: 'Cobalt', palette: ['#090d20', '#1a2559', '#7d98ff'], motif: 'grid' },
  { id: 'obsidian-mono', label: 'Mono', palette: ['#0d0d12', '#262630', '#e5e7eb'], motif: 'rings' },
] as const;

export const PLAYLIST_MOTIF_OPTIONS: ReadonlyArray<{
  id: ArtworkVariant['motif'];
  label: string;
}> = [
  { id: 'rings', label: 'Rings' },
  { id: 'waves', label: 'Waves' },
  { id: 'bars', label: 'Bars' },
  { id: 'prism', label: 'Prism' },
  { id: 'horizon', label: 'Horizon' },
  { id: 'grid', label: 'Grid' },
] as const;

export const PLAYLIST_LOGO_MARKS: readonly string[] = [
  '♪',
  '◈',
  '★',
  '◉',
  '▲',
  '∞',
  '◆',
  '⚡',
] as const;

export const VALID_ARTWORK_MOTIFS = new Set<ArtworkVariant['motif']>([
  'rings',
  'waves',
  'grid',
  'horizon',
  'bars',
  'prism',
]);

const PINNED_MOTIF_SUFFIX = ':pin';
/** Local uploaded covers are resized to ~320x320 JPEG (~25-60KB); cap safely for localStorage. */
export const MAX_LOCAL_COVER_DATA_URL_LEN = 180_000;

export function encodeArtworkMotifForCloud(
  motif: ArtworkVariant['motif'] | undefined,
  useAutoCollage?: boolean
): string {
  const safeMotif: ArtworkVariant['motif'] =
    motif && VALID_ARTWORK_MOTIFS.has(motif) ? motif : 'rings';
  const encoded = useAutoCollage === false ? `${safeMotif}${PINNED_MOTIF_SUFFIX}` : safeMotif;
  return encoded.slice(0, BLUEPRINT_LIMITS.artworkMotifMax);
}

export function decodeArtworkMotifFromCloud(rawMotif: unknown): {
  motif: ArtworkVariant['motif'];
  useAutoCollage?: boolean;
} {
  if (typeof rawMotif !== 'string') return { motif: 'rings' };
  const cleaned = rawMotif.trim().toLowerCase();
  const isPinned = cleaned.endsWith(PINNED_MOTIF_SUFFIX);
  const base = (isPinned ? cleaned.slice(0, -PINNED_MOTIF_SUFFIX.length) : cleaned) as ArtworkVariant['motif'];
  const motif = VALID_ARTWORK_MOTIFS.has(base) ? base : 'rings';
  return isPinned ? { motif, useAutoCollage: false } : { motif };
}

export function deriveAutoMonogram(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'VP';
  const words = cleaned
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+/u, ''))
    .filter(Boolean);
  if (words.length >= 2) {
    return `${Array.from(words[0])[0] ?? ''}${Array.from(words[1])[0] ?? ''}`.toUpperCase();
  }
  return Array.from(words[0] || cleaned).slice(0, 2).join('').toUpperCase() || 'VP';
}

export function sanitizePlaylistMonogram(raw: string | undefined, fallbackName: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return deriveAutoMonogram(fallbackName);
  // Keep up to 3 user-perceived characters while respecting Firestore's 8 UTF-16 code unit cap.
  const chars = Array.from(trimmed).slice(0, 3);
  let out = '';
  for (const ch of chars) {
    if (out.length + ch.length > BLUEPRINT_LIMITS.artworkMonogramMax) break;
    out += ch;
  }
  return out || deriveAutoMonogram(fallbackName);
}

export interface CoverUrlValidationResult {
  valid: boolean;
  url?: string;
  cloudSyncable: boolean;
  isLocalDataUrl: boolean;
  error?: string;
}

export function isCloudSyncableCoverUrl(url?: string): boolean {
  if (!url) return false;
  return Boolean(sanitizeHttpUrlForCloud(url, BLUEPRINT_LIMITS.artworkImageUrlMax));
}

export function validateCoverImageUrl(raw: string): CoverUrlValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, url: undefined, cloudSyncable: false, isLocalDataUrl: false };
  }

  if (trimmed.startsWith('data:')) {
    if (!/^data:image\/(?:jpeg|jpg|png|webp);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) {
      return {
        valid: false,
        cloudSyncable: false,
        isLocalDataUrl: true,
        error: 'Only JPG, PNG, or WebP images are supported.',
      };
    }
    if (trimmed.length > MAX_LOCAL_COVER_DATA_URL_LEN) {
      return {
        valid: false,
        cloudSyncable: false,
        isLocalDataUrl: true,
        error: 'Image is too large after compression. Try another photo.',
      };
    }
    return {
      valid: true,
      url: trimmed,
      cloudSyncable: false,
      isLocalDataUrl: true,
    };
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    return {
      valid: false,
      cloudSyncable: false,
      isLocalDataUrl: false,
      error: 'Enter a full image link starting with https://',
    };
  }

  if (trimmed.length > BLUEPRINT_LIMITS.artworkImageUrlMax) {
    return {
      valid: false,
      cloudSyncable: false,
      isLocalDataUrl: false,
      error: 'Image URL is too long to save (max 600 characters).',
    };
  }

  const safe = sanitizeHttpUrlForCloud(trimmed, BLUEPRINT_LIMITS.artworkImageUrlMax);
  if (!safe) {
    return {
      valid: false,
      cloudSyncable: false,
      isLocalDataUrl: false,
      error: 'Enter a valid public image URL without login credentials.',
    };
  }

  return {
    valid: true,
    url: safe,
    cloudSyncable: true,
    isLocalDataUrl: false,
  };
}

export interface MergeTracksResult {
  mergedIds: string[];
  addedIds: string[];
  skippedCount: number;
}

/**
 * Merges incoming track IDs into an existing playlist ID list while deduplicating
 * both exact IDs and same-recording `(normalized title, artist)` matches.
 */
export function mergeUniqueTrackIds(
  existingIds: string[],
  incomingIds: string[],
  trackById: Map<string, Track>
): MergeTracksResult {
  const seenIds = new Set<string>();
  const seenCores = new Set<string>();
  const mergedIds: string[] = [];

  for (const id of existingIds) {
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    mergedIds.push(id);
    const t = trackById.get(id);
    if (t) {
      const core = getCoreTrackKey(t);
      if (core && core !== '::') seenCores.add(core);
    }
  }

  const addedIds: string[] = [];
  let skippedCount = 0;

  for (const id of incomingIds) {
    if (!id) continue;
    if (seenIds.has(id)) {
      skippedCount += 1;
      continue;
    }
    const t = trackById.get(id);
    const core = t ? getCoreTrackKey(t) : '';
    if (core && core !== '::' && seenCores.has(core)) {
      skippedCount += 1;
      continue;
    }
    seenIds.add(id);
    if (core && core !== '::') seenCores.add(core);
    mergedIds.push(id);
    addedIds.push(id);
  }

  return { mergedIds, addedIds, skippedCount };
}

export interface PlaylistSourceSummary {
  id: string;
  name: string;
  description: string;
  origin: Playlist['origin'] | 'liked';
  artwork: ArtworkVariant;
  tracks: Track[];
  trackCount: number;
}

export function getOtherPlaylistSources(
  playlists: Playlist[],
  excludePlaylistId: string | undefined,
  trackById: Map<string, Track>,
  likedTrackIds?: Set<string>
): PlaylistSourceSummary[] {
  const sources: PlaylistSourceSummary[] = [];

  if (likedTrackIds && likedTrackIds.size > 0) {
    const likedTracks: Track[] = [];
    for (const id of likedTrackIds) {
      const t = trackById.get(id);
      if (t) likedTracks.push(t);
    }
    if (likedTracks.length > 0) {
      sources.push({
        id: '__liked__',
        name: 'Liked Songs',
        description: 'Tracks you hearted in Vesper',
        origin: 'liked',
        artwork: {
          palette: ['#231126', '#561f47', '#f06078'],
          motif: 'prism',
          monogram: '♥',
        },
        tracks: likedTracks,
        trackCount: likedTracks.length,
      });
    }
  }

  for (const pl of playlists) {
    if (excludePlaylistId && pl.id === excludePlaylistId) continue;
    const resolved = pl.trackIds
      .map((id) => trackById.get(id))
      .filter((t): t is Track => Boolean(t));
    if (resolved.length === 0) continue;
    sources.push({
      id: pl.id,
      name: pl.name,
      description: pl.description,
      origin: pl.origin,
      artwork: pl.artwork,
      tracks: resolved,
      trackCount: resolved.length,
    });
  }

  return sources;
}

export type SuggestionMatchReason =
  | 'Same artist'
  | 'Same genre'
  | 'Similar tempo'
  | 'Liked'
  | 'Popular';

export interface SmartTrackSuggestionItem {
  track: Track;
  reason: SuggestionMatchReason;
  score: number;
}

export function getSmartTrackSuggestionItems(params: {
  selectedIds: string[];
  allTracks: Track[];
  trackById: Map<string, Track>;
  likedTrackIds?: Set<string>;
  limit?: number;
  refreshOffset?: number;
}): SmartTrackSuggestionItem[] {
  const { selectedIds, allTracks, trackById, likedTrackIds, limit = 16, refreshOffset = 0 } = params;
  const excludedIds = new Set(selectedIds);
  const excludedCores = new Set<string>();
  const seedArtists = new Set<string>();
  const seedGenres = new Set<string>();
  const seedBpms: number[] = [];

  for (const id of selectedIds) {
    const t = trackById.get(id);
    if (!t) continue;
    const core = getCoreTrackKey(t);
    if (core && core !== '::') excludedCores.add(core);
    const aNorm = normalizeText(t.artist.split(',')[0].split('&')[0] || '');
    if (aNorm) seedArtists.add(aNorm);
    const gNorm = normalizeText(t.genre || '');
    if (gNorm && gNorm !== 'music' && gNorm !== 'local') seedGenres.add(gNorm);
    if (typeof t.bpm === 'number' && t.bpm > 40) seedBpms.push(t.bpm);
  }

  const avgBpm =
    seedBpms.length > 0 ? seedBpms.reduce((sum, n) => sum + n, 0) / seedBpms.length : null;

  const seenCores = new Set<string>(excludedCores);
  const scored: SmartTrackSuggestionItem[] = [];

  for (const track of allTracks) {
    if (!isCleanMusicTrack(track)) continue;
    if (excludedIds.has(track.id)) continue;
    const core = getCoreTrackKey(track);
    if (core && core !== '::' && seenCores.has(core)) continue;
    if (core && core !== '::') seenCores.add(core);

    let score = 0;
    let reason: SuggestionMatchReason = 'Popular';
    const artistKey = normalizeText(track.artist.split(',')[0].split('&')[0] || '');
    const genreKey = normalizeText(track.genre || '');
    const artistMatch = seedArtists.has(artistKey);
    const genreMatch = seedGenres.has(genreKey);
    let tempoMatch = false;

    if (artistMatch) score += 32;
    if (genreMatch) score += 20;
    if (avgBpm !== null && typeof track.bpm === 'number' && track.bpm > 40) {
      const diff = Math.abs(track.bpm - avgBpm);
      if (diff <= 10) {
        score += 16;
        tempoMatch = true;
      } else if (diff <= 20) {
        score += 8;
        tempoMatch = true;
      }
    }
    const isLiked = Boolean(likedTrackIds?.has(track.id));
    if (isLiked) score += 10;
    if (!track.isPreview) score += 6;
    if (track.artwork?.imageUrl) score += 3;
    if (track.plays > 0) score += Math.min(8, Math.log10(track.plays + 1) * 2.2);

    if (artistMatch) reason = 'Same artist';
    else if (genreMatch) reason = 'Same genre';
    else if (tempoMatch) reason = 'Similar tempo';
    else if (isLiked) reason = 'Liked';
    else reason = 'Popular';

    scored.push({ track, reason, score });
  }

  const sorted = scored.sort((a, b) => b.score - a.score);
  if (sorted.length <= limit || refreshOffset <= 0) {
    return sorted.slice(0, limit);
  }
  const poolSize = Math.min(sorted.length, Math.max(limit * 3, limit + 12));
  const pool = sorted.slice(0, poolSize);
  const start = (refreshOffset * Math.max(4, Math.floor(limit / 2))) % pool.length;
  const rotated: SmartTrackSuggestionItem[] = [];
  for (let i = 0; i < Math.min(limit, pool.length); i++) {
    rotated.push(pool[(start + i) % pool.length]);
  }
  return rotated;
}

export function getSmartTrackSuggestions(params: {
  selectedIds: string[];
  allTracks: Track[];
  trackById: Map<string, Track>;
  likedTrackIds?: Set<string>;
  limit?: number;
}): Track[] {
  return getSmartTrackSuggestionItems(params).map((entry) => entry.track);
}

export function computePlaylistDraftStats(
  trackIds: string[],
  trackById: Map<string, Track>
): { count: number; totalDurationSec: number; artistCount: number } {
  let totalDurationSec = 0;
  let count = 0;
  const artists = new Set<string>();

  for (const id of trackIds) {
    const t = trackById.get(id);
    if (!t) continue;
    count += 1;
    totalDurationSec += Number.isFinite(t.durationSec) ? Math.max(0, t.durationSec) : 0;
    const primaryArtist = normalizeText(t.artist.split(',')[0].split('&')[0] || '');
    if (primaryArtist) artists.add(primaryArtist);
  }

  return { count, totalDurationSec, artistCount: artists.size };
}

export function buildPlaylistDraftResult(params: {
  name: string;
  description: string;
  palette: [string, string, string];
  motif: ArtworkVariant['motif'];
  monogram: string;
  imageUrl?: string;
  useAutoCollage: boolean;
  trackIds: string[];
}): {
  name: string;
  description: string;
  artwork: ArtworkVariant;
  useAutoCollage: boolean;
  trackIds: string[];
} {
  const cleanName = params.name.trim().slice(0, BLUEPRINT_LIMITS.playlistNameMax);
  const cleanDescription = params.description.trim().slice(0, BLUEPRINT_LIMITS.playlistDescriptionMax);
  const cleanMonogram = sanitizePlaylistMonogram(params.monogram, cleanName);
  const cleanImageUrl = params.imageUrl?.trim() || undefined;
  const safeMotif: ArtworkVariant['motif'] = VALID_ARTWORK_MOTIFS.has(params.motif)
    ? params.motif
    : 'rings';

  return {
    name: cleanName,
    description: cleanDescription,
    artwork: {
      palette: params.palette,
      motif: safeMotif,
      monogram: cleanMonogram,
      ...(cleanImageUrl ? { imageUrl: cleanImageUrl } : {}),
    },
    useAutoCollage: cleanImageUrl ? false : params.useAutoCollage,
    trackIds: params.trackIds.slice(0, BLUEPRINT_LIMITS.playlistTrackIdsMax),
  };
}

/**
 * Downscales and compresses a user-selected image file into a crisp square JPEG
 * data URL suitable for local playlist covers (never exceeding localStorage caps).
 */
export async function resizeCoverImageFile(file: File, targetSize = 320): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Choose a valid image file (JPG, PNG, or WebP).');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode that image file.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable in this browser.');

    const srcMin = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - srcMin) / 2;
    const sy = (img.naturalHeight - srcMin) / 2;
    ctx.drawImage(img, sx, sy, srcMin, srcMin, 0, 0, targetSize, targetSize);

    let quality = 0.84;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    while (dataUrl.length > MAX_LOCAL_COVER_DATA_URL_LEN && quality > 0.4) {
      quality -= 0.12;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }
    const validation = validateCoverImageUrl(dataUrl);
    if (!validation.valid || !validation.url) {
      throw new Error(validation.error || 'Image is too large to save.');
    }
    return validation.url;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
