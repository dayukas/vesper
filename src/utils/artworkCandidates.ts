import { resolveApiUrl, shouldPreferDirectKeylessApi } from './apiBase';
import { upgradeArtworkUrl } from './formatters';

const CORS_PRONE_ARTWORK_HOST_RE =
  /(?:archive\.org|coverartarchive\.org|theaudiodb\.com|bcbits\.com|hearthis\.at|freemusicarchive\.org|jamendo\.com)/i;

const YT_HIGH_RES_THUMB_RE =
  /i\.ytimg\.com\/vi\/[^/]+\/(?:maxresdefault|sddefault)\.jpg/i;

export const VESPER_RELOAD_COVERS_EVENT = 'vesper:reload-covers';
export const VESPER_BROKEN_TRACK_ARTWORK_EVENT = 'vesper:broken-track-artwork';

export interface BrokenTrackArtworkDetail {
  trackId: string;
  failedUrl?: string;
}

export function getTrackFallbackArtworkUrl(track?: { youtubeVideoId?: string } | null): string | undefined {
  const videoId = track?.youtubeVideoId?.trim();
  if (!videoId) return undefined;
  return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
}

export function reportBrokenTrackArtwork(trackId?: string, failedUrl?: string): void {
  if (!trackId || typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<BrokenTrackArtworkDetail>(VESPER_BROKEN_TRACK_ARTWORK_EVENT, {
      detail: { trackId, failedUrl },
    })
  );
}

const TRANSIENT_FAILED_URL_TTL_MS = 30 * 1000;
const PERMANENT_FAILED_URL_TTL_MS = 30 * 60 * 1000;
const FAILED_URL_MAX_ENTRIES = 400;
const failedUrlUntil = new Map<string, number>();

function extractInnerArtworkUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  const trimmed = rawUrl.trim();
  const proxyIdx = trimmed.indexOf('/api/artwork/proxy?');
  if (proxyIdx === -1) return trimmed;
  try {
    const qIndex = trimmed.indexOf('?', proxyIdx);
    if (qIndex === -1) return trimmed;
    const params = new URLSearchParams(trimmed.slice(qIndex + 1));
    return params.get('url')?.trim() || trimmed;
  } catch {
    return trimmed;
  }
}

/**
 * Remembers URLs that returned an error or YouTube 120x90 placeholder.
 * Transient network/CDN failures expire after 30s so scrolling or revisiting views
 * always self-heals, while confirmed placeholder URLs stay skipped for 30 minutes.
 */
export function markArtworkUrlFailed(
  rawUrl?: string,
  options?: { permanent?: boolean }
): void {
  const key = extractInnerArtworkUrl(rawUrl);
  if (!key) return;
  if (failedUrlUntil.size >= FAILED_URL_MAX_ENTRIES) {
    const oldestKey = failedUrlUntil.keys().next().value;
    if (oldestKey) failedUrlUntil.delete(oldestKey);
  }
  const ttl = options?.permanent ? PERMANENT_FAILED_URL_TTL_MS : TRANSIENT_FAILED_URL_TTL_MS;
  failedUrlUntil.set(key, Date.now() + ttl);
}

export function isArtworkUrlKnownBad(rawUrl?: string): boolean {
  const key = extractInnerArtworkUrl(rawUrl);
  if (!key) return false;
  const until = failedUrlUntil.get(key);
  if (!until) return false;
  if (Date.now() > until) {
    failedUrlUntil.delete(key);
    return false;
  }
  return true;
}

export function clearArtworkFailureCache(): void {
  failedUrlUntil.clear();
}

/**
 * Detects YouTube's infamous 120x90 gray placeholder JPEG returned when
 * maxresdefault.jpg / sddefault.jpg does not exist for a video. Because it is
 * delivered as an image payload, onError never fires unless we inspect naturalWidth/Height.
 */
