import type { ArtworkVariant, Playlist, Track } from '../types/music';
import { resolveApiUrl, shouldPreferDirectKeylessApi } from './apiBase';
import { matchesArtistName, splitArtistCredits } from './artistMatch';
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

export interface OfflineProviderOption {
  id: string;
  label: string;
  kind: 'full' | 'preview';
  tier: 1 | 2 | 3;
  /** True when the provider's API and audio CDN respond with CORS headers directly on desktop. */
  directDesktop: boolean;
}

/**
 * Strictly ordered best-first -> fallbacks -> optional 30s official previews.
 * Jamendo is strictly stream-only and never included here.
 */
export const OFFLINE_PROVIDER_OPTIONS: OfflineProviderOption[] = [
  { id: 'audius', label: 'Audius', kind: 'full', tier: 1, directDesktop: true },
  { id: 'hearthis', label: 'HearThis.at', kind: 'full', tier: 1, directDesktop: true },
  { id: 'fma', label: 'Free Music Archive', kind: 'full', tier: 2, directDesktop: true },
  { id: 'netlabels', label: 'Open Archive', kind: 'full', tier: 2, directDesktop: true },
  { id: 'archive', label: 'Internet Archive', kind: 'full', tier: 2, directDesktop: true },
  { id: 'phishin', label: 'Phish.in', kind: 'full', tier: 2, directDesktop: true },
  { id: 'openverse', label: 'Openverse', kind: 'full', tier: 2, directDesktop: true },
  { id: 'wikimedia', label: 'Wikimedia', kind: 'full', tier: 2, directDesktop: true },
  { id: 'ccmixter', label: 'ccMixter', kind: 'full', tier: 2, directDesktop: false },
  { id: 'itunes', label: 'iTunes (30s)', kind: 'preview', tier: 3, directDesktop: true },
  { id: 'deezer', label: 'Deezer (30s)', kind: 'preview', tier: 3, directDesktop: true },
];

export const OFFLINE_PROVIDER_LABELS: Record<string, string> = Object.fromEntries(
  OFFLINE_PROVIDER_OPTIONS.map((p) => [p.id, p.label.replace(/\s*\(30s\)$/, '')])
);

/**
 * Returns true if a URL points to a Jamendo-hosted audio CDN (stream-only, never offline).
 */
export function isJamendoHostedUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const host = new URL(String(raw)).hostname.toLowerCase();
    return host === 'jamendo.com' || host.endsWith('.jamendo.com');
  } catch {
    return /(?:^|\/)[^/]*\.?jamendo\.com(?:\/|\?|$)/i.test(String(raw));
  }
}

export interface ArchiveFileCandidate {
  name?: string;
  title?: string;
  length?: string | number;
  size?: string | number;
  format?: string;
}

const ARCHIVE_AUDIO_EXT_RE = /\.(mp3|ogg|oga|flac|m4a|wav)$/i;

function parseArchiveDurationSec(raw?: string | number): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return Math.round(raw);
  const str = String(raw || '').trim();
  if (!str) return 0;
  const num = Number(str);
  if (Number.isFinite(num) && num > 0) return Math.round(num);
  const parts = str.split(':').map((p) => Number(p));
  if (parts.length === 2 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
    return Math.round(parts[0] * 60 + parts[1]);
  }
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n) && n >= 0)) {
    return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  return 0;
}

/**
 * Picks the best matching playable audio file inside a multi-track Internet Archive item.
 * Favors query-token matches, standard track lengths (25s-12m), and MP3/OGG/FLAC formats
 * while avoiding tiny previews, duplicate VBR/64kbps derivatives, and hour-long dumps.
 */
