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
    case 'hearthis':
      return 'HearThis.at';
    case 'jamendo':
      return 'Jamendo';
    case 'openverse':
      return 'Openverse';
    case 'ccmixter':
      return 'ccMixter';
    case 'archive':
      return 'Internet Archive';
    case 'fma':
      return 'FMA';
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
    .replace(/['’`´]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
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

/**
 * Upgrade small CDN thumbnail URLs (YouTube Music, iTunes, Deezer) to crisp square covers.
 * Preserves the original URL if it does not match a known safe CDN pattern.
 */
export function upgradeArtworkUrl(rawUrl?: string, targetPx = 500): string | undefined {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('https://')) return trimmed;

  // Canonical 3-bucket sizing (like Spotify/Apple Music) so the exact same URL
  // is shared across browser HTTP cache and Service Worker cache everywhere:
  //   <= 300px -> 250 (rows, mini avatars, side circles)
  //   <= 700px -> 500 (cards, player bar, right panel, heroes)
  //   >  700px -> 1000 (full-bleed artist banners)
  const requested = Math.max(120, Math.round(targetPx));
  const size = requested > 700 ? 1000 : requested > 300 ? 500 : 250;

  // YouTube Music / Google user content square thumbnails (=w60-h60, =w120-h120, =s120)
  if (/^https:\/\/(?:yt3|lh3)\.googleusercontent\.com\//i.test(trimmed)) {
    if (/=w\d+-h\d+/i.test(trimmed)) {
      return trimmed.replace(/=w\d+-h\d+([^&]*)$/i, `=w${size}-h${size}$1`);
    }
    if (/=s\d+/i.test(trimmed)) {
      return trimmed.replace(/=s\d+([^&]*)$/i, `=s${size}$1`);
    }
  }

  // Apple / iTunes album art (60x60bb / 100x100bb -> canonical 250/500/1000)
  if (/^https:\/\/is\d+-ssl\.mzstatic\.com\//i.test(trimmed)) {
    return trimmed.replace(/\/\d+x\d+bb(\.[a-z]+)$/i, `/${size}x${size}bb$1`);
  }

  // Deezer CDN covers & artist portraits only serve fixed dimensions (250, 500, 1000)
  if (/^https:\/\/(?:e-cdns-images|cdn-images)\.dzcdn\.net\//i.test(trimmed)) {
    return trimmed.replace(/\/\d+x\d+-000000-/i, `/${size}x${size}-000000-`);
  }

  // YouTube video thumbnails: avoid tiny default.jpg
  if (/^https:\/\/i\.ytimg\.com\/vi\/[^/]+\/default\.jpg/i.test(trimmed)) {
    return trimmed.replace(/\/default\.jpg/i, '/hqdefault.jpg');
  }

  return trimmed;
}

/**
 * Strip ugly upload noise from track titles (e.g. "[Official Video]", "(Lyrics)", "| HQ")
 * while keeping meaningful edition tags like "(Remix)", "(Live)", or "(feat. ...)".
 */
export function formatDisplayTitle(rawTitle: string, artist?: string): string {
  if (!rawTitle) return 'Untitled Track';
  let cleaned = rawTitle
    // Drop trailing pipe metadata ("Song Name | Official Video | Album")
    .replace(/\s*\|\s*(?:official|lyrics?|audio|video|hd|hq|4k|8k|visualizer|music\s*video|full\s*song|topic).*$/i, '')
    // Strip common upload noise in parens or brackets
    .replace(
      /\s*[\(\[]\s*(?:official\s*(?:music\s*|lyric(?:s)?\s*|hd\s*|4k\s*|audio\s*)?(?:video|audio|visualizer|mv|m\/v|version)|lyric(?:s)?\s*(?:video)?|audio\s*(?:only)?|full\s*(?:audio|song|track|album)|music\s*video|visualizer|hd|4k|hq|8k|explicit|clean\s*audio|prod\.?\s*(?:by\s+)?[^\)\]]+|out\s*now|free\s*download)\s*[\)\]]/gi,
      ''
    )
    // Strip bare trailing "- Official Video" / "- Official Lyric Video" / "- Lyrics" / "- Visualizer"
    .replace(
      /\s+[-—–]\s+(?:official\s*(?:music\s*|lyric(?:s)?\s*|audio\s*)?(?:video|audio|visualizer|mv|m\/v)|lyric(?:s)?\s*video|visualizer|audio|mv)\s*$/i,
      ''
    )
    // Strip bare trailing upload noise with no separator (e.g. "SONG VISUALIZER" or "Song Official Lyric Video")
    .replace(
      /\s+(?:official\s+(?:music\s*|lyric(?:s)?\s*|audio\s*)?(?:video|audio|visualizer|mv|m\/v)|lyric(?:s)?\s*video|visualizer)\s*$/i,
      ''
    )
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Remove redundant leading "Artist - " prefix when artist matches
  if (artist) {
    const cleanArtist = formatDisplayArtist(artist);
    const dashMatch = cleaned.match(/^([^—–-]+?)\s+[—–-]\s+(.+)$/);
    if (dashMatch && cleanArtist) {
      const left = dashMatch[1].trim().toLowerCase();
      const right = dashMatch[2].trim();
      if (right.length >= 2 && (left === cleanArtist.toLowerCase() || cleanArtist.toLowerCase().includes(left))) {
        cleaned = right;
      }
    }
  }

  return cleaned || rawTitle.trim();
}

/** Clean channel suffixes like "- Topic", "VEVO", or "Official" from artist names. */
export function formatDisplayArtist(rawArtist: string): string {
  if (!rawArtist) return 'Unknown Artist';
  const cleaned = rawArtist
    .replace(/\s*[-—–]\s*Topic$/i, '')
    .replace(/\s+VEVO$/i, '')
    .replace(/VEVO$/i, (m, offset, str) => (offset > 2 && /[a-z0-9]/.test(str[offset - 1]) ? '' : m))
    .replace(/\s+Official(?:\s+Channel|\s+Music)?$/i, '')
    .replace(/\s*\|\s*.*$/, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim();

  return cleaned || rawArtist.trim();
}

