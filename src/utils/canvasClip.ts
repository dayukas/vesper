import type { Track } from '../types/music';

export type CanvasViewMode = 'clip' | 'motion' | 'cover';
export type CanvasSegmentPreset = 'hook' | 'intro' | 'chorus' | 'bridge' | 'custom';
export type CanvasClipSourceKind =
  | 'spotify_canvas'
  | 'apple_motion'
  | 'apple_video'
  | 'dailymotion_hls'
  | 'youtube_clip'
  | 'stock_mp4'
  | 'custom_url'
  | 'local_file'
  | 'artwork';

export const CANVAS_MIN_CLIP_SEC = 3;
export const CANVAS_MAX_CLIP_SEC = 8;
/** Slightly under 8.0s to match Spotify Canvas safe loop duration */
export const CANVAS_DEFAULT_CLIP_SEC = 7.8;

const CANVAS_PREFS_STORAGE_KEY = 'vesper_canvas_prefs_v1';
const CANVAS_OVERRIDES_STORAGE_KEY = 'vesper_canvas_overrides_v1';
const MAX_STORED_OVERRIDES = 120;

export interface CanvasLoopWindow {
  startSec: number;
  endSec: number;
  durationSec: number;
  preset: CanvasSegmentPreset;
}

export interface CanvasVideoCandidate {
  videoId: string;
  title: string;
  channel: string;
  durationSec: number;
  thumbnailUrl?: string;
  score: number;
  kind: 'music_video' | 'visualizer' | 'canvas' | 'live' | 'video';
}

export interface CanvasLookupResult {
  trackKey: string;
  spotifyCanvasUrl?: string;
  spotifyCanvasUri?: string;
  appleMotionUrl?: string;
  appleMotionAspect?: 'tall' | 'square';
  appleMotionPosterUrl?: string;
  appleVideoUrl?: string;
  appleVideoPosterUrl?: string;
  dailymotionHlsUrl?: string;
  youtubeCandidates: CanvasVideoCandidate[];
  stockMp4Url?: string;
  stockProvider?: 'pexels' | 'pixabay' | 'archive';
  stockAttribution?: string;
  spotifyAuthActive?: boolean;
  degraded?: boolean;
  fetchedAt: number;
}

export interface TrackCanvasOverride {
  mode?: CanvasViewMode;
  preset?: CanvasSegmentPreset;
  customStartSec?: number;
  clipDurationSec?: number;
  videoId?: string;
  /** Prefer a specific visual source when multiple are available */
  preferSource?: 'spotify_canvas' | 'apple_motion' | 'youtube_clip';
  customVideoUrl?: string;
  /** Used in-memory only for local file picker blob URLs */
  localLabel?: string;
}

export interface CanvasPreferences {
  defaultMode: CanvasViewMode;
  clipDurationSec: number;
  pauseWhenTrackPaused: boolean;
}

export const DEFAULT_CANVAS_PREFERENCES: CanvasPreferences = {
  defaultMode: 'clip',
  clipDurationSec: CANVAS_DEFAULT_CLIP_SEC,
  pauseWhenTrackPaused: false,
};

export const CANVAS_SEGMENT_OPTIONS: ReadonlyArray<{
  value: CanvasSegmentPreset;
  label: string;
  note: string;
}> = [
  { value: 'hook', label: 'Auto Hook', note: 'Skips intro logos' },
  { value: 'intro', label: 'Intro', note: 'Opening mood' },
  { value: 'chorus', label: 'Chorus', note: 'Mid-track energy' },
  { value: 'bridge', label: 'Bridge', note: 'Late-song vibe' },
  { value: 'custom', label: 'Custom', note: 'Pick exact start' },
];

export const CANVAS_MODE_OPTIONS: ReadonlyArray<{
  value: CanvasViewMode;
  label: string;
  description: string;
}> = [
  { value: 'clip', label: 'Clip', description: 'Short 8s looping visual' },
  { value: 'motion', label: 'Motion', description: 'Animated album art' },
  { value: 'cover', label: 'Cover', description: 'Classic square cover' },
];

/** Clamp clip duration strictly into Spotify Canvas range (3s..8s). */
export function clampCanvasClipDuration(raw: unknown): number {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? raw : CANVAS_DEFAULT_CLIP_SEC;
  return Math.round(Math.max(CANVAS_MIN_CLIP_SEC, Math.min(CANVAS_MAX_CLIP_SEC, n)) * 10) / 10;
}

/** Normalize Canvas preferences from persisted storage. */
export function normalizeCanvasPreferences(raw: unknown): CanvasPreferences {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CANVAS_PREFERENCES };
  const obj = raw as Partial<CanvasPreferences>;
  const defaultMode: CanvasViewMode =
    obj.defaultMode === 'motion' || obj.defaultMode === 'cover' ? obj.defaultMode : 'clip';
  return {
    defaultMode,
    clipDurationSec: clampCanvasClipDuration(obj.clipDurationSec),
    pauseWhenTrackPaused:
      typeof obj.pauseWhenTrackPaused === 'boolean' ? obj.pauseWhenTrackPaused : false,
  };
}

/**
 * Validate user-supplied or server-returned video URLs for `<video>`.
 * Permits https://, http:// (for local servers), and blob: (local file picker).
 * Rejects javascript:, data:, file:, and malformed URLs.
 */
export function isSafeCanvasVideoUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (trimmed.startsWith('blob:')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Validate a YouTube video ID strictly.
 */
export function isValidYouTubeVideoId(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[a-zA-Z0-9_-]{6,20}$/.test(raw.trim());
}

const APPLE_MOTION_M3U8_RE = /^https:\/\/mvod\.itunes\.apple\.com\/itunes-assets\/[A-Za-z0-9/_-]+\.m3u8$/;
const APPLE_VIDEO_PREVIEW_RE =
  /^https:\/\/video-ssl\.itunes\.apple\.com\/itunes-assets\/[A-Za-z0-9/_.-]+\.(?:m4v|mp4)$/;
const SPOTIFY_CANVAS_MP4_RE =
  /^https:\/\/(?:canvaz\.scdn\.co|canvaz\.spotifycdn\.com|[a-z0-9.-]*\.spotifycdn\.com)\/[A-Za-z0-9/_.-]+\.mp4(?:\?.*)?$/i;
const SPOTIFY_TRACK_URI_RE = /^(?:spotify:track:|https?:\/\/open\.spotify\.com\/track\/)([A-Za-z0-9]{15,30})/;

/** Strictly allowlist official Apple Music Motion Artwork HLS streams. */
export function isAllowedAppleMotionUrl(raw: unknown): raw is string {
  return typeof raw === 'string' && APPLE_MOTION_M3U8_RE.test(raw.trim());
}

/** Strictly allowlist official iTunes Music Video H.264 preview URLs. */
export function isAllowedAppleVideoUrl(raw: unknown): raw is string {
  return typeof raw === 'string' && APPLE_VIDEO_PREVIEW_RE.test(raw.trim());
}

/** Strictly allowlist official Spotify Canvas MP4 URLs served from canvaz.scdn.co / spotifycdn.com. */
export function isAllowedSpotifyCanvasUrl(raw: unknown): raw is string {
  return typeof raw === 'string' && SPOTIFY_CANVAS_MP4_RE.test(raw.trim());
}

/** Validate an upstream Dailymotion/dmcdn HLS manifest or media URL (prevents SSRF in HLS proxy). */
export function isAllowedDailymotionHostUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'cdndirector.dailymotion.com' ||
      host.endsWith('.dailymotion.com') ||
      host === 'dmcdn.net' ||
      host.endsWith('.dmcdn.net')
    );
  } catch {
    return false;
  }
}

/** Validate same-origin proxied Dailymotion HLS manifest URL (`/api/canvas/hls-proxy?url=...`). */
export function isAllowedDailymotionProxyUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/api/canvas/hls-proxy?')) return false;
  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (parsed.pathname !== '/api/canvas/hls-proxy') return false;
    const target = parsed.searchParams.get('url');
    return isAllowedDailymotionHostUrl(target);
  } catch {
    return false;
  }
}

/** Rewrite absolute & relative `.m3u8` / `.ts` / `.m4s` entries inside a Dailymotion HLS manifest through the CORS proxy. */
export function rewriteHlsPlaylistUrls(
  playlistText: string,
  basePlaylistUrl: string,
  proxyPrefix = '/api/canvas/hls-proxy?url='
): string {
  const rewriteOne = (rawUri: string): string => {
    const candidate = rawUri.trim();
    if (!candidate) return rawUri;
    try {
      const abs = new URL(candidate, basePlaylistUrl).toString();
      if (!isAllowedDailymotionHostUrl(abs)) return rawUri;
      return `${proxyPrefix}${encodeURIComponent(abs)}`;
    } catch {
      return rawUri;
    }
  };

  return playlistText
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/g, (_full, inner: string) => `URI="${rewriteOne(inner)}"`);
      }
      return rewriteOne(trimmed);
    })
    .join('\n');
}

/** Extract canonical spotify:track:<id> URI from a Spotify URI or open.spotify.com track link. */
export function extractSpotifyTrackUri(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const m = raw.trim().match(SPOTIFY_TRACK_URI_RE);
  return m ? `spotify:track:${m[1]}` : null;
}

