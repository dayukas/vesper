import type { Track } from '../types/music';
import { isTauriDesktopRuntime } from '../utils/desktopUpdater';
import {
  interleaveDeezerRelatedTracks,
  mapDeezerApiTrack,
  parseDeezerRelatedArtists,
  pickBestDeezerArtistId,
  type DeezerArtistCandidate,
  type DeezerTrackCandidate,
} from '../utils/deezerPublic';

type DeezerResource =
  | 'search_artist'
  | 'search_track'
  | 'artist_related'
  | 'artist_radio'
  | 'artist_top';

async function invokeDeezer(
  resource: DeezerResource,
  target: string,
  limit = 10
): Promise<{ data?: unknown[] } | null> {
  const { invoke } = await import('@tauri-apps/api/core');
  const rawText = await invoke<string>('desktop_deezer_public_get', {
    resource,
    target,
    limit,
  });
  const parsed = JSON.parse(rawText) as { data?: unknown[] };
  return parsed && typeof parsed === 'object' ? parsed : null;
}

/**
 * Keyless desktop Deezer track search via Tauri Rust IPC.
 * Provides official 30s preview fallback candidates on Windows desktop
 * when full-length open audio streams are unavailable.
 */
export async function searchDesktopDeezerTracks(
  query: string,
  limit = 10,
  signal?: AbortSignal
): Promise<{ tracks: Track[]; online: boolean }> {
  if (!isTauriDesktopRuntime()) {
    return { tracks: [], online: false };
  }
  const clean = query.trim();
  if (!clean || signal?.aborted) {
    return { tracks: [], online: true };
  }
  try {
    const res = await invokeDeezer('search_track', clean, Math.max(1, Math.min(25, limit)));
    if (signal?.aborted) return { tracks: [], online: false };
    const raw = Array.isArray(res?.data) ? (res.data as DeezerTrackCandidate[]) : [];
    const tracks = raw
      .map(mapDeezerApiTrack)
      .filter((t): t is Track => Boolean(t && t.streamUrl));
    return { tracks, online: true };
  } catch {
    return { tracks: [], online: false };
  }
}

function isUsableDeezerImage(raw?: string): raw is string {
  return Boolean(
    raw &&
      /^https:\/\//i.test(raw) &&
      !/\/images\/(?:artist|cover)\/\/|d41d8cd98f00b204e9800998ecf8427e/i.test(raw)
  );
}