export function isYouTubePlaceholderImage(
  rawUrl: string | undefined,
  naturalWidth: number,
  naturalHeight: number
): boolean {
  if (!rawUrl || naturalWidth <= 0 || naturalHeight <= 0) return false;
  const inner = extractInnerArtworkUrl(rawUrl);
  if (!YT_HIGH_RES_THUMB_RE.test(inner)) return false;
  return naturalWidth <= 120 && naturalHeight <= 90;
}

/**
 * Wraps an HTTPS external image URL in Vesper's same-origin SSRF-hardened proxy.
 * Optionally appends a cache-busting reload nonce on manual/automatic retries.
 */
export function buildArtworkProxyUrl(rawUrl: string, reloadNonce = 0): string {
  const clean = rawUrl?.trim();
  if (!clean) return '';
  if (clean.includes('/api/artwork/proxy?')) {
    const stripped = clean.replace(/([?&])_vr=\d+&?/g, '$1').replace(/[?&]$/, '');
    if (reloadNonce > 0) {
      const sep = stripped.includes('?') ? '&' : '?';
      return `${stripped}${sep}_vr=${reloadNonce}`;
    }
    return stripped;
  }
  if (!/^https:\/\//i.test(clean)) return clean;
  const nonceSuffix = reloadNonce > 0 ? `&_vr=${reloadNonce}` : '';
  return resolveApiUrl(`/api/artwork/proxy?url=${encodeURIComponent(clean)}${nonceSuffix}`);
}

const LOADED_URL_MAX_ENTRIES = 800;
const loadedArtworkUrls = new Set<string>();
const preloadingArtworkUrls = new Set<string>();

export function markArtworkUrlLoaded(rawUrl?: string): void {
  const key = rawUrl?.trim();
  if (!key) return;
  if (loadedArtworkUrls.has(key)) {
    loadedArtworkUrls.delete(key);
  } else if (loadedArtworkUrls.size >= LOADED_URL_MAX_ENTRIES) {
    const oldest = loadedArtworkUrls.values().next().value;
    if (oldest) loadedArtworkUrls.delete(oldest);
  }
  loadedArtworkUrls.add(key);
}

export function isArtworkUrlLoaded(rawUrl?: string): boolean {
  const key = rawUrl?.trim();
  if (!key) return false;
  return loadedArtworkUrls.has(key);
}

export function clearArtworkLoadedCache(): void {
  loadedArtworkUrls.clear();
}

/**
 * Warms the browser HTTP/SW cache and shared loaded-URL registry for upcoming covers
 * (like the next queue items) without blocking the UI thread or wasting mobile data.
 */
export function preloadArtworkUrls(urls: Array<string | undefined>, targetPx = 500): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData) return;

  for (const raw of urls) {
    const chain = buildArtworkCandidateChain(raw, targetPx, undefined, 0);
    const primary = chain[0];
    if (!primary || loadedArtworkUrls.has(primary) || preloadingArtworkUrls.has(primary)) continue;
    preloadingArtworkUrls.add(primary);
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.onload = () => {
      preloadingArtworkUrls.delete(primary);
      if (!isYouTubePlaceholderImage(primary, img.naturalWidth, img.naturalHeight)) {
        markArtworkUrlLoaded(primary);
      }
    };
    img.onerror = () => {
      preloadingArtworkUrls.delete(primary);
    };
    img.src = primary;
  }
}

export function isCorsProneArtworkHost(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  return CORS_PRONE_ARTWORK_HOST_RE.test(rawUrl);
}

/**
 * Builds an ordered list of image URLs to try for a single cover slot:
 * 1. Canonical bucketed HD URL (250 / 500 / 1000) + raw URL
 * 2. Fast YouTube resolution ordering: hqdefault.jpg (guaranteed 100% present) first
 *    unless the incoming URL itself requested maxresdefault.jpg
 * 3. Same-origin `/api/artwork/proxy` first ONLY for CORS-prone hosts; reliable direct
 *    CDNs stay direct-first even on retries so static/Cloudflare Pages hosts stay instant
 * 4. Optional secondary fallback URL + its proxied fallback
 *
 * Skips URLs recently recorded as broken/placeholders (unless `reloadNonce > 0`
 * or every candidate would be filtered out).
 */
