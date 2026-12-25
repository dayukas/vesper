import type { Track } from '../types/music';
import { isJsonApiResponse, resolveApiUrl } from '../utils/apiBase';
import {
  buildCanvasVideoQuery,
  buildMoodLoopQuery,
  extractSpotifyTrackUri,
  getTrackCanvasKey,
  isAllowedAppleMotionUrl,
  isAllowedAppleVideoUrl,
  isAllowedDailymotionProxyUrl,
  isAllowedSpotifyCanvasUrl,
  isAllowedStockMp4Url,
  isSafeCanvasVideoUrl,
  isValidYouTubeVideoId,
  scoreCanvasVideoCandidate,
  shouldCacheCanvasLookup,
  validateCachedCanvasLookup,
  type CanvasLookupResult,
  type CanvasVideoCandidate,
} from '../utils/canvasClip';

const CANVAS_CACHE_KEY = 'vesper_canvas_lookup_cache_v6';
const CANVAS_CACHE_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const MAX_CACHE_ENTRIES = 80;
const CANVAS_FETCH_TIMEOUT_MS = 10_000;

const memCache = new Map<string, CanvasLookupResult>();
const inFlight = new Map<string, Promise<CanvasLookupResult | null>>();

function setMemCache(key: string, value: CanvasLookupResult): void {
  if (memCache.has(key)) memCache.delete(key);
  memCache.set(key, value);
  if (memCache.size > MAX_CACHE_ENTRIES) {
    const oldest = memCache.keys().next().value;
    if (oldest !== undefined) memCache.delete(oldest);
  }
}

function readCachedLookup(key: string): CanvasLookupResult | null {
  const mem = memCache.get(key);
  if (mem && Date.now() - mem.fetchedAt < CANVAS_CACHE_TTL_MS) {
    return mem;
  }
  if (mem) memCache.delete(key);
  try {
    const raw = localStorage.getItem(CANVAS_CACHE_KEY);
    if (!raw) return null;
    const all = JSON.parse(raw) as Record<string, unknown>;
    const valid = validateCachedCanvasLookup(all?.[key], CANVAS_CACHE_TTL_MS);
    if (valid) {
      setMemCache(key, valid);
      return valid;
    }
  } catch {
    // Ignore storage issues
  }
  return null;
}

function writeCachedLookup(key: string, result: CanvasLookupResult): void {
  setMemCache(key, result);
  try {
    const raw = localStorage.getItem(CANVAS_CACHE_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, CanvasLookupResult>) : {};
    all[key] = result;
    const keys = Object.keys(all);
    if (keys.length > MAX_CACHE_ENTRIES) {
      keys
        .sort((a, b) => (all[a]?.fetchedAt || 0) - (all[b]?.fetchedAt || 0))
        .slice(0, keys.length - MAX_CACHE_ENTRIES)
        .forEach((k) => delete all[k]);
    }
    localStorage.setItem(CANVAS_CACHE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota issues
  }
}

function normalizeCandidate(raw: unknown, track: Track): CanvasVideoCandidate | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const videoId = String(obj.videoId || '').trim();
  if (!isValidYouTubeVideoId(videoId)) return null;
  const title = String(obj.title || '').trim();
  const channel = String(obj.channel || '').trim();
  const durationSec = Math.max(0, Math.round(Number(obj.durationSec || 0)));
  const thumbnailUrl = typeof obj.thumbnailUrl === 'string' && isSafeCanvasVideoUrl(obj.thumbnailUrl)
    ? obj.thumbnailUrl
    : undefined;
  const scored = scoreCanvasVideoCandidate(track, { videoId, title, channel, durationSec });
  return {
    videoId,
    title,
    channel,
    durationSec,
    thumbnailUrl,
    score: typeof obj.score === 'number' && Number.isFinite(obj.score) ? obj.score : scored.score,
    kind:
      obj.kind === 'canvas' ||
      obj.kind === 'music_video' ||
      obj.kind === 'visualizer' ||
      obj.kind === 'live'
        ? obj.kind
        : scored.kind,
  };
}

/**
 * Resolve Canvas-style short looping visual candidates for a track.
 * Tier 1: Server `/api/canvas/lookup` (Apple Music Motion Artwork + YouTube MV/visualizer + optional Pexels/Pixabay).
 * Cached locally for 12h so skipping back & forth feels instantaneous.
 */
