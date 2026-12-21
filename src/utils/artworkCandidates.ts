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

const FAILED_URL_TTL_MS = 10 * 60 * 1000;
const FAILED_URL_MAX_ENTRIES = 400;
const failedUrlUntil = new Map<string, number>();

function extractInnerArtworkUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('/api/artwork/proxy?')) return trimmed;
  try {
    const qIndex = trimmed.indexOf('?');
    if (qIndex === -1) return trimmed;
    const params = new URLSearchParams(trimmed.slice(qIndex + 1));
    return params.get('url')?.trim() || trimmed;
  } catch {
    return trimmed;
  }
}

/**
 * Remembers URLs that returned a definitive error or YouTube 120x90 placeholder
 * so scrolling or switching views never re-flashes the same broken URL.
 */
export function markArtworkUrlFailed(rawUrl?: string): void {
  const key = extractInnerArtworkUrl(rawUrl);
  if (!key) return;
  if (failedUrlUntil.size >= FAILED_URL_MAX_ENTRIES) {
    const oldestKey = failedUrlUntil.keys().next().value;
    if (oldestKey) failedUrlUntil.delete(oldestKey);
  }
  failedUrlUntil.set(key, Date.now() + FAILED_URL_TTL_MS);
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
  if (clean.startsWith('/api/artwork/proxy?')) {
    if (reloadNonce > 0 && !/[?&]_vr=/.test(clean)) {
      return `${clean}&_vr=${reloadNonce}`;
    }
    return clean;
  }
  if (!/^https:\/\//i.test(clean)) return clean;
  const nonceSuffix = reloadNonce > 0 ? `&_vr=${reloadNonce}` : '';
  return `/api/artwork/proxy?url=${encodeURIComponent(clean)}${nonceSuffix}`;
}

export function isCorsProneArtworkHost(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  return CORS_PRONE_ARTWORK_HOST_RE.test(rawUrl);
}

/**
 * Builds an ordered list of image URLs to try for a single cover slot:
 * 1. Upgraded HD URL + raw URL (with proxy first when host blocks direct hotlinking/CORS)
 * 2. Google CDN / YouTube thumbnail resolution variants (preferring crisp hqdefault over blurry mqdefault)
 * 3. Same-origin `/api/artwork/proxy` fallback for HTTPS URLs
 * 4. Optional secondary fallback URL + its proxied fallback
 *
 * Skips URLs recently recorded as broken/placeholders (unless `reloadNonce > 0`
 * or every candidate would be filtered out).
 */
export function buildArtworkCandidateChain(
  rawUrl: string | undefined,
  targetPx = 544,
  fallbackImageUrl?: string,
  reloadNonce = 0
): string[] {
  const allCandidates: string[] = [];
  const push = (url?: string) => {
    const clean = url?.trim();
    if (clean && !allCandidates.includes(clean)) allCandidates.push(clean);
  };

  const addWithProxyFallback = (url?: string, preferProxy = false) => {
    const clean = url?.trim();
    if (!clean) return;
    const isHttps = /^https:\/\//i.test(clean);
    if (!isHttps) {
      push(clean);
      return;
    }
    const proxied = buildArtworkProxyUrl(clean, reloadNonce);
    if (preferProxy || reloadNonce > 0) {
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
      /^(https:\/\/i\.ytimg\.com\/vi\/[^/]+)\/(?:maxresdefault|sddefault|hqdefault|mqdefault|default)\.jpg/i
    );

    if (ytMatch) {
      // Check known-bad placeholders (e.g. 120x90 maxresdefault.jpg) and fall back
      // to guaranteed crisp hqdefault.jpg (480x360) before mqdefault.jpg (320x180).
      const maxResUrl = `${ytMatch[1]}/maxresdefault.jpg`;
      const hqUrl = `${ytMatch[1]}/hqdefault.jpg`;
      const mqUrl = `${ytMatch[1]}/mqdefault.jpg`;
      const variants = isArtworkUrlKnownBad(maxResUrl)
        ? [hqUrl, mqUrl, raw]
        : [maxResUrl, hqUrl, mqUrl, raw];
      for (const v of variants) {
        addWithProxyFallback(v, reloadNonce > 0);
      }
    } else {
      const upgraded = upgradeArtworkUrl(raw, targetPx);
      addWithProxyFallback(upgraded, preferProxy);
      if (upgraded !== raw) {
        addWithProxyFallback(raw, preferProxy);
      }

      if (upgraded && /^https:\/\/(?:yt3|lh3)\.googleusercontent\.com\//i.test(upgraded)) {
        if (/=w\d+-h\d+/i.test(upgraded)) {
          const smaller = upgraded.replace(/=w\d+-h\d+([^&]*)$/i, '=w240-h240$1');
          push(buildArtworkProxyUrl(smaller, reloadNonce));
        } else if (/=s\d+/i.test(upgraded)) {
          const smaller = upgraded.replace(/=s\d+([^&]*)$/i, '=s240$1');
          push(buildArtworkProxyUrl(smaller, reloadNonce));
        }
      }
    }
  }

  if (fallbackImageUrl && fallbackImageUrl.trim()) {
    const fb = fallbackImageUrl.trim();
    addWithProxyFallback(fb, isCorsProneArtworkHost(fb) || reloadNonce > 0);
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
