import type { ArtworkVariant, Playlist, Track } from '../types/music';
import { normalizeText } from './formatters';

export type OfflineSongsFilter = 'all' | 'full' | 'preview' | 'local';
export type OfflineSortBy = 'recent' | 'title' | 'artist' | 'size' | 'duration';

export interface OfflineStats {
  totalCount: number;
  fullCount: number;
  previewCount: number;
  localCount: number;
  totalBytes: number;
}

export interface OfflinePlaylistGroup {
  playlist: Playlist;
  savedCount: number;
  totalCount: number;
  totalBytes: number;
  tracks: Track[];
}

export interface OfflineArtistGroup {
  name: string;
  trackCount: number;
  totalBytes: number;
  artwork?: ArtworkVariant;
  tracks: Track[];
}

export interface OfflineAlbumGroup {
  key: string;
  title: string;
  artist: string;
  trackCount: number;
  totalBytes: number;
  artwork?: ArtworkVariant;
  tracks: Track[];
}

export interface OfflineLibraryGroups {
  playlists: OfflinePlaylistGroup[];
  artists: OfflineArtistGroup[];
  albums: OfflineAlbumGroup[];
}

export interface PlaylistOfflineSummary {
  totalCount: number;
  playableCount: number;
  cachedCount: number;
  availableOfflineCount: number;
  totalBytes: number;
  status: 'none' | 'partial' | 'full';
}

