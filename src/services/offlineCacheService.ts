import type { OfflineQualityPreference, Track } from '../types/music';
import { isJsonApiResponse, resolveApiUrl, shouldPreferDirectKeylessApi } from '../utils/apiBase';
import {
  buildAudioDownloadAttemptUrls,
  buildDownloadFilename,
  getExpectedFullDurationSec,
  getTrackProviderKey,
  inferAudioExtension,
  isAudioDurationAcceptable,
  isDirectDownloadableTrack,
  isJamendoHostedUrl,
  isPreviewOnlyTrack,
  isValidAudioContentType,
  looksLikeNonAudioPayloadStart,
  pickBestArchiveAudioFileClient,
  rankOfflineAudioCandidates,
  type ArchiveFileCandidate,
} from '../utils/offline';
import { isTauriDesktopRuntime } from '../utils/desktopUpdater';
import { buildCleanResolverQuery, getCleanTitleOnly } from './fullTrackResolverService';
import { onlineStreamingService } from './onlineStreamingService';
import { internetArchiveService } from './internetArchiveService';
import { ccmixterService } from './ccmixterService';
import { openverseService } from './openverseService';
import { wikimediaService } from './wikimediaService';
import { catalogSearchService } from './catalogSearchService';
import { deezerService } from './deezerService';
import { searchDesktopDeezerTracks } from './desktopDeezerService';

const DB_NAME = 'vesper_offline_media_v1';
const DB_VERSION = 1;
const STORE_NAME = 'tracks';

export interface OfflineDownloadOptions {
  forceUpgrade?: boolean;
  allowPreviewFallback?: boolean;
  quality?: OfflineQualityPreference;
  disabledProviders?: string[];
  strictMatch?: boolean;
  overrideCandidate?: Track;
  signal?: AbortSignal;
}

interface StoredOfflineRecord {
  id: string;
  trackSnapshot: Track;
  audioBlob: Blob;
  artworkBlob?: Blob;
  sizeBytes: number;
  savedAt: string;
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Offline IndexedDB storage is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open offline storage.'));
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed.'));
  });
}

function stripTransientUrls(track: Track): Track {
  const { blobUrl: _b, ...rest } = track;
  return {
    ...rest,
    artwork: track.artwork?.imageUrl?.startsWith('blob:')
      ? { ...track.artwork, imageUrl: undefined }
      : track.artwork,
  };
}

function hydrateRecordToTrack(record: StoredOfflineRecord): Track {
  const audioUrl = URL.createObjectURL(record.audioBlob);
  const artUrl = record.artworkBlob
    ? URL.createObjectURL(record.artworkBlob)
    : record.trackSnapshot.artwork?.imageUrl;

  const sizeBytes = record.sizeBytes || record.audioBlob.size;
  const snap = record.trackSnapshot;
  // Auto-heal any previously cached large full tracks that still carried stale 0:30 preview duration
  const healedDuration =
    snap.durationSec <= 35 && sizeBytes > 950_000
      ? snap.fullDurationSec && snap.fullDurationSec > 35
        ? snap.fullDurationSec
        : Math.max(60, Math.round(sizeBytes / 24000))
      : snap.durationSec;
  const healedIsPreview =
    sizeBytes > 950_000 && healedDuration > 45
      ? false
      : Boolean(snap.offlineIsPreview ?? (isPreviewOnlyTrack(snap) && sizeBytes <= 950_000));

  return {
    ...snap,
    playable: true,
    durationSec: healedDuration,
    isPreview: healedIsPreview ? snap.isPreview : false,
    offlineIsPreview: healedIsPreview,
    blobUrl: audioUrl,
    offlineCached: true,
    offlineSizeBytes: sizeBytes,
    offlineSavedAt: record.savedAt,
    artwork: {
      ...snap.artwork,
      imageUrl: artUrl,
    },
  };
}

