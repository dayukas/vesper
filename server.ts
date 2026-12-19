import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Allowlisted upstream API bases (never accept user-supplied URLs)
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const JAMENDO_API_BASE = 'https://api.jamendo.com/v3.0';
const DEEZER_API_BASE = 'https://api.deezer.com';

const UPSTREAM_TIMEOUT_MS = 8000;

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

class TtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;

  constructor(ttlMs: number, maxEntries: number) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
  }

  get(key: string): T | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    // Refresh recency for simple LRU eviction
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T): void {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, { expiresAt: Date.now() + this.ttlMs, value });
  }
}

// 6-hour cache for YouTube to protect the 10,000 units/day quota
const youtubeCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 60 * 6, 250);
// 30-minute cache for Jamendo & Deezer metadata
const jamendoCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 30, 200);
const deezerCache = new TtlCache<Record<string, unknown>>(1000 * 60 * 30, 250);

function getSecret(name: string): string {
  const val = process.env[name];
  return typeof val === 'string' ? val.trim() : '';
}

function clampLimit(raw: unknown, fallback: number, max = 30): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(max, Math.max(1, Math.floor(parsed)));
}

function sanitizeQuery(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function parseIsoDurationSec(iso: string | undefined): number {
  if (!iso || typeof iso !== 'string') return 0;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!m) return 0;
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const sec = Number(m[3] || 0);
  return h * 3600 + min * 60 + sec;
}

function parseYouTubeTitle(rawTitle: string, channelTitle: string): { artist: string; title: string } {
  const decoded = decodeHtmlEntities(rawTitle || '').trim();
  const cleanChannel = decodeHtmlEntities(channelTitle || '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\s*VEVO$/i, '')
    .replace(/\s*Official$/i, '')
    .trim();

  const stripped = decoded
    .replace(/\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyric(?:s)?\s*video|audio|hd|4k|hq|visualizer|mv|prod\.?[^\)\]]*)[\)\]]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const sepMatch = stripped.match(/^([^—–-]+?)\s+[—–-]\s+(.+)$/);
  if (sepMatch) {
    const artist = sepMatch[1].trim();
    const title = sepMatch[2].trim();
    if (artist.length >= 1 && title.length >= 1 && artist.length <= 60) {
      return { artist, title };
    }
  }

  return {
    artist: cleanChannel || 'YouTube Music',
    title: stripped || decoded || 'Untitled Video',
  };
}

const MOTIFS = ['rings', 'waves', 'grid', 'horizon', 'bars', 'prism'] as const;

function deterministicMotif(seed: string): (typeof MOTIFS)[number] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 33 + seed.charCodeAt(i)) >>> 0;
  }
  return MOTIFS[h % MOTIFS.length];
}

function safeHttpsUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') return parsed.toString();
    return undefined;
  } catch {
    return undefined;
  }
}

function scrubSecretFromUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.searchParams.has('client_id');
  } catch {
    return false;
  }
}

function isAllowedJamendoMediaHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'jamendo.com' || host.endsWith('.jamendo.com');
  } catch {
    return false;
  }
}

async function fetchJsonWithTimeout(url: string): Promise<{ ok: boolean; status: number; data: unknown }> {
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) {
    return { ok: false, status: res.status, data: null };
  }
  const data = await res.json();
  return { ok: true, status: res.status, data };
}

interface YouTubeSearchItem {
  id?: { videoId?: string } | string;
  snippet?: {
    title?: string;
    channelTitle?: string;
    publishedAt?: string;
    thumbnails?: {
      high?: { url?: string };
      medium?: { url?: string };
      default?: { url?: string };
      maxres?: { url?: string };
    };
  };
}

interface YouTubeVideoDetail {
  id?: string;
  snippet?: YouTubeSearchItem['snippet'];
  contentDetails?: { duration?: string };
  statistics?: { viewCount?: string };
  status?: { embeddable?: boolean };
}