export async function lookupTrackCanvasClips(
  track: Track,
  signal?: AbortSignal
): Promise<CanvasLookupResult | null> {
  if (!track || track.isLive || !track.title) return null;

  const trackKey = getTrackCanvasKey(track);
  const cached = readCachedLookup(trackKey);
  if (cached) return cached;

  let shared = inFlight.get(trackKey);
  if (!shared) {
    shared = (async (): Promise<CanvasLookupResult | null> => {
      // Never wire one caller's AbortSignal into the shared in-flight request,
      // otherwise React StrictMode remounts or panel toggles abort everyone.
      const timeoutController = new AbortController();
      const timeoutId = setTimeout(() => timeoutController.abort(), CANVAS_FETCH_TIMEOUT_MS);
      try {
        const params = new URLSearchParams({
          title: track.title.slice(0, 120),
          artist: (track.artist || '').slice(0, 120),
          q: buildCanvasVideoQuery(track),
          mood: buildMoodLoopQuery(track),
        });
        if (track.album && track.album.trim()) {
          params.set('album', track.album.trim().slice(0, 120));
        }
        if (track.durationSec && Number.isFinite(track.durationSec)) {
          params.set('durationSec', String(Math.round(track.durationSec)));
        }
        if (isValidYouTubeVideoId(track.youtubeVideoId)) {
          params.set('hintVideoId', track.youtubeVideoId);
        }
        const spUri = extractSpotifyTrackUri(track.spotifyUri);
        if (spUri) {
          params.set('spotifyUri', spUri);
        }

        const url = resolveApiUrl(`/api/canvas/lookup?${params.toString()}`);
        const resp = await fetch(url, { signal: timeoutController.signal });
        if (!resp.ok || !isJsonApiResponse(resp)) return null;

        const data = (await resp.json()) as {
          spotifyCanvasUrl?: unknown;
          spotifyCanvasUri?: unknown;
          appleMotionUrl?: unknown;
          appleMotionAspect?: unknown;
          appleMotionPosterUrl?: unknown;
          appleVideoUrl?: unknown;
          appleVideoPosterUrl?: unknown;
          dailymotionHlsUrl?: unknown;
          candidates?: unknown[];
          stockMp4Url?: unknown;
          stockProvider?: unknown;
          stockAttribution?: unknown;
          degraded?: unknown;
        };

        const spotifyCanvasUrl = isAllowedSpotifyCanvasUrl(data.spotifyCanvasUrl)
          ? data.spotifyCanvasUrl.trim()
          : undefined;
        const spotifyCanvasUri =
          typeof data.spotifyCanvasUri === 'string' && data.spotifyCanvasUri.startsWith('spotify:canvas:')
            ? data.spotifyCanvasUri.trim().slice(0, 80)
            : undefined;
        const appleMotionUrl = isAllowedAppleMotionUrl(data.appleMotionUrl)
          ? data.appleMotionUrl.trim()
          : undefined;
        const appleMotionAspect =
          data.appleMotionAspect === 'tall' || data.appleMotionAspect === 'square'
            ? data.appleMotionAspect
            : undefined;
        const appleMotionPosterUrl =
          typeof data.appleMotionPosterUrl === 'string' && isSafeCanvasVideoUrl(data.appleMotionPosterUrl)
            ? data.appleMotionPosterUrl
            : undefined;
        const appleVideoUrl = isAllowedAppleVideoUrl(data.appleVideoUrl)
          ? data.appleVideoUrl.trim()
          : undefined;
        const appleVideoPosterUrl =
          typeof data.appleVideoPosterUrl === 'string' && isSafeCanvasVideoUrl(data.appleVideoPosterUrl)
            ? data.appleVideoPosterUrl
            : undefined;
        const dailymotionHlsUrl = isAllowedDailymotionProxyUrl(data.dailymotionHlsUrl)
          ? data.dailymotionHlsUrl.trim()
          : undefined;

        const youtubeCandidates = Array.isArray(data.candidates)
          ? data.candidates
              .map((item) => normalizeCandidate(item, track))
              .filter((item): item is CanvasVideoCandidate => item !== null)
              .sort((a, b) => b.score - a.score)
              .slice(0, 6)
          : [];

        const stockMp4Url =
          typeof data.stockMp4Url === 'string' && isAllowedStockMp4Url(data.stockMp4Url)
            ? data.stockMp4Url.trim()
            : undefined;
        const stockProvider =
          data.stockProvider === 'pexels' || data.stockProvider === 'pixabay' || data.stockProvider === 'archive'
            ? data.stockProvider
            : undefined;
        const stockAttribution =
          typeof data.stockAttribution === 'string' && data.stockAttribution.trim()
            ? data.stockAttribution.trim().slice(0, 80)
            : undefined;
        const degraded = data.degraded === true;

        const result: CanvasLookupResult = {
          trackKey,
          ...(spotifyCanvasUrl ? { spotifyCanvasUrl, spotifyCanvasUri } : {}),
          ...(appleMotionUrl ? { appleMotionUrl, appleMotionAspect, appleMotionPosterUrl } : {}),
          ...(appleVideoUrl ? { appleVideoUrl, appleVideoPosterUrl } : {}),
          ...(dailymotionHlsUrl ? { dailymotionHlsUrl } : {}),
          youtubeCandidates,
          stockMp4Url,
          stockProvider,
          stockAttribution,
          ...(degraded ? { degraded: true } : {}),
          fetchedAt: Date.now(),
        };

        if (
          shouldCacheCanvasLookup({
            spotifyCanvasUrl,
            appleMotionUrl,
            appleVideoUrl,
            dailymotionHlsUrl,
            candidates: youtubeCandidates,
            stockMp4Url,
            degraded,
          })
        ) {
          writeCachedLookup(trackKey, result);
        }
        return result;
      } catch {
        return null;
      } finally {
        clearTimeout(timeoutId);
        inFlight.delete(trackKey);
      }
    })();

    inFlight.set(trackKey, shared);
  }

  if (!signal) return shared;
  if (signal.aborted) return null;
  return new Promise<CanvasLookupResult | null>((resolve) => {
    const onAbort = () => resolve(null);
    signal.addEventListener('abort', onAbort, { once: true });
    void shared.then((res) => {
      signal.removeEventListener('abort', onAbort);
      resolve(signal.aborted ? null : res);
    });
  });
}
