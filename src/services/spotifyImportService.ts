import type { ExportifyRow, ImportPreview, Track } from '../types/music';
import {
  isJsonApiResponse,
  resolveApiUrl,
  shouldPreferDirectKeylessApi,
} from '../utils/apiBase';
import { isTauriDesktopRuntime } from '../utils/desktopUpdater';
import {
  fetchDesktopSpotifyMetadata,
  resolveDesktopSpotifyShortLink,
} from './desktopSpotifyService';
import { countCustomTracksPreserved, diffImportedPlaylistRows } from '../utils/playlistSync';
import { buildImportPreview, matchRowToCatalog } from '../utils/trackMatcher';
import { onlineStreamingService } from './onlineStreamingService';
import { internetArchiveService } from './internetArchiveService';
import { youtubeService } from './youtubeService';
import { deezerService } from './deezerService';
import { catalogSearchService } from './catalogSearchService';
import { openverseService } from './openverseService';
import { ccmixterService } from './ccmixterService';
import { buildCleanResolverQuery, getCleanTitleOnly } from './fullTrackResolverService';

export type SpotifyLinkKind = 'track' | 'album' | 'playlist';

export interface ParsedSpotifyUrl {
  kind: SpotifyLinkKind;
  id: string;
  canonicalUrl: string;
}

export interface SpotifyMetadataResponse {
  kind: SpotifyLinkKind;
  spotifyId: string;
  spotifyUrl: string;
  name: string;
  subtitle: string;
  coverUrl?: string;
  releaseDate?: string;
  partial: boolean;
  truncated: boolean;
  totalReportedTracks: number;
  tracks: ExportifyRow[];
  note?: string;
}

export interface SpotifyImportProgress {
  phase: 'metadata' | 'matching';
  done: number;
  total: number;
  currentTitle?: string;
}

export interface SpotifyImportOptions {
  signal?: AbortSignal;
  onProgress?: (progress: SpotifyImportProgress) => void;
}

export interface SpotifyLinkImportResult {
  metadata: SpotifyMetadataResponse | null;
  preview: ImportPreview | null;
  matchedNewTracks: Track[];
  note?: string;
  error?: string;
}

const SPOTIFY_ID_RE = /^[A-Za-z0-9]{15,30}$/;
const SPOTIFY_KINDS = new Set<string>(['track', 'album', 'playlist']);
const CACHE_TTL_MS = 1000 * 60 * 15;
const MAX_LIVE_MATCH_ROWS = 150;
const LIVE_MATCH_CONCURRENCY = 4;

const metadataCache = new Map<string, { expiresAt: number; data: SpotifyMetadataResponse }>();

function safeHttpsImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Pure validator for public Spotify track, album, or playlist links and URIs.
 * Designed to match the server route parser 1:1 (and swap easily to Tauri v2 Rust).
 */
export function isSpotifyShortLink(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  const candidate = /^spotify\.link\//i.test(trimmed) || /^spoti\.fi\//i.test(trimmed)
    ? `https://${trimmed}`
    : trimmed;
  try {
    const u = new URL(candidate);
    const host = u.hostname.toLowerCase();
    return u.protocol === 'https:' && (host === 'spotify.link' || host === 'spoti.fi');
  } catch {
    return false;
  }
}