export function pickBestArchiveAudioFileClient(
  files: ArchiveFileCandidate[],
  query: string
): { file: ArchiveFileCandidate; durationSec: number; ext: string } | null {
  const tokens = normalizeText(query)
    .split(/\s+/)
    .filter((t) => t.length >= 2);

  let best: { file: ArchiveFileCandidate; durationSec: number; ext: string; score: number } | null = null;

  for (const file of files) {
    const name = String(file?.name || '').trim();
    if (!name || !ARCHIVE_AUDIO_EXT_RE.test(name)) continue;
    const lowerName = name.toLowerCase();
    if (lowerName.includes('sample') || lowerName.includes('preview') || lowerName.includes('_64kb')) continue;

    const extMatch = name.match(ARCHIVE_AUDIO_EXT_RE);
    const ext = (extMatch?.[1] || 'MP3').toUpperCase().replace('OGA', 'OGG');
    const durationSec = parseArchiveDurationSec(file.length);
    if (durationSec > 0 && durationSec < 25) continue;

    const label = normalizeText(`${file.title || ''} ${name.replace(/[._-]+/g, ' ')}`);
    let score = 0;
    for (const tok of tokens) {
      if (label.includes(tok)) score += 12;
    }

    // Prefer reasonable single-song durations over giant multi-hour recordings
    if (durationSec >= 90 && durationSec <= 540) score += 8;
    else if (durationSec > 540 && durationSec <= 780) score += 3;
    else if (durationSec > 1800) score -= 10;

    // Prefer widely supported MP3 / M4A / OGG for instant browser & desktop playback
    if (ext === 'MP3') score += 5;
    else if (ext === 'M4A' || ext === 'OGG') score += 3;
    else if (ext === 'FLAC') score += 2;

    // Penalize overly large lossless dumps unless matched
    const sizeBytes = Number(file.size || 0);
    if (sizeBytes > 120 * 1024 * 1024) score -= 6;
    if (lowerName.includes('vbr mp3') || String(file.format || '').toLowerCase().includes('vbr mp3')) {
      score += 2;
    }

    if (!best || score > best.score) {
      best = { file, durationSec, ext, score };
    }
  }

  return best ? { file: best.file, durationSec: best.durationSec, ext: best.ext } : null;
}

const PROVIDER_TIER_MAP = new Map<string, 1 | 2 | 3>(
  OFFLINE_PROVIDER_OPTIONS.map((p) => [p.id, p.tier])
);

export function getProviderTier(providerKey: string): 1 | 2 | 3 {
  return PROVIDER_TIER_MAP.get(providerKey) ?? (providerKey === 'preview' || providerKey === 'deezer' || providerKey === 'itunes' ? 3 : 2);
}

export function getProviderTierLabel(providerKey: string): string {
  const tier = getProviderTier(providerKey);
  if (tier === 1) return 'Best Source';
  if (tier === 3) return '30s Preview';
  return 'Fallback';
}

export function getTrackProviderKey(track: Pick<Track, 'id' | 'source'>): string {
  if (track.id.startsWith('wiki-')) return 'wikimedia';
  if (track.id.startsWith('arc-phish-')) return 'phishin';
  if (track.id.startsWith('nl-')) return 'netlabels';
  if (track.id.startsWith('fma-')) return 'fma';
  if (track.id.startsWith('itv-')) return 'itunes';
  return track.source;
}

export interface PlaylistOfflineSummary {
  totalCount: number;
  playableCount: number;
  cachedCount: number;
  availableOfflineCount: number;
  fullOfflineCount: number;
  previewOfflineCount: number;
  totalBytes: number;
  status: 'none' | 'partial' | 'previews' | 'full';
}