function mapYouTubeVideo(item: YouTubeVideoDetail) {
  const videoId = typeof item.id === 'string' ? item.id : '';
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return null;
  if (item.status && item.status.embeddable === false) return null;

  const snippet = item.snippet ?? {};
  const { artist, title } = parseYouTubeTitle(snippet.title || '', snippet.channelTitle || '');
  const durationSec = parseIsoDurationSec(item.contentDetails?.duration);
  const views = Number(item.statistics?.viewCount || 0);
  const yearMatch = snippet.publishedAt?.match(/\d{4}/);
  const thumb =
    safeHttpsUrl(snippet.thumbnails?.high?.url) ||
    safeHttpsUrl(snippet.thumbnails?.medium?.url) ||
    safeHttpsUrl(snippet.thumbnails?.default?.url);

  return {
    id: `yt-${videoId}`,
    youtubeVideoId: videoId,
    title,
    artist,
    album: 'YouTube Music',
    durationSec: durationSec > 0 ? durationSec : 210,
    source: 'youtube',
    playable: true,
    formatLabel: 'YouTube · Full Song',
    genre: 'Music',
    year: yearMatch ? Number(yearMatch[0]) : undefined,
    energy: 0.65,
    plays: Number.isFinite(views) && views > 0 ? views : 0,
    addedAt: new Date().toISOString().slice(0, 10),
    subtitle: decodeHtmlEntities(snippet.channelTitle || ''),
    artwork: {
      imageUrl: thumb,
      palette: ['#18060a', '#4a0f1c', '#f06078'],
      motif: deterministicMotif(videoId),
      monogram: title.slice(0, 2).toUpperCase(),
    },
  };
}

interface JamendoTrackRaw {
  id?: string | number;
  name?: string;
  duration?: number;
  artist_name?: string;
  album_name?: string;
  album_image?: string;
  image?: string;
  audio?: string;
  releasedate?: string;
  musicinfo?: {
    tags?: {
      genres?: string[];
    };
  };
}

function mapJamendoTrack(raw: JamendoTrackRaw) {
  const id = String(raw.id ?? '').trim();
  if (!/^\d{1,12}$/.test(id)) return null;
  const audioUrl = safeHttpsUrl(raw.audio);
  if (!audioUrl) return null;

  const yearMatch = raw.releasedate?.match(/\d{4}/);
  const rawGenre = raw.musicinfo?.tags?.genres?.[0] || 'Creative Commons';
  const title = (raw.name || 'Untitled').trim();
  // Never leak client_id inside audio URLs sent to the client
  const streamUrl = scrubSecretFromUrl(audioUrl) ? `/api/jamendo/stream/${id}` : audioUrl;

  return {
    id: `jam-${id}`,
    title,
    artist: (raw.artist_name || 'Jamendo Artist').trim(),
    album: (raw.album_name || 'Jamendo Release').trim(),
    durationSec: typeof raw.duration === 'number' && raw.duration > 0 ? Math.round(raw.duration) : 200,
    source: 'jamendo',
    playable: true,
    streamUrl,
    formatLabel: 'Jamendo · CC MP3',
    genre: rawGenre.charAt(0).toUpperCase() + rawGenre.slice(1),
    year: yearMatch ? Number(yearMatch[0]) : undefined,
    energy: 0.58,
    plays: 0,
    addedAt: new Date().toISOString().slice(0, 10),
    synthRootHz: 138.59,
    artwork: {
      imageUrl: safeHttpsUrl(raw.album_image) || safeHttpsUrl(raw.image),
      palette: ['#160c14', '#381a2c', '#f06078'],
      motif: deterministicMotif(id),
      monogram: title.slice(0, 2).toUpperCase(),
    },
  };
}

interface DeezerTrackRaw {
  id?: number;
  title?: string;
  duration?: number;
  preview?: string;
  rank?: number;
  artist?: { name?: string };
  album?: {
    id?: number;
    title?: string;
    cover_big?: string;
    cover_medium?: string;
    cover_xl?: string;
  };
  release_date?: string;
}

interface DeezerAlbumRaw {
  id?: number;
  title?: string;
  cover_big?: string;
  cover_medium?: string;
  cover_xl?: string;
  release_date?: string;
  nb_tracks?: number;
  artist?: { name?: string };
  genres?: { data?: Array<{ name?: string }> };
}

function mapDeezerTrack(raw: DeezerTrackRaw) {
  const id = String(raw.id ?? '');
  if (!/^\d{1,15}$/.test(id)) return null;
  const preview = safeHttpsUrl(raw.preview);
  const title = (raw.title || 'Untitled').trim();
  const cover =
    safeHttpsUrl(raw.album?.cover_big) ||
    safeHttpsUrl(raw.album?.cover_xl) ||
    safeHttpsUrl(raw.album?.cover_medium);
  const yearMatch = raw.release_date?.match(/\d{4}/);
  const fullDur = typeof raw.duration === 'number' && raw.duration > 0 ? Math.round(raw.duration) : 0;

  return {
    id: `dzr-${id}`,
    title,
    artist: (raw.artist?.name || 'Unknown Artist').trim(),
    album: (raw.album?.title || 'Deezer Release').trim(),
    durationSec: preview ? 30 : fullDur || 180,
    source: 'deezer',
    playable: Boolean(preview),
    isPreview: Boolean(preview),
    streamUrl: preview,
    formatLabel: preview ? 'Deezer · 30s Preview' : 'Deezer · Metadata',
    genre: 'Pop',
    year: yearMatch ? Number(yearMatch[0]) : undefined,
    energy: 0.64,
    plays: typeof raw.rank === 'number' && raw.rank > 0 ? raw.rank : 0,
    addedAt: new Date().toISOString().slice(0, 10),
    subtitle: fullDur > 0 ? `Deezer 30s preview (full length ${Math.floor(fullDur / 60)}:${String(fullDur % 60).padStart(2, '0')})` : 'Deezer 30s preview',
    artwork: {
      imageUrl: cover,
      palette: ['#130b14', '#33152a', '#f06078'],
      motif: deterministicMotif(id),
      monogram: title.slice(0, 2).toUpperCase(),
    },
  };
}