export function parseSpotifyUrl(rawUrl: string): ParsedSpotifyUrl | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return null;

  const uriMatch = trimmed.match(/^spotify:(track|album|playlist):([A-Za-z0-9]{15,30})$/);
  if (uriMatch) {
    const kind = uriMatch[1] as SpotifyLinkKind;
    const id = uriMatch[2];
    return {
      kind,
      id,
      canonicalUrl: `https://open.spotify.com/${kind}/${id}`,
    };
  }

  const candidate = trimmed.startsWith('open.spotify.com/')
    ? `https://${trimmed}`
    : trimmed.startsWith('http://open.spotify.com/')
    ? trimmed.replace(/^http:/i, 'https:')
    : trimmed;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'open.spotify.com') {
    return null;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  let idx = 0;
  if (segments[idx] && /^intl-[a-z]{2}(?:-[a-z]{2})?$/i.test(segments[idx])) {
    idx += 1;
  }
  if (segments[idx] === 'embed') {
    idx += 1;
  }
  if (segments[idx]?.toLowerCase() === 'user' && segments[idx + 2]?.toLowerCase() === 'playlist') {
    idx += 2;
  }

  const rawKind = segments[idx]?.toLowerCase();
  const rawId = segments[idx + 1];
  if (!rawKind || !rawId || !SPOTIFY_KINDS.has(rawKind) || !SPOTIFY_ID_RE.test(rawId)) {
    return null;
  }

  const kind = rawKind as SpotifyLinkKind;
  return {
    kind,
    id: rawId,
    canonicalUrl: `https://open.spotify.com/${kind}/${rawId}`,
  };
}

interface RawServerSpotifyTrack {
  spotifyUri?: unknown;
  title?: unknown;
  artist?: unknown;
  album?: unknown;
  durationMs?: unknown;
  coverUrl?: unknown;
  releaseDate?: unknown;
}

/**
 * Fetch strictly public metadata (title, artist, album, cover art, duration)
 * via Vesper's server proxy. Never requests or exposes Spotify audio streams.
 */