/** Extract direct H.264 .m4v/.mp4 preview URL from an Apple Music music-video page HTML. */
export function extractAppleMusicVideoPreviewFromHtml(
  html: string
): { url: string; posterUrl?: string } | null {
  if (!html || html.length < 100) return null;
  const m = html.match(
    /https:\/\/video-ssl\.itunes\.apple\.com\/itunes-assets\/[A-Za-z0-9/_.-]+\.(?:m4v|mp4)/
  );
  if (!m || !isAllowedAppleVideoUrl(m[0])) return null;
  const posterMatch = html.match(
    /"url"\s*:\s*"(https:\/\/is\d+-ssl\.mzstatic\.com\/image\/thumb\/[^"]+)"/
  );
  const posterUrl = posterMatch
    ? posterMatch[1].replace(/\{w\}x\{h\}bb\.(?:\{f\}|jpg|png|webp)/i, '600x600bb.jpg')
    : undefined;
  return { url: m[0], posterUrl };
}

/** Extract motionDetailTall (preferred 3:4 portrait) or motionDetailSquare HLS URL from Apple Music HTML. */
export function extractAppleMotionFromHtml(
  html: string
): { url: string; aspect: 'tall' | 'square'; posterUrl?: string } | null {
  if (!html || html.length < 100) return null;
  const keys = ['motionDetailTall', 'motionTallVideo3x4', 'motionDetailSquare', 'motionSquareVideo1x1'] as const;
  for (const key of keys) {
    const idx = html.indexOf(`"${key}"`);
    if (idx === -1) continue;
    const slice = html.slice(idx, idx + 1600);
    const vidMatch = slice.match(
      /"(?:video|videoUrl)"\s*:\s*"(https:\/\/mvod\.itunes\.apple\.com\/itunes-assets\/[A-Za-z0-9/_-]+\.m3u8)"/
    );
    if (!vidMatch || !isAllowedAppleMotionUrl(vidMatch[1])) continue;
    const isTall = key === 'motionDetailTall' || key === 'motionTallVideo3x4';
    const posterMatch = slice.match(
      /"url"\s*:\s*"(https:\/\/is\d+-ssl\.mzstatic\.com\/image\/thumb\/[^"]+)"/
    );
    const posterUrl = posterMatch
      ? posterMatch[1].replace(/\{w\}x\{h\}bb\.(?:\{f\}|jpg|png|webp)/i, isTall ? '720x960bb.jpg' : '720x720bb.jpg')
      : undefined;
    return {
      url: vidMatch[1],
      aspect: isTall ? 'tall' : 'square',
      posterUrl,
    };
  }
  return null;
}

/** Extract motion artwork stream from Apple Music amp-api `attributes.editorialVideo` JSON. */
export function extractAppleMotionFromEditorialVideo(
  editorialVideo: unknown
): { url: string; aspect: 'tall' | 'square'; posterUrl?: string } | null {
  if (!editorialVideo || typeof editorialVideo !== 'object') return null;
  const ev = editorialVideo as Record<
    string,
    { video?: unknown; previewFrame?: { url?: unknown } } | undefined
  >;
  const order: Array<{ key: string; aspect: 'tall' | 'square' }> = [
    { key: 'motionDetailTall', aspect: 'tall' },
    { key: 'motionTallVideo3x4', aspect: 'tall' },
    { key: 'motionDetailSquare', aspect: 'square' },
    { key: 'motionSquareVideo1x1', aspect: 'square' },
  ];
  for (const { key, aspect } of order) {
    const entry = ev[key];
    if (!entry || typeof entry !== 'object') continue;
    if (!isAllowedAppleMotionUrl(entry.video)) continue;
    const rawPoster = entry.previewFrame?.url;
    const posterUrl =
      typeof rawPoster === 'string' && isSafeCanvasVideoUrl(rawPoster)
        ? rawPoster.replace(/\{w\}x\{h\}bb\.(?:\{f\}|jpg|png|webp)/i, aspect === 'tall' ? '720x960bb.jpg' : '720x720bb.jpg')
        : undefined;
    return {
      url: entry.video.trim(),
      aspect,
      posterUrl,
    };
  }
  return null;
}

export interface SpotifyCanvasArchiveIndex {
  byUri: Map<string, string>;
  byArtistTitle: Map<string, { url: string; uri?: string }>;
}

/** Parse community Spotify Canvas archive (`{ canvases: [{ title, artist, uri, canvas }] }`). */
export function parseSpotifyCanvasArchive(raw: unknown): SpotifyCanvasArchiveIndex {
  const byUri = new Map<string, string>();
  const byArtistTitle = new Map<string, { url: string; uri?: string }>();
  if (!raw || typeof raw !== 'object') return { byUri, byArtistTitle };
  const list = (raw as { canvases?: unknown[] }).canvases;
  if (!Array.isArray(list)) return { byUri, byArtistTitle };

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { title?: unknown; artist?: unknown; uri?: unknown; canvas?: unknown };
    if (!isAllowedSpotifyCanvasUrl(rec.canvas)) continue;
    const url = rec.canvas.trim();
    const uri = extractSpotifyTrackUri(rec.uri) || undefined;
    if (uri && !byUri.has(uri)) {
      byUri.set(uri, url);
    }
    if (typeof rec.title === 'string' && typeof rec.artist === 'string') {
      const aNorm = normalizeAppleText(rec.artist).trim();
      const tFull = normalizeAppleText(cleanAppleSearchTitle(rec.title)).trim();
      const tBase = normalizeAppleText(rec.title.replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '')).trim();
      for (const tKey of [tFull, tBase]) {
        if (aNorm && tKey && !byArtistTitle.has(`${aNorm}::${tKey}`)) {
          byArtistTitle.set(`${aNorm}::${tKey}`, { url, uri });
        }
      }
    }
  }
  return { byUri, byArtistTitle };
}

/** Look up an archived Spotify Canvas MP4 by track URI or strict artist + title key. */
export function matchSpotifyCanvasArchive(
  index: SpotifyCanvasArchiveIndex | null | undefined,
  query: { spotifyUri?: string; title: string; artist: string }
): { url: string; uri?: string } | null {
  if (!index) return null;
  const uri = extractSpotifyTrackUri(query.spotifyUri);
  if (uri) {
    const hit = index.byUri.get(uri);
    if (hit) return { url: hit, uri };
  }
  const cleanArtist = normalizeAppleText(query.artist.split(/[,&]/)[0] || '').trim();
  const cleanTitle = normalizeAppleText(cleanAppleSearchTitle(query.title)).trim();
  const baseTitle = normalizeAppleText(query.title.replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '')).trim();
  if (!cleanArtist || (!cleanTitle && !baseTitle)) return null;
  return (
    index.byArtistTitle.get(`${cleanArtist}::${cleanTitle}`) ||
    index.byArtistTitle.get(`${cleanArtist}::${baseTitle}`) ||
    null
  );
}

/**
 * Pick matching `spotify:track:<id>` URIs from Spotify Pathfinder `searchTracks` items.
 * Strictly validates artist + title overlap and rejects unrequested remix/slowed/karaoke variants.
 */
