import type { ArtworkVariant, Track } from '../types/music';
import { formatDisplayArtist, formatDisplayTitle, normalizeText } from './formatters';

const OFFICIAL_HOST_RE =
  /(?:dzcdn\.net|deezer\.com|mzstatic\.com|coverartarchive\.org|scdn\.co|spotifycdn\.com|theaudiodb\.com|bandcamp\.com|audius)/i;

const VIDEO_THUMB_RE = /(?:ytimg\.com|ggpht\.com|youtube\.com|youtu\.be)/i;

export function isVideoThumbnailUrl(url?: string): boolean {
  if (!url) return false;
  return VIDEO_THUMB_RE.test(url);
}

export function isOfficialArtworkUrl(url?: string): boolean {
  if (!url || !/^https:\/\//i.test(url)) return false;
  return OFFICIAL_HOST_RE.test(url) && !isVideoThumbnailUrl(url);
}

/**
 * Always picks official square studio artwork (Deezer, iTunes, Cover Art Archive, Spotify CDN)
 * over YouTube video stills or missing covers when merging duplicate track entries.
 */
export function pickPreferredArtwork(
  primary?: ArtworkVariant,
  secondary?: ArtworkVariant
): ArtworkVariant {
  if (!primary && !secondary) {
    return { palette: ['#111116', '#28131a', '#f06078'], motif: 'waves', monogram: 'VS' };
  }
  if (!primary) return secondary!;
  if (!secondary) return primary;

  const pUrl = primary.imageUrl;
  const sUrl = secondary.imageUrl;
  if (!pUrl && sUrl) return { ...primary, imageUrl: sUrl };
  if (pUrl && !sUrl) return primary;
  if (!pUrl && !sUrl) return primary;

  const pOfficial = isOfficialArtworkUrl(pUrl);
  const sOfficial = isOfficialArtworkUrl(sUrl);
  if (sOfficial && !pOfficial) return { ...primary, imageUrl: sUrl };
  if (pOfficial && !sOfficial) return primary;

  const pVideo = isVideoThumbnailUrl(pUrl);
  const sVideo = isVideoThumbnailUrl(sUrl);
  if (pVideo && !sVideo) return { ...primary, imageUrl: sUrl };

  return primary;
}

const COVER_CACHE_KEY = 'vesper_official_covers_v1';
const memCoverCache = new Map<string, string | null>();
const inflightCovers = new Map<string, Promise<string | null>>();

function readDiskCoverCache(): Record<string, string | null> {
  try {
    const raw = localStorage.getItem(COVER_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeDiskCoverCache(key: string, url: string | null): void {
  try {
    const all = readDiskCoverCache();
    all[key] = url;
    const keys = Object.keys(all);
    if (keys.length > 250) {
      keys.slice(0, keys.length - 250).forEach((k) => delete all[k]);
    }
    localStorage.setItem(COVER_CACHE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}

export function trackNeedsOfficialCover(track: Track): boolean {
  if (!track.artist || !track.title) return false;
  if (track.source === 'radio' || track.source === 'local') return false;
  // Skip synthetic mock tracks with non-real ids
  if (/^(trk|imp|aud-mock|dzr-mock)-/i.test(track.id) && !track.youtubeVideoId) return false;
  const url = track.artwork?.imageUrl;
  if (!url) return track.source === 'youtube' || track.source === 'audius' || track.source === 'deezer';
  return isVideoThumbnailUrl(url);
}

/**
 * Resolves official square studio album artwork from Deezer/iTunes for a track
 * whose current image is missing or a 16:9 YouTube video thumbnail.
 * Cached in memory and localStorage so each song is only looked up once.
 */
export async function fetchOfficialCoverForTrack(track: Track): Promise<string | null> {
  const cleanTitle = formatDisplayTitle(track.title, track.artist);
  const cleanArtist = formatDisplayArtist(track.artist);
  const key = `${normalizeText(cleanArtist)}::${normalizeText(cleanTitle)}`;
  if (!key || key === '::') return null;

  if (memCoverCache.has(key)) return memCoverCache.get(key) ?? null;

  const disk = readDiskCoverCache();
  if (key in disk) {
    memCoverCache.set(key, disk[key]);
    return disk[key];
  }

  const inflight = inflightCovers.get(key);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const q = `${cleanArtist} ${cleanTitle}`.trim();
      const res = await fetch(`/api/deezer/search/tracks?q=${encodeURIComponent(q)}&limit=5`, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { tracks?: Track[] };
      const list = Array.isArray(json.tracks) ? json.tracks : [];
      const targetTitle = normalizeText(cleanTitle);
      const targetArtist = normalizeText(cleanArtist.split(/[,&]| feat\.?| ft\.?/i)[0] || cleanArtist);

      const best =
        list.find((cand) => {
          if (!cand.artwork?.imageUrl) return false;
          const ct = normalizeText(cand.title);
          const ca = normalizeText(cand.artist);
          const titleOk = ct === targetTitle || ct.includes(targetTitle) || targetTitle.includes(ct);
          const artistOk = !targetArtist || ca.includes(targetArtist) || targetArtist.includes(ca);
          return titleOk && artistOk;
        }) ?? list.find((cand) => {
          if (!cand.artwork?.imageUrl) return false;
          const ct = normalizeText(cand.title);
          return ct === targetTitle;
        });

      const foundUrl = best?.artwork?.imageUrl && /^https:\/\//i.test(best.artwork.imageUrl)
        ? best.artwork.imageUrl
        : null;
      memCoverCache.set(key, foundUrl);
      writeDiskCoverCache(key, foundUrl);
      return foundUrl;
    } catch {
      return null;
    } finally {
      inflightCovers.delete(key);
    }
  })();

  inflightCovers.set(key, task);
  return task;
}

const DEMO_SEED_ARTISTS = new Set([
  'hana mercer',
  'devon & kora',
  'devon kora',
  'devon',
  'tomasz halvorsen',
  'maren solberg',
  'nadia okafor',
  'sora takahashi',
  'kieran vale',
  'bram vermeer',
  'elias moreau',
  'cassian park',
  'rina & theo',
  'rina theo',
  'yuki sato',
  'massive echo collective',
  'parallel radio',
  'silver horizon',
  'julian kestrel',
  'jules verne collective',
  'nocturne transit',
  'amber magnetic',
  'tape study',
  'quiet frequency',
]);

export function isDemoArtistName(name?: string): boolean {
  if (!name) return false;
  return DEMO_SEED_ARTISTS.has(normalizeText(formatDisplayArtist(name)));
}

/**
 * Identifies built-in fictional demo catalog tracks so Home can automatically stop
 * mixing fake placeholder songs once the user has real music in their library.
 */
export function isDemoSeedTrack(track: Track): boolean {
  if (/^(loc|trk|aud-mock|dzr-mock)-/i.test(track.id) && !track.blobUrl && !track.youtubeVideoId) {
    return true;
  }
  return isDemoArtistName(track.artist) && !track.blobUrl;
}

export const DEMO_SEED_TRACK_IDS = new Set([
  'loc-01',
  'loc-02',
  'loc-03',
  'loc-04',
  'loc-05',
  'loc-06',
  'loc-07',
  'aud-01',
  'aud-02',
  'aud-03',
  'aud-04',
  'aud-05',
  'aud-06',
  'imp-01',
  'imp-02',
  'imp-03',
  'imp-04',
]);

export const DEMO_SEED_PLAYLIST_IDS = new Set([
  'pl-midnight',
  'pl-exportify',
  'pl-audius',
  'pl-analog',
  'pl-focus',
  'pl-garage',
  'pl-sunday-tape',
  'pl-nocturne-radio',
]);

/**
 * Returns real user-created or imported playlists (excluding built-in demo seed playlists)
 * for the Home hero playlist spotlight.
 */
export function getUserShowcasePlaylists(playlists: import('../types/music').Playlist[]): import('../types/music').Playlist[] {
  return playlists.filter((p) => !DEMO_SEED_PLAYLIST_IDS.has(p.id));
}

export function hasRealUserMusic(
  tracks: Track[],
  likedTrackIds?: Set<string>,
  recentIds?: string[]
): boolean {
  if (tracks.some((t) => !isDemoSeedTrack(t) && (t.source === 'youtube' || t.source === 'deezer' || t.source === 'imported' || Boolean(t.blobUrl)))) {
    return true;
  }
  const byId = new Map(tracks.map((t) => [t.id, t]));
  if (likedTrackIds) {
    for (const id of likedTrackIds) {
      const t = byId.get(id);
      if (t && !isDemoSeedTrack(t)) return true;
    }
  }
  if (recentIds) {
    for (const id of recentIds) {
      const t = byId.get(id);
      if (t && !isDemoSeedTrack(t)) return true;
    }
  }
  return false;
}

const JUNK_TITLE_RE =
  /\b(voicemail|voice ?mail|podcast|interview|reaction|tutorial|lesson|how to|unboxing|behind the scenes|making of|teaser|trailer|shorts?|tiktok|tik tok|audio spectrum|1 ?hour|10 ?hours?|\d+\s*min(?:ute)?s?\s+loop|studio\s+remake|sped ?up|slowed\s*\+?\s*reverb|regmike|karaoke|instrumental cover|type beat|top\s+\d+\b|best\s+\d+\s+songs|playlist\s+mix|full\s+mix|non\s*stop\s+mix|compilation)\b/i;

const SPAM_TAG_RE = /(?:^|\s)[#@][a-z0-9._-]{2,}/i;

/**
 * Filters out non-music uploads, voicemails, interviews, hashtag-stuffed spam,
 * listicle playlists ("top 10 ..."), and low-quality remixes from Home shelves and Daily Mixes.
 */
export function isJunkHomeTrack(track: Track): boolean {
  const title = track.title || '';
  const combined = `${title} ${track.album || ''}`;
  if (JUNK_TITLE_RE.test(combined)) return true;
  if (SPAM_TAG_RE.test(title)) return true;
  if ((title.match(/#/g) || []).length >= 2) return true;
  if (title.trim().length > 85) return true;
  if (track.durationSec > 0 && track.durationSec < 45) return true;
  if (track.durationSec > 900) return true; // >15 min mixes/podcasts
  return false;
}

/**
 * Computes a normalized core song key that strips remix/lyrics/video suffixes so
 * "Habibi", "Habibi (German Remix)", and "Habibi (Albanian Remix)" deduplicate cleanly.
 */
export function getCoreTrackKey(track: Track): string {
  const cleanTitle = formatDisplayTitle(track.title, track.artist)
    .replace(/\([^)]*(?:remix|edit|version|lyrics|video|audio|official|hd|4k|live|acoustic|slowed|sped|reverb|visualizer|remaster|radio|clean|explicit|german|albanian|french|spanish|english)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s*[-–—|]\s*(?:remix|official.*|lyrics.*|audio.*|video.*|live.*|remaster.*|german remix|albanian remix).*$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const baseArtist = formatDisplayArtist(track.artist)
    .split(/\s*(?:,|&|\bx\b|\bfeat\.?|\bft\.?|\bwith\b)\s*/i)[0]
    ?.trim();
  const tKey = normalizeText(cleanTitle || track.title);
  const aKey = normalizeText(baseArtist || track.artist);
  return `${tKey}::${aKey}`;
}

const ARTIST_PORTRAIT_CACHE_KEY = 'vesper_artist_portraits_v1';
const memArtistCache = new Map<string, string | null>();
const inflightArtists = new Map<string, Promise<string | null>>();

function readDiskArtistCache(): Record<string, string | null> {
  try {
    const raw = localStorage.getItem(ARTIST_PORTRAIT_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeDiskArtistCache(key: string, url: string | null): void {
  try {
    const all = readDiskArtistCache();
    all[key] = url;
    const keys = Object.keys(all);
    if (keys.length > 180) {
      keys.slice(0, keys.length - 180).forEach((k) => delete all[k]);
    }
    localStorage.setItem(ARTIST_PORTRAIT_CACHE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Fetches an official high-res artist portrait from Deezer via Vesper's server proxy.
 */
export async function fetchArtistPortrait(name: string): Promise<string | null> {
  const clean = formatDisplayArtist(name).trim();
  const key = normalizeText(clean);
  if (!key) return null;
  if (DEMO_SEED_ARTISTS.has(key)) return null;

  if (memArtistCache.has(key)) {
    const cachedMem = memArtistCache.get(key) ?? null;
    if (cachedMem) return cachedMem;
  }

  const disk = readDiskArtistCache();
  if (key in disk && disk[key]) {
    memArtistCache.set(key, disk[key]);
    return disk[key];
  }

  const inflight = inflightArtists.get(key);
  if (inflight) return inflight;

  const isUsablePortraitUrl = (raw?: string): raw is string =>
    Boolean(
      raw &&
        /^https:\/\//i.test(raw) &&
        !/\/images\/(?:artist|cover)\/\//i.test(raw)
    );

  const task = (async () => {
    try {
      const res = await fetch(`/api/deezer/search/artists?q=${encodeURIComponent(clean)}&limit=5`, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const json = (await res.json()) as {
          artists?: Array<{ name?: string; pictureUrl?: string; nbFan?: number }>;
        };
        const list = Array.isArray(json.artists) ? json.artists : [];
        const exact = list.find(
          (a) => isUsablePortraitUrl(a.pictureUrl) && normalizeText(a.name || '') === key
        );
        const strict = list.find((a) => {
          if (!isUsablePortraitUrl(a.pictureUrl)) return false;
          const aKey = normalizeText(a.name || '');
          const cleanNoThe = key.replace(/^the\s+/, '');
          const aNoThe = aKey.replace(/^the\s+/, '');
          return aNoThe.length >= 3 && aNoThe === cleanNoThe && (key.startsWith('the ') || aKey.startsWith('the '));
        });
        const best = exact ?? strict;
        if (best && isUsablePortraitUrl(best.pictureUrl)) {
          memArtistCache.set(key, best.pictureUrl);
          writeDiskArtistCache(key, best.pictureUrl);
          return best.pictureUrl;
        }
      }

      // Fallback: grab official square release artwork from a track genuinely credited to this artist
      const trRes = await fetch(`/api/deezer/search/tracks?q=${encodeURIComponent(clean)}&limit=6`, {
        headers: { Accept: 'application/json' },
      });
      if (trRes.ok) {
        const trJson = (await trRes.json()) as { tracks?: Track[] };
        const trList = Array.isArray(trJson.tracks) ? trJson.tracks : [];
        const matchedTrack = trList.find((t) => {
          if (!isUsablePortraitUrl(t.artwork?.imageUrl)) return false;
          const parts = (t.artist || '')
            .split(/\s*(?:,|&|\bx\b|\bfeat\.?|\bft\.?|\bwith\b)\s*/i)
            .map((p) => normalizeText(p))
            .filter(Boolean);
          return normalizeText(t.artist) === key || parts.includes(key);
        });
        if (matchedTrack && isUsablePortraitUrl(matchedTrack.artwork?.imageUrl)) {
          memArtistCache.set(key, matchedTrack.artwork.imageUrl);
          writeDiskArtistCache(key, matchedTrack.artwork.imageUrl);
          return matchedTrack.artwork.imageUrl;
        }
      }

      memArtistCache.set(key, null);
      return null;
    } catch {
      return null;
    } finally {
      inflightArtists.delete(key);
    }
  })();

  inflightArtists.set(key, task);
  return task;
}