export async function fetchSpotifyMetadata(
  rawUrl: string,
  signal?: AbortSignal,
  forceRefresh = false
): Promise<{ metadata: SpotifyMetadataResponse | null; error?: string }> {
  const parsed = parseSpotifyUrl(rawUrl);
  const shortLink = !parsed && isSpotifyShortLink(rawUrl);
  if (!parsed && !shortLink) {
    return {
      metadata: null,
      error: 'Paste a valid public Spotify track, album, or playlist URL (open.spotify.com/... or spotify.link/...).',
    };
  }

  const lookupTarget = parsed ? parsed.canonicalUrl : rawUrl.trim();
  const cacheKey = parsed ? `${parsed.kind}:${parsed.id}` : `short:${lookupTarget}`;
  const cached = !forceRefresh ? metadataCache.get(cacheKey) : undefined;
  if (cached && Date.now() < cached.expiresAt) {
    return { metadata: cached.data };
  }

  const tryDesktopFallback = async (): Promise<{
    metadata: SpotifyMetadataResponse | null;
    error?: string;
  }> => {
    let resolvedParsed = parsed;
    if (!resolvedParsed && shortLink) {
      const expanded = await resolveDesktopSpotifyShortLink(rawUrl);
      if (expanded) {
        resolvedParsed = parseSpotifyUrl(expanded);
      }
    }
    if (!resolvedParsed) {
      return {
        metadata: null,
        error: 'Could not resolve this Spotify short link. Paste the full open.spotify.com URL or use Exportify CSV.',
      };
    }
    const desktopRes = await fetchDesktopSpotifyMetadata(resolvedParsed);
    if (desktopRes.metadata) {
      metadataCache.set(`${resolvedParsed.kind}:${resolvedParsed.id}`, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        data: desktopRes.metadata,
      });
      if (cacheKey !== `${resolvedParsed.kind}:${resolvedParsed.id}`) {
        metadataCache.set(cacheKey, {
          expiresAt: Date.now() + CACHE_TTL_MS,
          data: desktopRes.metadata,
        });
      }
    }
    return desktopRes;
  };

  if (isTauriDesktopRuntime() && shouldPreferDirectKeylessApi()) {
    return tryDesktopFallback();
  }

  try {
    const refreshParam = forceRefresh ? '&refresh=1' : '';
    const resp = await fetch(
      resolveApiUrl(`/api/spotify/metadata?url=${encodeURIComponent(lookupTarget)}${refreshParam}`),
      {
        headers: { Accept: 'application/json' },
        signal,
      }
    );

    if (!isJsonApiResponse(resp)) {
      if (isTauriDesktopRuntime()) {
        return tryDesktopFallback();
      }
      if (resp.ok) {
        return {
          metadata: null,
          error: 'Spotify link import needs a live Vesper backend API. Configure VITE_API_BASE_URL or import an Exportify CSV file.',
        };
      }
    }

    const body = (await resp.json().catch(() => null)) as Record<string, unknown> | null;

    if (!resp.ok) {
      const serverErr = typeof body?.error === 'string' ? body.error : '';
      if (resp.status === 404) {
        return {
          metadata: null,
          error: serverErr || 'This Spotify link appears to be private, removed, or unavailable.',
        };
      }
      if (resp.status === 429) {
        return {
          metadata: null,
          error: serverErr || 'Spotify rate-limited metadata requests. Try again shortly or use Exportify CSV.',
        };
      }
      if (resp.status === 400) {
        return {
          metadata: null,
          error: serverErr || 'Invalid Spotify link. Use a public track, album, or playlist URL.',
        };
      }
      return {
        metadata: null,
        error: serverErr || 'Could not fetch Spotify metadata right now. Try Exportify CSV instead.',
      };
    }

    if (!body || typeof body !== 'object') {
      return { metadata: null, error: 'Received an empty response from the metadata service.' };
    }

    const rawTracks = Array.isArray(body.tracks) ? (body.tracks as RawServerSpotifyTrack[]) : [];
    const coverUrl = safeHttpsImageUrl(body.coverUrl);

    const rows: ExportifyRow[] = rawTracks
      .map((item) => {
        const trackName = typeof item.title === 'string' ? item.title.trim() : '';
        if (!trackName) return null;
        const artistNames = typeof item.artist === 'string' && item.artist.trim() ? item.artist.trim() : 'Unknown Artist';
        const albumName = typeof item.album === 'string' && item.album.trim() ? item.album.trim() : String(body.name || 'Spotify Import');
        const durationMs = typeof item.durationMs === 'number' && Number.isFinite(item.durationMs) && item.durationMs > 0
          ? Math.round(item.durationMs)
          : 0;
        const row: ExportifyRow = {
          trackUri: typeof item.spotifyUri === 'string' ? item.spotifyUri : undefined,
          trackName,
          artistNames,
          albumName,
          durationMs,
          releaseDate: typeof item.releaseDate === 'string' ? item.releaseDate : undefined,
          coverUrl: safeHttpsImageUrl(item.coverUrl) ?? coverUrl,
        };
        return row;
      })
      .filter((r): r is ExportifyRow => r !== null);

    const resolvedKind: SpotifyLinkKind =
      parsed?.kind ??
      (body.kind === 'track' || body.kind === 'album' || body.kind === 'playlist'
        ? (body.kind as SpotifyLinkKind)
        : 'playlist');
    const resolvedId = parsed?.id ?? (typeof body.spotifyId === 'string' ? body.spotifyId : 'import');
    const resolvedUrl =
      parsed?.canonicalUrl ??
      (typeof body.spotifyUrl === 'string' ? body.spotifyUrl : `https://open.spotify.com/${resolvedKind}/${resolvedId}`);

    const normalized: SpotifyMetadataResponse = {
      kind: resolvedKind,
      spotifyId: resolvedId,
      spotifyUrl: resolvedUrl,
      name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'Spotify Import',
      subtitle: typeof body.subtitle === 'string' ? body.subtitle.trim() : '',
      coverUrl,
      releaseDate: typeof body.releaseDate === 'string' ? body.releaseDate : undefined,
      partial: Boolean(body.partial),
      truncated: Boolean(body.truncated),
      totalReportedTracks:
        typeof body.totalReportedTracks === 'number' && Number.isFinite(body.totalReportedTracks)
          ? body.totalReportedTracks
          : rows.length,
      tracks: rows,
      note: typeof body.note === 'string' ? body.note : undefined,
    };

    metadataCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: normalized });
    return { metadata: normalized };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { metadata: null, error: 'Metadata lookup cancelled.' };
    }
    if (isTauriDesktopRuntime()) {
      return tryDesktopFallback();
    }
    return {
      metadata: null,
      error: 'Could not reach the Spotify metadata endpoint. Try again or use Exportify CSV.',
    };
  }
}