export interface PlaylistDownloadProgress {
  playlistId: string | null;
  running: boolean;
  done: number;
  total: number;
  savedCount: number;
  failedCount: number;
  currentTitle?: string;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function inferAudioExtension(mimeOrUrl?: string): string {
  const val = (mimeOrUrl || '').toLowerCase();
  if (val.includes('flac') || /\.flac(\?|$)/.test(val)) return 'flac';
  if (val.includes('wav') || /\.wav(\?|$)/.test(val)) return 'wav';
  if (val.includes('ogg') || val.includes('opus') || /\.(ogg|opus)(\?|$)/.test(val)) return 'ogg';
  if (val.includes('mp4') || val.includes('m4a') || val.includes('aac') || /\.(m4a|aac)(\?|$)/.test(val)) {
    return 'm4a';
  }
  return 'mp3';
}

export function sanitizeFilenameSegment(raw: string): string {
  return String(raw || '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

export function isPreviewOnlyTrack(
  track: Pick<Track, 'source' | 'isPreview' | 'durationSec' | 'offlineIsPreview'>
): boolean {
  if (track.offlineIsPreview) return true;
  if (track.isPreview) return true;
  if (track.source === 'preview') return true;
  if (track.source === 'deezer' && track.durationSec <= 35) return true;
  return false;
}

export function buildMergedOfflineTrack(existing: Track, saved: Track): Track {
  const upgradedFromPreview = isPreviewOnlyTrack(existing) && !saved.offlineIsPreview && !saved.isPreview;
  return {
    ...existing,
    playable: true,
    blobUrl: saved.blobUrl,
    offlineCached: true,
    offlineSizeBytes: saved.offlineSizeBytes,
    offlineIsPreview: saved.offlineIsPreview,
    offlineSavedAt: saved.offlineSavedAt ?? existing.offlineSavedAt,
    durationSec:
      saved.durationSec > 35 || upgradedFromPreview
        ? saved.durationSec
        : existing.durationSec,
    isPreview: upgradedFromPreview ? false : existing.isPreview,
    formatLabel:
      upgradedFromPreview && saved.formatLabel
        ? saved.formatLabel
        : existing.formatLabel,
    source:
      upgradedFromPreview && saved.source && saved.source !== 'deezer' && saved.source !== 'preview'
        ? saved.source
        : existing.source,
    artwork: saved.artwork?.imageUrl ? saved.artwork : existing.artwork,
  };
}

export function buildDownloadFilename(track: Pick<Track, 'title' | 'artist'>, ext = 'mp3'): string {
  const safeArtist = sanitizeFilenameSegment(track.artist) || 'Artist';
  const safeTitle = sanitizeFilenameSegment(track.title) || 'Track';
  const cleanExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp3';
  return `${safeArtist} - ${safeTitle}.${cleanExt}`;
}

export function isTrackAvailableOffline(track: Pick<Track, 'source' | 'blobUrl' | 'offlineCached'>): boolean {
  return Boolean(track.offlineCached || track.blobUrl);
}

export function isDirectDownloadableTrack(
  track: Pick<Track, 'source' | 'playable' | 'streamUrl' | 'blobUrl' | 'offlineCached'>
): boolean {
  if (track.blobUrl || track.offlineCached) return true;
  if (!track.playable || !track.streamUrl) return false;
  return (
    track.source === 'audius' ||
    track.source === 'jamendo' ||
    track.source === 'archive' ||
    track.source === 'openverse' ||
    track.source === 'ccmixter' ||
    track.source === 'deezer' ||
    track.source === 'preview'
  );
}

export function buildProxyDownloadUrl(streamUrl: string, filename: string): string {
  if (streamUrl.startsWith('/api/')) {
    return streamUrl;
  }
  const params = new URLSearchParams({
    url: streamUrl,
    filename,
  });
  return `/api/audio/download?${params.toString()}`;
}

/**
 * Determines whether playback should route directly to a local/IndexedDB HTMLAudio blob
 * rather than handing off to the online YouTube IFrame Player.
 */
export function shouldPlayOfflineBlob(
  track:
    | Pick<Track, 'source' | 'blobUrl' | 'offlineCached' | 'offlineIsPreview' | 'youtubeVideoId'>
    | null
    | undefined,
  effectiveOffline = false
): boolean {
  if (!track?.blobUrl) return false;
  if (effectiveOffline) return true;
  if (track.offlineIsPreview && track.source === 'youtube' && track.youtubeVideoId) {
    return false;
  }
  return true;
}

export function usesExternalYouTubePlayer(
  track:
    | Pick<Track, 'source' | 'blobUrl' | 'offlineCached' | 'offlineIsPreview' | 'youtubeVideoId'>
    | null
    | undefined,
  effectiveOffline = false
): boolean {
  return Boolean(track && track.source === 'youtube' && track.youtubeVideoId && !shouldPlayOfflineBlob(track, effectiveOffline));
}

export function isOfflinePlayableTrack(
  track: Pick<Track, 'source' | 'playable' | 'blobUrl' | 'offlineCached'> | null | undefined,
  effectiveOffline = false
): boolean {
  if (!track || !track.playable) return false;
  if (!effectiveOffline) return true;
  return isTrackAvailableOffline(track);
}

export function pickAdjacentOfflinePlayableTrack<
  T extends Pick<Track, 'id' | 'source' | 'playable' | 'blobUrl' | 'offlineCached'>,
>(
  queueTracks: T[],
  currentTrackId: string | null,
  direction: 'next' | 'prev',
  wrapAll = false,
  effectiveOffline = false
): T | null {
  if (queueTracks.length === 0) return null;
  const eligible = (t: T) => isOfflinePlayableTrack(t, effectiveOffline);
  const idx = currentTrackId ? queueTracks.findIndex((t) => t.id === currentTrackId) : -1;

  if (direction === 'next') {
    for (let i = Math.max(0, idx + 1); i < queueTracks.length; i += 1) {
      if (eligible(queueTracks[i])) return queueTracks[i];
    }
    if (wrapAll) {
      const end = idx >= 0 ? idx : queueTracks.length;
      for (let i = 0; i < end; i += 1) {
        if (eligible(queueTracks[i])) return queueTracks[i];
      }
      if (idx >= 0 && eligible(queueTracks[idx])) return queueTracks[idx];
    }
    return null;
  }

  const start = idx >= 0 ? idx - 1 : queueTracks.length - 1;
  for (let i = start; i >= 0; i -= 1) {
    if (eligible(queueTracks[i])) return queueTracks[i];
  }
  for (let i = queueTracks.length - 1; i > Math.max(-1, idx); i -= 1) {
    if (eligible(queueTracks[i])) return queueTracks[i];
  }
  if (idx >= 0 && eligible(queueTracks[idx])) return queueTracks[idx];
  return null;
}

export function getPlaylistOfflineSummary(
  trackIds: string[],
  trackById: Map<string, Track>
): PlaylistOfflineSummary {
  let totalCount = 0;
  let playableCount = 0;
  let cachedCount = 0;
  let availableOfflineCount = 0;
  let totalBytes = 0;

  for (const id of trackIds) {
    const t = trackById.get(id);
    if (!t) continue;
    totalCount += 1;
    if (t.playable) playableCount += 1;
    if (t.offlineCached) {
      cachedCount += 1;
      totalBytes += t.offlineSizeBytes ?? 0;
    }
    if (isTrackAvailableOffline(t)) {
      availableOfflineCount += 1;
    }
  }

  const status: PlaylistOfflineSummary['status'] =
    totalCount > 0 && availableOfflineCount === totalCount
      ? 'full'
      : availableOfflineCount > 0
      ? 'partial'
      : 'none';

  return {
    totalCount,
    playableCount,
    cachedCount,
    availableOfflineCount,
    totalBytes,
    status,
  };
}

const OFFLINE_SOURCE_BONUS: Record<string, number> = {
  audius: 28,
  jamendo: 24,
  archive: 22,
  openverse: 20,
  ccmixter: 18,
  deezer: 4,
  preview: 2,
};

function stripParens(raw: string): string {
  return String(raw || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenMatchRatio(needleRaw: string, haystackRaw: string): number {
  const needleTokens = normalizeText(needleRaw).split(' ').filter(Boolean);
  if (needleTokens.length === 0) return 0;
  const hayTokens = new Set(normalizeText(haystackRaw).split(' ').filter(Boolean));
  let hits = 0;
  for (const tok of needleTokens) {
    if (hayTokens.has(tok)) hits += 1;
    else if (tok.length >= 4) {
      for (const ht of hayTokens) {
        if (ht.includes(tok) || tok.includes(ht)) {
          hits += 0.7;
          break;
        }
      }
    }
  }
  return hits / needleTokens.length;
}

/**
 * Ranks direct-downloadable candidate streams for offline caching:
 * requires genuine title alignment, strictly favors full-length open
 * sources over 30s previews, and avoids downloading wrong songs on weak token hits.
 */
export function rankOfflineAudioCandidates(target: Track, candidates: Track[]): Track[] {
  const cleanTitle = stripParens(target.title);
  const normTargetTitle = normalizeText(cleanTitle || target.title);
  const primaryArtist = (target.artist || '').split(/\s*(?:,|&|;|\/|\bfeat\.?\b|\bft\.?\b)\s*/i)[0]?.trim() || target.artist;
  const normPrimaryArtist = normalizeText(primaryArtist);

  const scored: Array<{ track: Track; isFull: boolean; score: number }> = [];
  const seenUrls = new Set<string>();

  for (const cand of candidates) {
    if (!isDirectDownloadableTrack(cand) || !cand.streamUrl) continue;
    if (seenUrls.has(cand.streamUrl)) continue;
    seenUrls.add(cand.streamUrl);

    const candCleanTitle = stripParens(cand.title);
    const candNormTitle = normalizeText(candCleanTitle || cand.title);
    const candNormArtist = normalizeText(cand.artist);

    const titleExact = candNormTitle === normTargetTitle && normTargetTitle.length > 0;
    const titleRatio = tokenMatchRatio(cleanTitle || target.title, `${candCleanTitle} ${cand.title}`);
    const artistRatio = normPrimaryArtist
      ? tokenMatchRatio(primaryArtist, `${cand.artist} ${cand.title}`)
      : 0;
    const artistMatch =
      Boolean(normPrimaryArtist) &&
      (candNormArtist.includes(normPrimaryArtist) ||
        normPrimaryArtist.includes(candNormArtist) ||
        artistRatio >= 0.5);

    // Must actually match the song title (or exact multi-word title + artist)
    if (!titleExact && titleRatio < 0.6) continue;
    if (!titleExact && normPrimaryArtist && artistRatio < 0.4 && !artistMatch) continue;

    let score = titleRatio * 55;
    if (titleExact) score += 30;
    if (artistMatch) score += 28;
    else score += artistRatio * 18;

    score += OFFLINE_SOURCE_BONUS[cand.source] ?? 0;

    const isFull = !isPreviewOnlyTrack(cand) && (cand.durationSec === 0 || cand.durationSec > 45);
    if (isFull) {
      score += 36;
      const expectedDur = target.fullDurationSec || (target.durationSec > 45 ? target.durationSec : 0);
      if (expectedDur > 45 && cand.durationSec > 45) {
        const delta = Math.abs(expectedDur - cand.durationSec);
        if (delta <= 6) score += 16;
        else if (delta <= 20) score += 8;
        else if (delta > 120) score -= 12;
      }
    }

    if (/\b(karaoke|instrumental|tribute|cover|8d|slowed|reverb|nightcore|sped\s*up)\b/i.test(cand.title) &&
        !/\b(karaoke|instrumental|tribute|cover|8d|slowed|reverb|nightcore|sped\s*up)\b/i.test(target.title)) {
      score -= 35;
    }

    scored.push({ track: cand, isFull, score });
  }

  return scored
    .sort((a, b) => {
      if (a.isFull !== b.isFull) return a.isFull ? -1 : 1;
      return b.score - a.score;
    })
    .map((s) => s.track);
}

/**
 * Validates that a downloaded HTTP Content-Type is plausible audio (or binary stream),
 * rejecting HTML, JSON, XML, and plain-text error responses.
 */
export function isValidAudioContentType(contentType: string): boolean {
  const ct = String(contentType || '').toLowerCase().split(';')[0].trim();
  if (!ct) return true; // Missing content-type is checked via magic-byte prefix sniffing
  if (
    ct.includes('text/html') ||
    ct.includes('application/json') ||
    ct.includes('text/plain') ||
    ct.includes('application/xml') ||
    ct.includes('text/xml') ||
    ct.startsWith('image/')
  ) {
    return false;
  }
  return (
    ct.startsWith('audio/') ||
    ct === 'application/ogg' ||
    ct === 'application/flac' ||
    ct === 'application/octet-stream' ||
    ct === 'binary/octet-stream' ||
    ct === 'video/mp4'
  );
}

/**
 * Detects HTML, XML, or JSON error payloads returned inside a 200 OK blob body.
 */
export function looksLikeNonAudioPayloadStart(prefix: string): boolean {
  const trimmed = String(prefix || '').replace(/^\uFEFF/, '').trimStart().toLowerCase();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<?xml') ||
    trimmed.startsWith('<error') ||
    trimmed.startsWith('{"error"') ||
    trimmed.startsWith('{"message"') ||
    trimmed.startsWith('{ "error"')
  );
}

/**
 * Computes summary counts and storage size for offline-available tracks (cached + local files).
 */
export function getOfflineStats(tracks: Track[]): OfflineStats {
  let totalCount = 0;
  let fullCount = 0;
  let previewCount = 0;
  let localCount = 0;
  let totalBytes = 0;

  for (const t of tracks) {
    const isLocal = t.source === 'local';
    const isOffline = Boolean(t.offlineCached || t.blobUrl || isLocal);
    if (!isOffline) continue;
    totalCount += 1;
    totalBytes += t.offlineSizeBytes ?? 0;
    if (isLocal && !t.offlineCached) {
      localCount += 1;
    } else if (isPreviewOnlyTrack(t)) {
      previewCount += 1;
    } else {
      fullCount += 1;
    }
  }

  return { totalCount, fullCount, previewCount, localCount, totalBytes };
}

/**
 * Groups offline-available tracks into Playlists, Artists, and Albums for organized browsing.
 */
export function buildOfflineLibraryGroups(
  tracks: Track[],
  playlists: Playlist[]
): OfflineLibraryGroups {
  const offlineTracks = tracks.filter((t) => Boolean(t.offlineCached || t.blobUrl || t.source === 'local'));
  const offlineById = new Map(offlineTracks.map((t) => [t.id, t]));

  const playlistGroups: OfflinePlaylistGroup[] = [];
  for (const pl of playlists) {
    const seen = new Set<string>();
    const savedTracks: Track[] = [];
    let totalBytes = 0;
    for (const id of pl.trackIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const hit = offlineById.get(id);
      if (hit) {
        savedTracks.push(hit);
        totalBytes += hit.offlineSizeBytes ?? 0;
      }
    }
    if (savedTracks.length > 0) {
      playlistGroups.push({
        playlist: pl,
        savedCount: savedTracks.length,
        totalCount: seen.size || pl.trackIds.length,
        totalBytes,
        tracks: savedTracks,
      });
    }
  }
  playlistGroups.sort((a, b) => b.savedCount - a.savedCount || a.playlist.name.localeCompare(b.playlist.name));

  const artistMap = new Map<string, OfflineArtistGroup>();
  const albumMap = new Map<string, OfflineAlbumGroup>();

  for (const t of offlineTracks) {
    const primaryArtist = (t.artist || 'Unknown Artist')
      .split(/\s*(?:,|&|;|\/|\bfeat\.?\b|\bft\.?\b)\s*/i)[0]?.trim() || 'Unknown Artist';
    const artistKey = primaryArtist.toLowerCase();
    const existingArtist = artistMap.get(artistKey);
    if (existingArtist) {
      existingArtist.trackCount += 1;
      existingArtist.totalBytes += t.offlineSizeBytes ?? 0;
      existingArtist.tracks.push(t);
      if (!existingArtist.artwork?.imageUrl && t.artwork?.imageUrl) {
        existingArtist.artwork = t.artwork;
      }
    } else {
      artistMap.set(artistKey, {
        name: primaryArtist,
        trackCount: 1,
        totalBytes: t.offlineSizeBytes ?? 0,
        artwork: t.artwork,
        tracks: [t],
      });
    }

    const albumTitle = (t.album || 'Singles').trim() || 'Singles';
    const albumKey = `${albumTitle.toLowerCase()}::${artistKey}`;
    const existingAlbum = albumMap.get(albumKey);
    if (existingAlbum) {
      existingAlbum.trackCount += 1;
      existingAlbum.totalBytes += t.offlineSizeBytes ?? 0;
      existingAlbum.tracks.push(t);
      if (!existingAlbum.artwork?.imageUrl && t.artwork?.imageUrl) {
        existingAlbum.artwork = t.artwork;
      }
    } else {
      albumMap.set(albumKey, {
        key: albumKey,
        title: albumTitle,
        artist: primaryArtist,
        trackCount: 1,
        totalBytes: t.offlineSizeBytes ?? 0,
        artwork: t.artwork,
        tracks: [t],
      });
    }
  }

  const artists = Array.from(artistMap.values()).sort(
    (a, b) => b.trackCount - a.trackCount || a.name.localeCompare(b.name)
  );
  const albums = Array.from(albumMap.values()).sort(
    (a, b) => b.trackCount - a.trackCount || a.title.localeCompare(b.title)
  );

  return { playlists: playlistGroups, artists, albums };
}

/**
 * Filters and sorts offline-available songs by category (All / Full / Previews / Local),
 * free-text query, and sort criterion.
 */
export function filterAndSortOfflineTracks(
  tracks: Track[],
  options: {
    filter?: OfflineSongsFilter;
    sortBy?: OfflineSortBy;
    sortDir?: 'asc' | 'desc';
    query?: string;
  } = {}
): Track[] {
  const { filter = 'all', sortBy = 'recent', sortDir = sortBy === 'recent' || sortBy === 'size' ? 'desc' : 'asc', query = '' } = options;
  const q = normalizeText(query);

  const filtered = tracks.filter((t) => {
    const isLocal = t.source === 'local';
    if (!t.offlineCached && !t.blobUrl && !isLocal) return false;
    if (filter === 'local' && !isLocal) return false;
    if (filter === 'preview' && (isLocal || !isPreviewOnlyTrack(t))) return false;
    if (filter === 'full' && (isLocal && !t.offlineCached ? true : isPreviewOnlyTrack(t))) return false;
    if (q && !normalizeText(`${t.title} ${t.artist} ${t.album} ${t.genre} ${t.formatLabel}`).includes(q)) {
      return false;
    }
    return true;
  });

  const mult = sortDir === 'asc' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    switch (sortBy) {
      case 'recent': {
        const ta = a.offlineSavedAt || a.addedAt || '';
        const tb = b.offlineSavedAt || b.addedAt || '';
        const cmp = ta.localeCompare(tb);
        return cmp !== 0 ? cmp * mult : a.title.localeCompare(b.title);
      }
      case 'size': {
        const diff = (a.offlineSizeBytes ?? 0) - (b.offlineSizeBytes ?? 0);
        return diff !== 0 ? diff * mult : a.title.localeCompare(b.title);
      }
      case 'duration': {
        const diff = a.durationSec - b.durationSec;
        return diff !== 0 ? diff * mult : a.title.localeCompare(b.title);
      }
      case 'artist': {
        const cmp = a.artist.localeCompare(b.artist);
        return cmp !== 0 ? cmp * mult : a.title.localeCompare(b.title);
      }
      case 'title':
      default:
        return a.title.localeCompare(b.title) * mult;
    }
  });
}
