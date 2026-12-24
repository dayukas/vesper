import type { ArtworkVariant, Track } from '../types/music';
import {
  isJsonApiResponse,
  resolveApiUrl,
  shouldPreferDirectKeylessApi,
  THEAUDIODB_PUBLIC_KEY,
} from './apiBase';
import { isAudioDbArtistMatch } from './artistMatch';
import { formatDisplayArtist, formatDisplayTitle, normalizeText } from './formatters';
import { isTauriDesktopRuntime } from './desktopUpdater';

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
const NEGATIVE_CACHE_TTL_MS = 2 * 60 * 1000; // Re-try misses after 2 minutes instead of locking forever
const RATE_LIMIT_NEGATIVE_TTL_MS = 20 * 1000; // Short backoff when Deezer/iTunes throttles bursts
const memCoverCache = new Map<string, string>();
const memNegativeCoverUntil = new Map<string, number>();
const inflightCovers = new Map<string, Promise<string | null>>();

/**
 * Pure helper that selects the best matching official square cover URL for a track
 * from a list of candidate songs (handles multi-artist strings, Cyrillic/Unicode titles,
 * and remix/featured parentheticals without matching unrelated songs).
 */
export function matchOfficialCoverCandidate(
  candidates: Array<{ title?: string; artist?: string; imageUrl?: string }>,
  cleanTitle: string,
  cleanArtist: string
): string | null {
  const targetTitle = normalizeText(cleanTitle);
  const targetArtistParts = cleanArtist
    .split(/\s*(?:,|&|\bx\b|\bfeat\.?|\bft\.?|\bwith\b)\s*/i)
    .map((p) => normalizeText(p))
    .filter(Boolean);
  const primaryArtist = targetArtistParts[0] || normalizeText(cleanArtist);

  const usable = candidates.filter(
    (c) => Boolean(c.imageUrl && /^https:\/\//i.test(c.imageUrl) && !/\/images\/(?:artist|cover)\/\//i.test(c.imageUrl))
  );
  if (usable.length === 0) return null;

  const exactBoth = usable.find((c) => {
    const ct = normalizeText(c.title || '');
    const ca = normalizeText(c.artist || '');
    return ct === targetTitle && (!primaryArtist || ca === primaryArtist || ca.includes(primaryArtist));
  });
  if (exactBoth?.imageUrl) return exactBoth.imageUrl;

  const fuzzyBoth = usable.find((c) => {
    const ct = normalizeText(c.title || '');
    const ca = normalizeText(c.artist || '');
    const titleOk =
      Boolean(targetTitle) &&
      (ct === targetTitle ||
        (ct.length >= 3 && targetTitle.length >= 3 && (ct.includes(targetTitle) || targetTitle.includes(ct))));
    const artistOk =
      targetArtistParts.length === 0 ||
      targetArtistParts.some((part) => ca === part || ca.includes(part) || part.includes(ca));
    return titleOk && artistOk;
  });
  if (fuzzyBoth?.imageUrl) return fuzzyBoth.imageUrl;

  const exactTitle = usable.find((c) => targetTitle.length >= 4 && normalizeText(c.title || '') === targetTitle);
  return exactTitle?.imageUrl ?? null;
}

/**
 * Pure helper that selects the best matching official artist portrait URL
 * (case/accent-insensitive exact match, optional leading "The", avoiding homonym substring leaks).
 */
export function matchArtistPortraitCandidate(
  artists: Array<{ name?: string; pictureUrl?: string }>,
  artistName: string
): string | null {
  const key = normalizeText(formatDisplayArtist(artistName));
  if (!key) return null;
  const usable = artists.filter(
    (a) =>
      Boolean(
        a.name &&
          a.pictureUrl &&
          /^https:\/\//i.test(a.pictureUrl) &&
          !/\/images\/(?:artist|cover)\/\//i.test(a.pictureUrl)
      )
  );
  const exact = usable.find((a) => normalizeText(a.name || '') === key);
  if (exact?.pictureUrl) return exact.pictureUrl;
  const keyNoThe = key.replace(/^the\s+/, '');
  const strict = usable.find((a) => {
    const aKey = normalizeText(a.name || '');
    const aNoThe = aKey.replace(/^the\s+/, '');
    return aNoThe.length >= 3 && aNoThe === keyNoThe && (key.startsWith('the ') || aKey.startsWith('the '));
  });
  return strict?.pictureUrl ?? null;
}

function readDiskCoverCache(): Record<string, string> {
  try {
    const raw = localStorage.getItem(COVER_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && /^https:\/\//i.test(v)) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function writeDiskCoverCache(key: string, url: string): void {
  if (!url || !/^https:\/\//i.test(url)) return;
  try {
    const all = readDiskCoverCache();
    all[key] = url;
    const keys = Object.keys(all);
    if (keys.length > 350) {
      keys.slice(0, keys.length - 350).forEach((k) => delete all[k]);
    }
    localStorage.setItem(COVER_CACHE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearOfficialCoverNegativeCache(): void {
  memNegativeCoverUntil.clear();
  memNegativeArtistUntil.clear();
}

export function invalidateOfficialCoverCacheForTrack(track: Track): void {
  const cleanTitle = formatDisplayTitle(track.title, track.artist);
  const cleanArtist = formatDisplayArtist(track.artist);
  const key = `${normalizeText(cleanArtist)}::${normalizeText(cleanTitle)}`;
  if (!key || key === '::') return;
  memCoverCache.delete(key);
  memNegativeCoverUntil.delete(key);
  try {
    const all = readDiskCoverCache();
    if (key in all) {
      delete all[key];
      localStorage.setItem(COVER_CACHE_KEY, JSON.stringify(all));
    }
  } catch {
    // Ignore storage errors
  }
}

export function trackNeedsOfficialCover(track: Track, brokenTrackIds?: Set<string>): boolean {
  if (!track.artist || !track.title) return false;
  if (track.source === 'radio' || track.source === 'local') return false;
  // Skip synthetic built-in mock tracks while allowing real timestamped Spotify/CSV imports (`imp-<ts>-<idx>`)
  if (
    !track.youtubeVideoId &&
    (DEMO_SEED_TRACK_IDS.has(track.id) ||
      /^(?:trk|imp)-\d{1,3}$/i.test(track.id) ||
      /^(?:aud-mock|dzr-mock)-/i.test(track.id) ||
      isDemoSeedTrack(track))
  ) {
    return false;
  }
  if (brokenTrackIds?.has(track.id)) return true;
  const url = track.artwork?.imageUrl;
  if (!url) {
    return (
      track.source === 'youtube' ||
      track.source === 'audius' ||
      track.source === 'deezer' ||
      track.source === 'imported' ||
      track.source === 'hearthis' ||
      track.source === 'fma' ||
      track.source === 'archive' ||
      track.source === 'jamendo' ||
      track.source === 'openverse' ||
      track.source === 'ccmixter' ||
      track.source === 'preview'
    );
  }
  return isVideoThumbnailUrl(url);
}

export interface CoverHydrationBatchOptions {
  attemptedIds: Set<string>;
  brokenIds?: Set<string>;
  priorityTrackIds?: Iterable<string>;
  batchSize?: number;
}

/**
 * Selects the next bounded batch of tracks needing official album artwork,
 * placing currently visible/active tracks (active playlist, queue, now playing)
 * first so open views hydrate before background library tracks.
 */
export function selectNextOfficialCoverBatch(
  tracks: Track[],
  options: CoverHydrationBatchOptions
): Track[] {
  const { attemptedIds, brokenIds, priorityTrackIds, batchSize = 16 } = options;
  if (batchSize <= 0 || tracks.length === 0) return [];

  const prioritySet = priorityTrackIds ? new Set(priorityTrackIds) : null;
  const prioritized: Track[] = [];
  const remaining: Track[] = [];
  const seen = new Set<string>();

  for (const track of tracks) {
    if (!track?.id || seen.has(track.id)) continue;
    seen.add(track.id);
    const isBroken = Boolean(brokenIds?.has(track.id));
    if (!isBroken && attemptedIds.has(track.id)) continue;
    if (!trackNeedsOfficialCover(track, brokenIds)) continue;

    if (prioritySet?.has(track.id)) {
      prioritized.push(track);
    } else {
      remaining.push(track);
    }
  }

  return [...prioritized, ...remaining].slice(0, batchSize);
}

/**
 * Resolves official square studio album artwork from Deezer / iTunes via `/api/artwork/lookup`
 * (and direct Deezer fallback). Never persists `null` permanently to disk so covers always recover.
 */
export async function fetchOfficialCoverForTrack(
  track: Track,
  options?: { force?: boolean }
): Promise<string | null> {
  const cleanTitle = formatDisplayTitle(track.title, track.artist);
  const cleanArtist = formatDisplayArtist(track.artist);
  const key = `${normalizeText(cleanArtist)}::${normalizeText(cleanTitle)}`;
  if (!key || key === '::') return null;

  if (options?.force) {
    memCoverCache.delete(key);
    memNegativeCoverUntil.delete(key);
  } else {
    const cachedUrl = memCoverCache.get(key);
    if (cachedUrl) return cachedUrl;
    const negUntil = memNegativeCoverUntil.get(key);
    if (negUntil && negUntil > Date.now()) return null;

    const disk = readDiskCoverCache();
    if (key in disk && disk[key]) {
      memCoverCache.set(key, disk[key]);
      return disk[key];
    }
  }

  const inflight = inflightCovers.get(key);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const preferDirect = shouldPreferDirectKeylessApi();
      const params = new URLSearchParams({
        title: cleanTitle,
        artist: cleanArtist,
      });

      if (!preferDirect) {
        const res = await fetch(resolveApiUrl(`/api/artwork/lookup?${params.toString()}`), {
          headers: { Accept: 'application/json' },
        });
        if (isJsonApiResponse(res)) {
          const json = (await res.json()) as { imageUrl?: string | null };
          if (json.imageUrl && /^https:\/\//i.test(json.imageUrl)) {
            memCoverCache.set(key, json.imageUrl);
            memNegativeCoverUntil.delete(key);
            writeDiskCoverCache(key, json.imageUrl);
            return json.imageUrl;
          }
        }

        // Secondary client fallback if unified lookup returned empty
        const q = `${cleanArtist} ${cleanTitle}`.trim();
        const dzRes = await fetch(
          resolveApiUrl(`/api/deezer/search/tracks?q=${encodeURIComponent(q)}&limit=5`),
          { headers: { Accept: 'application/json' } }
        );
        if (isJsonApiResponse(dzRes)) {
          const json = (await dzRes.json()) as { tracks?: Track[] };
          const list = Array.isArray(json.tracks) ? json.tracks : [];
          const foundUrl = matchOfficialCoverCandidate(
            list.map((cand) => ({
              title: cand.title,
              artist: cand.artist,
              imageUrl: cand.artwork?.imageUrl,
            })),
            cleanTitle,
            cleanArtist
          );
          if (foundUrl) {
            memCoverCache.set(key, foundUrl);
            memNegativeCoverUntil.delete(key);
            writeDiskCoverCache(key, foundUrl);
            return foundUrl;
          }
        }
      }

      // Desktop Tauri keyless Deezer IPC fallback (high hit rate for global + non-Latin releases)
      if (preferDirect && isTauriDesktopRuntime()) {
        try {
          const { searchDesktopDeezerTracks } = await import('../services/desktopDeezerService');
          const dzQuery = `${cleanArtist} ${cleanTitle}`.trim();
          const { tracks: dzTracks } = await searchDesktopDeezerTracks(dzQuery, 6);
          const foundUrl = matchOfficialCoverCandidate(
            dzTracks.map((cand) => ({
              title: cand.title,
              artist: cand.artist,
              imageUrl: cand.artwork?.imageUrl,
            })),
            cleanTitle,
            cleanArtist
          );
          if (foundUrl) {
            memCoverCache.set(key, foundUrl);
            memNegativeCoverUntil.delete(key);
            writeDiskCoverCache(key, foundUrl);
            return foundUrl;
          }
        } catch {
          // Fall through to direct iTunes fallback
        }
      }

      // Direct keyless CORS fallback via iTunes Search API (works on Tauri desktop & static SPAs)
      let hitRateLimit = false;
      try {
        const itunesQuery = `${cleanArtist} ${cleanTitle}`.trim();
        const itRes = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(itunesQuery)}&entity=song&limit=6`,
          { headers: { Accept: 'application/json' } }
        );
        if (itRes.status === 429 || itRes.status === 403) {
          hitRateLimit = true;
        } else if (isJsonApiResponse(itRes)) {
          const itJson = (await itRes.json()) as {
            results?: Array<{ trackName?: string; artistName?: string; artworkUrl100?: string; artworkUrl60?: string }>;
          };
          const items = Array.isArray(itJson.results) ? itJson.results : [];
          const foundRaw = matchOfficialCoverCandidate(
            items.map((r) => ({
              title: r.trackName,
              artist: r.artistName,
              imageUrl: r.artworkUrl100 || r.artworkUrl60,
            })),
            cleanTitle,
            cleanArtist
          );
          const upgraded = foundRaw ? foundRaw.replace(/\/\d+x\d+bb\./, '/600x600bb.') : null;
          if (upgraded && /^https:\/\//i.test(upgraded)) {
            memCoverCache.set(key, upgraded);
            memNegativeCoverUntil.delete(key);
            writeDiskCoverCache(key, upgraded);
            return upgraded;
          }
        }
      } catch {
        hitRateLimit = true;
      }

      memNegativeCoverUntil.set(
        key,
        Date.now() + (hitRateLimit ? RATE_LIMIT_NEGATIVE_TTL_MS : NEGATIVE_CACHE_TTL_MS)
      );
      return null;
    } catch {
      memNegativeCoverUntil.set(key, Date.now() + 30_000);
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

export const MAX_CURATED_TRACK_SEC = 540; // 9 minutes max for songs in mixes, radios, Home, and vibe queues

const JUNK_TITLE_RE =
  /\b(voicemail|voice ?mail|podcast|interview|reaction|tutorial|lesson|how to|unboxing|behind the scenes|making of|teaser|trailer|shorts?|tiktok|tik tok|audio spectrum|full\s+album|dj\s*set|live\s*set|boiler\s*room|megamix|mega\s*mix|mini\s*mix|continuous\s+mix|session\s+mix|mashup\s+mix|non[\s-]*stop(?:\s+mix)?|radio\s+show|episode\s+\d+|\d+\s*hours?|\d{2,}\s*min(?:ute)?s?\s*(?:mix|set|loop|playlist|music|beats|session)|\d+\s*min(?:ute)?s?\s+loop|studio\s+remake|sped ?up|slowed\s*\+?\s*reverb|regmike|karaoke|instrumental cover|type beat|top\s+\d+\b|best\s+\d+\s+songs|playlist\s+mix|full\s+mix|compilation|medley)\b/i;

const SPAM_TAG_RE = /(?:^|\s)[#@][a-z0-9._-]{2,}/i;

/**
 * Returns true if a track exceeds the normal song ceiling (default 9 minutes / 540s),
 * preventing 12m+ mixes, DJ sets, and full albums from polluting curated mixes and vibes.
 */
export function isOverlongForVibe(track: Track, maxSec: number = MAX_CURATED_TRACK_SEC): boolean {
  if (!track) return false;
  const effectiveDuration =
    track.isPreview && track.fullDurationSec && track.fullDurationSec > 0
      ? track.fullDurationSec
      : track.durationSec;
  return Number.isFinite(effectiveDuration) && effectiveDuration > maxSec;
}

/**
 * Filters out non-music uploads, voicemails, interviews, hashtag-stuffed spam,
 * listicle playlists ("top 10 ..."), 9m+ mixes/sets, and low-quality edits from Home shelves and Daily Mixes.
 */
export function isJunkHomeTrack(track: Track): boolean {
  const title = track.title || '';
  const combined = `${title} ${track.album || ''}`;
  if (JUNK_TITLE_RE.test(combined)) return true;
  if (SPAM_TAG_RE.test(title)) return true;
  if ((title.match(/#/g) || []).length >= 2) return true;
  if (title.trim().length > 85) return true;
  const effectiveDuration =
    track.isPreview && track.fullDurationSec && track.fullDurationSec > 0
      ? track.fullDurationSec
      : track.durationSec;
  if (!track.isPreview && effectiveDuration > 0 && effectiveDuration < 45) return true;
  if (track.isPreview && track.fullDurationSec && track.fullDurationSec > 0 && track.fullDurationSec < 45) return true;
  if (isOverlongForVibe(track, MAX_CURATED_TRACK_SEC)) return true;
  return false;
}

/**
 * Computes a normalized core song key that strips remix/lyrics/video/edit suffixes so
 * "Habibi", "Habibi (German Remix)", and duplicate uploads of the same mashup deduplicate cleanly.
 */
export function getCoreTrackKey(track: Pick<Track, 'title' | 'artist'>): string {
  const cleanTitle = formatDisplayTitle(track.title, track.artist)
    .replace(
      /\([^)]*(?:remix|edit|version|lyrics?|video|audio|official|hd|4k|live|acoustic|slowed|sped|reverb|visualizer|remaster|radio|clean|explicit|extended|club|dub|original|mashup|bootleg|instrumental|mix|intro|outro|vip|part|pt\.?|feat|ft\.?|with|german|albanian|french|spanish|english|arabic|tiktok|tik tok|bass)[^)]*\)?/gi,
      ' '
    )
    .replace(/\[[^\]]*\]?/g, ' ')
    .replace(/\([^)]*$/, ' ')
    .replace(
      /\s*[-–—|]\s*(?:remix|official.*|lyrics?.*|audio.*|video.*|visualizer.*|live.*|remaster.*|extended.*|slowed.*|sped.*|mashup.*|mix.*|german remix|albanian remix).*$/i,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  const baseArtist = formatDisplayArtist(track.artist)
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\s+(?:vevo|official|music)$/i, '')
    .split(/\s*(?:,|&|\bx\b|\bfeat\.?|\bft\.?|\bwith\b)\s*/i)[0]
    ?.trim();
  const tKey = normalizeText(cleanTitle || track.title);
  const aKey = normalizeText(baseArtist || track.artist);
  return `${tKey}::${aKey}`;
}

const ARTIST_PORTRAIT_CACHE_KEY = 'vesper_artist_portraits_v1';
const memArtistCache = new Map<string, string>();
const memNegativeArtistUntil = new Map<string, number>();
const inflightArtists = new Map<string, Promise<string | null>>();

function readDiskArtistCache(): Record<string, string> {
  try {
    const raw = localStorage.getItem(ARTIST_PORTRAIT_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && /^https:\/\//i.test(v)) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function writeDiskArtistCache(key: string, url: string): void {
  if (!url || !/^https:\/\//i.test(url)) return;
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
 * Fetches an official high-res artist portrait from Deezer via Vesper's server proxy,
 * with iTunes cover fallback and automatic TTL expiry on failures.
 */
export async function fetchArtistPortrait(
  name: string,
  options?: { force?: boolean }
): Promise<string | null> {
  const clean = formatDisplayArtist(name).trim();
  const key = normalizeText(clean);
  if (!key) return null;
  if (DEMO_SEED_ARTISTS.has(key)) return null;

  if (options?.force) {
    memArtistCache.delete(key);
    memNegativeArtistUntil.delete(key);
  } else {
    const cachedMem = memArtistCache.get(key);
    if (cachedMem) return cachedMem;
    const negUntil = memNegativeArtistUntil.get(key);
    if (negUntil && negUntil > Date.now()) return null;

    const disk = readDiskArtistCache();
    if (key in disk && disk[key]) {
      memArtistCache.set(key, disk[key]);
      return disk[key];
    }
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
      const preferDirect = shouldPreferDirectKeylessApi();

      if (!preferDirect) {
        const res = await fetch(
          resolveApiUrl(`/api/deezer/search/artists?q=${encodeURIComponent(clean)}&limit=5`),
          { headers: { Accept: 'application/json' } }
        );
        if (isJsonApiResponse(res)) {
          const json = (await res.json()) as {
            artists?: Array<{ name?: string; pictureUrl?: string; nbFan?: number }>;
          };
          const list = Array.isArray(json.artists) ? json.artists : [];
          const matchedUrl = matchArtistPortraitCandidate(list, clean);
          if (matchedUrl) {
            memArtistCache.set(key, matchedUrl);
            memNegativeArtistUntil.delete(key);
            writeDiskArtistCache(key, matchedUrl);
            return matchedUrl;
          }
        }

        // Fallback 1: Deezer track artwork credited to this artist
        const trRes = await fetch(
          resolveApiUrl(`/api/deezer/search/tracks?q=${encodeURIComponent(clean)}&limit=6`),
          { headers: { Accept: 'application/json' } }
        );
        if (isJsonApiResponse(trRes)) {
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
            memNegativeArtistUntil.delete(key);
            writeDiskArtistCache(key, matchedTrack.artwork.imageUrl);
            return matchedTrack.artwork.imageUrl;
          }
        }

        // Fallback 2: unified /api/artwork/lookup (handles Deezer cooldown via iTunes)
        const lookupRes = await fetch(
          resolveApiUrl(`/api/artwork/lookup?artist=${encodeURIComponent(clean)}`),
          { headers: { Accept: 'application/json' } }
        );
        if (isJsonApiResponse(lookupRes)) {
          const lookupJson = (await lookupRes.json()) as { imageUrl?: string | null };
          if (isUsablePortraitUrl(lookupJson.imageUrl ?? undefined)) {
            memArtistCache.set(key, lookupJson.imageUrl!);
            memNegativeArtistUntil.delete(key);
            writeDiskArtistCache(key, lookupJson.imageUrl!);
            return lookupJson.imageUrl!;
          }
        }
      }

      // Desktop Tauri keyless Deezer IPC artist portrait lookup (highest hit rate for global/indie artists)
      if (preferDirect && isTauriDesktopRuntime()) {
        try {
          const { searchDesktopDeezerArtistPortrait } = await import('../services/desktopDeezerService');
          const dzPortrait = await searchDesktopDeezerArtistPortrait(clean);
          if (isUsablePortraitUrl(dzPortrait ?? undefined)) {
            memArtistCache.set(key, dzPortrait!);
            memNegativeArtistUntil.delete(key);
            writeDiskArtistCache(key, dzPortrait!);
            return dzPortrait!;
          }
        } catch {
          // Fall through to TheAudioDB / iTunes
        }
      }

      // Direct keyless CORS fallback 1: TheAudioDB public free tier (returns real artist portraits)
      let hitRateLimit = false;
      try {
        const adbRes = await fetch(
          `https://www.theaudiodb.com/api/v1/json/${THEAUDIODB_PUBLIC_KEY}/search.php?s=${encodeURIComponent(clean)}`,
          { headers: { Accept: 'application/json' } }
        );
        if (isJsonApiResponse(adbRes)) {
          const adbJson = (await adbRes.json()) as {
            artists?: Array<{ strArtist?: string; strArtistThumb?: string; strArtistFanart?: string }> | null;
          };
          const matchedArtist = (adbJson.artists ?? []).find(
            (a) =>
              a?.strArtist &&
              isAudioDbArtistMatch(a.strArtist, clean) &&
              (isUsablePortraitUrl(a.strArtistThumb) || isUsablePortraitUrl(a.strArtistFanart))
          );
          const portraitUrl = isUsablePortraitUrl(matchedArtist?.strArtistThumb)
            ? matchedArtist!.strArtistThumb
            : isUsablePortraitUrl(matchedArtist?.strArtistFanart)
            ? matchedArtist!.strArtistFanart
            : null;
          if (portraitUrl) {
            memArtistCache.set(key, portraitUrl);
            memNegativeArtistUntil.delete(key);
            writeDiskArtistCache(key, portraitUrl);
            return portraitUrl;
          }
        }
      } catch {
        // Fall through to iTunes artwork fallback
      }

      // Direct keyless CORS fallback 2: iTunes Search API high-res album artwork credited to artist
      try {
        const itRes = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(clean)}&entity=song&limit=6`,
          { headers: { Accept: 'application/json' } }
        );
        if (itRes.status === 429 || itRes.status === 403) {
          hitRateLimit = true;
        } else if (isJsonApiResponse(itRes)) {
          const itJson = (await itRes.json()) as {
            results?: Array<{ artistName?: string; artworkUrl100?: string; artworkUrl60?: string }>;
          };
          const matchedTrack = (itJson.results ?? []).find((t) => {
            const rawArt = t.artworkUrl100 || t.artworkUrl60;
            if (!rawArt) return false;
            const artist = t.artistName || '';
            const parts = artist
              .split(/\s*(?:,|&|\bx\b|\bfeat\.?|\bft\.?|\bwith\b)\s*/i)
              .map((p) => normalizeText(p))
              .filter(Boolean);
            return normalizeText(artist) === key || parts.includes(key);
          });
          const rawArt = matchedTrack?.artworkUrl100 || matchedTrack?.artworkUrl60;
          const artUrl = rawArt ? rawArt.replace(/\/\d+x\d+bb\./, '/600x600bb.') : undefined;
          if (isUsablePortraitUrl(artUrl)) {
            memArtistCache.set(key, artUrl);
            memNegativeArtistUntil.delete(key);
            writeDiskArtistCache(key, artUrl);
            return artUrl;
          }
        }
      } catch {
        hitRateLimit = true;
      }

      memNegativeArtistUntil.set(
        key,
        Date.now() + (hitRateLimit ? RATE_LIMIT_NEGATIVE_TTL_MS : NEGATIVE_CACHE_TTL_MS)
      );
      return null;
    } catch {
      memNegativeArtistUntil.set(key, Date.now() + 30_000);
      return null;
    } finally {
      inflightArtists.delete(key);
    }
  })();

  inflightArtists.set(key, task);
  return task;
}

