import { isTauriDesktopRuntime } from '../utils/desktopUpdater';
import { buildSpotifyMetadataFromResponses } from '../utils/spotifyEmbed';
import type { ParsedSpotifyUrl, SpotifyMetadataResponse } from './spotifyImportService';

interface DesktopSpotifyHttpResponse {
  status: number;
  body: string;
}

type DesktopSpotifyResource = 'embed' | 'oembed' | 'resolve_short';

async function invokeSpotifyFetch(
  resource: DesktopSpotifyResource,
  target: string
): Promise<DesktopSpotifyHttpResponse> {
  const { invoke } = await import('@tauri-apps/api/core');
  const raw = await invoke<string>('desktop_spotify_public_fetch', {
    resource,
    target,
  });
  const parsed = JSON.parse(raw) as Partial<DesktopSpotifyHttpResponse>;
  return {
    status: typeof parsed?.status === 'number' && Number.isFinite(parsed.status) ? parsed.status : 0,
    body: typeof parsed?.body === 'string' ? parsed.body : '',
  };
}

/**
 * Resolves a `spotify.link` or `spoti.fi` short URL via Tauri Rust IPC.
 * Strictly desktop-only; returns null when unavailable.
 */
export async function resolveDesktopSpotifyShortLink(rawUrl: string): Promise<string | null> {
  if (!isTauriDesktopRuntime()) return null;
  const trimmed = rawUrl.trim();
  const normalized =
    /^spotify\.link\//i.test(trimmed) || /^spoti\.fi\//i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;
  try {
    const resp = await invokeSpotifyFetch('resolve_short', normalized);
    return resp.status === 200 && resp.body.startsWith('https://open.spotify.com/')
      ? resp.body
      : null;
  } catch {
    return null;
  }
}

/**
 * Fetches strictly public Spotify metadata (title, artist, album, cover art, duration)
 * directly through Tauri Rust IPC when no Express backend is available on desktop.
 * Never returns or requests Spotify audio streams.
 */
export async function fetchDesktopSpotifyMetadata(
  parsed: ParsedSpotifyUrl
): Promise<{ metadata: SpotifyMetadataResponse | null; error?: string }> {
  if (!isTauriDesktopRuntime()) {
    return { metadata: null, error: 'Desktop Spotify fetch is unavailable in this runtime.' };
  }

  const target = `${parsed.kind}:${parsed.id}`;
  const [embedResult, oembedResult] = await Promise.allSettled([
    invokeSpotifyFetch('embed', target),
    invokeSpotifyFetch('oembed', target),
  ]);

  const embedResp = embedResult.status === 'fulfilled' ? embedResult.value : null;
  const oembedResp = oembedResult.status === 'fulfilled' ? oembedResult.value : null;

  if (embedResp?.status === 429 || oembedResp?.status === 429) {
    return {
      metadata: null,
      error: 'Spotify rate-limited metadata requests. Please wait a moment or use Exportify CSV.',
    };
  }

  const embedOk = embedResp && embedResp.status >= 200 && embedResp.status < 300;
  const oembedOk = oembedResp && oembedResp.status >= 200 && oembedResp.status < 300;

  const built = buildSpotifyMetadataFromResponses({
    parsed,
    embedHtml: embedOk ? embedResp.body : null,
    oembedJson: oembedOk ? oembedResp.body : null,
  });

  if (built) {
    return { metadata: built };
  }

  if (embedResp?.status === 404 || oembedResp?.status === 404) {
    return {
      metadata: null,
      error: 'This Spotify link appears to be private, removed, or unavailable.',
    };
  }

  return {
    metadata: null,
    error: 'Could not reach Spotify right now. Try again shortly or use Exportify CSV.',
  };
}
