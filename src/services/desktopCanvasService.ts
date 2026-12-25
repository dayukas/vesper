import {
  extractAppleAlbumIdAndCountry,
  extractAppleMotionFromEditorialVideo,
  extractAppleMotionFromHtml,
  extractAppleMusicVideoPreviewFromHtml,
} from '../utils/canvasClip';
import { isTauriDesktopRuntime } from '../utils/desktopUpdater';

interface DesktopCanvasHttpResponse {
  status: number;
  body: string;
}

type DesktopCanvasResource =
  | 'apple_browse'
  | 'apple_asset_js'
  | 'apple_album_html'
  | 'apple_editorial_video'
  | 'apple_music_video_page';

let cachedAppleDevToken: { token: string; expiresAt: number } | null = null;
let appleDevTokenInFlight: Promise<string | null> | null = null;
let appleDevTokenRetryAfterMs = 0;
const desktopAlbumMotionCache = new Map<
  string,
  { url?: string; aspect?: 'tall' | 'square'; posterUrl?: string; expiresAt: number }
>();

const ALBUM_CACHE_TTL_MS = 1000 * 60 * 60 * 6;
const TOKEN_FAIL_COOLDOWN_MS = 1000 * 60;

async function invokeCanvasFetch(
  resource: DesktopCanvasResource,
  target: string
): Promise<DesktopCanvasHttpResponse> {
  const { invoke } = await import('@tauri-apps/api/core');
  const raw = await invoke<string>('desktop_canvas_public_fetch', {
    resource,
    target,
  });
  const parsed = JSON.parse(raw) as Partial<DesktopCanvasHttpResponse>;
  return {
    status: typeof parsed?.status === 'number' && Number.isFinite(parsed.status) ? parsed.status : 0,
    body: typeof parsed?.body === 'string' ? parsed.body : '',
  };
}

async function getDesktopAppleDevToken(): Promise<string | null> {
  if (cachedAppleDevToken && Date.now() < cachedAppleDevToken.expiresAt) {
    return cachedAppleDevToken.token;
  }
  if (Date.now() < appleDevTokenRetryAfterMs) {
    return null;
  }
  if (!appleDevTokenInFlight) {
    appleDevTokenInFlight = (async () => {
      try {
        const browseResp = await invokeCanvasFetch('apple_browse', '');
        if (browseResp.status < 200 || browseResp.status >= 300) {
          appleDevTokenRetryAfterMs = Date.now() + TOKEN_FAIL_COOLDOWN_MS;
          return null;
        }
        const jsMatch = browseResp.body.match(/\/assets\/(index~[A-Za-z0-9._-]+\.js)/);
        if (!jsMatch) {
          appleDevTokenRetryAfterMs = Date.now() + TOKEN_FAIL_COOLDOWN_MS;
          return null;
        }
        const jsResp = await invokeCanvasFetch('apple_asset_js', jsMatch[1]);
        if (jsResp.status < 200 || jsResp.status >= 300) {
          appleDevTokenRetryAfterMs = Date.now() + TOKEN_FAIL_COOLDOWN_MS;
          return null;
        }
        const jwtMatch = jsResp.body.match(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/);
        if (!jwtMatch) {
          appleDevTokenRetryAfterMs = Date.now() + TOKEN_FAIL_COOLDOWN_MS;
          return null;
        }
        cachedAppleDevToken = {
          token: jwtMatch[0],
          expiresAt: Date.now() + ALBUM_CACHE_TTL_MS,
        };
        appleDevTokenRetryAfterMs = 0;
        return jwtMatch[0];
      } catch {
        appleDevTokenRetryAfterMs = Date.now() + TOKEN_FAIL_COOLDOWN_MS;
        return null;
      } finally {
        appleDevTokenInFlight = null;
      }
    })();
  }
  return appleDevTokenInFlight;
}

/** Pre-warm the public Apple Music web developer JWT on Tauri desktop so Motion Art resolves quickly. */
export function warmDesktopAppleMotionToken(): void {
  if (!isTauriDesktopRuntime()) return;
  if (cachedAppleDevToken && Date.now() < cachedAppleDevToken.expiresAt) return;
  if (Date.now() < appleDevTokenRetryAfterMs) return;
  void getDesktopAppleDevToken();
}

/**
 * Fetches official Apple Music Motion Artwork (3:4 tall or 1:1 square HLS loop)
 * directly from Tauri desktop IPC when no Express backend is available.
 */
export async function fetchDesktopAppleMotionForAlbumUrl(
  albumUrl: string
): Promise<{ url: string; aspect: 'tall' | 'square'; posterUrl?: string } | null> {
  if (!isTauriDesktopRuntime()) return null;
  const parsed = extractAppleAlbumIdAndCountry(albumUrl);
  if (!parsed) return null;

  const cacheKey = `${parsed.country}:${parsed.albumId}`;
  const cached = desktopAlbumMotionCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.url
      ? { url: cached.url, aspect: cached.aspect || 'tall', posterUrl: cached.posterUrl }
      : null;
  }

  // 1. Try amp-api editorialVideo with public web-player developer token
  const token = await getDesktopAppleDevToken();
  if (token) {
    try {
      const apiResp = await invokeCanvasFetch(
        'apple_editorial_video',
        `${parsed.country}:${parsed.albumId}:${token}`
      );
      if (apiResp.status === 401 || apiResp.status === 403) {
        cachedAppleDevToken = null;
      } else if (apiResp.status >= 200 && apiResp.status < 300) {
        const data = JSON.parse(apiResp.body) as {
          data?: Array<{ attributes?: { editorialVideo?: unknown } }>;
        };
        const hit = extractAppleMotionFromEditorialVideo(data?.data?.[0]?.attributes?.editorialVideo);
        if (hit) {
          desktopAlbumMotionCache.set(cacheKey, { ...hit, expiresAt: Date.now() + ALBUM_CACHE_TTL_MS });
          return hit;
        }
      }
    } catch {
      // Fall through to HTML parsing
    }
  }

  // 2. Fallback: parse album page HTML directly
  try {
    const htmlResp = await invokeCanvasFetch('apple_album_html', `${parsed.country}:${parsed.albumId}`);
    if (htmlResp.status >= 200 && htmlResp.status < 300) {
      const hit = extractAppleMotionFromHtml(htmlResp.body);
      if (hit) {
        desktopAlbumMotionCache.set(cacheKey, { ...hit, expiresAt: Date.now() + ALBUM_CACHE_TTL_MS });
        return hit;
      }
      desktopAlbumMotionCache.set(cacheKey, { expiresAt: Date.now() + ALBUM_CACHE_TTL_MS });
    }
  } catch {
    // Optional desktop enhancement
  }
  return null;
}

/**
 * Fetches an official H.264 Music Video preview URL from a music.apple.com video page on desktop.
 */
export async function fetchDesktopAppleMusicVideoPreview(
  pageUrl: string
): Promise<{ url: string; posterUrl?: string } | null> {
  if (!isTauriDesktopRuntime()) return null;
  const cleanUrl = pageUrl.split('?')[0].trim();
  if (!/^https:\/\/music\.apple\.com\/[a-z]{2}\/music-video\/[a-z0-9-]+\/\d+$/i.test(cleanUrl)) {
    return null;
  }
  try {
    const resp = await invokeCanvasFetch('apple_music_video_page', cleanUrl.toLowerCase());
    if (resp.status >= 200 && resp.status < 300) {
      return extractAppleMusicVideoPreviewFromHtml(resp.body);
    }
  } catch {
    // Ignore optional desktop fallback failure
  }
  return null;
}