export function buildArtworkCandidateChain(
  rawUrl: string | undefined,
  targetPx = 500,
  fallbackImageUrl?: string,
  reloadNonce = 0
): string[] {
  const allCandidates: string[] = [];
  const push = (url?: string) => {
    const clean = url?.trim();
    if (clean && !allCandidates.includes(clean)) allCandidates.push(clean);
  };

  const preferDirectAll = shouldPreferDirectKeylessApi();

  const addWithProxyFallback = (url?: string, preferProxy = false) => {
    const clean = url?.trim();
    if (!clean) return;
    const isHttps = /^https:\/\//i.test(clean);
    if (!isHttps) {
      push(clean);
      return;
    }
    const proxied = buildArtworkProxyUrl(clean, reloadNonce);
    if (preferProxy && !preferDirectAll) {
      push(proxied);
      push(clean);
    } else {
      push(clean);
      push(proxied);
    }
  };

  if (rawUrl && rawUrl.trim()) {
    const raw = rawUrl.trim();
    const preferProxy = isCorsProneArtworkHost(raw);
    const ytMatch = raw.match(
      /^(https:\/\/i\.ytimg\.com\/vi\/[^/]+)\/(maxresdefault|sddefault|hqdefault|mqdefault|default)\.jpg/i
    );

    if (ytMatch) {
      const requestedQuality = ytMatch[2].toLowerCase();
      const maxResUrl = `${ytMatch[1]}/maxresdefault.jpg`;
      const hqUrl = `${ytMatch[1]}/hqdefault.jpg`;
      const mqUrl = `${ytMatch[1]}/mqdefault.jpg`;
      // Avoid wasted 404 / 120x90 placeholder round-trips: use guaranteed hqdefault first
      // unless the caller explicitly passed a maxresdefault URL (and it isn't known bad).
      const preferMaxRes = requestedQuality === 'maxresdefault' && !isArtworkUrlKnownBad(maxResUrl);
      const variants = preferMaxRes
        ? [maxResUrl, hqUrl, mqUrl, raw]
        : [hqUrl, maxResUrl, mqUrl, raw];
      for (const v of variants) {
        addWithProxyFallback(v, false);
      }
    } else {
      const upgraded = upgradeArtworkUrl(raw, targetPx);
      addWithProxyFallback(upgraded, preferProxy);
      if (upgraded !== raw) {
        addWithProxyFallback(raw, preferProxy);
      }

      if (upgraded && /^https:\/\/(?:yt3|lh3)\.googleusercontent\.com\//i.test(upgraded)) {
        if (/=w\d+-h\d+/i.test(upgraded)) {
          const smaller = upgraded.replace(/=w\d+-h\d+([^&]*)$/i, '=w250-h250$1');
          push(smaller);
          push(buildArtworkProxyUrl(smaller, reloadNonce));
        } else if (/=s\d+/i.test(upgraded)) {
          const smaller = upgraded.replace(/=s\d+([^&]*)$/i, '=s250$1');
          push(smaller);
          push(buildArtworkProxyUrl(smaller, reloadNonce));
        }
      }
    }
  }

  if (fallbackImageUrl && fallbackImageUrl.trim()) {
    const fb = fallbackImageUrl.trim();
    addWithProxyFallback(fb, isCorsProneArtworkHost(fb));
  }

  // Filter out URLs known to be broken/120x90 placeholders unless retrying or none remain
  if (reloadNonce === 0) {
    const filtered = allCandidates.filter((url) => !isArtworkUrlKnownBad(url));
    if (filtered.length > 0) return filtered;
  }

  return allCandidates;
}

export function triggerGlobalCoverReload(): void {
  if (typeof window !== 'undefined') {
    clearArtworkFailureCache();
    window.dispatchEvent(new CustomEvent(VESPER_RELOAD_COVERS_EVENT));
  }
}
