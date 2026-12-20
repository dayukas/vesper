import type { Track } from '../types/music';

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
