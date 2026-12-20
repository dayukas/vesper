import type { Track } from '../types/music';
import { normalizeText } from './formatters';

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