/**
 * Search the public Internet Archive audio catalog for a playable HTTPS MP3/OGG/FLAC stream.
 * Delegates to the shared internetArchiveService (server proxy + direct fallback).
 */
export async function searchInternetArchiveTrack(
  title: string,
  artist: string,
  signal?: AbortSignal
): Promise<Track | null> {
  return internetArchiveService.findBestTrack(title, artist, signal);
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length > 0) {
      const next = queue.shift();
      if (next === undefined) return;
      await worker(next);
    }
  });
  await Promise.all(workers);
}

export async function lookupCandidatesForRow(
  row: ExportifyRow,
  signal?: AbortSignal
): Promise<Track[]> {
  const primaryArtist = row.artistNames.split(/[,;&]|\bfeat\.?\b|\bft\.?\b/i)[0]?.trim() || row.artistNames.trim();
  const cleanTitle = getCleanTitleOnly(row.trackName) || row.trackName.trim();
  const query = buildCleanResolverQuery(row.trackName, row.artistNames) || `${primaryArtist} ${cleanTitle}`.trim();
  const candidates = new Map<string, Track>();

  const hasFullMatch = (): boolean => {
    const hit = matchRowToCatalog(row, Array.from(candidates.values()), {
      includeExtendedSources: true,
    });
    return Boolean(
      hit.matchedTrack &&
        !hit.matchedTrack.isPreview &&
        hit.matchedTrack.source !== 'deezer' &&
        hit.matchedTrack.source !== 'preview'
    );
  };

  // 1. YouTube Music / Video multi-pass cascade:
  //    clean query -> official audio -> lyrics (studio master when MV geo-blocked) -> title-only (OSTs/typos/romanizations)
  const ytQueries = Array.from(
    new Set(
      [
        query,
        `${primaryArtist} - ${cleanTitle} official audio`.trim(),
        `${query} lyrics`.trim(),
        cleanTitle,
      ].filter((q) => q && q.length >= 2)
    )
  );

  try {
    for (const yq of ytQueries) {
      if (signal?.aborted) break;
      const ytRes = await youtubeService.searchTracks(yq, 8, signal);
      if (ytRes.tracks.length > 0) {
        for (const t of ytRes.tracks) {
          if (t.playable) candidates.set(t.id, t);
        }
        if (hasFullMatch()) {
          return Array.from(candidates.values());
        }
      }
    }
  } catch {
    // Fall through to open full-stream sources
  }

  if (signal?.aborted) return Array.from(candidates.values());

  // 2. Open full-length streams: Audius, Jamendo, Openverse, ccMixter, and Internet Archive in parallel
  const [audRes, jamRes, ovRes, ccmRes, arcTrack] = await Promise.allSettled([
    onlineStreamingService.searchAudiusTracks(query, 5, signal),
    onlineStreamingService.searchJamendoTracks(query, 4, signal),
    openverseService.searchTracks(query, 4, signal),
    ccmixterService.searchTracks(query, 4, signal),
    searchInternetArchiveTrack(cleanTitle, primaryArtist, signal),
  ]);

  if (audRes.status === 'fulfilled') {
    for (const t of audRes.value.tracks) {
      if (t.playable) candidates.set(t.id, t);
    }
  }
  if (jamRes.status === 'fulfilled') {
    for (const t of jamRes.value.tracks) {
      if (t.playable) candidates.set(t.id, t);
    }
  }
  if (ovRes.status === 'fulfilled') {
    for (const t of ovRes.value.tracks) {
      if (t.playable) candidates.set(t.id, t);
    }
  }
  if (ccmRes.status === 'fulfilled') {
    for (const t of ccmRes.value.tracks) {
      if (t.playable) candidates.set(t.id, t);
    }
  }
  if (arcTrack.status === 'fulfilled' && arcTrack.value?.playable) {
    candidates.set(arcTrack.value.id, arcTrack.value);
  }

  if (hasFullMatch()) {
    return Array.from(candidates.values());
  }

  if (signal?.aborted) return Array.from(candidates.values());

  // 3. Canonical alias check via Deezer & iTunes (also provides official 30s preview fallback)
  const [dzrRes, itvRes] = await Promise.allSettled([
    deezerService.searchTracks(query, 5, signal),
    catalogSearchService.searchTracks(query, 5, signal),
  ]);

  const aliasTracks: Track[] = [];
  if (dzrRes.status === 'fulfilled') {
    for (const t of dzrRes.value.tracks) {
      if (t.playable) {
        candidates.set(t.id, t);
        aliasTracks.push(t);
      }
    }
  }
  if (itvRes.status === 'fulfilled') {
    for (const t of itvRes.value.tracks) {
      if (t.playable) {
        candidates.set(t.id, t);
        aliasTracks.push(t);
      }
    }
  }

  // If Deezer/iTunes resolved a canonical spelling/artist different from Spotify's query,
  // re-query YouTube with that canonical name to upgrade from a 30s preview to a FULL song!
  if (aliasTracks.length > 0 && !signal?.aborted) {
    const bestAlias = matchRowToCatalog(row, aliasTracks, {
      includeExtendedSources: true,
      allowBestPlayableFallback: true,
    }).matchedTrack ?? aliasTracks[0];
    if (bestAlias) {
      const canonicalQuery = buildCleanResolverQuery(bestAlias.title, bestAlias.artist);
      if (
        canonicalQuery &&
        canonicalQuery.toLowerCase() !== query.toLowerCase() &&
        !ytQueries.some((q) => q.toLowerCase() === canonicalQuery.toLowerCase())
      ) {
        try {
          const ytAlias = await youtubeService.searchTracks(canonicalQuery, 8, signal);
          for (const t of ytAlias.tracks) {
            if (t.playable) candidates.set(t.id, t);
          }
        } catch {
          // Keep preview fallback
        }
      }
    }
  }

  return Array.from(candidates.values());
}

