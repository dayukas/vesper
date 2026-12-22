import type { Track } from '../types/music';
import { isTauriDesktopRuntime } from '../utils/desktopUpdater';
import {
  buildInnertubeMusicSearchBody,
  buildInnertubeNextBody,
  buildInnertubeWebSearchBody,
  parseInnertubeMusicSearchTracks,
  parseInnertubeNextTracks,
  parseInnertubeWebSearchTracks,
} from '../utils/innertube';

type InnertubeEndpoint = 'music_search' | 'web_search' | 'music_next';

async function invokeInnertube(endpoint: InnertubeEndpoint, bodyJson: string): Promise<unknown> {
  const { invoke } = await import('@tauri-apps/api/core');
  const rawText = await invoke<string>('desktop_youtube_innertube_request', {
    endpoint,
    bodyJson,
  });
  return JSON.parse(rawText) as unknown;
}

/**
 * Quota-free desktop YouTube Music search via Tauri Rust IPC (no backend server or API key needed).
 * Falls back cleanly to Web search if Music songs tab returns too few tracks.
 */
export async function searchDesktopYouTubeTracks(
  query: string,
  limit = 12,
  signal?: AbortSignal
): Promise<Track[]> {
  if (!isTauriDesktopRuntime()) return [];
  const clean = query.trim();
  if (!clean || signal?.aborted) return [];

  const tracks: Track[] = [];
  const seenIds = new Set<string>();

  const pushUnique = (items: Track[]) => {
    for (const item of items) {
      const key = item.youtubeVideoId || item.id;
      if (!key || seenIds.has(key)) continue;
      seenIds.add(key);
      tracks.push(item);
      if (tracks.length >= limit) break;
    }
  };

  try {
    const musicRaw = await invokeInnertube('music_search', buildInnertubeMusicSearchBody(clean));
    if (signal?.aborted) return tracks;
    pushUnique(parseInnertubeMusicSearchTracks(musicRaw, limit));
  } catch {
    // Continue to Web YouTube fallback below
  }

  if (tracks.length < Math.min(3, limit) && !signal?.aborted) {
    try {
      const webRaw = await invokeInnertube('web_search', buildInnertubeWebSearchBody(clean));
      if (signal?.aborted) return tracks;
      pushUnique(parseInnertubeWebSearchTracks(webRaw, limit));
    } catch {
      // Return whatever succeeded
    }
  }

  return tracks.slice(0, limit);
}

/**
 * Quota-free desktop YouTube Music similar/automix tracks via Tauri Rust IPC.
 */
export async function fetchDesktopYouTubeSimilarTracks(
  videoId: string,
  limit = 12,
  signal?: AbortSignal
): Promise<Track[]> {
  if (!isTauriDesktopRuntime()) return [];
  const cleanId = videoId.trim();
  if (!cleanId || signal?.aborted) return [];
  try {
    const raw = await invokeInnertube('music_next', buildInnertubeNextBody(cleanId));
    if (signal?.aborted) return [];
    return parseInnertubeNextTracks(raw, limit, cleanId);
  } catch {
    return [];
  }
}