export interface PlaylistDownloadProgress {
  playlistId: string | null;
  running: boolean;
  done: number;
  total: number;
  savedCount: number;
  previewCount?: number;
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
  if (
    val.includes('mp4') ||
    val.includes('m4a') ||
    val.includes('m4p') ||
    val.includes('aac') ||
    /\.(m4a|m4p|aac)(\?|$)/.test(val)
  ) {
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
  const replacedSavedCopy = Boolean(
    saved.offlineSavedAt &&
    existing.offlineSavedAt &&
    saved.offlineSavedAt !== existing.offlineSavedAt
  );
  const shouldUpdateProvider =
    (upgradedFromPreview || replacedSavedCopy) &&
    Boolean(saved.source) &&
    saved.source !== 'deezer' &&
    saved.source !== 'preview' &&
    !saved.offlineIsPreview;
  const shouldUpdateFormat = (upgradedFromPreview || replacedSavedCopy) && Boolean(saved.formatLabel);
  return {
    ...existing,
    playable: true,
    blobUrl: saved.blobUrl,
    offlineCached: true,
    offlineSizeBytes: saved.offlineSizeBytes,
    offlineIsPreview: saved.offlineIsPreview,
    offlineSavedAt: saved.offlineSavedAt ?? existing.offlineSavedAt,
    fullDurationSec: existing.fullDurationSec ?? saved.fullDurationSec,
    durationSec:
      saved.durationSec > 35 || upgradedFromPreview
        ? saved.durationSec
        : existing.durationSec,
    isPreview: upgradedFromPreview
      ? false
      : replacedSavedCopy && saved.offlineIsPreview
      ? true
      : existing.isPreview,
    formatLabel: shouldUpdateFormat
      ? saved.formatLabel
      : existing.formatLabel,
    source: shouldUpdateProvider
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
  if (track.source === 'jamendo' || isJamendoHostedUrl(track.streamUrl)) return false;
  if (track.source === 'local') {
    return /^https:\/\//i.test(track.streamUrl.trim());
  }
  const sourceKey = String(track.source);
  return (
    sourceKey === 'audius' ||
    sourceKey === 'hearthis' ||
    sourceKey === 'archive' ||
    sourceKey === 'fma' ||
    sourceKey === 'openverse' ||
    sourceKey === 'ccmixter' ||
    sourceKey === 'wikimedia' ||
    sourceKey === 'phishin' ||
    sourceKey === 'itunes' ||
    sourceKey === 'deezer' ||
    sourceKey === 'preview'
  );
}

export function buildProxyDownloadUrl(streamUrl: string, filename: string): string {
  if (streamUrl.startsWith('/api/')) {
    return resolveApiUrl(streamUrl);
  }
  const params = new URLSearchParams({
    url: streamUrl,
    filename,
  });
  return resolveApiUrl(`/api/audio/download?${params.toString()}`);
}

/**
 * Returns ordered audio download URLs for a track stream.
 * - In Tauri desktop (or any static SPA host with no live `/api/*` backend), returns the
 *   direct HTTPS stream URL so downloads never hit a static `200 text/html` fallback page.
 * - When a live JSON backend is active, tries the server proxy first (handling CORS-restricted
 *   CDNs) and falls back to the direct HTTPS URL if the proxy fails transiently.
 */
export function buildAudioDownloadAttemptUrls(
  streamUrl: string,
  filename: string,
  options?: { preferDirect?: boolean }
): string[] {
  const clean = String(streamUrl || '').trim();
  if (!clean) return [];
  const preferDirect =
    options?.preferDirect !== undefined ? options.preferDirect : shouldPreferDirectKeylessApi();

  if (clean.startsWith('blob:') || clean.startsWith('data:')) {
    return [clean];
  }
  if (clean.startsWith('/api/')) {
    return preferDirect ? [] : [resolveApiUrl(clean)];
  }
  if (!/^https:\/\//i.test(clean)) {
    return [];
  }
  if (preferDirect) {
    return [clean];
  }
  const proxyUrl = buildProxyDownloadUrl(clean, filename);
  return proxyUrl !== clean ? [proxyUrl, clean] : [clean];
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
  let fullOfflineCount = 0;
  let previewOfflineCount = 0;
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
      if (t.source === 'local' && !t.offlineCached) {
        fullOfflineCount += 1;
      } else if (isPreviewOnlyTrack(t)) {
        previewOfflineCount += 1;
      } else {
        fullOfflineCount += 1;
      }
    }
  }

  const status: PlaylistOfflineSummary['status'] =
    totalCount > 0 && availableOfflineCount === totalCount && previewOfflineCount === 0
      ? 'full'
      : totalCount > 0 && availableOfflineCount === totalCount && previewOfflineCount > 0
      ? 'previews'
      : availableOfflineCount > 0
      ? 'partial'
      : 'none';

  return {
    totalCount,
    playableCount,
    cachedCount,
    availableOfflineCount,
    fullOfflineCount,
    previewOfflineCount,
    totalBytes,
    status,
  };
}

const OFFLINE_SOURCE_BONUS: Record<string, number> = {
  audius: 42,
  hearthis: 38,
  fma: 24,
  archive: 20,
  phishin: 18,
  openverse: 16,
  ccmixter: 14,
  wikimedia: 12,
  itunes: 6,
  deezer: 4,
  preview: 4,
};

const GENERIC_UPLOADER_ARTISTS = new Set([
  'unknown artist',
  'independent artist',
  'hearthis artist',
  'jamendo artist',
  'ccmixter artist',
  'internet archive',
  'free music archive',
  'wikimedia commons',
  'creative commons',
  'public domain',
  'various artists',
  'various',
  'artist',
  'spotify metadata',
]);