/**
 * Resolve a single Spotify metadata row against live full-stream & preview sources.
 */
export async function matchSingleTrack(
  row: ExportifyRow,
  catalog: Track[],
  signal?: AbortSignal
): Promise<Track | null> {
  const existingHit = matchRowToCatalog(row, catalog, { includeExtendedSources: true });
  if (
    existingHit.matchedTrack &&
    !existingHit.matchedTrack.isPreview &&
    existingHit.matchedTrack.source !== 'deezer' &&
    existingHit.matchedTrack.source !== 'preview'
  ) {
    return existingHit.matchedTrack;
  }

  const liveCandidates = await lookupCandidatesForRow(row, signal);
  const hit = matchRowToCatalog(row, [...catalog, ...liveCandidates], {
    includeExtendedSources: true,
    allowBestPlayableFallback: true,
  });
  return hit.matchedTrack;
}

/**
 * Live multi-pass matcher for any list of ExportifyRows (used by both Spotify URL imports,
 * Exportify CSV imports, and "Retry Unmatched" buttons).
 */
export async function matchImportRowsLive(
  playlistName: string,
  rows: ExportifyRow[],
  catalog: Track[],
  options: SpotifyImportOptions = {},
  skippedRows = 0
): Promise<{ preview: ImportPreview; matchedNewTracks: Track[]; remainingUnmatched: number }> {
  const { signal, onProgress } = options;
  const isFullPlayable = (t: Track): boolean =>
    t.playable &&
    !t.isPreview &&
    t.source !== 'deezer' &&
    t.source !== 'preview' &&
    t.source !== 'radio' &&
    t.source !== 'imported';

  const unmatchedRows: ExportifyRow[] = [];
  for (const row of rows) {
    const localMatch = matchRowToCatalog(row, catalog, { includeExtendedSources: true });
    if (!localMatch.matchedTrack || !isFullPlayable(localMatch.matchedTrack)) {
      unmatchedRows.push(row);
    }
  }

  const candidatePool = new Map<string, Track>();
  const rowsToLookup = unmatchedRows.slice(0, MAX_LIVE_MATCH_ROWS);
  let doneCount = 0;

  if (rowsToLookup.length > 0) {
    onProgress?.({
      phase: 'matching',
      done: 0,
      total: rowsToLookup.length,
      currentTitle: rowsToLookup[0]?.trackName,
    });
  }

  await runWithConcurrency(rowsToLookup, LIVE_MATCH_CONCURRENCY, async (row) => {
    if (signal?.aborted) return;
    onProgress?.({
      phase: 'matching',
      done: doneCount,
      total: rowsToLookup.length,
      currentTitle: row.trackName,
    });
    const found = await lookupCandidatesForRow(row, signal);
    for (const t of found) {
      candidatePool.set(t.id, t);
    }
    doneCount += 1;
    onProgress?.({
      phase: 'matching',
      done: doneCount,
      total: rowsToLookup.length,
      currentTitle: row.trackName,
    });
  });

  const existingIds = new Set(catalog.map((t) => t.id));
  const mergedCatalog = [
    ...catalog,
    ...Array.from(candidatePool.values()).filter((t) => !existingIds.has(t.id)),
  ];

  const preview = buildImportPreview(playlistName, rows, skippedRows, mergedCatalog, {
    includeExtendedSources: true,
    allowBestPlayableFallback: true,
  });

  const matchedNewById = new Map<string, Track>();
  for (const res of preview.results) {
    if (res.matchedTrack && !existingIds.has(res.matchedTrack.id)) {
      matchedNewById.set(res.matchedTrack.id, res.matchedTrack);
    }
  }

  return {
    preview,
    matchedNewTracks: Array.from(matchedNewById.values()),
    remainingUnmatched: Math.max(0, unmatchedRows.length - MAX_LIVE_MATCH_ROWS),
  };
}

