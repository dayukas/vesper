import type { AudioSourceType, Track } from '../types/music';

/** Format seconds into mm:ss or h:mm:ss with tabular-friendly zero padding. */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const secStr = secs.toString().padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${mins.toString().padStart(2, '0')}:${secStr}`;
  }
  return `${mins}:${secStr}`;
}

/** Format total duration of a list of tracks into concise readable prose. */
export function formatTotalDuration(tracks: Array<Pick<Track, 'durationSec' | 'isLive'>>): string {
  const totalSec = tracks.reduce((acc, t) => acc + (t.isLive ? 0 : Math.max(0, t.durationSec)), 0);
  if (totalSec === 0) return 'Live stream';
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.round((totalSec % 3600) / 60);
  if (hours > 0) {
    return mins > 0 ? `${hours} hr ${mins} min` : `${hours} hr`;
  }
  return `${Math.max(1, mins)} min`;
}

/** Short human-readable label for each audio source. */
export function getSourceLabel(source: AudioSourceType, playable = true): string {
  if (!playable && source === 'imported') return 'Metadata Only';
  switch (source) {
    case 'local':
      return 'Local';
    case 'youtube':
      return 'YouTube';
    case 'audius':
      return 'Audius';
    case 'jamendo':
      return 'Jamendo';
    case 'openverse':
      return 'Openverse';
    case 'ccmixter':
      return 'ccMixter';
    case 'archive':
      return 'Internet Archive';
    case 'deezer':
      return 'Deezer';
    case 'preview':
      return 'Preview';
    case 'radio':
      return 'Radio';
    case 'imported':
      return 'Metadata Only';
  }
}

/** Build a safe Spotify web URL for an unmatched track. */
export function getSpotifyWebUrl(track: Pick<Track, 'spotifyUri' | 'title' | 'artist'>): string {
  if (track.spotifyUri) {
    const parts = track.spotifyUri.split(':');
    if (parts.length === 3 && parts[0] === 'spotify' && parts[1] === 'track' && parts[2]) {
      return `https://open.spotify.com/track/${encodeURIComponent(parts[2])}`;
    }
  }
  const query = encodeURIComponent(`${track.artist} ${track.title}`.trim());
  return `https://open.spotify.com/search/${query}`;
}

/** Build a native Spotify URI for desktop app handoff. */
export function getSpotifyDeepUri(track: Pick<Track, 'spotifyUri' | 'title' | 'artist'>): string {
  if (track.spotifyUri && track.spotifyUri.startsWith('spotify:')) {
    return track.spotifyUri;
  }
  const query = encodeURIComponent(`${track.artist} ${track.title}`.trim());
  return `spotify:search:${query}`;
}

/** Normalize a string for case/punctuation-insensitive matching. */
export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\((feat\.?|ft\.?|remaster(?:ed)?|live|edit|version|bonus|mono|stereo)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(feat\.?|ft\.?)\b.*$/i, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Format large listener or play counts cleanly (e.g., 14.2K). */
export function formatCount(count: number): string {
  if (!Number.isFinite(count) || count < 0) return '0';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return Math.floor(count).toLocaleString('en-US');
}
