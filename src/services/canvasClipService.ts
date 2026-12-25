import type { Track } from '../types/music';
import {
  isJsonApiResponse,
  resolveApiUrl,
  setBackendApiAvailable,
  shouldPreferDirectKeylessApi,
} from '../utils/apiBase';
import {
  buildCanvasVideoQuery,
  buildMoodLoopQuery,
  cleanAppleSearchTitle,
  extractSpotifyTrackUri,
  getCanvasLookupCacheKey,
  getTrackCanvasKey,
  isAllowedAppleMotionUrl,
  isAllowedAppleVideoUrl,
  isAllowedDailymotionProxyUrl,
  isAllowedSpotifyCanvasUrl,
  isAllowedStockMp4Url,
  isSafeCanvasVideoUrl,
  isValidYouTubeVideoId,
  matchSpotifyCanvasArchive,
  parsePipedCanvasCandidates,
  parseSpotifyCanvasArchive,
  pickAppleMusicVideoPreview,
  pickDirectArchiveAmbientLoop,
  rankAppleAlbumUrls,
  rankAppleMusicVideoPageUrls,
  scoreCanvasVideoCandidate,
  shouldCacheCanvasLookup,
  validateCachedCanvasLookup,
  type AppleMusicSearchItem,
  type AppleMusicVideoItem,
  type CanvasLookupResult,
  type CanvasVideoCandidate,
  type SpotifyCanvasArchiveIndex,
} from '../utils/canvasClip';
import { isTauriDesktopRuntime } from '../utils/desktopUpdater';
import {
  fetchDesktopAppleMotionForAlbumUrl,
  fetchDesktopAppleMusicVideoPreview,
  warmDesktopAppleMotionToken,
} from './desktopCanvasService';

const CANVAS_CACHE_KEY = 'vesper_canvas_lookup_cache_v9';
const CANVAS_CACHE_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const MAX_CACHE_ENTRIES = 80;
const CANVAS_FETCH_TIMEOUT_MS = 5_000;
const SERVER_HEDGE_DELAY_MS = 1_100;
const DIRECT_PROVIDER_TIMEOUT_MS = 2_400;
const DIRECT_LOOKUP_CAP_MS = 2_800;
const SPOTIFY_ARCHIVE_TIMEOUT_MS = 2_400;
const ITUNES_STOREFRONT_TIMEOUT_MS = 2_000;
const PIPED_SEARCH_TIMEOUT_MS = 2_000;
const SPOTIFY_ARCHIVE_TTL_MS = 1000 * 60 * 60 * 24;
const SPOTIFY_CANVAS_ARCHIVE_URL =
  'https://raw.githubusercontent.com/kywagaha/spotify-canvases/main/canvases.json';
const ITUNES_SEARCH_BASE_URL = 'https://itunes.apple.com/search';
const PIPED_SEARCH_BASE_URL = 'https://api.piped.private.coffee/search';

const memCache = new Map<string, CanvasLookupResult>();
const inFlight = new Map<string, Promise<CanvasLookupResult | null>>();
const inFlightPartialListeners = new Map<string, Set<(partial: CanvasLookupResult) => void>>();

let cachedSpotifyArchive: { index: SpotifyCanvasArchiveIndex; expiresAt: number } | null = null;
let spotifyArchiveInFlight: Promise<SpotifyCanvasArchiveIndex | null> | null = null;
let knownServerSpotifyAuthActive: boolean | null = null;

/**
 * Returns true when the backend has confirmed live Spotify Canvas auth (`sp_dc` / token)
 * and a cached lookup predates that auth without a Spotify Canvas URL.
 */
export function shouldRefreshCachedCanvasForSpotifyAuth(
  cached: CanvasLookupResult | null | undefined
): boolean {
  if (!cached || knownServerSpotifyAuthActive !== true) return false;
  return !cached.spotifyCanvasUrl && cached.spotifyAuthActive !== true;
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise.then(
      (value) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(value);
        }
      },
      () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      }
    );
  });
}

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

/**
 * Synchronously return a valid cached Canvas lookup for `track` if already in memory or localStorage.
 * Lets NowPlayingCanvasCard render cached clips on frame 0 with zero "Finding clip..." flash.
 */
