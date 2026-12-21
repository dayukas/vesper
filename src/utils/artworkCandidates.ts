import { upgradeArtworkUrl } from './formatters';

const CORS_PRONE_ARTWORK_HOST_RE =
  /(?:archive\.org|coverartarchive\.org|theaudiodb\.com|bcbits\.com|hearthis\.at|freemusicarchive\.org|jamendo\.com)/i;

export const VESPER_RELOAD_COVERS_EVENT = 'vesper:reload-covers';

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
 * 2. Google CDN / YouTube thumbnail resolution variants
 * 3. Same-origin `/api/artwork/proxy` fallback for HTTPS URLs
 * 4. Optional secondary fallback URL + its proxied fallback
 *
 * When `reloadNonce > 0` (automatic backoff retry or global cover refresh),
 * appends a fresh `_vr` nonce to proxy URLs so transient 429/502 browser caches never keep covers stuck.
 */
export function buildArtworkCandidateChain(
  rawUrl: string | undefined,
  targetPx = 544,
  fallbackImageUrl?: string,
  reloadNonce = 0
): string[] {
  const candidates: string[] = [];
  const push = (url?: string) => {
    const clean = url?.trim();
    if (clean && !candidates.includes(clean)) candidates.push(clean);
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
      const variants = [
        `${ytMatch[1]}/maxresdefault.jpg`,
        `${ytMatch[1]}/mqdefault.jpg`,
        `${ytMatch[1]}/hqdefault.jpg`,
        raw,
      ];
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
        const stripped = upgraded.replace(/(=w\d+-h\d+)-[a-z0-9-]+$/i, '$1');
        addWithProxyFallback(stripped, reloadNonce > 0);
        const smaller = upgraded.replace(/=w\d+-h\d+/i, '=w240-h240');
        addWithProxyFallback(smaller, reloadNonce > 0);
      }
    }
  }

  if (fallbackImageUrl && fallbackImageUrl.trim()) {
    const fb = fallbackImageUrl.trim();
    addWithProxyFallback(fb, isCorsProneArtworkHost(fb) || reloadNonce > 0);
  }

  return candidates;
}

export function triggerGlobalCoverReload(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(VESPER_RELOAD_COVERS_EVENT));
  }
}