const HARD_JUNK_VARIANT_RE =
  /\b(karaoke|instrumental|tribute|parody|cover|reaction|tutorial|lesson|type\s*beat|free\s*beat|ringtone|8d|slowed|reverb|nightcore|sped\s*up|acapella|a\s*cappella|backing\s*track|soundalike|made\s*famous\s*by|in\s*the\s*style\s*of|midi|lo[\s-]*fi|unplugged|piano\s*(?:cover|version)|guitar\s*(?:cover|version)|violin|saxophone|sax\s*cover|orchestral|choir|bass\s*boosted|chopped|screwed|pitched|phonk|chipmunk)\b/i;

const EDIT_VARIANT_RE =
  /(?:\b(?:remix|mashup|bootleg|megamix|dj\s*mix|live\s+(?:at|from|in|session)|extended(?:\s+mix|\s+version|\s+edit)?|club\s*mix|12\s*inch|dub\s*mix|rework|remake|vip\s*mix|vip|flip|pudding\s*mix|acoustic(?:\s+version)?|radio\s*edit|demo(?:\s+version)?|stripped|single\s*mix|long\s*version|short\s*edit)\b|\b12\s*")/i;

function stripParens(raw: string): string {
  return String(raw || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+(?:feat\.?|ft\.?)\s+.+$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isGenericUploaderArtist(raw: string): boolean {
  const norm = normalizeText(raw);
  return !norm || GENERIC_UPLOADER_ARTISTS.has(norm);
}

function extractLeadingArtistTitle(rawTitle: string): { prefixArtist: string; remainderTitle: string } | null {
  const m = String(rawTitle || '').match(/^([^—–-]{2,48}?)\s+[—–-]\s+(.+)$/);
  if (!m) return null;
  const left = m[1].trim();
  const right = m[2].trim();
  if (left.length < 2 || right.length < 2) return null;
  return { prefixArtist: left, remainderTitle: right };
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
 * Returns the expected full-length studio duration (in seconds) of a track,
 * ignoring 30s preview clip lengths when full metadata is present.
 */
export function getExpectedFullDurationSec(track: Pick<Track, 'durationSec' | 'fullDurationSec' | 'source' | 'isPreview' | 'offlineIsPreview' | 'formatLabel'>): number {
  if (track.fullDurationSec && track.fullDurationSec > 45) {
    return Math.round(track.fullDurationSec);
  }
  if (track.durationSec > 45 && !isPreviewOnlyTrack(track as Track)) {
    return Math.round(track.durationSec);
  }
  return 0;
}

/**
 * Computes the maximum allowed duration drift (in seconds) between expected and actual audio.
 * Strict mode rejects extended edits, wrong versions, and remixes (e.g. 5:17 vs 4:22 or 6:45 vs 4:58).
 */
export function getAllowedDurationDeltaSec(expectedSec: number, strictMatch = true): number {
  if (!Number.isFinite(expectedSec) || expectedSec <= 45) return Infinity;
  if (strictMatch) {
    return Math.max(12, Math.min(25, Math.round(expectedSec * 0.12)));
  }
  return Math.max(25, Math.min(40, Math.round(expectedSec * 0.22)));
}

/**
 * Validates measured audio duration after downloading so mislabeled uploads
 * (or silent 30s preview substitutions) are rejected before caching.
 */
export function isAudioDurationAcceptable(
  measuredSec: number | null,
  expectedSec: number,
  options: { isPreview?: boolean; strictMatch?: boolean } = {}
): { ok: boolean; reason?: string; deltaSec?: number } {
  if (measuredSec === null || !Number.isFinite(measuredSec) || measuredSec <= 0) {
    return { ok: true };
  }
  const { isPreview = false, strictMatch = true } = options;
  if (!isPreview && expectedSec > 45 && measuredSec <= 35) {
    return {
      ok: false,
      reason: `Downloaded clip was only ${Math.round(measuredSec)}s instead of full track.`,
      deltaSec: Math.round(measuredSec - expectedSec),
    };
  }
  if (!isPreview && expectedSec > 45) {
    const delta = Math.abs(measuredSec - expectedSec);
    const maxDelta = getAllowedDurationDeltaSec(expectedSec, strictMatch);
    if (delta > maxDelta) {
      const signed = Math.round(measuredSec - expectedSec);
      return {
        ok: false,
        reason: `Length mismatch (${signed > 0 ? `+${signed}s` : `${signed}s`} vs expected track length).`,
        deltaSec: signed,
      };
    }
    return { ok: true, deltaSec: Math.round(measuredSec - expectedSec) };
  }
  return { ok: true };
}

/**
 * Flags a saved offline track whose stored duration strongly diverges from its known
 * fullDurationSec metadata (for example, a previously cached extended/wrong version).
 */
export function isSavedTrackDurationMismatch(track: Track): { mismatch: boolean; deltaSec: number | null } {
  if (!track.offlineCached || isPreviewOnlyTrack(track)) {
    return { mismatch: false, deltaSec: null };
  }
  if (!track.fullDurationSec || track.fullDurationSec <= 45 || track.durationSec <= 45) {
    return { mismatch: false, deltaSec: null };
  }
  const delta = Math.round(track.durationSec - track.fullDurationSec);
  const maxDelta = getAllowedDurationDeltaSec(track.fullDurationSec, true);
  return {
    mismatch: Math.abs(delta) > maxDelta,
    deltaSec: delta,
  };
}

export interface OfflineRankOptions {
  allowPreviewFallback?: boolean;
  quality?: 'best' | 'standard';
  disabledProviders?: string[];
  relaxed?: boolean;
  strictMatch?: boolean;
}

export interface OfflineCandidateEvaluation {
  accepted: boolean;
  isFull: boolean;
  tier: 1 | 2 | 3;
  score: number;
  matchPercent: number;
  matchLabel: 'Exact Match' | 'Strong Match' | 'Possible Match' | 'Mismatch';
  providerKey: string;
  durationDeltaSec?: number | null;
  rejectReason?: string;
}

/**
 * Evaluates a single downloadable candidate against a target track using strict
 * symmetric title matching, mandatory artist verification (never bypassed by exact titles),
 * variant/junk rejection, duration sanity checks, and best-first provider tiers.
 */
export function evaluateOfflineCandidate(
  target: Track,
  cand: Track,
  options: OfflineRankOptions = {}
): OfflineCandidateEvaluation {
  const {
    allowPreviewFallback = true,
    quality = 'best',
    disabledProviders = [],
    relaxed = false,
    strictMatch = true,
  } = options;

  const providerKey = getTrackProviderKey(cand);
  const tier = getProviderTier(providerKey);
  const disabledSet = new Set(disabledProviders);

  const reject = (rejectReason?: string, durationDeltaSec?: number | null): OfflineCandidateEvaluation => ({
    accepted: false,
    isFull: false,
    tier,
    score: -1,
    matchPercent: 0,
    matchLabel: 'Mismatch',
    providerKey,
    durationDeltaSec,
    rejectReason,
  });

  if (!isDirectDownloadableTrack(cand) || !cand.streamUrl) return reject('No direct stream');
  if (disabledSet.has(providerKey) || disabledSet.has(cand.source)) return reject('Provider disabled');

  const candIsPreview = isPreviewOnlyTrack(cand);
  if (!allowPreviewFallback && candIsPreview) return reject('Preview disabled');

  // Reject ultra-short non-preview clips
  if (!candIsPreview && cand.durationSec > 0 && cand.durationSec < 45) return reject('Too short');

  // Strict junk / variant guard (unless target title/album intentionally contains the same tag)
  const targetMetaText = `${target.title} ${target.album || ''}`;
  const candMetaText = `${cand.title} ${cand.album || ''}`;
  const targetNormMeta = targetMetaText.toLowerCase();
  const hasTagInTarget = (token: string): boolean => {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const leadBoundary = /^[a-z0-9]/i.test(token) ? '\\b' : '';
    const trailBoundary = /[a-z0-9]$/i.test(token) ? '\\b' : '';
    return new RegExp(`${leadBoundary}${escaped}${trailBoundary}`, 'i').test(targetNormMeta);
  };
  const findDisallowedTag = (re: RegExp, text: string): string | null => {
    const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
    const gRe = new RegExp(re.source, flags);
    let m: RegExpExecArray | null;
    while ((m = gRe.exec(text)) !== null) {
      const token = (m[0] || '').trim().toLowerCase();
      if (token && !hasTagInTarget(token)) {
        return token;
      }
    }
    return null;
  };

  const disallowedJunk = findDisallowedTag(HARD_JUNK_VARIANT_RE, candMetaText);
  if (disallowedJunk) {
    return reject(`Variant excluded (${disallowedJunk})`);
  }
  if (!relaxed && strictMatch) {
    const disallowedEdit = findDisallowedTag(EDIT_VARIANT_RE, cand.title);
    if (disallowedEdit) {
      return reject(`Different version (${disallowedEdit})`);
    }
  }

  const targetArtists = splitArtistCredits(target.artist).filter((a) => !isGenericUploaderArtist(a));
  const fallbackPrimaryArtist =
    (target.artist || '').split(/\s*(?:,|&|;|\/|\bfeat\.?\b|\bft\.?\b)\s*/i)[0]?.trim() || '';
  const allTargetArtists =
    targetArtists.length > 0
      ? targetArtists
      : !isGenericUploaderArtist(fallbackPrimaryArtist) && fallbackPrimaryArtist
      ? [fallbackPrimaryArtist]
      : [];

  // Check if candidate title embeds "<Artist> - <SongTitle>"
  const prefixSplit = extractLeadingArtistTitle(cand.title);
  const embeddedArtistInPrefix =
    Boolean(prefixSplit) &&
    allTargetArtists.some((ta) => matchesArtistName(prefixSplit!.prefixArtist, ta));

  const targetCleanTitle = stripParens(target.title) || target.title;
  const normTargetTitle = normalizeText(targetCleanTitle);
  const effectiveCandTitle = embeddedArtistInPrefix && prefixSplit
    ? prefixSplit.remainderTitle
    : cand.title;
  const candCleanTitle = stripParens(effectiveCandTitle) || effectiveCandTitle;
  const candNormTitle = normalizeText(candCleanTitle);

  if (!normTargetTitle || !candNormTitle) return reject('Missing title');

  const titleExact = candNormTitle === normTargetTitle;
  const titleForward = tokenMatchRatio(targetCleanTitle, candCleanTitle);
  const titleReverse = tokenMatchRatio(candCleanTitle, targetCleanTitle);

  if (!relaxed) {
    if (!titleExact && (titleForward < 0.72 || titleReverse < 0.5)) {
      return reject('Title mismatch');
    }
  } else {
    if (!titleExact && titleForward < 0.45) {
      return reject('Title mismatch');
    }
  }

  // Mandatory strict artist verification (never skipped even when titleExact is true)
  const candHasNamedArtist = !isGenericUploaderArtist(cand.artist);
  let artistMatched = false;
  let artistScore = 0;

  if (allTargetArtists.length === 0) {
    artistMatched = true;
    artistScore = 20;
  } else {
    if (candHasNamedArtist && allTargetArtists.some((ta) => matchesArtistName(cand.artist, ta))) {
      artistMatched = true;
      artistScore = 36;
    } else if (candHasNamedArtist) {
      const compactCandArtist = normalizeText(cand.artist).replace(/\s+/g, '');
      const bestTokenArtistRatio = Math.max(
        ...allTargetArtists.map((ta) => {
          const compactTarget = normalizeText(ta).replace(/\s+/g, '');
          if (compactTarget.length >= 4 && compactCandArtist === compactTarget) return 1;
          const fwd = tokenMatchRatio(ta, cand.artist);
          const rev = tokenMatchRatio(cand.artist, ta);
          return fwd >= 0.75 && rev >= 0.65 ? Math.min(fwd, rev) : 0;
        })
      );
      if (bestTokenArtistRatio >= 0.75) {
        artistMatched = true;
        artistScore = Math.round(30 * bestTokenArtistRatio);
      }
    }

    if (!artistMatched && embeddedArtistInPrefix) {
      artistMatched = true;
      artistScore = candHasNamedArtist ? 24 : 30;
    }

    if (!artistMatched && !relaxed) {
      return reject('Artist mismatch');
    }
    if (!artistMatched && relaxed && (!titleExact || candHasNamedArtist)) {
      return reject('Artist mismatch');
    }
  }

  // Strict duration sanity check on full tracks
  const isFull = !candIsPreview && (cand.durationSec === 0 || cand.durationSec > 45);
  const expectedDur = getExpectedFullDurationSec(target);

  let durationScore = 0;
  let durationDeltaSec: number | null = null;
  if (isFull && expectedDur > 45 && cand.durationSec > 45) {
    durationDeltaSec = Math.round(cand.durationSec - expectedDur);
    const delta = Math.abs(durationDeltaSec);
    const maxDelta = getAllowedDurationDeltaSec(expectedDur, strictMatch);
    if (!relaxed && delta > maxDelta) {
      return reject(
        `Length mismatch (${durationDeltaSec > 0 ? `+${durationDeltaSec}s` : `${durationDeltaSec}s`})`,
        durationDeltaSec
      );
    }
    if (delta <= 4) durationScore = 26;
    else if (delta <= 10) durationScore = 18;
    else if (delta <= 18) durationScore = 8;
    else if (delta <= 30) durationScore = -8;
    else durationScore = -28;
  } else if (isFull && cand.durationSec >= 90 && cand.durationSec <= 480) {
    durationScore = 6;
  }

  let score = titleForward * 40 + titleReverse * 18 + artistScore + durationScore;
  if (titleExact) score += 28;
  score += OFFLINE_SOURCE_BONUS[providerKey] ?? OFFLINE_SOURCE_BONUS[cand.source] ?? 0;

  const ext = inferAudioExtension(cand.streamUrl || cand.formatLabel);
  if (quality === 'best') {
    if (ext === 'flac' || ext === 'wav' || ext === 'm4a' || /320/.test(cand.formatLabel || '')) {
      score += 6;
    }
  } else {
    if (ext === 'mp3' || ext === 'm4a' || ext === 'ogg') score += 6;
    if (ext === 'flac' || ext === 'wav') score -= 6;
  }

  // Compute human-readable match accuracy % (independent of provider tier bonus)
  const rawMatchRatio =
    (titleExact ? 0.5 : Math.min(0.45, titleForward * 0.28 + titleReverse * 0.17)) +
    (artistMatched ? Math.min(0.35, (artistScore / 36) * 0.35) : 0) +
    (durationScore >= 18 ? 0.15 : durationScore >= 6 ? 0.11 : durationScore >= 0 ? 0.06 : -0.18);
  let matchPercent = Math.max(32, Math.min(99, Math.round(rawMatchRatio * 100)));
  if (durationDeltaSec !== null && Math.abs(durationDeltaSec) > 25) {
    matchPercent = Math.min(matchPercent, 62);
  } else if (durationDeltaSec !== null && Math.abs(durationDeltaSec) > 15) {
    matchPercent = Math.min(matchPercent, 79);
  }
  const matchLabel: OfflineCandidateEvaluation['matchLabel'] =
    matchPercent >= 88 ? 'Exact Match' : matchPercent >= 74 ? 'Strong Match' : 'Possible Match';

  return {
    accepted: true,
    isFull,
    tier,
    score,
    matchPercent,
    matchLabel,
    providerKey,
    durationDeltaSec,
  };
}

/**
 * Ranks direct-downloadable candidate streams for offline caching:
 * strictly enforces accurate song/artist/duration matching, puts Full Audio above
 * 30s previews, orders verified providers Best-First -> Fallbacks -> Official Previews,
 * and respects user quality/provider preferences.
 */
export function rankOfflineAudioCandidates(
  target: Track,
  candidates: Track[],
  options: OfflineRankOptions = {}
): Track[] {
  const scored: Array<{ track: Track; evalRes: OfflineCandidateEvaluation }> = [];
  const seenUrls = new Set<string>();

  for (const cand of candidates) {
    if (!cand.streamUrl || seenUrls.has(cand.streamUrl)) continue;
    const evalRes = evaluateOfflineCandidate(target, cand, options);
    if (!evalRes.accepted) continue;
    seenUrls.add(cand.streamUrl);
    scored.push({ track: cand, evalRes });
  }

  return scored
    .sort((a, b) => {
      if (a.evalRes.isFull !== b.evalRes.isFull) return a.evalRes.isFull ? -1 : 1;
      if (a.evalRes.tier !== b.evalRes.tier) return a.evalRes.tier - b.evalRes.tier;
      return b.evalRes.score - a.evalRes.score;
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