function mapDeezerAlbum(raw: DeezerAlbumRaw) {
  const id = String(raw.id ?? '');
  if (!/^\d{1,15}$/.test(id)) return null;
  const title = (raw.title || 'Untitled Album').trim();
  const yearMatch = raw.release_date?.match(/\d{4}/);
  const cover =
    safeHttpsUrl(raw.cover_big) ||
    safeHttpsUrl(raw.cover_xl) ||
    safeHttpsUrl(raw.cover_medium);

  return {
    id: `deezer-alb-${id}`,
    title,
    artist: (raw.artist?.name || 'Unknown Artist').trim(),
    year: yearMatch ? Number(yearMatch[0]) : undefined,
    coverUrl: cover,
    palette: ['#140a14', '#34162c', '#f06078'],
    motif: deterministicMotif(id),
    monogram: title.slice(0, 2).toUpperCase(),
    source: 'deezer',
    trackCount: typeof raw.nb_tracks === 'number' ? raw.nb_tracks : undefined,
    genre: raw.genres?.data?.[0]?.name,
    releaseId: id,
  };
}

async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Security headers compatible with YouTube IFrame Player & iframe preview environments
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // 1. Provider availability (booleans only — NEVER exposes secrets)
  app.get('/api/providers/status', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      youtube: Boolean(getSecret('YOUTUBE_API_KEY')),
      jamendo: Boolean(getSecret('JAMENDO_CLIENT_ID')),
      audius: true,
      radioBrowser: true,
      deezer: true,
    });
  });

  // 2. YouTube Data API v3 Search (cached 6h to preserve 10,000/day quota)
  app.get('/api/youtube/search', async (req: Request, res: Response) => {
    const apiKey = getSecret('YOUTUBE_API_KEY');
    if (!apiKey) {
      res.json({ tracks: [], configured: false, online: true, cached: false });
      return;
    }

    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 12, 20);
    if (!q) {
      res.json({ tracks: [], configured: true, online: true, cached: false });
      return;
    }

    const cacheKey = `search:${q.toLowerCase()}:${limit}`;
    const cached = youtubeCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }

    try {
      const searchParams = new URLSearchParams({
        part: 'snippet',
        type: 'video',
        videoCategoryId: '10',
        videoEmbeddable: 'true',
        maxResults: String(limit),
        q,
        key: apiKey,
      });
      const searchResp = await fetchJsonWithTimeout(`${YOUTUBE_API_BASE}/search?${searchParams.toString()}`);
      if (!searchResp.ok) {
        const quotaExceeded = searchResp.status === 403 || searchResp.status === 429;
        res.status(quotaExceeded ? 429 : 502).json({
          tracks: [],
          configured: true,
          online: false,
          error: quotaExceeded ? 'YouTube daily quota reached. Using fallback sources.' : 'YouTube search unavailable.',
        });
        return;
      }

      const items = ((searchResp.data as { items?: YouTubeSearchItem[] })?.items ?? []);
      const ids = items
        .map((it) => (typeof it.id === 'object' && it.id?.videoId ? it.id.videoId : ''))
        .filter((id) => /^[a-zA-Z0-9_-]{6,20}$/.test(id));

      if (ids.length === 0) {
        const emptyPayload = { tracks: [], configured: true, online: true, cached: false };
        youtubeCache.set(cacheKey, emptyPayload);
        res.json(emptyPayload);
        return;
      }

      const detailsParams = new URLSearchParams({
        part: 'snippet,contentDetails,statistics,status',
        id: ids.join(','),
        key: apiKey,
      });
      const detailsResp = await fetchJsonWithTimeout(`${YOUTUBE_API_BASE}/videos?${detailsParams.toString()}`);
      const detailItems = detailsResp.ok
        ? ((detailsResp.data as { items?: YouTubeVideoDetail[] })?.items ?? [])
        : items.map((it) => ({
            id: typeof it.id === 'object' ? it.id?.videoId : undefined,
            snippet: it.snippet,
          }));

      const tracks = detailItems.map(mapYouTubeVideo).filter(Boolean);
      const payload = { tracks, configured: true, online: true, cached: false };
      if (tracks.length > 0) youtubeCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({
        tracks: [],
        configured: true,
        online: false,
        error: 'YouTube search temporarily unreachable.',
      });
    }
  });

  // 3. YouTube Trending Music (1 quota unit, cached 6h)
  app.get('/api/youtube/trending', async (req: Request, res: Response) => {
    const apiKey = getSecret('YOUTUBE_API_KEY');
    if (!apiKey) {
      res.json({ tracks: [], configured: false, online: true, cached: false });
      return;
    }

    const limit = clampLimit(req.query.limit, 12, 24);
    const cacheKey = `trending:${limit}`;
    const cached = youtubeCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }

    try {
      const params = new URLSearchParams({
        part: 'snippet,contentDetails,statistics,status',
        chart: 'mostPopular',
        videoCategoryId: '10',
        maxResults: String(limit),
        key: apiKey,
      });
      const resp = await fetchJsonWithTimeout(`${YOUTUBE_API_BASE}/videos?${params.toString()}`);
      if (!resp.ok) {
        res.status(resp.status === 403 || resp.status === 429 ? 429 : 502).json({
          tracks: [],
          configured: true,
          online: false,
          error: 'YouTube trending temporarily unavailable.',
        });
        return;
      }

      const items = (resp.data as { items?: YouTubeVideoDetail[] })?.items ?? [];
      const tracks = items.map(mapYouTubeVideo).filter(Boolean);
      const payload = { tracks, configured: true, online: true, cached: false };
      if (tracks.length > 0) youtubeCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ tracks: [], configured: true, online: false, error: 'YouTube trending unreachable.' });
    }
  });

  // 4. Jamendo API v3 Track Search / Popular (server-side secret only)
  app.get('/api/jamendo/tracks', async (req: Request, res: Response) => {
    const clientId = getSecret('JAMENDO_CLIENT_ID');
    if (!clientId) {
      res.json({ tracks: [], configured: false, online: true });
      return;
    }

    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 16, 30);
    const cacheKey = `tracks:${q ? q.toLowerCase() : '__popular__'}:${limit}`;
    const cached = jamendoCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const params = new URLSearchParams({
        client_id: clientId,
        format: 'json',
        limit: String(limit),
        include: 'musicinfo',
        audioformat: 'mp32',
      });
      if (q) {
        params.set('namesearch', q);
      } else {
        params.set('order', 'popularity_total');
      }
      const resp = await fetchJsonWithTimeout(`${JAMENDO_API_BASE}/tracks/?${params.toString()}`);
      if (!resp.ok) {
        res.status(502).json({ tracks: [], configured: true, online: false });
        return;
      }

      const results = (resp.data as { results?: JamendoTrackRaw[] })?.results ?? [];
      const tracks = results.map(mapJamendoTrack).filter(Boolean);
      const payload = { tracks, configured: true, online: true };
      if (tracks.length > 0) jamendoCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ tracks: [], configured: true, online: false });
    }
  });

  // 5. Jamendo Audio Stream Proxy (used only if an upstream audio URL ever carries client_id)
  app.get('/api/jamendo/stream/:id', async (req: Request, res: Response) => {
    const clientId = getSecret('JAMENDO_CLIENT_ID');
    const id = String(req.params.id ?? '');
    if (!clientId || !/^\d{1,12}$/.test(id)) {
      res.status(400).end();
      return;
    }

    try {
      const params = new URLSearchParams({
        client_id: clientId,
        format: 'json',
        id,
        audioformat: 'mp32',
      });
      const meta = await fetchJsonWithTimeout(`${JAMENDO_API_BASE}/tracks/?${params.toString()}`);
      const first = (meta.data as { results?: JamendoTrackRaw[] })?.results?.[0];
      const audioUrl = safeHttpsUrl(first?.audio);
      if (!audioUrl || !isAllowedJamendoMediaHost(audioUrl)) {
        res.status(404).end();
        return;
      }

      const headers: Record<string, string> = {};
      if (typeof req.headers.range === 'string') {
        headers.Range = req.headers.range;
      }
      const upstream = await fetch(audioUrl, { headers, signal: AbortSignal.timeout(15000) });
      if (!upstream.ok && upstream.status !== 206) {
        res.status(502).end();
        return;
      }
      res.status(upstream.status);
      const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
      res.setHeader('Content-Type', contentType);
      const contentLength = upstream.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader('Accept-Ranges', 'bytes');

      if (!upstream.body) {
        res.end();
        return;
      }
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) res.write(value);
      }
      res.end();
    } catch {
      if (!res.headersSent) res.status(502).end();
      else res.end();
    }
  });

  // 6. Deezer Public API proxies (zero CORS issues, cached 30m)
  app.get('/api/deezer/charts', async (req: Request, res: Response) => {
    const limit = clampLimit(req.query.limit, 16, 30);
    const cacheKey = `charts:${limit}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const resp = await fetchJsonWithTimeout(`${DEEZER_API_BASE}/chart/0/tracks?limit=${limit}`);
      if (!resp.ok) {
        res.status(502).json({ tracks: [], online: false });
        return;
      }
      const data = (resp.data as { data?: DeezerTrackRaw[] })?.data ?? [];
      const tracks = data.map(mapDeezerTrack).filter(Boolean);
      const payload = { tracks, online: true };
      if (tracks.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ tracks: [], online: false });
    }
  });

  app.get('/api/deezer/search/tracks', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 12, 25);
    if (!q) {
      res.json({ tracks: [], online: true });
      return;
    }

    const cacheKey = `tracks:${q.toLowerCase()}:${limit}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const resp = await fetchJsonWithTimeout(
        `${DEEZER_API_BASE}/search/track?q=${encodeURIComponent(q)}&limit=${limit}`
      );
      if (!resp.ok) {
        res.status(502).json({ tracks: [], online: false });
        return;
      }
      const data = (resp.data as { data?: DeezerTrackRaw[] })?.data ?? [];
      const tracks = data.map(mapDeezerTrack).filter(Boolean);
      const payload = { tracks, online: true };
      if (tracks.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ tracks: [], online: false });
    }
  });

  app.get('/api/deezer/search/albums', async (req: Request, res: Response) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 8, 20);
    if (!q) {
      res.json({ albums: [], online: true });
      return;
    }

    const cacheKey = `albums:${q.toLowerCase()}:${limit}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const resp = await fetchJsonWithTimeout(
        `${DEEZER_API_BASE}/search/album?q=${encodeURIComponent(q)}&limit=${limit}`
      );
      if (!resp.ok) {
        res.status(502).json({ albums: [], online: false });
        return;
      }
      const data = (resp.data as { data?: DeezerAlbumRaw[] })?.data ?? [];
      const albums = data.map(mapDeezerAlbum).filter(Boolean);
      const payload = { albums, online: true };
      if (albums.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ albums: [], online: false });
    }
  });

  app.get('/api/deezer/album/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id ?? '');
    if (!/^\d{1,15}$/.test(id)) {
      res.status(400).json({ tracks: [], online: false });
      return;
    }

    const cacheKey = `album:${id}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    try {
      const resp = await fetchJsonWithTimeout(`${DEEZER_API_BASE}/album/${id}`);
      if (!resp.ok) {
        res.status(502).json({ tracks: [], online: false });
        return;
      }
      const albumRaw = resp.data as DeezerAlbumRaw & { tracks?: { data?: DeezerTrackRaw[] } };
      const coverUrl =
        safeHttpsUrl(albumRaw.cover_big) ||
        safeHttpsUrl(albumRaw.cover_xl) ||
        safeHttpsUrl(albumRaw.cover_medium);
      const yearMatch = albumRaw.release_date?.match(/\d{4}/);
      const items = (albumRaw.tracks?.data ?? []).map((t, idx) => {
        const mapped = mapDeezerTrack({
          ...t,
          album: {
            id: albumRaw.id,
            title: albumRaw.title,
            cover_big: albumRaw.cover_big,
            cover_medium: albumRaw.cover_medium,
            cover_xl: albumRaw.cover_xl,
          },
          release_date: albumRaw.release_date,
        });
        return {
          position: idx + 1,
          title: t.title || 'Untitled',
          artist: t.artist?.name || albumRaw.artist?.name || 'Unknown Artist',
          durationSec: mapped?.playable ? 30 : Math.round(t.duration || 180),
          track: mapped?.playable ? mapped : undefined,
        };
      });

      const payload = {
        tracks: items,
        coverUrl,
        year: yearMatch ? Number(yearMatch[0]) : undefined,
        online: true,
      };
      if (items.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ tracks: [], online: false });
    }
  });

  // Return 404 JSON for unknown API routes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // Serve Vite dev middleware in development or built static dist/ in production
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Vesper server listening on http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start Vesper server:', err);
  process.exit(1);
});