/**
 * Full "Paste Spotify Link" workflow:
 * 1. Extract public metadata only via /api/spotify/metadata.
 * 2. Match all tracks against the already-loaded library (Local, YouTube, Audius, Jamendo, Archive).
 * 3. For unmatched tracks (up to 25), cascade YouTube Music -> Audius/Jamendo/Archive -> Deezer/iTunes.
 * 4. Return a standard ImportPreview with matched playable tracks ready to play immediately.
 */
export async function importFromSpotifyUrl(
  rawUrl: string,
  catalog: Track[],
  signalOrOptions?: AbortSignal | SpotifyImportOptions
): Promise<SpotifyLinkImportResult> {
  const options: SpotifyImportOptions =
    signalOrOptions && 'aborted' in signalOrOptions
      ? { signal: signalOrOptions }
      : signalOrOptions ?? {};
  const { signal, onProgress } = options;

  onProgress?.({ phase: 'metadata', done: 0, total: 1 });
  const { metadata, error } = await fetchSpotifyMetadata(rawUrl, signal);
  if (error || !metadata) {
    return { metadata: null, preview: null, matchedNewTracks: [], error };
  }

  if (metadata.tracks.length === 0) {
    return {
      metadata,
      preview: null,
      matchedNewTracks: [],
      note: metadata.note,
      error: metadata.note || 'No tracks were found for this Spotify link. Try Exportify CSV import.',
    };
  }

  const { preview, matchedNewTracks, remainingUnmatched } = await matchImportRowsLive(
    metadata.name,
    metadata.tracks,
    catalog,
    { signal, onProgress }
  );
  preview.origin = 'spotify_link';
  preview.coverUrl = metadata.coverUrl;
  preview.sourceUrl = metadata.kind === 'playlist' ? metadata.spotifyUrl : undefined;

  let note = metadata.note;
  if (!note && remainingUnmatched > 0) {
    note = `Matched live streams for the first ${MAX_LIVE_MATCH_ROWS} tracks. Import the playlist and click Auto-Match to resolve the remaining ${remainingUnmatched}.`;
  }

  return {
    metadata,
    preview,
    matchedNewTracks,
    note,
  };
}