function normalizeArtistKey(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Keyless desktop Deezer artist portrait lookup via Tauri Rust IPC.
 * Used when no Express `/api/*` backend is available on desktop so artist circles
 * and station bubbles load official studio portraits instead of monogram fallbacks.
 */
export async function searchDesktopDeezerArtistPortrait(
  artistName: string,
  signal?: AbortSignal
): Promise<string | null> {
  if (!isTauriDesktopRuntime()) return null;
  const clean = artistName.trim();
  const key = normalizeArtistKey(clean);
  if (!clean || !key || signal?.aborted) return null;

  try {
    const artistRes = await invokeDeezer('search_artist', clean, 6);
    if (signal?.aborted) return null;
    const candidates = Array.isArray(artistRes?.data)
      ? (artistRes.data as DeezerArtistCandidate[])
      : [];

    const pickUrl = (a: DeezerArtistCandidate): string | undefined =>
      a.picture_xl || a.picture_big || a.picture_medium;

    const exact = candidates.find(
      (a) => a.name && normalizeArtistKey(a.name) === key && isUsableDeezerImage(pickUrl(a))
    );
    const strictNoThe = candidates.find((a) => {
      if (!a.name || !isUsableDeezerImage(pickUrl(a))) return false;
      const aKey = normalizeArtistKey(a.name);
      const keyNoThe = key.replace(/^the\s+/, '');
      const aNoThe = aKey.replace(/^the\s+/, '');
      return aNoThe.length >= 3 && aNoThe === keyNoThe && (key.startsWith('the ') || aKey.startsWith('the '));
    });
    const bestUrl = pickUrl(exact ?? strictNoThe ?? {});
    if (isUsableDeezerImage(bestUrl)) {
      return bestUrl;
    }

    const trackRes = await invokeDeezer('search_track', clean, 6);
    if (signal?.aborted) return null;
    const rawTracks = Array.isArray(trackRes?.data)
      ? (trackRes.data as DeezerTrackCandidate[])
      : [];
    const mapped = rawTracks
      .map(mapDeezerApiTrack)
      .filter((t): t is Track => Boolean(t && isUsableDeezerImage(t.artwork?.imageUrl)));

    const matched = mapped.find((t) => {
      const parts = (t.artist || '')
        .split(/\s*(?:,|&|\bx\b|\bfeat\.?|\bft\.?|\bwith\b)\s*/i)
        .map((p) => normalizeArtistKey(p))
        .filter(Boolean);
      return normalizeArtistKey(t.artist) === key || parts.includes(key);
    });
    return matched?.artwork?.imageUrl ?? null;
  } catch {
    return null;
  }
}

/**
 * Keyless desktop Deezer related-artist & artist-radio lookup via Tauri Rust IPC.
 * Disambiguates homonyms (e.g. Moroccan rapper "Stormy") using `trackTitle` when available.
 */
export async function fetchDesktopDeezerRelatedMix(
  artistName: string,
  limit = 6,
  signal?: AbortSignal,
  trackTitle?: string
): Promise<{ relatedArtists: Array<{ name: string; pictureUrl?: string }>; tracks: Track[]; online: boolean }> {
  if (!isTauriDesktopRuntime()) {
    return { relatedArtists: [], tracks: [], online: false };
  }
  const cleanArtist = artistName.trim();
  const cleanTitle = (trackTitle || '').trim();
  if (!cleanArtist || signal?.aborted) {
    return { relatedArtists: [], tracks: [], online: true };
  }

  try {
    const [artistSearch, trackSearch] = await Promise.allSettled([
      invokeDeezer('search_artist', cleanArtist, 6),
      cleanTitle
        ? invokeDeezer('search_track', `${cleanArtist} ${cleanTitle}`, 6)
        : Promise.resolve(null),
    ]);
    if (signal?.aborted) return { relatedArtists: [], tracks: [], online: false };

    const artistCandidates =
      artistSearch.status === 'fulfilled' && Array.isArray(artistSearch.value?.data)
        ? (artistSearch.value.data as DeezerArtistCandidate[])
        : [];
    const trackCandidates =
      trackSearch.status === 'fulfilled' && Array.isArray(trackSearch.value?.data)
        ? (trackSearch.value.data as DeezerTrackCandidate[])
        : [];

    const matchedId = pickBestDeezerArtistId(cleanArtist, cleanTitle, artistCandidates, trackCandidates);
    if (!matchedId) {
      return { relatedArtists: [], tracks: [], online: artistSearch.status === 'fulfilled' };
    }

    const idStr = String(matchedId);
    const [relatedRes, radioRes, seedTopRes] = await Promise.allSettled([
      invokeDeezer('artist_related', idStr, Math.min(20, limit + 4)),
      invokeDeezer('artist_radio', idStr, 15),
      invokeDeezer('artist_top', idStr, 5),
    ]);
    if (signal?.aborted) return { relatedArtists: [], tracks: [], online: false };

    const rawRelated =
      relatedRes.status === 'fulfilled' && Array.isArray(relatedRes.value?.data)
        ? (relatedRes.value.data as DeezerArtistCandidate[])
        : [];
    const relatedArtists = parseDeezerRelatedArtists(rawRelated, cleanArtist, limit);

    const radioTracks = (
      radioRes.status === 'fulfilled' && Array.isArray(radioRes.value?.data)
        ? (radioRes.value.data as DeezerTrackCandidate[])
        : []
    )
      .map(mapDeezerApiTrack)
      .filter((t): t is Track => Boolean(t));

    const seedTracks = (
      seedTopRes.status === 'fulfilled' && Array.isArray(seedTopRes.value?.data)
        ? (seedTopRes.value.data as DeezerTrackCandidate[])
        : []
    )
      .map(mapDeezerApiTrack)
      .filter((t): t is Track => Boolean(t));

    const relTopResults = await Promise.allSettled(
      relatedArtists.slice(0, 4).map((rel) => invokeDeezer('artist_top', String(rel.id), 3))
    );
    const relatedTrackLists = relTopResults.map((res) =>
      res.status === 'fulfilled' && Array.isArray(res.value?.data)
        ? (res.value.data as DeezerTrackCandidate[])
            .map(mapDeezerApiTrack)
            .filter((t): t is Track => Boolean(t))
        : []
    );

    const tracks = interleaveDeezerRelatedTracks(seedTracks, radioTracks, relatedTrackLists, 16);

    return {
      relatedArtists: relatedArtists.map(({ name, pictureUrl }) => ({ name, pictureUrl })),
      tracks,
      online: true,
    };
  } catch {
    return { relatedArtists: [], tracks: [], online: false };
  }
}