export function pickMatchingSpotifyTrackUris(
  items: ReadonlyArray<unknown>,
  targetArtist: string,
  targetTitle: string,
  maxUris = 2
): string[] {
  const cleanTitle = cleanAppleSearchTitle(targetTitle);
  const cleanArtist = targetArtist.split(/[,&]/)[0]?.trim() || targetArtist;
  const titleTokens = tokenizeAppleMatch(cleanTitle || targetTitle);
  const artistTokens = tokenizeAppleMatch(cleanArtist);
  if (titleTokens.length === 0 || !Array.isArray(items) || items.length === 0) return [];

  const targetNorm = normalizeAppleText(targetTitle);
  const wantsAlt = /\b(remix|slowed|reverb|sped\s*up|live|acoustic|cover|instrumental|karaoke)\b/i.test(targetTitle);

  const scored: Array<{ uri: string; score: number }> = [];
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const data = (raw as { item?: { data?: unknown } }).item?.data as
      | {
          uri?: unknown;
          name?: unknown;
          artists?: { items?: Array<{ profile?: { name?: unknown } }> };
        }
      | undefined;
    if (!data) continue;
    const uri = extractSpotifyTrackUri(data.uri);
    if (!uri) continue;

    const candTitle = typeof data.name === 'string' ? data.name.trim() : '';
    if (!candTitle) continue;
    const candArtists = Array.isArray(data.artists?.items)
      ? data.artists.items
          .map((a) => (typeof a?.profile?.name === 'string' ? a.profile.name.trim() : ''))
          .filter(Boolean)
          .join(' ')
      : '';

    const rTitle = normalizeAppleText(candTitle);
    const rArtist = normalizeAppleText(candArtists);

    if (/\b(karaoke|tribute|ringtone|8-bit)\b/.test(rTitle) && !wantsAlt) continue;
    if (!wantsAlt && /\b(remix|slowed|reverb|sped\s*up|live|acoustic|cover|instrumental)\b/.test(rTitle)) {
      continue;
    }

    if (artistTokens.length > 0) {
      const aHits = artistTokens.filter((a) => rArtist.includes(a)).length;
      if (aHits === 0) continue;
    }

    const candTitleClean = normalizeAppleText(cleanAppleSearchTitle(candTitle));
    const tHits = titleTokens.filter((t) => rTitle.includes(t)).length;
    const tRatio = tHits / titleTokens.length;
    if (tHits === 0 || (titleTokens.length >= 2 && tRatio < 0.6)) continue;

    let score = tRatio >= 0.99 ? 45 : 22;
    if (candTitleClean === normalizeAppleText(cleanTitle) || rTitle === targetNorm) score += 20;
    if (artistTokens.length > 0) {
      const aHits = artistTokens.filter((a) => rArtist.includes(a)).length;
      score += aHits === artistTokens.length ? 30 : 14;
    }
    if (score >= 45) {
      scored.push({ uri, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of scored) {
    if (!seen.has(s.uri)) {
      seen.add(s.uri);
      out.push(s.uri);
    }
    if (out.length >= maxUris) break;
  }
  return out;
}

// Pure-TS RFC 6238 SHA-1 TOTP + minimal EntityCanvases protobuf codec (zero native deps)
function sha1Bytes(input: Uint8Array): Uint8Array {
  const len = input.length;
  const bitLen = len * 8;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(input);
  buf[len] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Int32Array(80);

  for (let i = 0; i < paddedLen; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = view.getInt32(i + j * 4, false);
    for (let j = 16; j < 80; j++) {
      const n = w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16];
      w[j] = (n << 1) | (n >>> 31);
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let j = 0; j < 80; j++) {
      let f = 0;
      let k = 0;
      if (j < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (j < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (j < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (((a << 5) | (a >>> 27)) + f + e + k + w[j]) | 0;
      e = d;
      d = c;
      c = (b << 30) | (b >>> 2);
      b = a;
      a = temp;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }

  const out = new Uint8Array(20);
  const ov = new DataView(out.buffer);
  ov.setInt32(0, h0, false);
  ov.setInt32(4, h1, false);
  ov.setInt32(8, h2, false);
  ov.setInt32(12, h3, false);
  ov.setInt32(16, h4, false);
  return out;
}

/** Generate Spotify Web Player 6-digit RFC 6238 SHA-1 TOTP code from a ciphered secret array. */
export function generateSpotifyTotp(secretCipherBytes: ReadonlyArray<number>, timestampMs: number): string {
  const transformed = secretCipherBytes.map((b, i) => b ^ ((i % 33) + 9));
  const ascii = transformed.map((n) => String(n)).join('');
  const hex = Array.from(new TextEncoder().encode(ascii))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const keyBytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < keyBytes.length; i++) {
    keyBytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }

  const blockSize = 64;
  const k = keyBytes.length > blockSize ? sha1Bytes(keyBytes) : keyBytes;
  const oPad = new Uint8Array(blockSize).fill(0x5c);
  const iPad = new Uint8Array(blockSize).fill(0x36);
  for (let i = 0; i < k.length; i++) {
    oPad[i] ^= k[i];
    iPad[i] ^= k[i];
  }

  const counter = Math.floor(timestampMs / 1000 / 30);
  const msg = new Uint8Array(8);
  const mv = new DataView(msg.buffer);
  mv.setUint32(0, Math.floor(counter / 0x100000000), false);
  mv.setUint32(4, counter >>> 0, false);

  const innerInput = new Uint8Array(blockSize + 8);
  innerInput.set(iPad);
  innerInput.set(msg, blockSize);
  const innerHash = sha1Bytes(innerInput);

  const outerInput = new Uint8Array(blockSize + 20);
  outerInput.set(oPad);
  outerInput.set(innerHash, blockSize);
  const digest = sha1Bytes(outerInput);

  const offset = digest[19] & 0x0f;
  const code =
    (((digest[offset] & 0x7f) << 24) |
      ((digest[offset + 1] & 0xff) << 16) |
      ((digest[offset + 2] & 0xff) << 8) |
      (digest[offset + 3] & 0xff)) %
    1_000_000;
  return String(code).padStart(6, '0');
}

function encodeVarint(value: number): number[] {
  const bytes: number[] = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return bytes;
}

/** Encode Spotify `EntityCanvasesRequest` protobuf for `/canvaz-cache/v0/canvases`. */
export function encodeSpotifyCanvasRequest(trackUris: ReadonlyArray<string>): Uint8Array {
  const enc = new TextEncoder();
  const out: number[] = [];
  for (const uri of trackUris) {
    const uriBytes = enc.encode(uri);
    const entityMsg: number[] = [0x0a, ...encodeVarint(uriBytes.length), ...uriBytes];
    out.push(0x0a, ...encodeVarint(entityMsg.length), ...entityMsg);
  }
  return new Uint8Array(out);
}

/**
 * Decode Spotify `EntityCanvasesResponse` protobuf and extract a valid Canvas MP4 URL + URI.
 * Parses each `Canvas` entry independently so `url`, `uri`, and `track_uri` stay paired,
 * and prefers the entry matching `expectedTrackUri` when provided.
 */
export function decodeSpotifyCanvasResponse(
  bytes: Uint8Array,
  expectedTrackUri?: string | ReadonlyArray<string>
): { url: string; uri?: string } | null {
  const dec = new TextDecoder();
  const readVarint = (pos: number, limit: number): [number, number] | null => {
    let val = 0;
    let shift = 0;
    let i = pos;
    while (i < limit && i - pos < 5) {
      const b = bytes[i++];
      val |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) return [val >>> 0, i];
      shift += 7;
    }
    return null;
  };

  interface DecodedCanvasRecord {
    url?: string;
    uri?: string;
    trackUri?: string;
  }

  const records: DecodedCanvasRecord[] = [];
  const parseCanvasMessage = (start: number, end: number): DecodedCanvasRecord => {
    const rec: DecodedCanvasRecord = {};
    let i = start;
    while (i < end) {
      const tagRes = readVarint(i, end);
      if (!tagRes) break;
      const [tag, afterTag] = tagRes;
      const fieldNum = tag >>> 3;
      const wireType = tag & 0x07;
      i = afterTag;
      if (wireType === 0) {
        const v = readVarint(i, end);
        if (!v) break;
        i = v[1];
      } else if (wireType === 1) {
        i += 8;
      } else if (wireType === 5) {
        i += 4;
      } else if (wireType === 2) {
        const lenRes = readVarint(i, end);
        if (!lenRes) break;
        const [len, contentStart] = lenRes;
        const contentEnd = Math.min(end, contentStart + len);
        if (len > 4) {
          const text: string = dec.decode(bytes.subarray(contentStart, contentEnd)).trim();
          const isCanvasUrl = Boolean(isAllowedSpotifyCanvasUrl(text));
          if (isCanvasUrl) {
            if (!rec.url) rec.url = text;
          } else if (text.startsWith('spotify:canvas:')) {
            if (!rec.uri) rec.uri = text;
          } else if (text.startsWith('spotify:track:') || fieldNum === 5) {
            const parsedUri = extractSpotifyTrackUri(text);
            if (parsedUri && !rec.trackUri) rec.trackUri = parsedUri;
          } else if (len > 8 && fieldNum !== 1 && fieldNum !== 2 && fieldNum !== 5 && fieldNum !== 9) {
            const nested = parseCanvasMessage(contentStart, contentEnd);
            if (!rec.url && nested.url) rec.url = nested.url;
            if (!rec.uri && nested.uri) rec.uri = nested.uri;
            if (!rec.trackUri && nested.trackUri) rec.trackUri = nested.trackUri;
          }
        }
        i = contentEnd;
      } else {
        break;
      }
    }
    return rec;
  };

  let i = 0;
  while (i < bytes.length) {
    const tagRes = readVarint(i, bytes.length);
    if (!tagRes) break;
    const [tag, afterTag] = tagRes;
    const fieldNum = tag >>> 3;
    const wireType = tag & 0x07;
    i = afterTag;
    if (wireType === 0) {
      const v = readVarint(i, bytes.length);
      if (!v) break;
      i = v[1];
    } else if (wireType === 1) {
      i += 8;
    } else if (wireType === 5) {
      i += 4;
    } else if (wireType === 2) {
      const lenRes = readVarint(i, bytes.length);
      if (!lenRes) break;
      const [len, contentStart] = lenRes;
      const contentEnd = Math.min(bytes.length, contentStart + len);
      if (fieldNum === 1 && len > 8) {
        const rec = parseCanvasMessage(contentStart, contentEnd);
        if (rec.url) records.push(rec);
      } else if (len > 8) {
        const text = dec.decode(bytes.subarray(contentStart, contentEnd)).trim();
        if (isAllowedSpotifyCanvasUrl(text)) {
          records.push({ url: text });
        }
      }
      i = contentEnd;
    } else {
      break;
    }
  }

  if (records.length === 0) return null;
  const preferredList = Array.isArray(expectedTrackUri)
    ? expectedTrackUri.map((u) => extractSpotifyTrackUri(u)).filter((u): u is string => Boolean(u))
    : expectedTrackUri
      ? [extractSpotifyTrackUri(expectedTrackUri)].filter((u): u is string => Boolean(u))
      : [];
  let picked: DecodedCanvasRecord | undefined;
  for (const preferred of preferredList) {
    const match = records.find((r) => r.trackUri === preferred);
    if (match) {
      picked = match;
      break;
    }
  }
  picked = picked ?? records[0];
  return picked.url ? { url: picked.url, uri: picked.uri } : null;
}

export interface DailymotionVideoSearchItem {
  id?: string;
  title?: string;
  duration?: number;
  verified?: boolean;
  'owner.screenname'?: string;
  ownerScreenname?: string;
}

/**
 * Pick a high-confidence official Music Video ID from Dailymotion public search results.
 * Strictly requires artist AND title overlap so generic songs never steal clips.
 */
export function pickDailymotionVideoId(
  items: ReadonlyArray<DailymotionVideoSearchItem>,
  targetArtist: string,
  targetTitle: string,
  targetDurationSec = 180
): string | null {
  const artistTokens = tokenizeAppleMatch(targetArtist);
  const titleTokens = tokenizeAppleMatch(targetTitle);
  if (titleTokens.length === 0 || artistTokens.length === 0) return null;

  const wantsAlt = /\b(live|acoustic|remix|slowed|reverb|sped\s*up)\b/i.test(targetTitle);
  let bestId: string | null = null;
  let bestScore = -1;

  for (const item of items) {
    const id = typeof item?.id === 'string' ? item.id.trim() : '';
    if (!/^x[a-z0-9]{4,14}$/i.test(id)) continue;
    const dur = Number(item.duration || 0);
    if (dur > 0 && (dur < 25 || dur > 540)) continue;

    const rawTitle = normalizeAppleText(item.title || '');
    const rawOwner = normalizeAppleText(item['owner.screenname'] || item.ownerScreenname || '');
    const hayBoth = `${rawTitle} ${rawOwner}`;

    if (
      /\b(karaoke|tribute|cover|instrumental|lyric|lyrics|piano\s*tutorial|guitar\s*cover|reaction|review|unboxing|trailer|paroles|letra|tutorial)\b/.test(
        hayBoth
      )
    ) {
      continue;
    }
    if (!wantsAlt && /\b(remix|slowed|reverb|sped\s*up|live)\b/.test(rawTitle)) continue;

    const aHits = artistTokens.filter((a) => hayBoth.includes(a)).length;
    if (aHits === 0) continue;
    const tHits = titleTokens.filter((t) => rawTitle.includes(t)).length;
    const tRatio = tHits / titleTokens.length;
    if (tHits === 0 || (titleTokens.length >= 2 && tRatio < 0.6)) continue;

    let score = tRatio >= 0.99 ? 45 : 22;
    score += aHits === artistTokens.length ? 30 : 12;
    if (item.verified) score += 16;
    if (/\b(official|clip|mv|vevo|music\s*video)\b/.test(hayBoth)) score += 18;
    if (dur > 0 && targetDurationSec >= 45 && Math.abs(dur - targetDurationSec) <= 35) score += 10;

    if (score >= 50 && score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }

  return bestId;
}

const ARCHIVE_SLOWBEATS_LOOPS: ReadonlyArray<{ file: string; vibe: string }> = [
  { file: '001_512kb.mp4', vibe: 'abstract dark waves' },
  { file: '003_512kb.mp4', vibe: 'moody neon pulse' },
  { file: '005_512kb.mp4', vibe: 'cyber midnight bokeh' },
  { file: '006_512kb.mp4', vibe: 'ambient drift glow' },
  { file: '007_512kb.mp4', vibe: 'vapor synth light' },
  { file: '008_512kb.mp4', vibe: 'phonk night motion' },
  { file: '010_512kb.mp4', vibe: 'electronic pulse' },
  { file: '011_512kb.mp4', vibe: 'deep ambient shimmer' },
  { file: '012_512kb.mp4', vibe: 'slow dark visual' },
  { file: '014_512kb.mp4', vibe: 'urban skyline lights' },
  { file: '015_512kb.mp4', vibe: 'dreamy nocturnal glow' },
  { file: '016_512kb.mp4', vibe: 'hypnotic loop visual' },
  { file: '018_512kb.mp4', vibe: 'minimal dark aura' },
];

export const ALLOWED_AMBIENT_LOOP_FILES: ReadonlySet<string> = new Set(
  ARCHIVE_SLOWBEATS_LOOPS.map((x) => x.file)
);

/** Validate same-origin cached ambient loop path (`/api/canvas/ambient-loop/<file>`). */
export function isAllowedAmbientLoopProxyUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  const match = trimmed.match(/^\/api\/canvas\/ambient-loop\/([A-Za-z0-9_]+\.mp4)$/);
  return Boolean(match && ALLOWED_AMBIENT_LOOP_FILES.has(match[1]));
}

/** Validate direct stock MP4 URLs (https/http) OR same-origin allowlisted ambient loop paths. */
export function isAllowedStockMp4Url(raw: unknown): raw is string {
  return isAllowedAmbientLoopProxyUrl(raw) || isSafeCanvasVideoUrl(raw);
}

/** Pick a deterministic, fast-loading (~200–550 KB) cached keyless ambient VJ loop as fallback. */
export function pickKeylessMoodLoopClip(
  seedKey: string,
  moodQuery = ''
): { url: string; attribution: string } {
  const input = `${seedKey}|${moodQuery}`;
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const picked = ARCHIVE_SLOWBEATS_LOOPS[h % ARCHIVE_SLOWBEATS_LOOPS.length];
  return {
    url: `/api/canvas/ambient-loop/${picked.file}`,
    attribution: 'Ambient loop',
  };
}

/** Pick a deterministic direct archive.org ambient loop MP4 for serverless/static runtimes. */
export function pickDirectArchiveAmbientLoop(
  seedKey: string,
  moodQuery = ''
): { url: string; attribution: string } {
  const input = `${seedKey}|${moodQuery}`;
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const picked = ARCHIVE_SLOWBEATS_LOOPS[h % ARCHIVE_SLOWBEATS_LOOPS.length];
  return {
    url: `https://archive.org/download/4_SLOWBEATS/${picked.file}`,
    attribution: 'Ambient loop',
  };
}

/** Extract canonical Apple Music `{ country, albumId }` from an album URL. */
export function extractAppleAlbumIdAndCountry(
  albumUrl: string
): { country: string; albumId: string } | null {
  if (typeof albumUrl !== 'string') return null;
  const m = albumUrl.trim().match(/^https:\/\/music\.apple\.com\/([a-z]{2})\/album\/(?:[^/]+\/)?(\d{4,16})(?:[/?#]|$)/i);
  if (!m) return null;
  return { country: m[1].toLowerCase(), albumId: m[2] };
}

/** Extract a validated YouTube video ID from a Piped `/watch?v=...` URL. */
export function extractYouTubeIdFromPipedUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const m = trimmed.match(/[?&]v=([a-zA-Z0-9_-]{6,20})/);
  return m && isValidYouTubeVideoId(m[1]) ? m[1] : null;
}

/** Parse and rank public Piped search items into Canvas YouTube candidates. */
export function parsePipedCanvasCandidates(
  track: { title: string; artist: string; durationSec?: number },
  items: ReadonlyArray<unknown>,
  maxCandidates = 6
): CanvasVideoCandidate[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const seen = new Set<string>();
  const out: CanvasVideoCandidate[] = [];

  for (const raw of items.slice(0, 16)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as {
      url?: unknown;
      title?: unknown;
      uploaderName?: unknown;
      duration?: unknown;
      thumbnail?: unknown;
    };
    const videoId = extractYouTubeIdFromPipedUrl(item.url);
    if (!videoId || seen.has(videoId)) continue;
    seen.add(videoId);

    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 140) : '';
    const channel = typeof item.uploaderName === 'string' ? item.uploaderName.trim().slice(0, 90) : '';
    const durationSec = Math.max(0, Math.round(Number(item.duration || 0)));
    const scored = scoreCanvasVideoCandidate(track, { videoId, title, channel, durationSec });
    if (scored.score < 10) continue;

    const thumbnailUrl =
      typeof item.thumbnail === 'string' && isSafeCanvasVideoUrl(item.thumbnail)
        ? item.thumbnail.trim()
        : `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;

    out.push({
      videoId,
      title,
      channel,
      durationSec,
      thumbnailUrl,
      score: scored.score,
      kind: scored.kind,
    });
  }

  return out.sort((a, b) => b.score - a.score).slice(0, maxCandidates);
}

export interface AppleMusicSearchItem {
  collectionViewUrl?: string;
  artistName?: string;
  trackName?: string;
  collectionName?: string;
}

export interface AppleMusicVideoItem {
  artistName?: string;
  trackName?: string;
  previewUrl?: string;
  trackViewUrl?: string;
  artworkUrl100?: string;
}

function tokenizeAppleMatch(s: string): string[] {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !['the', 'and', 'feat', 'ft', 'with', 'remaster', 'remastered', 'deluxe', 'edition', 'explicit', 'clean', 'version', 'single', 'ep'].includes(w));
}

function normalizeAppleText(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** Clean track title for Apple Music / iTunes lookups (strips bare and parenthetical feat./ft. and version noise). */
export function cleanAppleSearchTitle(trackTitle: string): string {
  return String(trackTitle || '')
    .replace(/\s*[\(\[](?:feat\.?|ft\.?|official|lyric|audio|video|slowed|reverb|sped\s*up|explicit|clean|hd|4k|remaster)[^\)\]]*[\)\]]/gi, '')
    .replace(/\s+(?:feat\.?|ft\.?|with)\s+.+$/i, '')
    .replace(/\s*[-–—]\s*(?:slowed|reverb|sped\s*up|remaster(?:ed)?|radio\s*edit|single).*$/i, '')
    .trim();
}

/**
 * Score and deduplicate Apple Music album URLs from iTunes Search results.
 * Strictly requires matching artist AND matching song/album so a track never
 * borrows motion artwork from a different artist or a different album.
 */
export function rankAppleAlbumUrls(
  results: AppleMusicSearchItem[],
  targetArtist: string,
  targetTitle: string,
  isAlbumSearch: boolean,
  maxUrls = 3,
  targetAlbum = ''
): string[] {
  const targetArtistTokens = tokenizeAppleMatch(targetArtist);
  const targetTitleTokens = tokenizeAppleMatch(targetTitle);
  const targetAlbumTokens = tokenizeAppleMatch(targetAlbum);

  const scored = results
    .filter(
      (r): r is AppleMusicSearchItem & { collectionViewUrl: string } =>
        typeof r?.collectionViewUrl === 'string' && r.collectionViewUrl.startsWith('https://music.apple.com/')
    )
    .map((r) => {
      const cleanUrl = r.collectionViewUrl.split('?')[0];
      const rArtist = normalizeAppleText(r.artistName || '');
      const rTrack = normalizeAppleText(r.trackName || '');
      const rAlbum = normalizeAppleText(r.collectionName || '');
      const rTitle = isAlbumSearch ? rAlbum : rTrack;
      let score = 0;

      // Hard gate: never match a completely different artist
      if (targetArtistTokens.length > 0) {
        const rArtistTokSet = new Set(tokenizeAppleMatch(r.artistName || ''));
        const hits = targetArtistTokens.filter((a) => rArtistTokSet.has(a) || rArtist.includes(a)).length;
        if (hits === 0) return { cleanUrl, score: -999 };
        score += hits === targetArtistTokens.length ? 30 : 16;
      }

      // Hard gate: require matching song title on song searches, or album/title match on album searches
      if (!isAlbumSearch) {
        if (targetTitleTokens.length > 0) {
          const rTrackTokens = tokenizeAppleMatch(cleanAppleSearchTitle(r.trackName || '') || r.trackName || '');
          const rTrackTokSet = new Set(rTrackTokens);
          const hits = targetTitleTokens.filter((t) => rTrackTokSet.has(t)).length;
          const ratio = hits / targetTitleTokens.length;
          if (hits === 0 || (targetTitleTokens.length >= 2 && ratio < 0.5)) {
            return { cleanUrl, score: -999 };
          }
          // Prevent 1-word titles (e.g. "Angel") from matching longer unrelated tracks ("Every Angel Is Terrifying")
          if (targetTitleTokens.length === 1 && rTrackTokens.length >= 3) {
            return { cleanUrl, score: -999 };
          }
          const extraRatio = rTrackTokens.length / targetTitleTokens.length;
          score += ratio >= 0.99 ? (extraRatio <= 1.5 ? 34 : 20) : 18;
        }
      } else {
        const matchTokens = targetAlbumTokens.length > 0 ? targetAlbumTokens : targetTitleTokens;
        if (matchTokens.length > 0) {
          const rAlbumTokSet = new Set(tokenizeAppleMatch(r.collectionName || ''));
          const hits = matchTokens.filter((t) => rAlbumTokSet.has(t) || rAlbum.includes(t)).length;
          const ratio = hits / matchTokens.length;
          if (hits === 0 || (matchTokens.length >= 2 && ratio < 0.5)) {
            return { cleanUrl, score: -999 };
          }
          score += ratio >= 0.99 ? 34 : 18;
        }
      }

      if (/\b(karaoke|tribute|cover|instrumental|sped up|slowed|ringtone|8-bit)\b/.test(`${rTitle} ${rAlbum}`)) {
        score -= 80;
      } else if (/\b(remix|live|acoustic|b-sides)\b/.test(`${rTitle} ${rAlbum}`)) {
        const wantsRemix = /\b(remix|live|acoustic)\b/i.test(targetTitle);
        if (!wantsRemix) score -= 35;
      }
      if (/\s-\s*single$/.test(rAlbum)) score -= 18;
      else if (/\s-\s*ep$/.test(rAlbum)) score -= 6;
      return { cleanUrl, score };
    })
    .filter((x) => x.score >= 25)
    .sort((a, b) => b.score - a.score);

  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of scored) {
    if (!seen.has(item.cleanUrl)) {
      seen.add(item.cleanUrl);
      out.push(item.cleanUrl);
    }
    if (out.length >= maxUrls) break;
  }
  return out;
}

/**
 * Pick the best official iTunes Music Video H.264 preview URL matching BOTH artist AND title.
 */
export function pickAppleMusicVideoPreview(
  results: AppleMusicVideoItem[],
  targetArtist: string,
  targetTitle: string
): { url: string; posterUrl?: string } | null {
  const artistTokens = tokenizeAppleMatch(targetArtist);
  const titleTokens = tokenizeAppleMatch(targetTitle);
  if (titleTokens.length === 0) return null;

  const wantsLive = /\b(live|acoustic|remix)\b/i.test(targetTitle);

  const scored = results
    .filter((r): r is AppleMusicVideoItem & { previewUrl: string } => isAllowedAppleVideoUrl(r?.previewUrl))
    .map((r) => {
      const rArtist = normalizeAppleText(r.artistName || '');
      const rTitle = normalizeAppleText(r.trackName || '');
      if (artistTokens.length > 0) {
        const aHits = artistTokens.filter((a) => rArtist.includes(a)).length;
        if (aHits === 0) return null;
      }
      const tHits = titleTokens.filter((t) => rTitle.includes(t)).length;
      const tRatio = tHits / titleTokens.length;
      if (tHits === 0 || (titleTokens.length >= 2 && tRatio < 0.6)) return null;

      let score = tRatio >= 0.99 ? 50 : 28;
      if (artistTokens.length > 0) {
        const aHits = artistTokens.filter((a) => rArtist.includes(a)).length;
        score += aHits === artistTokens.length ? 30 : 14;
      }
      const rSlug = typeof r.trackViewUrl === 'string'
        ? normalizeAppleText(r.trackViewUrl.split('?')[0].replace(/[-/]+/g, ' '))
        : '';
      const rCombined = `${rTitle} ${rSlug}`;
      if (/\b(karaoke|tribute|cover|instrumental|lyric|behind the scenes|interview|teaser|trailer)\b/.test(rCombined)) {
        return null;
      }
      if (!wantsLive && /\b(live|remix|halftime|performance|victorias?\s*secret|fashion\s*show)\b/.test(rCombined)) {
        score -= 55;
      }
      if (score < 40) return null;
      const rawPoster = typeof r.artworkUrl100 === 'string' && isSafeCanvasVideoUrl(r.artworkUrl100)
        ? r.artworkUrl100.replace(/\/\d+x\d+bb\./, '/600x600bb.')
        : undefined;
      return { url: r.previewUrl.trim(), posterUrl: rawPoster, score };
    })
    .filter((x): x is { url: string; posterUrl: string | undefined; score: number } => x !== null)
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  return best ? { url: best.url, posterUrl: best.posterUrl } : null;
}

/**
 * Extract matching Apple Music music-video page URLs from music.apple.com/us/search HTML.
 * Useful when iTunes Search omits previewUrl or misses international/new releases.
 */
export function extractAppleMusicVideoPageUrlsFromSearchHtml(
  html: string,
  targetTitle: string,
  maxUrls = 3
): string[] {
  if (!html || html.length < 100) return [];
  const titleTokens = tokenizeAppleMatch(targetTitle);
  if (titleTokens.length === 0) return [];
  const wantsLive = /\b(live|acoustic|remix)\b/i.test(targetTitle);
  const matches = html.match(/https:\/\/music\.apple\.com\/[a-z]{2}\/music-video\/[a-z0-9-]+\/\d+/gi) || [];
  const seen = new Set<string>();
  const scored: Array<{ url: string; score: number }> = [];

  for (const raw of matches) {
    const clean = raw.split('?')[0];
    if (seen.has(clean)) continue;
    seen.add(clean);
    const slugMatch = clean.match(/\/music-video\/([^/]+)\/\d+/i);
    if (!slugMatch) continue;
    const slug = slugMatch[1].toLowerCase().replace(/-/g, ' ');
    if (/\b(karaoke|tribute|cover|instrumental|lyric video|behind the scenes|interview|teaser|trailer)\b/.test(slug)) {
      continue;
    }
    const hits = titleTokens.filter((t) => slug.includes(t)).length;
    const ratio = hits / titleTokens.length;
    if (hits === 0 || (titleTokens.length >= 2 && ratio < 0.6)) continue;
    let score = ratio >= 0.99 ? 50 : 28;
    if (!wantsLive && /\b(live|remix|victorias secret|halftime|performance|wembley)\b/.test(slug)) {
      score -= 35;
    }
    scored.push({ url: clean, score });
  }

  return scored
    .filter((x) => x.score >= 25)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxUrls)
    .map((x) => x.url);
}

/**
 * Pick matching official Apple Music Video page URLs (trackViewUrl) whose previewUrl was omitted
 * by the iTunes Search API (common for deluxe video albums like Starboy, Die For You, Timeless).
 */
export function rankAppleMusicVideoPageUrls(
  results: AppleMusicVideoItem[],
  targetArtist: string,
  targetTitle: string,
  maxUrls = 2
): string[] {
  const artistTokens = tokenizeAppleMatch(targetArtist);
  const titleTokens = tokenizeAppleMatch(targetTitle);
  if (titleTokens.length === 0) return [];
  const wantsLive = /\b(live|acoustic|remix)\b/i.test(targetTitle);

  const scored = results
    .filter(
      (r): r is AppleMusicVideoItem & { trackViewUrl: string } =>
        typeof r?.trackViewUrl === 'string' &&
        /^https:\/\/music\.apple\.com\/[a-z]{2}\/music-video\//.test(r.trackViewUrl)
    )
    .map((r) => {
      const rArtist = normalizeAppleText(r.artistName || '');
      const rTitle = normalizeAppleText(r.trackName || '');
      if (artistTokens.length > 0 && !artistTokens.some((a) => rArtist.includes(a))) return null;
      const tHits = titleTokens.filter((t) => rTitle.includes(t)).length;
      const tRatio = tHits / titleTokens.length;
      if (tHits === 0 || (titleTokens.length >= 2 && tRatio < 0.6)) return null;
      const rSlug = normalizeAppleText(r.trackViewUrl.split('?')[0].replace(/[-/]+/g, ' '));
      const rCombined = `${rTitle} ${rSlug}`;
      if (/\b(karaoke|tribute|cover|instrumental|lyric|behind the scenes|interview|teaser|trailer)\b/.test(rCombined)) {
        return null;
      }
      let score = tRatio >= 0.99 ? 50 : 28;
      if (artistTokens.length > 0) {
        const aHits = artistTokens.filter((a) => rArtist.includes(a)).length;
        score += aHits === artistTokens.length ? 30 : 14;
      }
      if (!wantsLive && /\b(live|remix|halftime|performance|victorias?\s*secret|fashion\s*show)\b/.test(rCombined)) {
        score -= 55;
      }
      if (isAllowedAppleVideoUrl(r.previewUrl)) score += 10;
      return { url: r.trackViewUrl.split('?')[0], score };
    })
    .filter((x): x is { url: string; score: number } => x !== null && x.score >= 40)
    .sort((a, b) => b.score - a.score);

  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of scored) {
    if (!seen.has(item.url)) {
      seen.add(item.url);
      out.push(item.url);
    }
    if (out.length >= maxUrls) break;
  }
  return out;
}

/** Decide whether a canvas lookup payload is healthy and useful enough to cache long-term. */
export function shouldCacheCanvasLookup(payload: {
  spotifyCanvasUrl?: string;
  appleMotionUrl?: string;
  appleVideoUrl?: string;
  dailymotionHlsUrl?: string;
  candidates?: ReadonlyArray<unknown>;
  stockMp4Url?: string;
  degraded?: boolean;
}): boolean {
  if (payload.spotifyCanvasUrl && isAllowedSpotifyCanvasUrl(payload.spotifyCanvasUrl)) return true;
  if (payload.appleMotionUrl && isAllowedAppleMotionUrl(payload.appleMotionUrl)) return true;
  if (payload.appleVideoUrl && isAllowedAppleVideoUrl(payload.appleVideoUrl)) return true;
  if (payload.dailymotionHlsUrl && isAllowedDailymotionProxyUrl(payload.dailymotionHlsUrl)) return true;
  if (payload.degraded) return false;
  if (Array.isArray(payload.candidates) && payload.candidates.length > 0) return true;
  if (payload.stockMp4Url && isAllowedStockMp4Url(payload.stockMp4Url)) return true;
  return false;
}

/** Validate and sanitize a cached CanvasLookupResult read from localStorage. */
export function validateCachedCanvasLookup(raw: unknown, maxAgeMs: number): CanvasLookupResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<CanvasLookupResult>;
  if (typeof obj.trackKey !== 'string' || !obj.trackKey) return null;
  if (typeof obj.fetchedAt !== 'number' || !Number.isFinite(obj.fetchedAt)) return null;
  if (Date.now() - obj.fetchedAt >= maxAgeMs) return null;
  if (obj.degraded) return null;

  const spotifyCanvasUrl =
    obj.spotifyCanvasUrl && isAllowedSpotifyCanvasUrl(obj.spotifyCanvasUrl)
      ? obj.spotifyCanvasUrl.trim()
      : undefined;
  const spotifyCanvasUri =
    typeof obj.spotifyCanvasUri === 'string' && obj.spotifyCanvasUri.startsWith('spotify:canvas:')
      ? obj.spotifyCanvasUri.trim().slice(0, 80)
      : undefined;
  const appleMotionUrl =
    obj.appleMotionUrl && isAllowedAppleMotionUrl(obj.appleMotionUrl) ? obj.appleMotionUrl.trim() : undefined;
  const appleMotionAspect =
    obj.appleMotionAspect === 'tall' || obj.appleMotionAspect === 'square' ? obj.appleMotionAspect : undefined;
  const appleMotionPosterUrl =
    typeof obj.appleMotionPosterUrl === 'string' && isSafeCanvasVideoUrl(obj.appleMotionPosterUrl)
      ? obj.appleMotionPosterUrl
      : undefined;
  const appleVideoUrl =
    obj.appleVideoUrl && isAllowedAppleVideoUrl(obj.appleVideoUrl) ? obj.appleVideoUrl.trim() : undefined;
  const appleVideoPosterUrl =
    typeof obj.appleVideoPosterUrl === 'string' && isSafeCanvasVideoUrl(obj.appleVideoPosterUrl)
      ? obj.appleVideoPosterUrl
      : undefined;
  const dailymotionHlsUrl =
    obj.dailymotionHlsUrl && isAllowedDailymotionProxyUrl(obj.dailymotionHlsUrl)
      ? obj.dailymotionHlsUrl.trim()
      : undefined;

  const youtubeCandidates = Array.isArray(obj.youtubeCandidates)
    ? obj.youtubeCandidates.filter(
        (c): c is CanvasVideoCandidate =>
          Boolean(c) && typeof c === 'object' && isValidYouTubeVideoId((c as CanvasVideoCandidate).videoId)
      )
    : [];

  const stockMp4Url =
    typeof obj.stockMp4Url === 'string' && isAllowedStockMp4Url(obj.stockMp4Url) ? obj.stockMp4Url : undefined;

  if (
    !spotifyCanvasUrl &&
    !appleMotionUrl &&
    !appleVideoUrl &&
    !dailymotionHlsUrl &&
    youtubeCandidates.length === 0 &&
    !stockMp4Url
  ) {
    return null;
  }

  return {
    trackKey: obj.trackKey,
    ...(spotifyCanvasUrl ? { spotifyCanvasUrl, spotifyCanvasUri } : {}),
    ...(appleMotionUrl ? { appleMotionUrl, appleMotionAspect, appleMotionPosterUrl } : {}),
    ...(appleVideoUrl ? { appleVideoUrl, appleVideoPosterUrl } : {}),
    ...(dailymotionHlsUrl ? { dailymotionHlsUrl } : {}),
    youtubeCandidates,
    ...(stockMp4Url
      ? {
          stockMp4Url,
          stockProvider:
            obj.stockProvider === 'pexels' || obj.stockProvider === 'pixabay' || obj.stockProvider === 'archive'
              ? obj.stockProvider
              : undefined,
          stockAttribution: typeof obj.stockAttribution === 'string' ? obj.stockAttribution.slice(0, 80) : undefined,
        }
      : {}),
    ...(typeof obj.spotifyAuthActive === 'boolean' ? { spotifyAuthActive: obj.spotifyAuthActive } : {}),
    fetchedAt: obj.fetchedAt,
  };
}

/**
 * Returns true when a lookup only contains a generic ambient loop backup (no track-specific
 * Spotify Canvas, Apple Motion, Apple MV, Dailymotion MV, or YouTube MV candidate).
 * Lets the UI show the loop immediately while silently retrying for a real track visual.
 */
export function isLowQualityCachedCanvasLookup(
  entry: CanvasLookupResult | null | undefined
): boolean {
  if (!entry) return true;
  if (entry.spotifyCanvasUrl && isAllowedSpotifyCanvasUrl(entry.spotifyCanvasUrl)) return false;
  if (entry.appleMotionUrl && isAllowedAppleMotionUrl(entry.appleMotionUrl)) return false;
  if (entry.appleVideoUrl && isAllowedAppleVideoUrl(entry.appleVideoUrl)) return false;
  if (entry.dailymotionHlsUrl && isAllowedDailymotionProxyUrl(entry.dailymotionHlsUrl)) return false;
  if (Array.isArray(entry.youtubeCandidates) && entry.youtubeCandidates.some((c) => c.score >= 10)) {
    return false;
  }
  return true;
}

/**
 * Compute a Spotify Canvas-style short looping window (3–8s) inside a full video.
 * Avoids black intro frames, logos, and outro credit screens.
 */
export function computeCanvasLoopWindow(
  totalDurationSec: number,
  options?: {
    preset?: CanvasSegmentPreset;
    clipDurationSec?: number;
    customStartSec?: number;
  }
): CanvasLoopWindow {
  const preset: CanvasSegmentPreset = options?.preset ?? 'hook';
  const targetLen = clampCanvasClipDuration(options?.clipDurationSec);
  const safeTotal = Number.isFinite(totalDurationSec) && totalDurationSec > 0 ? totalDurationSec : 180;

  if (safeTotal <= CANVAS_MIN_CLIP_SEC + 0.5) {
    return {
      startSec: 0,
      endSec: Math.max(CANVAS_MIN_CLIP_SEC, Math.round(safeTotal * 10) / 10),
      durationSec: Math.max(CANVAS_MIN_CLIP_SEC, Math.round(safeTotal * 10) / 10),
      preset,
    };
  }

  const clipLen = Math.min(targetLen, Math.max(CANVAS_MIN_CLIP_SEC, safeTotal - 1));
  const maxStart = Math.max(0, Math.floor(safeTotal - clipLen - 1));

  let startSec = 0;
  if (preset === 'custom' && typeof options?.customStartSec === 'number' && Number.isFinite(options.customStartSec)) {
    startSec = Math.round(options.customStartSec);
  } else if (preset === 'intro') {
    startSec = safeTotal > 45 ? 10 : Math.min(4, maxStart);
  } else if (preset === 'chorus') {
    startSec = Math.round(safeTotal * 0.36);
  } else if (preset === 'bridge') {
    startSec = Math.round(safeTotal * 0.66);
  } else {
    // 'hook': lands cleanly past typical MV intros/titles into main visual energy
    startSec = safeTotal < 60 ? Math.round(safeTotal * 0.22) : Math.max(24, Math.round(safeTotal * 0.28));
  }

  const clampedStart = Math.max(0, Math.min(maxStart, startSec));
  const endSec = Math.round((clampedStart + clipLen) * 10) / 10;

  return {
    startSec: clampedStart,
    endSec,
    durationSec: Math.round((endSec - clampedStart) * 10) / 10,
    preset,
  };
}

/**
 * Clean artist/title tokens for matching official music videos / visualizers.
 */
function normalizeMatchTokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !['feat', 'ft', 'the', 'and', 'with', 'slowed', 'reverb', 'sped', 'up'].includes(w));
}

/**
 * Score a YouTube search result for suitability as a muted Canvas visual clip.
 * Strongly rewards official music videos & visualizers; strongly penalizes static
 * "- Topic" Art Tracks, lyric videos, reactions, karaoke, and long mixes.
 */
export function scoreCanvasVideoCandidate(
  track: { title: string; artist: string; durationSec?: number },
  candidate: { videoId: string; title: string; channel: string; durationSec: number }
): { score: number; kind: CanvasVideoCandidate['kind'] } {
  if (!isValidYouTubeVideoId(candidate.videoId)) {
    return { score: -999, kind: 'video' };
  }

  const rawTitle = (candidate.title || '').toLowerCase();
  const rawChannel = (candidate.channel || '').toLowerCase();
  const dur = Number.isFinite(candidate.durationSec) ? candidate.durationSec : 0;

  // Reject compilations, shorts fragments too tiny, or hour-long mixes
  if (dur > 0 && (dur < 20 || dur > 540)) {
    return { score: -500, kind: 'video' };
  }

  let score = 0;
  let kind: CanvasVideoCandidate['kind'] = 'video';

  // Visual richness rewards (multilingual: EN/FR/ES/PT/DE/IT)
  if (/\b(official\s*canvas|canvas\s*loop|spotify\s*canvas)\b/.test(rawTitle)) {
    score += 70;
    kind = 'canvas';
  } else if (
    /\b(official\s*(?:music\s*)?video|music\s*video|clip\s*officiel|clip\s*vid[eé]o|vid[eé]o\s*officielle|video\s*oficial|videoclip\s*oficial|clipe\s*oficial|offizielles\s*video|video\s*ufficiale|\bmv\b|\bm\/v\b)\b/.test(
      rawTitle
    )
  ) {
    score += 56;
    kind = 'music_video';
  } else if (/\b(official\s*visuali[sz]er|visuali[sz]er|visual\s*video|loop(?:ing)?\s*visual)\b/.test(rawTitle)) {
    score += 52;
    kind = 'visualizer';
  } else if (/\b(live\s*session|live\s*performance|colors\s*show|tiny\s*desk|vevo\s*live)\b/.test(rawTitle)) {
    score += 24;
    kind = 'live';
  }

  // Official channel bonus
  if (/vevo/.test(rawChannel) || /official/.test(rawChannel)) {
    score += 18;
  }

  // Penalize static Art Tracks ("Topic" channels and "Official Audio")
  if (/\s*-\s*topic$/.test(rawChannel)) {
    score -= 48;
  }
  if (/\b(official\s*audio|audio\s*only|static\s*audio)\b/.test(rawTitle) && kind === 'video') {
    score -= 36;
  }

  // Penalize text-heavy / off-topic uploads (lyrics on screen, subtitles, covers, reactions, long mixes)
  if (/\b(lyric(?:s)?\s*video|official\s*lyric|with\s*lyrics|lyrics\s*on\s*screen|on\s*screen\s*lyrics|lyrics|karaoke|instrumental|tutorial|reaction|review|behind\s*the\s*scenes|interview|podcast|piano\s*cover|guitar\s*cover|drum\s*cover|nightcore|8d\s*audio|bass\s*boosted|1\s*hour|loop\s*1\s*hour|sub\s*espa[nñ]ol|subtitulad[oa]|legendado|tradu[cç][aã]o|traducida|letra|paroles|version\s*skyrock|eng\s*sub)\b/.test(rawTitle)) {
    score -= 48;
  }
  const wantsAltVariant = /\b(remix|slowed|reverb|sped\s*up|mashup|bootleg)\b/i.test(track.title);
  if (!wantsAltVariant && /\b(remix|slowed|reverb|sped\s*up|mashup|bootleg)\b/.test(rawTitle)) {
    score -= 72;
  }

  // Track title & artist overlap
  const titleTokens = normalizeMatchTokens(track.title);
  const artistTokens = normalizeMatchTokens(track.artist);
  const hayTitle = rawTitle.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const hayBoth = `${hayTitle} ${rawChannel.normalize('NFD').replace(/[\u0300-\u036f]/g, '')}`;

  const titleHits = titleTokens.filter((t) => hayTitle.includes(t)).length;
  const artistHits = artistTokens.filter((a) => hayBoth.includes(a)).length;

  if (titleTokens.length > 0) {
    const ratio = titleHits / titleTokens.length;
    if (ratio >= 0.99) score += 32;
    else if (ratio >= 0.6) score += 18;
    else if (ratio === 0) score -= 60;
  }

  if (artistTokens.length > 0) {
    const ratio = artistHits / artistTokens.length;
    if (ratio >= 0.6) score += 26;
    else if (ratio > 0) score += 12;
    else score -= 35;
  }

  // Prefer duration close to original song (when known)
  if (dur > 0 && track.durationSec && track.durationSec >= 45) {
    const diff = Math.abs(dur - track.durationSec);
    if (diff <= 15) score += 12;
    else if (diff <= 45) score += 6;
    else if (diff > 150) score -= 18;
  }

  return { score, kind };
}

/**
 * Build a concise search query tailored to find official moving music videos or visualizers.
 */
export function buildCanvasVideoQuery(track: Pick<Track, 'title' | 'artist'>): string {
  const cleanTitle = (track.title || '')
    .replace(/\s*[\(\[](?:official\s*(?:audio|video)|lyric(?:s)?|hd|hq|4k|explicit|clean)[^\)\]]*[\)\]]/gi, '')
    .trim();
  const cleanArtist = (track.artist || '').split(/[,&]/)[0]?.trim() || '';
  return [cleanArtist, cleanTitle, 'official video'].filter(Boolean).join(' ').slice(0, 110);
}

/**
 * Build a fallback stock-loop mood query (used when optional Pexels/Pixabay key is configured).
 */
export function buildMoodLoopQuery(track: Pick<Track, 'genre' | 'energy' | 'bpm'>): string {
  const g = (track.genre || '').toLowerCase();
  if (g.includes('lofi') || g.includes('lo-fi') || g.includes('chill')) return 'lofi night rain neon aesthetic';
  if (g.includes('phonk') || g.includes('drift') || g.includes('trap')) return 'dark neon car night city';
  if (g.includes('synth') || g.includes('cyber') || g.includes('electronic') || g.includes('house') || g.includes('techno')) {
    return 'neon abstract tunnel laser lights';
  }
  if (g.includes('rock') || g.includes('metal') || g.includes('punk')) return 'concert stage smoke red lights';
  if (g.includes('jazz') || g.includes('soul') || g.includes('r&b') || g.includes('blues')) return 'moody bokeh warm night city';
  if (g.includes('ambient') || g.includes('classical') || g.includes('piano')) return 'slow clouds moonlight ocean waves';
  if (g.includes('hip') || g.includes('rap')) return 'night city skyline moody lights';
  if (g.includes('pop') || g.includes('dance')) return 'colorful abstract light bokeh';
  if (typeof track.energy === 'number' && track.energy >= 0.72) return 'abstract neon pulse lights';
  return 'abstract dark moody light waves';
}

/** Stable key for caching & per-track Canvas clip overrides. */
export function getTrackCanvasKey(track: Pick<Track, 'id' | 'title' | 'artist'>): string {
  if (track.id && !track.id.startsWith('temp-')) return track.id;
  return `${track.artist.toLowerCase().trim()}::${track.title.toLowerCase().trim()}`;
}

/** Cache key for lookup responses; incorporates `spotifyUri` so late-enriched URIs re-query Canvas. */
export function getCanvasLookupCacheKey(trackKey: string, spotifyUri?: string | null): string {
  const cleanUri = extractSpotifyTrackUri(spotifyUri);
  return cleanUri ? `${trackKey}::${cleanUri}` : trackKey;
}

/**
 * Compute official YouTube IFrame playerVars tailored for a silent Canvas background clip.
 * Note: actual `[startSec, endSec]` seamless looping is enforced via player polling so YouTube
 * never resets to 0:00 or flashes its end-screen suggestions.
 */
export function buildYouTubeCanvasPlayerVars(loop: CanvasLoopWindow): Record<string, string | number> {
  const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  return {
    enablejsapi: 1,
    autoplay: 1,
    mute: 1,
    controls: 0,
    disablekb: 1,
    fs: 0,
    iv_load_policy: 3,
    modestbranding: 1,
    playsinline: 1,
    rel: 0,
    start: Math.max(0, Math.floor(loop.startSec)),
    loop: 0,
    ...(origin ? { origin } : {}),
  };
}

/**
 * Return a deterministic subtle motion style class for the ambient artwork fallback.
 */
export function getCanvasMotionVariant(seed: string): 'drift' | 'zoom' | 'pan' {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const mod = h % 3;
  return mod === 0 ? 'drift' : mod === 1 ? 'zoom' : 'pan';
}

/** Load global Canvas preferences from localStorage safely. */
export function loadCanvasPreferences(): CanvasPreferences {
  try {
    const raw = localStorage.getItem(CANVAS_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CANVAS_PREFERENCES };
    return normalizeCanvasPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_CANVAS_PREFERENCES };
  }
}

/** Save global Canvas preferences to localStorage safely. */
export function saveCanvasPreferences(prefs: CanvasPreferences): void {
  try {
    localStorage.setItem(CANVAS_PREFS_STORAGE_KEY, JSON.stringify(normalizeCanvasPreferences(prefs)));
  } catch {
    // Ignore storage quota errors
  }
}

/** Load persisted per-track Canvas clip overrides. */
export function loadAllCanvasOverrides(): Record<string, TrackCanvasOverride> {
  try {
    const raw = localStorage.getItem(CANVAS_OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, TrackCanvasOverride>;
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, TrackCanvasOverride> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!v || typeof v !== 'object') continue;
      const entry: TrackCanvasOverride = {};
      if (v.mode === 'clip' || v.mode === 'motion' || v.mode === 'cover') entry.mode = v.mode;
      if (
        v.preset === 'hook' ||
        v.preset === 'intro' ||
        v.preset === 'chorus' ||
        v.preset === 'bridge' ||
        v.preset === 'custom'
      ) {
        entry.preset = v.preset;
      }
      if (typeof v.customStartSec === 'number' && Number.isFinite(v.customStartSec) && v.customStartSec >= 0) {
        entry.customStartSec = Math.round(v.customStartSec);
      }
      if (typeof v.clipDurationSec === 'number' && Number.isFinite(v.clipDurationSec)) {
        entry.clipDurationSec = clampCanvasClipDuration(v.clipDurationSec);
      }
      if (isValidYouTubeVideoId(v.videoId)) entry.videoId = v.videoId.trim();
      if (
        v.preferSource === 'spotify_canvas' ||
        v.preferSource === 'apple_motion' ||
        v.preferSource === 'youtube_clip'
      ) {
        entry.preferSource = v.preferSource;
      }
      // Never persist blob: URLs across reloads
      if (
        typeof v.customVideoUrl === 'string' &&
        !v.customVideoUrl.trim().startsWith('blob:') &&
        isSafeCanvasVideoUrl(v.customVideoUrl)
      ) {
        entry.customVideoUrl = v.customVideoUrl.trim();
      }
      if (Object.keys(entry).length > 0) clean[k] = entry;
    }
    return clean;
  } catch {
    return {};
  }
}

export function getTrackCanvasOverride(trackKey: string): TrackCanvasOverride | null {
  if (!trackKey) return null;
  const all = loadAllCanvasOverrides();
  return all[trackKey] ?? null;
}

export function saveTrackCanvasOverride(trackKey: string, override: TrackCanvasOverride): void {
  if (!trackKey) return;
  try {
    const all = loadAllCanvasOverrides();
    const persisted: TrackCanvasOverride = { ...override };
    if (persisted.customVideoUrl?.startsWith('blob:')) {
      delete persisted.customVideoUrl;
      delete persisted.localLabel;
    }
    if (Object.keys(persisted).length === 0) {
      delete all[trackKey];
    } else {
      all[trackKey] = persisted;
    }
    const keys = Object.keys(all);
    if (keys.length > MAX_STORED_OVERRIDES) {
      keys.slice(0, keys.length - MAX_STORED_OVERRIDES).forEach((k) => delete all[k]);
    }
    localStorage.setItem(CANVAS_OVERRIDES_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearTrackCanvasOverride(trackKey: string): void {
  if (!trackKey) return;
  try {
    const all = loadAllCanvasOverrides();
    if (!(trackKey in all)) return;
    delete all[trackKey];
    localStorage.setItem(CANVAS_OVERRIDES_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Resolve which video source a Canvas card should play given lookup data, user override, and track metadata.
 */
export function resolveActiveCanvasSource(params: {
  mode: CanvasViewMode;
  reduceMotion: boolean;
  track: Pick<Track, 'id' | 'youtubeVideoId' | 'isLive'>;
  override: TrackCanvasOverride | null;
  localBlobUrl?: string | null;
  lookup: CanvasLookupResult | null;
}): {
  sourceKind: CanvasClipSourceKind;
  videoUrl?: string;
  youtubeVideoId?: string;
  attribution?: string;
} {
  const { mode, reduceMotion, track, override, localBlobUrl, lookup } = params;
  if (mode === 'cover' || mode === 'motion' || reduceMotion || track.isLive) {
    return { sourceKind: 'artwork' };
  }

  // 1. User-picked local video file (instant native MP4/WebM loop)
  if (localBlobUrl && isSafeCanvasVideoUrl(localBlobUrl)) {
    return { sourceKind: 'local_file', videoUrl: localBlobUrl, attribution: override?.localLabel || 'Local clip' };
  }

  // 2. User-supplied direct MP4/WebM URL
  if (override?.customVideoUrl && isSafeCanvasVideoUrl(override.customVideoUrl)) {
    return { sourceKind: 'custom_url', videoUrl: override.customVideoUrl, attribution: 'Custom clip' };
  }

  // 3. Explicit user-selected YouTube video ID
  if (override?.videoId && isValidYouTubeVideoId(override.videoId)) {
    return { sourceKind: 'youtube_clip', youtubeVideoId: override.videoId, attribution: 'Music video' };
  }

  const hasSpotifyCanvas = Boolean(lookup?.spotifyCanvasUrl && isAllowedSpotifyCanvasUrl(lookup.spotifyCanvasUrl));
  const hasAppleMotion = Boolean(lookup?.appleMotionUrl && isAllowedAppleMotionUrl(lookup.appleMotionUrl));
  const hasAppleVideo = Boolean(lookup?.appleVideoUrl && isAllowedAppleVideoUrl(lookup.appleVideoUrl));
  const hasDailymotionHls = Boolean(lookup?.dailymotionHlsUrl && isAllowedDailymotionProxyUrl(lookup.dailymotionHlsUrl));
  const bestCandidate = lookup?.youtubeCandidates?.[0];
  const hasGoodYouTube = Boolean(bestCandidate && isValidYouTubeVideoId(bestCandidate.videoId) && bestCandidate.score >= 10);

  // Respect explicit user source choice when available
  if (override?.preferSource === 'spotify_canvas' && hasSpotifyCanvas && lookup?.spotifyCanvasUrl) {
    return {
      sourceKind: 'spotify_canvas',
      videoUrl: lookup.spotifyCanvasUrl,
      attribution: 'Canvas',
    };
  }
  if (override?.preferSource === 'apple_motion' && hasAppleMotion && lookup?.appleMotionUrl) {
    return {
      sourceKind: 'apple_motion',
      videoUrl: lookup.appleMotionUrl,
      attribution: 'Motion art',
    };
  }
  if (override?.preferSource === 'youtube_clip') {
    if (hasAppleVideo && lookup?.appleVideoUrl) {
      return {
        sourceKind: 'apple_video',
        videoUrl: lookup.appleVideoUrl,
        attribution: 'Music video',
      };
    }
    if (hasDailymotionHls && lookup?.dailymotionHlsUrl) {
      return {
        sourceKind: 'dailymotion_hls',
        videoUrl: lookup.dailymotionHlsUrl,
        attribution: 'Music video',
      };
    }
    if (hasGoodYouTube && bestCandidate) {
      return {
        sourceKind: 'youtube_clip',
        youtubeVideoId: bestCandidate.videoId,
        attribution: bestCandidate.kind === 'visualizer' ? 'Visualizer' : 'Music video',
      };
    }
  }

  // 4. Real Spotify Canvas (9:16 looping .mp4 via spclient/Pathfinder or archived canvas)
  if (hasSpotifyCanvas && lookup?.spotifyCanvasUrl) {
    return {
      sourceKind: 'spotify_canvas',
      videoUrl: lookup.spotifyCanvasUrl,
      attribution: 'Canvas',
    };
  }

  // 5. Apple Music Motion Artwork (studio-grade 3:4 portrait looping HLS, zero bot checks, CORS *)
  if (hasAppleMotion && lookup?.appleMotionUrl) {
    return {
      sourceKind: 'apple_motion',
      videoUrl: lookup.appleMotionUrl,
      attribution: 'Motion art',
    };
  }

  // 6. Official iTunes Music Video H.264 preview (direct .m4v, CORS *, zero 403/iframe flicker)
  if (hasAppleVideo && lookup?.appleVideoUrl) {
    return {
      sourceKind: 'apple_video',
      videoUrl: lookup.appleVideoUrl,
      attribution: 'Music video',
    };
  }

  // 7. Keyless Official Dailymotion Music Video via same-origin HLS proxy (direct <video>)
  if (hasDailymotionHls && lookup?.dailymotionHlsUrl) {
    return {
      sourceKind: 'dailymotion_hls',
      videoUrl: lookup.dailymotionHlsUrl,
      attribution: 'Music video',
    };
  }

  // 8. Ranked official music video / visualizer candidate from lookup
  if (hasGoodYouTube && bestCandidate) {
    const label =
      bestCandidate.kind === 'canvas'
        ? 'Canvas clip'
        : bestCandidate.kind === 'visualizer'
        ? 'Visualizer'
        : 'Music video';
    return {
      sourceKind: 'youtube_clip',
      youtubeVideoId: bestCandidate.videoId,
      attribution: label,
    };
  }

  // 9. Mood-matched MP4 loop (Pexels / Pixabay / keyless cached ambient VJ loops)
  if (lookup?.stockMp4Url && isAllowedStockMp4Url(lookup.stockMp4Url)) {
    return {
      sourceKind: 'stock_mp4',
      videoUrl: lookup.stockMp4Url,
      attribution:
        lookup.stockAttribution ||
        (lookup.stockProvider === 'pixabay'
          ? 'Pixabay loop'
          : lookup.stockProvider === 'archive'
          ? 'Ambient loop'
          : 'Pexels loop'),
    };
  }

  // 10. Track's own YouTube ID
  if (isValidYouTubeVideoId(track.youtubeVideoId)) {
    return {
      sourceKind: 'youtube_clip',
      youtubeVideoId: track.youtubeVideoId,
      attribution: 'Music video',
    };
  }

  return { sourceKind: 'artwork' };
}