export interface SpotifyPlaylistUpdateResult {
  checkedAt: string;
  addedRows: ExportifyRow[];
  matchedNewTracks: Track[];
  preview: ImportPreview | null;
  totalRemoteTracks: number;
  /** Number of local playlist tracks not present in the remote Spotify playlist (always kept). */
  preservedLocalCount: number;
  coverUrl?: string;
  remoteName?: string;
  error?: string;
}

/**
 * Re-checks an imported Spotify playlist URL bypassing caches, diffs against existing
 * playlist tracks, and resolves playable streams only for newly added songs.
 */
export async function checkSpotifyPlaylistUpdates(
  sourceUrl: string,
  existingPlaylistTracks: Track[],
  catalog: Track[],
  signal?: AbortSignal
): Promise<SpotifyPlaylistUpdateResult> {
  const checkedAt = new Date().toISOString();
  const { metadata, error } = await fetchSpotifyMetadata(sourceUrl, signal, true);
  if (error || !metadata) {
    return {
      checkedAt,
      addedRows: [],
      matchedNewTracks: [],
      preview: null,
      totalRemoteTracks: 0,
      preservedLocalCount: 0,
      error: error || 'Could not reach Spotify to check updates.',
    };
  }

  if (metadata.partial || (metadata.tracks.length === 0 && metadata.note)) {
    return {
      checkedAt,
      addedRows: [],
      matchedNewTracks: [],
      preview: null,
      totalRemoteTracks: 0,
      preservedLocalCount: 0,
      coverUrl: metadata.coverUrl,
      remoteName: metadata.name,
      error:
        metadata.note ||
        'Spotify only returned summary info for this playlist right now. Try again shortly.',
    };
  }

  const preservedLocalCount = countCustomTracksPreserved(existingPlaylistTracks, metadata.tracks);
  const addedRows = diffImportedPlaylistRows(metadata.tracks, existingPlaylistTracks);
  if (addedRows.length === 0) {
    return {
      checkedAt,
      addedRows: [],
      matchedNewTracks: [],
      preview: null,
      totalRemoteTracks: metadata.totalReportedTracks || metadata.tracks.length,
      preservedLocalCount,
      coverUrl: metadata.coverUrl,
      remoteName: metadata.name,
    };
  }

  const { preview, matchedNewTracks } = await matchImportRowsLive(
    metadata.name,
    addedRows,
    catalog,
    { signal }
  );
  preview.origin = 'spotify_link';
  preview.coverUrl = metadata.coverUrl;
  preview.sourceUrl = metadata.spotifyUrl;

  return {
    checkedAt,
    addedRows,
    matchedNewTracks,
    preview,
    totalRemoteTracks: metadata.totalReportedTracks || metadata.tracks.length,
    preservedLocalCount,
    coverUrl: metadata.coverUrl,
    remoteName: metadata.name,
  };
}

export const spotifyImportService = {
  parseSpotifyUrl,
  isSpotifyShortLink,
  fetchSpotifyMetadata,
  checkSpotifyPlaylistUpdates,
  searchInternetArchiveTrack,
  lookupCandidatesForRow,
  matchImportRowsLive,
  matchSingleTrack,
  importFromSpotifyUrl,
  clearCache() {
    metadataCache.clear();
  },
};