async function measureAudioBlobDurationSec(blob: Blob): Promise<number | null> {
  if (typeof Audio === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    return await new Promise<number | null>((resolve) => {
      const audio = new Audio();
      let settled = false;
      const finish = (val: number | null) => {
        if (settled) return;
        settled = true;
        audio.src = '';
        resolve(val);
      };
      const timer = window.setTimeout(() => finish(null), 3200);
      audio.preload = 'metadata';
      audio.onloadedmetadata = () => {
        window.clearTimeout(timer);
        const dur = Number.isFinite(audio.duration) && audio.duration > 1 ? Math.round(audio.duration) : null;
        finish(dur);
      };
      audio.onerror = () => {
        window.clearTimeout(timer);
        finish(null);
      };
      audio.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function combineAbortSignal(external: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!external) return timeout;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([external, timeout]) : external;
}

async function searchAudiusViaServer(
  query: string,
  limit: number,
  signal?: AbortSignal
): Promise<{ tracks: Track[]; online: boolean }> {
  if (!shouldPreferDirectKeylessApi()) {
    try {
      const res = await fetch(
        resolveApiUrl(`/api/audius/search?q=${encodeURIComponent(query)}&limit=${encodeURIComponent(String(limit))}`),
        { headers: { Accept: 'application/json' }, signal: combineAbortSignal(signal, 7000) }
      );
      if (isJsonApiResponse(res)) {
        const data = (await res.json()) as { tracks?: Track[]; online?: boolean };
        if (Array.isArray(data.tracks) && data.tracks.length > 0) {
          return { tracks: data.tracks, online: data.online !== false };
        }
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      // Fall back to direct browser Audius request below
    }
  }
  return onlineStreamingService.searchAudiusTracks(query, limit);
}

interface HearThisRawTrack {
  id?: string | number;
  title?: string;
  duration?: string | number;
  genre?: string;
  bpm?: string | number;
  stream_url?: string;
  artwork_url?: string;
  release_date?: string;
  user?: { username?: string };
}

async function searchHearThisDirect(
  query: string,
  limit: number,
  signal?: AbortSignal
): Promise<{ tracks: Track[]; online: boolean }> {
  try {
    const count = Math.min(Math.max(limit, 4), 20);
    const res = await fetch(
      `https://api-v2.hearthis.at/search/?t=${encodeURIComponent(query)}&count=${count}`,
      { headers: { Accept: 'application/json' }, signal: combineAbortSignal(signal, 6500) }
    );
    if (!res.ok) return { tracks: [], online: false };
    const items = (await res.json()) as HearThisRawTrack[];
    if (!Array.isArray(items)) return { tracks: [], online: true };

    const today = new Date().toISOString().slice(0, 10);
    const tracks: Track[] = [];
    for (const raw of items) {
      const id = String(raw?.id || '').trim();
      const title = String(raw?.title || '').trim();
      const streamUrl = String(raw?.stream_url || '').trim();
      if (!id || !title || !/^https:\/\//i.test(streamUrl)) continue;
      const durationSec = Math.round(Number(raw?.duration || 0));
      if (durationSec > 0 && durationSec < 30) continue;
      const artist = String(raw?.user?.username || '').trim() || 'HearThis Artist';
      const cover = raw?.artwork_url && /^https:\/\//i.test(raw.artwork_url) ? raw.artwork_url : undefined;
      const yearMatch = String(raw?.release_date || '').match(/\d{4}/);
      tracks.push({
        id: `ht-${id}`,
        title,
        artist,
        album: 'HearThis.at',
        durationSec: durationSec || 180,
        source: 'hearthis',
        playable: true,
        streamUrl,
        formatLabel: 'HearThis · MP3',
        genre: String(raw?.genre || '').trim() || 'Electronic',
        bpm: Number(raw?.bpm) > 0 ? Math.round(Number(raw?.bpm)) : undefined,
        year: yearMatch ? Number(yearMatch[0]) : undefined,
        plays: 0,
        addedAt: today,
        artwork: {
          palette: ['#131018', '#2c1f3d', '#F06078'],
          motif: 'waves',
          monogram: title.slice(0, 2).toUpperCase(),
          ...(cover ? { imageUrl: cover } : {}),
        },
      });
    }
    return { tracks, online: true };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { tracks: [], online: false };
  }
}

async function searchHearThisViaServer(
  query: string,
  limit: number,
  signal?: AbortSignal
): Promise<{ tracks: Track[]; online: boolean }> {
  if (!shouldPreferDirectKeylessApi()) {
    try {
      const res = await fetch(
        resolveApiUrl(`/api/hearthis/search?q=${encodeURIComponent(query)}&limit=${encodeURIComponent(String(limit))}`),
        { headers: { Accept: 'application/json' }, signal: combineAbortSignal(signal, 7000) }
      );
      if (isJsonApiResponse(res)) {
        const data = (await res.json()) as { tracks?: Track[]; online?: boolean };
        const tracks = Array.isArray(data.tracks) ? data.tracks : [];
        if (tracks.length > 0) return { tracks, online: data.online !== false };
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      // Fall through to direct CORS request below
    }
  }
  return searchHearThisDirect(query, limit, signal);
}

async function searchArchiveCollectionDirect(
  query: string,
  limit: number,
  opts: {
    collectionExpr: string;
    idPrefix: 'fma' | 'nl';
    albumLabel: string;
    formatPrefix: string;
    source: 'fma' | 'archive';
  },
  signal?: AbortSignal
): Promise<{ tracks: Track[]; online: boolean }> {
  try {
    const safeToken = query.replace(/["\\():\[\]{}^~*?!&|]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!safeToken) return { tracks: [], online: true };

    const fq = `mediatype:audio AND collection:(${opts.collectionExpr}) AND (${safeToken})`;
    const rows = Math.min(Math.max(limit, 4), 8);
    const searchUrl =
      `https://archive.org/advancedsearch.php?q=${encodeURIComponent(fq)}` +
      `&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=downloads&fl[]=year&sort[]=downloads+desc&rows=${rows}&output=json`;
    const resp = await fetch(searchUrl, {
      headers: { Accept: 'application/json' },
      signal: combineAbortSignal(signal, 6000),
    });
    if (!resp.ok) return { tracks: [], online: false };
    const json = (await resp.json()) as {
      response?: {
        docs?: Array<{
          identifier?: string;
          title?: string;
          creator?: string | string[];
          downloads?: number;
          year?: string | number;
        }>;
      };
    };
    const docs = (json?.response?.docs ?? []).slice(0, Math.min(limit, 6));
    const today = new Date().toISOString().slice(0, 10);

    const settled = await Promise.allSettled(
      docs.map(async (doc): Promise<Track | null> => {
        const id = typeof doc.identifier === 'string' ? doc.identifier.trim() : '';
        if (!id || !/^[A-Za-z0-9._-]+$/.test(id)) return null;
        const mResp = await fetch(`https://archive.org/metadata/${encodeURIComponent(id)}/files`, {
          headers: { Accept: 'application/json' },
          signal: combineAbortSignal(signal, 4800),
        });
        if (!mResp.ok) return null;
        const meta = (await mResp.json()) as { result?: ArchiveFileCandidate[] };
        const files = Array.isArray(meta.result) ? meta.result : [];
        const picked = pickBestArchiveAudioFileClient(files, safeToken);
        if (!picked?.file.name) return null;
        const encodedFile = picked.file.name
          .split('/')
          .map((seg) => encodeURIComponent(seg))
          .join('/');
        const streamUrl = `https://archive.org/download/${encodeURIComponent(id)}/${encodedFile}`;
        const creator = Array.isArray(doc.creator) ? doc.creator.join(', ') : doc.creator || opts.albumLabel;
        const cleanTitle = String(picked.file.title || doc.title || picked.file.name).trim();
        const yearNum = Number(doc.year);
        const suffix = picked.file.name.replace(/[^a-z0-9]/gi, '').slice(-8);

        return {
          id: `${opts.idPrefix}-${id}-${suffix}`,
          title: cleanTitle.slice(0, 120),
          artist: String(creator).trim().slice(0, 100),
          album: opts.albumLabel,
          durationSec: picked.durationSec || 210,
          source: opts.source,
          playable: true,
          streamUrl,
          formatLabel: `${opts.formatPrefix} · ${picked.ext}`,
          genre: 'Creative Commons',
          year: Number.isFinite(yearNum) && yearNum > 1880 ? yearNum : undefined,
          plays: Number(doc.downloads || 0),
          addedAt: today,
          artwork: {
            imageUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
            palette: opts.idPrefix === 'fma' ? ['#101818', '#1d3c36', '#70d69c'] : ['#14121b', '#2b2442', '#7dd3fc'],
            motif: 'bars',
            monogram: cleanTitle.slice(0, 2).toUpperCase(),
          },
        };
      })
    );

    const tracks = settled
      .map((r) => (r.status === 'fulfilled' ? r.value : null))
      .filter((t): t is Track => Boolean(t));
    return { tracks, online: true };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { tracks: [], online: false };
  }
}

async function searchFmaViaServer(
  query: string,
  limit: number,
  signal?: AbortSignal
): Promise<{ tracks: Track[]; online: boolean }> {
  if (!shouldPreferDirectKeylessApi()) {
    try {
      const res = await fetch(
        resolveApiUrl(`/api/fma/search?q=${encodeURIComponent(query)}&limit=${encodeURIComponent(String(limit))}`),
        { headers: { Accept: 'application/json' }, signal: combineAbortSignal(signal, 7000) }
      );
      if (isJsonApiResponse(res)) {
        const data = (await res.json()) as { tracks?: Track[]; online?: boolean };
        const tracks = Array.isArray(data.tracks) ? data.tracks : [];
        if (tracks.length > 0) return { tracks, online: data.online !== false };
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      // Fall through to direct Archive.org FMA query below (ACAO: *)
    }
  }
  return searchArchiveCollectionDirect(
    query,
    limit,
    {
      collectionExpr: 'freemusicarchive OR netlabels',
      idPrefix: 'fma',
      albumLabel: 'Free Music Archive',
      formatPrefix: 'FMA',
      source: 'fma',
    },
    signal
  );
}

async function searchNetlabelsDirect(
  query: string,
  limit: number,
  signal?: AbortSignal
): Promise<{ tracks: Track[]; online: boolean }> {
  return searchArchiveCollectionDirect(
    query,
    limit,
    {
      collectionExpr: 'opensource_audio OR audio_music',
      idPrefix: 'nl',
      albumLabel: 'Open Archive',
      formatPrefix: 'Open Audio',
      source: 'archive',
    },
    signal
  );
}

interface PhishinRawTrack {
  id?: number | string;
  title?: string;
  duration?: number;
  mp3_url?: string;
  likes_count?: number;
  show_date?: string;
  venue_name?: string;
}

async function searchPhishinDirect(
  query: string,
  limit: number,
  signal?: AbortSignal
): Promise<{ tracks: Track[]; online: boolean }> {
  try {
    const clean = query.trim();
    if (!clean) return { tracks: [], online: true };
    const perPage = Math.min(Math.max(limit, 2), 8);
    // Phish.in v2 search returns tracks matching songs/shows directly (keyless + CORS `*`)
    const searchResp = await fetch(
      `https://phish.in/api/v2/search/${encodeURIComponent(clean)}`,
      { headers: { Accept: 'application/json' }, signal: combineAbortSignal(signal, 6000) }
    );
    let rawTracks: PhishinRawTrack[] = [];
    if (searchResp.ok) {
      const data = (await searchResp.json()) as { tracks?: PhishinRawTrack[] };
      if (Array.isArray(data?.tracks)) rawTracks = data.tracks;
    }
    if (rawTracks.length === 0 && /\bphish\b/i.test(clean)) {
      const listResp = await fetch(
        `https://phish.in/api/v2/tracks?per_page=${perPage}&sort=likes_count:desc`,
        { headers: { Accept: 'application/json' }, signal: combineAbortSignal(signal, 6000) }
      );
      if (listResp.ok) {
        const listData = (await listResp.json()) as { tracks?: PhishinRawTrack[] };
        if (Array.isArray(listData?.tracks)) rawTracks = listData.tracks;
      }
    }
    const today = new Date().toISOString().slice(0, 10);
    const tracks: Track[] = [];
    for (const t of rawTracks.slice(0, perPage)) {
      const id = String(t?.id || '').trim();
      const title = String(t?.title || '').trim();
      const mp3Url = String(t?.mp3_url || '').trim();
      if (!id || !title || !/^https:\/\//i.test(mp3Url)) continue;
      const durationMs = Number(t?.duration || 0);
      tracks.push({
        id: `arc-phish-${id}`,
        title,
        artist: 'Phish',
        album: t?.show_date ? `Live ${t.show_date}` : 'Phish Live Archive',
        durationSec: durationMs > 0 ? Math.round(durationMs / 1000) : 240,
        source: 'archive',
        playable: true,
        streamUrl: mp3Url,
        formatLabel: 'Phish.in · MP3',
        genre: 'Jam Band',
        plays: Number(t?.likes_count || 0),
        addedAt: today,
        artwork: {
          palette: ['#101820', '#243c52', '#F06078'],
          motif: 'waves',
          monogram: 'PH',
        },
      });
    }
    return { tracks, online: true };
  } catch (err) {
    if (signal?.aborted) throw err;
    return { tracks: [], online: false };
  }
}

async function searchPhishinViaServer(
  query: string,
  limit: number,
  signal?: AbortSignal
): Promise<{ tracks: Track[]; online: boolean }> {
  if (!shouldPreferDirectKeylessApi()) {
    try {
      const res = await fetch(
        resolveApiUrl(`/api/phishin/search?q=${encodeURIComponent(query)}&limit=${encodeURIComponent(String(limit))}`),
        { headers: { Accept: 'application/json' }, signal: combineAbortSignal(signal, 7000) }
      );
      if (isJsonApiResponse(res)) {
        const data = (await res.json()) as { tracks?: Track[]; online?: boolean };
        const tracks = Array.isArray(data.tracks) ? data.tracks : [];
        if (tracks.length > 0) return { tracks, online: data.online !== false };
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      // Fall through to direct Phish.in v2 API below (ACAO: *)
    }
  }
  return searchPhishinDirect(query, limit, signal);
}

export interface DownloadableSearchResult {
  tracks: Track[];
  providers: Record<string, number>;
  online: boolean;
  verifiedCount?: number;
}

/**
 * Searches all legal, direct-downloadable audio providers (Audius, HearThis.at,
 * Free Music Archive, Open Archive, Internet Archive, Phish.in, Openverse, Wikimedia Commons,
 * ccMixter on backend, and optional iTunes/Deezer previews).
 * Jamendo (including Jamendo-hosted Openverse links) is strictly stream-only and excluded.
 */
export async function searchDownloadableTracks(
  query: string,
  limit = 24,
  signal?: AbortSignal,
  options: { includePreviews?: boolean; disabledProviders?: string[] } = {}
): Promise<DownloadableSearchResult> {
  const clean = query.trim();
  if (!clean) return { tracks: [], providers: {}, online: true };
  const includePreviews = options.includePreviews !== false;
  const disabledSet = new Set(options.disabledProviders ?? []);

  if (!shouldPreferDirectKeylessApi()) {
    try {
      const res = await fetch(
        resolveApiUrl(`/api/audio/resolve?q=${encodeURIComponent(clean)}&limit=${encodeURIComponent(String(limit))}&includePreviews=${includePreviews ? 'true' : 'false'}`),
        { signal, headers: { Accept: 'application/json' } }
      );
      if (isJsonApiResponse(res)) {
        const data = (await res.json()) as {
          tracks?: Track[];
          providers?: Record<string, number>;
          online?: boolean;
        };
        if (Array.isArray(data.tracks) && data.tracks.length > 0) {
          const filtered = data.tracks.filter((t) => {
            if (t.source === 'jamendo' || isJamendoHostedUrl(t.streamUrl)) return false;
            const pk = getTrackProviderKey(t);
            return !disabledSet.has(pk) && !disabledSet.has(t.source);
          });
          if (filtered.length > 0) {
            return {
              tracks: filtered,
              providers: data.providers ?? {},
              online: data.online !== false,
            };
          }
        }
      }
    } catch (err) {
      if (signal?.aborted) throw err;
    }
  }

  // Direct client-side fan-out (works natively on Tauri desktop with CORS `*` providers).
  // Jamendo is strictly stream-only and never included in offline downloads/caching.
  const searchDeezerPreviews = () => {
    if (!includePreviews || disabledSet.has('deezer')) {
      return Promise.resolve({ tracks: [] as Track[] });
    }
    return isTauriDesktopRuntime()
      ? searchDesktopDeezerTracks(clean, 8, signal)
      : deezerService.searchTracks(clean, 8, signal);
  };

  const maybe = (id: string, fn: () => Promise<{ tracks: Track[] }>) =>
    disabledSet.has(id) ? Promise.resolve({ tracks: [] as Track[] }) : fn();

  const [aud, ht, fma, nl, arc, phish, ov, ccm, wiki, itv, dzr] = await Promise.allSettled([
    maybe('audius', () => searchAudiusViaServer(clean, 8, signal)),
    maybe('hearthis', () => searchHearThisViaServer(clean, 8, signal)),
    maybe('fma', () => searchFmaViaServer(clean, 6, signal)),
    maybe('netlabels', () => searchNetlabelsDirect(clean, 6, signal)),
    maybe('archive', () => internetArchiveService.searchTracks(clean, 6, signal)),
    maybe('phishin', () => searchPhishinViaServer(clean, 4, signal)),
    maybe('openverse', () => openverseService.searchTracks(clean, 6, signal, { excludeJamendo: true })),
    maybe('ccmixter', () => ccmixterService.searchTracks(clean, 6, signal)),
    maybe('wikimedia', () => wikimediaService.searchTracks(clean, 6, signal)),
    includePreviews && !disabledSet.has('itunes')
      ? catalogSearchService.searchTracks(clean, 6)
      : Promise.resolve({ tracks: [] as Track[] }),
    searchDeezerPreviews(),
  ]);

  if (signal?.aborted) {
    throw new DOMException('Download cancelled.', 'AbortError');
  }

  const pull = (r: PromiseSettledResult<{ tracks: Track[] }>) =>
    r.status === 'fulfilled' ? r.value.tracks : [];

  const buckets = {
    audius: pull(aud),
    hearthis: pull(ht),
    fma: pull(fma),
    netlabels: pull(nl),
    archive: pull(arc),
    phishin: pull(phish),
    openverse: pull(ov).filter((t) => !isJamendoHostedUrl(t.streamUrl)),
    ccmixter: pull(ccm),
    wikimedia: pull(wiki),
    itunes: pull(itv),
    deezer: pull(dzr),
  };

  const seen = new Set<string>();
  const tracks: Track[] = [];
  for (const key of [
    'audius',
    'hearthis',
    'fma',
    'netlabels',
    'archive',
    'phishin',
    'openverse',
    'wikimedia',
    'ccmixter',
    'itunes',
    'deezer',
  ] as const) {
    if (disabledSet.has(key)) continue;
    for (const t of buckets[key]) {
      if (!t.streamUrl || seen.has(t.streamUrl) || isJamendoHostedUrl(t.streamUrl)) continue;
      if (!includePreviews && isPreviewOnlyTrack(t)) continue;
      seen.add(t.streamUrl);
      tracks.push(t);
    }
  }

  return {
    tracks: tracks.slice(0, limit),
    providers: Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, v.length])),
    online: true,
  };
}

/**
 * Searches multiple query variants for a specific target track so the user can inspect,
 * audition, and manually choose any provider stream in the Download Source Picker.
 */
export async function searchOfflineCandidatesForTrack(
  track: Track,
  customQuery?: string,
  options: {
    allowPreviewFallback?: boolean;
    quality?: OfflineQualityPreference;
    disabledProviders?: string[];
    strictMatch?: boolean;
    signal?: AbortSignal;
    includeUnverified?: boolean;
  } = {}
): Promise<DownloadableSearchResult> {
  const cleanQuery = customQuery?.trim() || buildCleanResolverQuery(track.title, track.artist);
  const titleOnly = getCleanTitleOnly(track.title) || track.title;
  const queries = customQuery?.trim()
    ? [customQuery.trim()]
    : Array.from(new Set([cleanQuery, titleOnly].filter((q) => q && q.length >= 2)));

  const allowPreview = options.allowPreviewFallback !== false;
  const strictMatch = options.strictMatch !== false;
  const results = await Promise.allSettled(
    queries.map((q) =>
      searchDownloadableTracks(q, 48, options.signal, {
        includePreviews: allowPreview,
        disabledProviders: options.disabledProviders,
      })
    )
  );

  const seen = new Set<string>();
  const pool: Track[] = [];
  const providerCounts: Record<string, number> = {};

  for (const res of results) {
    if (res.status !== 'fulfilled') continue;
    for (const [k, v] of Object.entries(res.value.providers)) {
      providerCounts[k] = Math.max(providerCounts[k] ?? 0, v);
    }
    for (const item of res.value.tracks) {
      if (!item.streamUrl || seen.has(item.streamUrl)) continue;
      seen.add(item.streamUrl);
      pool.push(item);
    }
  }

  // Strictly rank verified right-song matches Best-First -> Fallbacks -> Previews
  const strictRanked = rankOfflineAudioCandidates(track, pool, {
    allowPreviewFallback: allowPreview,
    quality: options.quality ?? 'best',
    disabledProviders: options.disabledProviders,
    strictMatch,
    relaxed: false,
  });
  const strictUrls = new Set(strictRanked.map((t) => t.streamUrl));

  // Secondary relaxed pool (still requires real title/artist guard, zero unrelated spam)
  const remaining = pool.filter((t) => !strictUrls.has(t.streamUrl));
  const relaxedRanked = rankOfflineAudioCandidates(track, remaining, {
    allowPreviewFallback: allowPreview,
    quality: options.quality ?? 'best',
    disabledProviders: options.disabledProviders,
    strictMatch: false,
    relaxed: true,
  });

  const tracks =
    options.includeUnverified && customQuery?.trim()
      ? [
          ...strictRanked,
          ...relaxedRanked,
          ...remaining.filter((t) => !relaxedRanked.some((r) => r.streamUrl === t.streamUrl)),
        ]
      : [...strictRanked, ...relaxedRanked];

  return {
    tracks,
    providers: providerCounts,
    online: true,
    verifiedCount: strictRanked.length,
  };
}

/**
 * Resolves ranked downloadable audio candidates (full open sources first: Audius, HearThis.at,
 * Internet Archive, Free Music Archive, Openverse, ccMixter, Wikimedia Commons,
 * Phish.in; then optional official 30s iTunes/Deezer fallback) and tries them in order.
 * Jamendo is strictly stream-only and excluded.
 */
async function resolveAudioBlobForTrack(
  track: Track,
  options: OfflineDownloadOptions & { requireFullOnly?: boolean } = {}
): Promise<{
  audioBlob: Blob;
  resolvedFrom?: Track;
  resolvedHint: string;
  measuredDurationSec?: number | null;
}> {
  if (options.signal?.aborted) {
    throw new DOMException('Download cancelled.', 'AbortError');
  }

  const allowPreview =
    !options.requireFullOnly &&
    options.allowPreviewFallback !== false &&
    !options.overrideCandidate;

  if (options.overrideCandidate?.streamUrl) {
    if (options.overrideCandidate.source === 'jamendo') {
      throw new Error('Jamendo tracks are stream-only and cannot be cached or downloaded offline.');
    }
    const ext = inferAudioExtension(options.overrideCandidate.streamUrl);
    const urls = buildAudioDownloadAttemptUrls(
      options.overrideCandidate.streamUrl,
      buildDownloadFilename(track, ext)
    );
    if (urls.length === 0) {
      throw new Error('Selected source does not expose a direct downloadable audio URL.');
    }
    let lastOverrideErr: Error | null = null;
    for (const fetchUrl of urls) {
      try {
        const audioBlob = await fetchAudioBlob(fetchUrl, options.signal);
        return {
          audioBlob,
          resolvedFrom: options.overrideCandidate,
          resolvedHint: options.overrideCandidate.streamUrl,
        };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError' && options.signal?.aborted) {
          throw err;
        }
        lastOverrideErr = err instanceof Error ? err : new Error('Download failed.');
      }
    }
    throw lastOverrideErr ?? new Error('Download failed for the selected source.');
  }

  if (track.blobUrl && !options.requireFullOnly) {
    try {
      const audioBlob = await fetchAudioBlob(track.blobUrl, options.signal);
      return { audioBlob, resolvedHint: track.filePath || track.streamUrl || '' };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError' && options.signal?.aborted) {
        throw err;
      }
      // Fall through to re-resolve if blob URL became stale or revoked
    }
  }

  const fullAttempts: Array<{ fetchUrls: string[]; resolvedFrom?: Track; hint: string }> = [];
  const previewAttempts: Array<{ fetchUrls: string[]; resolvedFrom?: Track; hint: string }> = [];
  const disabledSet = new Set(options.disabledProviders ?? []);

  const trackIsPreviewOnly = isPreviewOnlyTrack(track);
  const trackProvider = getTrackProviderKey(track);
  const strictMatch = options.strictMatch !== false;
  const expectedDurSec = getExpectedFullDurationSec(track);

  // Skip reusing a direct track.streamUrl if its own metadata clearly indicates a wrong-length version
  const trackOwnDurationCheck =
    !trackIsPreviewOnly &&
    track.fullDurationSec &&
    track.fullDurationSec > 45 &&
    track.durationSec > 45
      ? isAudioDurationAcceptable(track.durationSec, track.fullDurationSec, {
          isPreview: false,
          strictMatch,
        })
      : { ok: true };

  if (
    isDirectDownloadableTrack(track) &&
    track.streamUrl &&
    trackOwnDurationCheck.ok &&
    !disabledSet.has(trackProvider) &&
    !disabledSet.has(track.source)
  ) {
    const ext = inferAudioExtension(track.streamUrl);
    const fetchUrls = buildAudioDownloadAttemptUrls(
      track.streamUrl,
      buildDownloadFilename(track, ext)
    );
    if (fetchUrls.length > 0) {
      const entry = {
        fetchUrls,
        resolvedFrom: track,
        hint: track.streamUrl,
      };
      if (trackIsPreviewOnly) previewAttempts.push(entry);
      else fullAttempts.push(entry);
    }
  }

  const cleanQuery = buildCleanResolverQuery(track.title, track.artist);
  const titleOnly = getCleanTitleOnly(track.title) || track.title;
  const asciiQuery = cleanQuery.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const strippedPunctQuery = cleanQuery
    .replace(/['’‘"`.,!?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const primaryArtist = track.artist.split(/\s*(?:,|&|;|\/|\bfeat\.?\b|\bft\.?\b)\s*/i)[0]?.trim() || '';
  const searchQueries = Array.from(
    new Set(
      [
        cleanQuery,
        strippedPunctQuery !== cleanQuery ? strippedPunctQuery : '',
        asciiQuery !== cleanQuery ? asciiQuery : '',
        `${primaryArtist} ${titleOnly}`.trim(),
        titleOnly,
      ].filter(Boolean)
    )
  );

  const primaryQ = searchQueries[0] || track.title;
  const pool: Track[] = [];
  const seenPoolUrls = new Set<string>();
  const pushPool = (items: Track[]) => {
    for (const item of items) {
      if (!item.streamUrl || seenPoolUrls.has(item.streamUrl)) continue;
      seenPoolUrls.add(item.streamUrl);
      pool.push(item);
    }
  };

  // Single unified server resolve pass (Best Tier 1 -> Fallback Tier 2 -> Preview Tier 3)
  const primaryResolved = await searchDownloadableTracks(primaryQ, 48, options.signal, {
    includePreviews: allowPreview,
    disabledProviders: options.disabledProviders,
  });
  pushPool(primaryResolved.tracks);

  // Also check Phish.in when artist matches jam band catalog
  if (!disabledSet.has('phishin') && /\bphish\b|\btrey anastasio\b/i.test(`${track.artist} ${track.title}`)) {
    const phishRes = await searchPhishinViaServer(primaryQ, 4, options.signal);
    pushPool(phishRes.tracks);
  }

  const rankOpts = {
    allowPreviewFallback: allowPreview,
    quality: options.quality ?? 'best',
    disabledProviders: options.disabledProviders,
    strictMatch,
    relaxed: false,
  };
  let ranked = rankOfflineAudioCandidates(track, pool, rankOpts);

  // Secondary query retry if primary query yielded no full-length candidate
  const hasFullRanked = ranked.some((c) => !isPreviewOnlyTrack(c));
  if (!hasFullRanked && searchQueries.length > 1 && !options.signal?.aborted) {
    const extraQueries = searchQueries.slice(1, 3);
    const extraRes = await Promise.allSettled(
      extraQueries.map((altQ) =>
        searchDownloadableTracks(altQ, 32, options.signal, {
          includePreviews: allowPreview,
          disabledProviders: options.disabledProviders,
        })
      )
    );
    for (const res of extraRes) {
      if (res.status === 'fulfilled') pushPool(res.value.tracks);
    }
    ranked = rankOfflineAudioCandidates(track, pool, rankOpts);
  }

  for (const cand of ranked.slice(0, 12)) {
    if (!cand.streamUrl || isJamendoHostedUrl(cand.streamUrl)) continue;
    const ext = inferAudioExtension(cand.streamUrl);
    const fetchUrls = buildAudioDownloadAttemptUrls(
      cand.streamUrl,
      buildDownloadFilename(track, ext)
    );
    if (fetchUrls.length === 0) continue;
    const entry = {
      fetchUrls,
      resolvedFrom: cand,
      hint: cand.streamUrl,
    };
    if (isPreviewOnlyTrack(cand)) previewAttempts.push(entry);
    else fullAttempts.push(entry);
  }

  // Always exhaust full-length open stream candidates before touching 30s previews,
  // capped cleanly so dead mirrors never stall a playlist download for minutes.
  const attempts = allowPreview
    ? [...fullAttempts.slice(0, 8), ...previewAttempts.slice(0, 4)]
    : fullAttempts.slice(0, 8);
  if (attempts.length === 0) {
    if (pool.length > 0) {
      throw new Error(
        `No exact version matched "${track.title}" (skipped wrong-length/remix uploads). Open Choose source to pick manually.`
      );
    }
    if (!allowPreview) {
      throw new Error(
        `No full-length open audio found for "${track.title}". Allow 30s previews in Download Options or choose a source.`
      );
    }
    throw new Error(
      `No downloadable open stream or preview found for "${track.title}". Open Choose source to search manually.`
    );
  }

  let lastError: Error | null = null;
  let rejectedForDuration = 0;
  for (const attempt of attempts) {
    const attemptIsPreview = attempt.resolvedFrom ? isPreviewOnlyTrack(attempt.resolvedFrom) : false;
    for (const fetchUrl of attempt.fetchUrls) {
      if (options.signal?.aborted) {
        throw new DOMException('Download cancelled.', 'AbortError');
      }
      try {
        const audioBlob = await fetchAudioBlob(fetchUrl, options.signal);
        // Post-download real audio duration guard: reject wrong-length uploads or silent 30s clips
        if (!attemptIsPreview && expectedDurSec > 45) {
          const measuredSec = await measureAudioBlobDurationSec(audioBlob);
          const check = isAudioDurationAcceptable(measuredSec, expectedDurSec, {
            isPreview: false,
            strictMatch,
          });
          if (!check.ok) {
            rejectedForDuration += 1;
            lastError = new Error(
              check.reason || `Downloaded version length did not match "${track.title}".`
            );
            // Break out of mirror URLs for this same wrong-length candidate and try the next candidate
            break;
          }
          return {
            audioBlob,
            resolvedFrom: attempt.resolvedFrom,
            resolvedHint: attempt.hint,
            measuredDurationSec: measuredSec,
          };
        }
        return {
          audioBlob,
          resolvedFrom: attempt.resolvedFrom,
          resolvedHint: attempt.hint,
        };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError' && options.signal?.aborted) {
          throw err;
        }
        lastError = err instanceof Error ? err : new Error('Download failed.');
      }
    }
  }

  if (rejectedForDuration > 0) {
    throw new Error(
      `Rejected ${rejectedForDuration} wrong-length file${rejectedForDuration === 1 ? '' : 's'} for "${track.title}". Open Choose source to inspect manually.`
    );
  }

  throw (
    lastError ??
    new Error(
      track.source === 'youtube'
        ? `No downloadable open stream or preview found for "${track.title}".`
        : `No downloadable audio file is available for "${track.title}".`
    )
  );
}

async function fetchAudioBlob(url: string, externalSignal?: AbortSignal): Promise<Blob> {
  const isBlob = url.startsWith('blob:');
  const maxAttempts = isBlob ? 1 : 2;
  let lastErr: Error | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (externalSignal?.aborted) {
      throw new DOMException('Download cancelled.', 'AbortError');
    }
    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
    const timer = typeof window !== 'undefined' ? window.setTimeout(() => controller.abort(), 15000) : null;
    try {
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) {
        const err = new Error(
          resp.status === 415
            ? 'Source did not return downloadable audio.'
            : `Download failed (${resp.status}).`
        );
        // Retry once on transient 5xx server errors
        if (resp.status >= 500 && attempt + 1 < maxAttempts) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        throw err;
      }

      const contentType = resp.headers.get('content-type') || '';
      if (!isBlob && !isValidAudioContentType(contentType)) {
        throw new Error('Source returned non-audio content instead of an audio file.');
      }

      const blob = await resp.blob();
      if (blob.size < 1024 || (!isBlob && !isValidAudioContentType(blob.type))) {
        throw new Error('Source did not return valid audio data.');
      }

      // Sniff first 256 bytes to reject HTML/JSON/XML error payloads served with a wrong MIME type
      if (!isBlob) {
        const headText = await blob.slice(0, 256).text().catch(() => '');
        if (looksLikeNonAudioPayloadStart(headText)) {
          throw new Error('Source returned an error page instead of audio.');
        }
      }

      return blob;
    } catch (err) {
      if (externalSignal?.aborted) {
        throw new DOMException('Download cancelled.', 'AbortError');
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        lastErr = new Error('Download timed out. Try again or pick another source.');
      } else {
        lastErr = err instanceof Error ? err : new Error('Download failed.');
      }
      if (attempt + 1 < maxAttempts) {
        const msg = lastErr.message.toLowerCase();
        // Skip retrying unrecoverable CORS, MIME, or error-page failures
        if (
          msg.includes('non-audio') ||
          msg.includes('error page') ||
          msg.includes('valid audio') ||
          msg.includes('failed to fetch') ||
          msg.includes('networkerror') ||
          msg.includes('timed out')
        ) {
          throw lastErr;
        }
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      throw lastErr;
    } finally {
      if (timer !== null) window.clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  throw lastErr ?? new Error('Download failed.');
}

async function tryFetchArtworkBlob(imageUrl?: string): Promise<Blob | undefined> {
  if (!imageUrl || imageUrl.startsWith('blob:') || imageUrl.startsWith('data:')) return undefined;
  const attempts =
    /^https:\/\//i.test(imageUrl) && !shouldPreferDirectKeylessApi()
      ? [imageUrl, resolveApiUrl(`/api/artwork/proxy?url=${encodeURIComponent(imageUrl)}`)]
      : [imageUrl];
  for (const url of attempts) {
    try {
      const resp = await fetch(url);
      if (!resp.ok) continue;
      const blob = await resp.blob();
      if (blob.type.startsWith('image/') && blob.size > 0 && blob.size < 4 * 1024 * 1024) {
        return blob;
      }
    } catch {
      // Try next URL / proxy fallback
    }
  }
  return undefined;
}

export async function listOfflineTracks(): Promise<{ tracks: Track[]; totalBytes: number }> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const records = await idbReq<StoredOfflineRecord[]>(store.getAll());
    let totalBytes = 0;
    const tracks = records.map((rec) => {
      totalBytes += rec.sizeBytes || rec.audioBlob.size;
      return hydrateRecordToTrack(rec);
    });
    return { tracks, totalBytes };
  } catch {
    return { tracks: [], totalBytes: 0 };
  }
}

export async function getOfflineAudioBlob(trackId: string): Promise<Blob | null> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const rec = await idbReq<StoredOfflineRecord | undefined>(tx.objectStore(STORE_NAME).get(trackId));
    return rec?.audioBlob ?? null;
  } catch {
    return null;
  }
}

async function getOfflineRecord(trackId: string): Promise<StoredOfflineRecord | null> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const rec = await idbReq<StoredOfflineRecord | undefined>(tx.objectStore(STORE_NAME).get(trackId));
    return rec ?? null;
  } catch {
    return null;
  }
}

export async function saveTrackOffline(
  track: Track,
  options: OfflineDownloadOptions = {}
): Promise<Track> {
  if (track.source === 'jamendo' && !options.overrideCandidate) {
    throw new Error('Jamendo tracks are stream-only and cannot be saved offline.');
  }
  const existingRecord = await getOfflineRecord(track.id);
  const existingBlob = existingRecord?.audioBlob ?? null;
  const existingIsPreview = existingRecord
    ? isPreviewOnlyTrack(hydrateRecordToTrack(existingRecord))
    : isPreviewOnlyTrack(track);

  const shouldReplaceExisting =
    Boolean(options.overrideCandidate) ||
    (Boolean(options.forceUpgrade) && existingIsPreview);

  if (existingBlob && !shouldReplaceExisting) {
    const hydrated = existingRecord
      ? hydrateRecordToTrack(existingRecord)
      : {
          ...track,
          playable: true,
          blobUrl: track.blobUrl || URL.createObjectURL(existingBlob),
          offlineCached: true,
          offlineSizeBytes: existingBlob.size,
          offlineSavedAt: track.offlineSavedAt,
        };
    if (hydrated.durationSec <= 35 && existingBlob.size > 950_000) {
      const measured = await measureAudioBlobDurationSec(existingBlob);
      hydrated.durationSec =
        measured && measured > 35
          ? measured
          : track.fullDurationSec && track.fullDurationSec > 35
          ? track.fullDurationSec
          : hydrated.durationSec;
      hydrated.isPreview = false;
      hydrated.offlineIsPreview = false;
    }
    return hydrated;
  }

  const { audioBlob, resolvedFrom, measuredDurationSec } = await resolveAudioBlobForTrack(track, {
    ...options,
    requireFullOnly: Boolean(options.forceUpgrade && existingBlob && !options.overrideCandidate),
  });
  const measuredDuration =
    measuredDurationSec !== undefined
      ? measuredDurationSec
      : await measureAudioBlobDurationSec(audioBlob);
  const coverUrl = track.artwork?.imageUrl || resolvedFrom?.artwork?.imageUrl;
  const artBlob = await tryFetchArtworkBlob(coverUrl);

  const resolvedIsPreview = resolvedFrom ? isPreviewOnlyTrack(resolvedFrom) : isPreviewOnlyTrack(track);
  const actualIsPreview =
    measuredDuration !== null
      ? measuredDuration <= 35 && resolvedIsPreview
      : resolvedIsPreview && audioBlob.size <= 950_000;

  // Preserve full track duration when caching a 30s preview fallback, or update to measured full duration.
  const nextDurationSec =
    actualIsPreview
      ? track.fullDurationSec && track.fullDurationSec > 35
        ? track.fullDurationSec
        : track.durationSec > 35
        ? track.durationSec
        : measuredDuration ?? 30
      : measuredDuration && measuredDuration > 35
      ? measuredDuration
      : resolvedFrom?.durationSec && resolvedFrom.durationSec > 35
      ? resolvedFrom.durationSec
      : track.fullDurationSec && track.fullDurationSec > 35
      ? track.fullDurationSec
      : track.durationSec || 180;

  const upgradedFromPreview = (existingIsPreview || isPreviewOnlyTrack(track)) && !actualIsPreview;

  const snapshot = stripTransientUrls({
    ...track,
    playable: true,
    durationSec: nextDurationSec,
    isPreview: upgradedFromPreview
      ? false
      : track.source === 'imported' && resolvedFrom
      ? resolvedFrom.isPreview
      : track.isPreview,
    source:
      (upgradedFromPreview || options.overrideCandidate) &&
      resolvedFrom &&
      resolvedFrom.source !== 'deezer' &&
      resolvedFrom.source !== 'preview'
        ? resolvedFrom.source
        : track.source,
    formatLabel:
      (upgradedFromPreview || options.overrideCandidate) && resolvedFrom?.formatLabel
        ? resolvedFrom.formatLabel
        : track.formatLabel,
    offlineIsPreview: actualIsPreview,
    artwork: coverUrl ? { ...track.artwork, imageUrl: coverUrl } : track.artwork,
  });

  const record: StoredOfflineRecord = {
    id: track.id,
    trackSnapshot: snapshot,
    audioBlob,
    artworkBlob: artBlob,
    sizeBytes: audioBlob.size,
    savedAt: new Date().toISOString(),
  };

  const db = await openOfflineDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await idbReq(tx.objectStore(STORE_NAME).put(record));

  return hydrateRecordToTrack(record);
}

/**
 * Persists a user-imported local audio File directly into IndexedDB offline storage,
 * measuring its real playback duration so it survives page reloads cleanly.
 */
export async function saveLocalFileOffline(track: Track, file: File): Promise<Track> {
  const measuredDuration = await measureAudioBlobDurationSec(file).catch(() => null);
  const nextDurationSec =
    measuredDuration && measuredDuration > 0
      ? Math.round(measuredDuration)
      : track.durationSec > 0
      ? track.durationSec
      : 180;

  const snapshot = stripTransientUrls({
    ...track,
    source: 'local',
    playable: true,
    isPreview: false,
    offlineIsPreview: false,
    durationSec: nextDurationSec,
    filePath: file.name,
    offlineCached: true,
    offlineSizeBytes: file.size,
  });

  const record: StoredOfflineRecord = {
    id: track.id,
    trackSnapshot: snapshot,
    audioBlob: file,
    sizeBytes: file.size,
    savedAt: new Date().toISOString(),
  };

  const db = await openOfflineDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await idbReq(tx.objectStore(STORE_NAME).put(record));

  return hydrateRecordToTrack(record);
}

export async function removeOfflineTrack(trackId: string): Promise<void> {
  const db = await openOfflineDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await idbReq(tx.objectStore(STORE_NAME).delete(trackId));
}

export async function removeOfflineTracks(trackIds: string[]): Promise<void> {
  if (trackIds.length === 0) return;
  const db = await openOfflineDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);
  await Promise.all(trackIds.map((id) => idbReq(store.delete(id))));
}

export async function clearAllOfflineMedia(): Promise<void> {
  const db = await openOfflineDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await idbReq(tx.objectStore(STORE_NAME).clear());
}

export async function downloadTrackFileToDevice(
  track: Track,
  options: OfflineDownloadOptions = {}
): Promise<{ filename: string; bytes: number; isPreview: boolean }> {
  if (track.source === 'jamendo' && !options.overrideCandidate) {
    throw new Error('Jamendo tracks are stream-only and cannot be downloaded offline.');
  }
  let blob = options.overrideCandidate ? null : await getOfflineAudioBlob(track.id);
  let resolvedHint = options.overrideCandidate?.streamUrl || track.streamUrl || track.filePath || '';
  let resolvedIsPreview = isPreviewOnlyTrack(track);

  if (!blob) {
    const res = await resolveAudioBlobForTrack(track, options);
    blob = res.audioBlob;
    if (res.resolvedHint) resolvedHint = res.resolvedHint;
    if (res.resolvedFrom) resolvedIsPreview = isPreviewOnlyTrack(res.resolvedFrom);
  } else {
    resolvedIsPreview = isPreviewOnlyTrack(track) && blob.size <= 950_000;
  }

  const ext = inferAudioExtension(blob.type || resolvedHint);
  const filename = buildDownloadFilename(track, ext);
  const objectUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
  }
  return { filename, bytes: blob.size, isPreview: resolvedIsPreview };
}