export function peekCachedCanvasLookup(track: Track | null | undefined): CanvasLookupResult | null {
  if (!track || track.isLive || !track.title) return null;
  const trackKey = getTrackCanvasKey(track);
  const spUri = extractSpotifyTrackUri(track.spotifyUri);
  const cacheKey = getCanvasLookupCacheKey(trackKey, spUri);
  const exact = readCachedLookup(cacheKey);
  if (exact) return exact;
  if (spUri) {
    return readCachedLookup(trackKey);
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
  const thumbnailUrl =
    typeof obj.thumbnailUrl === 'string' && isSafeCanvasVideoUrl(obj.thumbnailUrl)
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

async function fetchJsonDirect<T>(
  url: string,
  timeoutMs = DIRECT_PROVIDER_TIMEOUT_MS,
  parentSignal?: AbortSignal
): Promise<T | null> {
  if (parentSignal?.aborted) return null;
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  parentSignal?.addEventListener('abort', onParentAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) return null;
    return (await resp.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', onParentAbort);
  }
}

async function getSpotifyCanvasArchiveDirect(): Promise<SpotifyCanvasArchiveIndex | null> {
  if (cachedSpotifyArchive && Date.now() < cachedSpotifyArchive.expiresAt) {
    return cachedSpotifyArchive.index;
  }
  if (!spotifyArchiveInFlight) {
    spotifyArchiveInFlight = (async () => {
      try {
        const data = await fetchJsonDirect<unknown>(SPOTIFY_CANVAS_ARCHIVE_URL, SPOTIFY_ARCHIVE_TIMEOUT_MS);
        if (!data) return null;
        const index = parseSpotifyCanvasArchive(data);
        if (index.byUri.size === 0 && index.byArtistTitle.size === 0) return null;
        cachedSpotifyArchive = {
          index,
          expiresAt: Date.now() + SPOTIFY_ARCHIVE_TTL_MS,
        };
        return index;
      } finally {
        spotifyArchiveInFlight = null;
      }
    })();
  }
  return spotifyArchiveInFlight;
}

/** Preload the tiny community Spotify Canvas index (and desktop Apple Motion JWT) in the background so lookups feel instant. */
export function warmSpotifyCanvasArchive(): void {
  warmDesktopAppleMotionToken();
  if (cachedSpotifyArchive && Date.now() < cachedSpotifyArchive.expiresAt) return;
  void getSpotifyCanvasArchiveDirect();
}

async function lookupSpotifyArchiveHitDirect(
  track: Track,
  spUri: string | null
): Promise<{ url: string; uri?: string } | null> {
  const index = await getSpotifyCanvasArchiveDirect();
  if (!index) return null;
  return matchSpotifyCanvasArchive(index, {
    spotifyUri: spUri || undefined,
    title: track.title,
    artist: track.artist || '',
  });
}

async function lookupAppleMusicVideoDirect(
  track: Track,
  parentSignal?: AbortSignal
): Promise<{ url: string; posterUrl?: string } | null> {
  const cleanTitle = cleanAppleSearchTitle(track.title);
  const cleanArtist = (track.artist || '').split(/[,&]/)[0]?.trim() || '';
  if (!cleanTitle) return null;
  const term = [cleanArtist, cleanTitle].filter(Boolean).join(' ').slice(0, 100);

  const fetchStorefront = async (country: string): Promise<AppleMusicVideoItem[]> => {
    const data = await fetchJsonDirect<{ results?: AppleMusicVideoItem[] }>(
      `${ITUNES_SEARCH_BASE_URL}?term=${encodeURIComponent(term)}&entity=musicVideo&limit=10&country=${country}`,
      ITUNES_STOREFRONT_TIMEOUT_MS,
      parentSignal
    );
    return Array.isArray(data?.results) ? data.results : [];
  };

  // Query US + GB in parallel so both US and European releases resolve fast
  const [usItems, gbItems] = await Promise.all([fetchStorefront('US'), fetchStorefront('GB')]);
  let combined = [...usItems, ...gbItems];

  if (combined.length === 0 && !parentSignal?.aborted) {
    const [frItems, deItems] = await Promise.all([fetchStorefront('FR'), fetchStorefront('DE')]);
    combined = [...frItems, ...deItems];
  }
  if (combined.length === 0) return null;

  // Prefer direct previewUrl (zero CORS, plays natively in <video> on web and desktop)
  const directHit = pickAppleMusicVideoPreview(combined, cleanArtist, cleanTitle);
  if (directHit) return directHit;

  // On Tauri desktop, scrape official studio MV pages if iTunes omitted previewUrl
  if (isTauriDesktopRuntime() && !parentSignal?.aborted) {
    const pageUrls = rankAppleMusicVideoPageUrls(combined, cleanArtist, cleanTitle, 2);
    if (pageUrls.length > 0) {
      const hits = await Promise.all(
        pageUrls.map((u) => withTimeout(fetchDesktopAppleMusicVideoPreview(u), 2_200, null))
      );
      return hits.find((h): h is { url: string; posterUrl?: string } => h !== null) ?? null;
    }
  }
  return null;
}

async function lookupAppleMotionDirectDesktop(
  track: Track,
  parentSignal?: AbortSignal
): Promise<{ url: string; aspect: 'tall' | 'square'; posterUrl?: string } | null> {
  if (!isTauriDesktopRuntime()) return null;
  const cleanTitle = cleanAppleSearchTitle(track.title);
  const cleanArtist = (track.artist || '').split(/[,&]/)[0]?.trim() || '';
  if (!cleanTitle && !cleanArtist) return null;

  const rawAlbum = (track.album || '').trim();
  const cleanAlbum = /^(single|unknown|unknown\s*album|youtube|youtube\s*music|va|various\s*artists)$/i.test(rawAlbum)
    ? ''
    : rawAlbum;
  const term = [cleanArtist, cleanTitle].filter(Boolean).join(' ').slice(0, 100);

  // Query US + GB in parallel to avoid sequential 3s+ stalls on desktop
  const fetchSongCountry = async (country: string): Promise<string[]> => {
    const data = await fetchJsonDirect<{ results?: AppleMusicSearchItem[] }>(
      `${ITUNES_SEARCH_BASE_URL}?term=${encodeURIComponent(term)}&entity=song&limit=8&country=${country}`,
      ITUNES_STOREFRONT_TIMEOUT_MS,
      parentSignal
    );
    const list = Array.isArray(data?.results) ? data.results : [];
    return rankAppleAlbumUrls(list, cleanArtist, cleanTitle, false, 3, cleanAlbum);
  };

  const [usUrls, gbUrls] = await Promise.all([fetchSongCountry('US'), fetchSongCountry('GB')]);
  const deduped = Array.from(new Set([...usUrls, ...gbUrls])).slice(0, 3);
  if (deduped.length === 0 || parentSignal?.aborted) return null;

  const checks = await Promise.all(
    deduped.map((u) => withTimeout(fetchDesktopAppleMotionForAlbumUrl(u), 2_400, null))
  );
  const hits = checks.filter(
    (c): c is { url: string; aspect: 'tall' | 'square'; posterUrl?: string } => c !== null
  );
  return hits.find((h) => h.aspect === 'tall') || hits[0] || null;
}

async function lookupPipedYouTubeCandidatesDirect(
  track: Track,
  parentSignal?: AbortSignal
): Promise<CanvasVideoCandidate[]> {
  const q = buildCanvasVideoQuery(track);
  if (!q) return [];
  const data = await fetchJsonDirect<{ items?: unknown[] }>(
    `${PIPED_SEARCH_BASE_URL}?q=${encodeURIComponent(q)}&filter=videos`,
    PIPED_SEARCH_TIMEOUT_MS,
    parentSignal
  );
  if (!data?.items || !Array.isArray(data.items)) return [];
  return parsePipedCanvasCandidates(track, data.items, 6);
}

/**
 * Direct keyless lookup that works on static web hosts (Cloudflare Workers Assets)
 * and Tauri desktop/mobile apps with zero Express backend required.
 * Streams partial hits immediately via `onPartial` so videos start playing without
 * waiting for slower secondary providers, and enforces a hard cap so lookups never hang.
 */
async function lookupTrackCanvasClipsDirectClient(
  track: Track,
  trackKey: string,
  spUri: string | null,
  onPartial?: (partial: CanvasLookupResult) => void
): Promise<CanvasLookupResult> {
  const partial: CanvasLookupResult = {
    trackKey,
    youtubeCandidates: [],
    fetchedAt: Date.now(),
  };
  const directAbort = new AbortController();

  let settledAll = false;
  const emitPartial = () => {
    if (settledAll || !onPartial) return;
    if (
      partial.spotifyCanvasUrl ||
      partial.appleMotionUrl ||
      partial.appleVideoUrl ||
      partial.youtubeCandidates.length > 0
    ) {
      onPartial({ ...partial, youtubeCandidates: [...partial.youtubeCandidates], fetchedAt: Date.now() });
    }
  };

  const archivePromise = withTimeout(
    lookupSpotifyArchiveHitDirect(track, spUri),
    SPOTIFY_ARCHIVE_TIMEOUT_MS + 300,
    null
  ).then((hit) => {
    if (hit?.url && isAllowedSpotifyCanvasUrl(hit.url)) {
      partial.spotifyCanvasUrl = hit.url.trim();
      if (hit.uri && hit.uri.startsWith('spotify:canvas:')) {
        partial.spotifyCanvasUri = hit.uri.trim().slice(0, 80);
      }
      emitPartial();
    }
    return hit;
  });

  const appleMotionPromise = withTimeout(
    lookupAppleMotionDirectDesktop(track, directAbort.signal),
    DIRECT_PROVIDER_TIMEOUT_MS + 600,
    null
  ).then((hit) => {
    if (hit?.url && isAllowedAppleMotionUrl(hit.url)) {
      partial.appleMotionUrl = hit.url.trim();
      partial.appleMotionAspect = hit.aspect;
      partial.appleMotionPosterUrl = hit.posterUrl;
      emitPartial();
    }
    return hit;
  });

  const appleVideoPromise = withTimeout(
    lookupAppleMusicVideoDirect(track, directAbort.signal),
    DIRECT_PROVIDER_TIMEOUT_MS + 600,
    null
  ).then((hit) => {
    if (hit?.url && isAllowedAppleVideoUrl(hit.url)) {
      partial.appleVideoUrl = hit.url.trim();
      partial.appleVideoPosterUrl = hit.posterUrl;
      emitPartial();
    }
    return hit;
  });

  const pipedPromise = withTimeout(
    lookupPipedYouTubeCandidatesDirect(track, directAbort.signal),
    PIPED_SEARCH_TIMEOUT_MS + 300,
    [] as CanvasVideoCandidate[]
  ).then((cands) => {
    if (cands.length > 0) {
      partial.youtubeCandidates = cands;
      emitPartial();
    }
    return cands;
  });

  const allDone = Promise.allSettled([archivePromise, appleMotionPromise, appleVideoPromise, pipedPromise]);

  await withTimeout<unknown>(allDone, DIRECT_LOOKUP_CAP_MS, null);
  settledAll = true;
  directAbort.abort();

  const hasDirectVideoHit = Boolean(
    partial.spotifyCanvasUrl ||
      partial.appleMotionUrl ||
      partial.appleVideoUrl
  );
  const ambientLoop = !hasDirectVideoHit
    ? pickDirectArchiveAmbientLoop(trackKey, buildMoodLoopQuery(track))
    : null;

  return {
    trackKey,
    ...(partial.spotifyCanvasUrl
      ? {
          spotifyCanvasUrl: partial.spotifyCanvasUrl,
          ...(partial.spotifyCanvasUri ? { spotifyCanvasUri: partial.spotifyCanvasUri } : {}),
        }
      : {}),
    ...(partial.appleMotionUrl
      ? {
          appleMotionUrl: partial.appleMotionUrl,
          appleMotionAspect: partial.appleMotionAspect,
          appleMotionPosterUrl: partial.appleMotionPosterUrl,
        }
      : {}),
    ...(partial.appleVideoUrl
      ? {
          appleVideoUrl: partial.appleVideoUrl,
          appleVideoPosterUrl: partial.appleVideoPosterUrl,
        }
      : {}),
    youtubeCandidates: partial.youtubeCandidates,
    ...(ambientLoop
      ? {
          stockMp4Url: ambientLoop.url,
          stockProvider: 'archive' as const,
          stockAttribution: ambientLoop.attribution,
          ...(!hasDirectVideoHit && partial.youtubeCandidates.length === 0 ? { degraded: true } : {}),
        }
      : {}),
    fetchedAt: Date.now(),
  };
}

/**
 * Resolve Canvas-style short looping visual candidates for a track.
 * Tier 1: Server `/api/canvas/lookup` (Spotify Canvas spclient + Apple Motion + Apple Video + Dailymotion HLS + YouTube + ambient loop).
 * Tier 2: Direct keyless client/desktop lookup (Spotify Canvas archive + Tauri Apple Motion + multi-storefront iTunes MV + Piped MV + direct ambient loop).
 * Cached locally for 12h so skipping back & forth feels instantaneous.
 */
export async function lookupTrackCanvasClips(
  track: Track,
  signal?: AbortSignal,
  options?: {
    forceRefresh?: boolean;
    backgroundRefresh?: boolean;
    onPartial?: (partial: CanvasLookupResult) => void;
  }
): Promise<CanvasLookupResult | null> {
  if (!track || track.isLive || !track.title) return null;

  const trackKey = getTrackCanvasKey(track);
  const spUri = extractSpotifyTrackUri(track.spotifyUri);
  const cacheKey = getCanvasLookupCacheKey(trackKey, spUri);
  if (options?.forceRefresh) {
    memCache.delete(cacheKey);
    inFlight.delete(cacheKey);
    inFlightPartialListeners.delete(cacheKey);
  } else if (!options?.backgroundRefresh) {
    const cached = readCachedLookup(cacheKey);
    if (cached && !shouldRefreshCachedCanvasForSpotifyAuth(cached)) return cached;
  }

  const listener = options?.onPartial;
  const registerListener = (key: string) => {
    if (!listener || signal?.aborted) return () => {};
    let set = inFlightPartialListeners.get(key);
    if (!set) {
      set = new Set();
      inFlightPartialListeners.set(key, set);
    }
    set.add(listener);
    return () => {
      const cur = inFlightPartialListeners.get(key);
      if (cur) {
        cur.delete(listener);
        if (cur.size === 0) inFlightPartialListeners.delete(key);
      }
    };
  };

  let shared = options?.forceRefresh ? undefined : inFlight.get(cacheKey);
  const unregisterListener = registerListener(cacheKey);
  const emitToListeners = (partial: CanvasLookupResult) => {
    const set = inFlightPartialListeners.get(cacheKey);
    if (!set) return;
    for (const cb of set) {
      try {
        cb(partial);
      } catch {
        // Never let one subscriber break lookup
      }
    }
  };

  if (!shared) {
    shared = (async (): Promise<CanvasLookupResult | null> => {
      // Never wire one caller's AbortSignal into the shared in-flight request,
      // otherwise React StrictMode remounts or panel toggles abort everyone.
      const timeoutController = new AbortController();
      const timeoutId = setTimeout(() => timeoutController.abort(), CANVAS_FETCH_TIMEOUT_MS);
      try {
        let serverResult: CanvasLookupResult | null = null;
        let hedgedDirectPromise: Promise<CanvasLookupResult> | null = null;
        let hedgeTimer: ReturnType<typeof setTimeout> | null = null;

        const startDirect = (): Promise<CanvasLookupResult> => {
          if (!hedgedDirectPromise) {
            hedgedDirectPromise = lookupTrackCanvasClipsDirectClient(
              track,
              trackKey,
              spUri,
              emitToListeners
            );
          }
          return hedgedDirectPromise;
        };

        if (!shouldPreferDirectKeylessApi()) {
          // Hedge: if backend doesn't answer within 1.1s, run keyless direct lookup in parallel
          // so slow/cold backends never leave the popover stuck on "Finding clip...".
          hedgeTimer = setTimeout(() => {
            void startDirect();
          }, SERVER_HEDGE_DELAY_MS);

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
            if (spUri) {
              params.set('spotifyUri', spUri);
            }

            const url = resolveApiUrl(`/api/canvas/lookup?${params.toString()}`);
            const resp = await fetch(url, { signal: timeoutController.signal });
            if (resp.ok && !isJsonApiResponse(resp)) {
              // Static SPA host (e.g. Cloudflare Workers Assets) returned index.html
              setBackendApiAvailable(false);
            } else if (resp.ok) {
              setBackendApiAvailable(true);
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
                spotifyAuthActive?: unknown;
                degraded?: unknown;
              };

              const spotifyCanvasUrl = isAllowedSpotifyCanvasUrl(data.spotifyCanvasUrl)
                ? data.spotifyCanvasUrl.trim()
                : undefined;
              const spotifyCanvasUri =
                typeof data.spotifyCanvasUri === 'string' &&
                data.spotifyCanvasUri.startsWith('spotify:canvas:')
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
                typeof data.appleMotionPosterUrl === 'string' &&
                isSafeCanvasVideoUrl(data.appleMotionPosterUrl)
                  ? data.appleMotionPosterUrl
                  : undefined;
              const appleVideoUrl = isAllowedAppleVideoUrl(data.appleVideoUrl)
                ? data.appleVideoUrl.trim()
                : undefined;
              const appleVideoPosterUrl =
                typeof data.appleVideoPosterUrl === 'string' &&
                isSafeCanvasVideoUrl(data.appleVideoPosterUrl)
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
                data.stockProvider === 'pexels' ||
                data.stockProvider === 'pixabay' ||
                data.stockProvider === 'archive'
                  ? data.stockProvider
                  : undefined;
              const stockAttribution =
                typeof data.stockAttribution === 'string' && data.stockAttribution.trim()
                  ? data.stockAttribution.trim().slice(0, 80)
                  : undefined;
              const spotifyAuthActive =
                typeof data.spotifyAuthActive === 'boolean' ? data.spotifyAuthActive : undefined;
              if (spotifyAuthActive !== undefined) {
                knownServerSpotifyAuthActive = spotifyAuthActive;
              }
              const degraded = data.degraded === true;

              serverResult = {
                trackKey,
                ...(spotifyCanvasUrl ? { spotifyCanvasUrl, spotifyCanvasUri } : {}),
                ...(appleMotionUrl ? { appleMotionUrl, appleMotionAspect, appleMotionPosterUrl } : {}),
                ...(appleVideoUrl ? { appleVideoUrl, appleVideoPosterUrl } : {}),
                ...(dailymotionHlsUrl ? { dailymotionHlsUrl } : {}),
                youtubeCandidates,
                stockMp4Url,
                stockProvider,
                stockAttribution,
                ...(spotifyAuthActive !== undefined ? { spotifyAuthActive } : {}),
                ...(degraded ? { degraded: true } : {}),
                fetchedAt: Date.now(),
              };
            }
          } catch {
            // Fall through cleanly to direct keyless client lookup
          } finally {
            if (hedgeTimer) {
              clearTimeout(hedgeTimer);
              hedgeTimer = null;
            }
          }
        }

        const hasRichServerHit = Boolean(
          serverResult &&
            (serverResult.spotifyCanvasUrl ||
              serverResult.appleMotionUrl ||
              serverResult.appleVideoUrl ||
              serverResult.dailymotionHlsUrl ||
              serverResult.youtubeCandidates.length > 0 ||
              (serverResult.stockMp4Url && !serverResult.degraded))
        );

        const finalResult = hasRichServerHit
          ? serverResult!
          : await startDirect();

        // Preserve server ambient loop proxy URL + auth status if direct lookup only returned degraded fallback
        const mergedResult: CanvasLookupResult =
          serverResult &&
          !hasRichServerHit &&
          serverResult.stockMp4Url &&
          finalResult.degraded &&
          !finalResult.appleVideoUrl &&
          !finalResult.spotifyCanvasUrl &&
          !finalResult.appleMotionUrl &&
          finalResult.youtubeCandidates.length === 0
            ? {
                ...finalResult,
                stockMp4Url: serverResult.stockMp4Url,
                stockProvider: serverResult.stockProvider,
                stockAttribution: serverResult.stockAttribution,
                ...(serverResult.spotifyAuthActive !== undefined
                  ? { spotifyAuthActive: serverResult.spotifyAuthActive }
                  : {}),
              }
            : finalResult;

        if (
          shouldCacheCanvasLookup({
            spotifyCanvasUrl: mergedResult.spotifyCanvasUrl,
            appleMotionUrl: mergedResult.appleMotionUrl,
            appleVideoUrl: mergedResult.appleVideoUrl,
            dailymotionHlsUrl: mergedResult.dailymotionHlsUrl,
            candidates: mergedResult.youtubeCandidates,
            stockMp4Url: mergedResult.stockMp4Url,
            degraded: mergedResult.degraded,
          })
        ) {
          writeCachedLookup(cacheKey, mergedResult);
        }
        return mergedResult;
      } catch {
        return null;
      } finally {
        clearTimeout(timeoutId);
        if (inFlight.get(cacheKey) === shared) {
          inFlight.delete(cacheKey);
          inFlightPartialListeners.delete(cacheKey);
        }
      }
    })();

    inFlight.set(cacheKey, shared);
  }

  if (!signal) {
    return shared.finally(unregisterListener);
  }
  if (signal.aborted) {
    unregisterListener();
    return null;
  }
  return new Promise<CanvasLookupResult | null>((resolve) => {
    const onAbort = () => {
      unregisterListener();
      resolve(null);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    void shared.then((res) => {
      signal.removeEventListener('abort', onAbort);
      unregisterListener();
      resolve(signal.aborted ? null : res);
    });
  });
}
