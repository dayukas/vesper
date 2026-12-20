import type { Track } from '../types/music';
import {
  buildDownloadFilename,
  buildProxyDownloadUrl,
  inferAudioExtension,
  isDirectDownloadableTrack,
  isPreviewOnlyTrack,
  rankOfflineAudioCandidates,
} from '../utils/offline';
import { buildCleanResolverQuery, getCleanTitleOnly } from './fullTrackResolverService';
import { onlineStreamingService } from './onlineStreamingService';
import { internetArchiveService } from './internetArchiveService';
import { ccmixterService } from './ccmixterService';
import { openverseService } from './openverseService';
import { deezerService } from './deezerService';
import { catalogSearchService } from './catalogSearchService';

const DB_NAME = 'vesper_offline_media_v1';
const DB_VERSION = 1;
const STORE_NAME = 'tracks';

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
      const timer = window.setTimeout(() => finish(null), 2000);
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

/**
 * Resolves ranked downloadable audio candidates (full open sources first: Audius, Jamendo,
 * Internet Archive, Openverse, ccMixter; then official 30s Deezer/iTunes audio fallback)
 * and tries them in order so failed CDN nodes don't abort playlist downloads.
 */
async function resolveAudioBlobForTrack(track: Track): Promise<{
  audioBlob: Blob;
  resolvedFrom?: Track;
  resolvedHint: string;
}> {
  if (track.blobUrl) {
    const audioBlob = await fetchAudioBlob(track.blobUrl);
    return { audioBlob, resolvedHint: track.filePath || track.streamUrl || '' };
  }

  const fullAttempts: Array<{ fetchUrl: string; resolvedFrom?: Track; hint: string }> = [];
  const previewAttempts: Array<{ fetchUrl: string; resolvedFrom?: Track; hint: string }> = [];

  const trackIsPreviewOnly = isPreviewOnlyTrack(track);
  if (isDirectDownloadableTrack(track) && track.streamUrl) {
    const ext = inferAudioExtension(track.streamUrl);
    const entry = {
      fetchUrl: buildProxyDownloadUrl(track.streamUrl, buildDownloadFilename(track, ext)),
      resolvedFrom: track,
      hint: track.streamUrl,
    };
    if (trackIsPreviewOnly) previewAttempts.push(entry);
    else fullAttempts.push(entry);
  }

  const cleanQuery = buildCleanResolverQuery(track.title, track.artist);
  const titleOnly = getCleanTitleOnly(track.title) || track.title;
  const asciiQuery = cleanQuery.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const primaryArtist = track.artist.split(/\s*(?:,|&|;|\/|\bfeat\.?\b|\bft\.?\b)\s*/i)[0]?.trim() || '';
  const searchQueries = Array.from(
    new Set(
      [
        cleanQuery,
        `${primaryArtist} ${titleOnly}`.trim(),
        asciiQuery !== cleanQuery ? asciiQuery : '',
        titleOnly,
      ].filter(Boolean)
    )
  );

  const primaryQ = searchQueries[0] || track.title;
  const [audRes, jamRes, arcRes, ovRes, ccmRes, dzRes, itvRes] = await Promise.allSettled([
    onlineStreamingService.searchAudiusTracks(primaryQ, 8),
    onlineStreamingService.searchJamendoTracks(primaryQ, 6),
    internetArchiveService.searchTracks(primaryQ, 6),
    openverseService.searchTracks(primaryQ, 5),
    ccmixterService.searchTracks(primaryQ, 5),
    deezerService.searchTracks(primaryQ, 6),
    catalogSearchService.searchTracks(primaryQ, 6),
  ]);

  const pool: Track[] = [];
  for (const res of [audRes, jamRes, arcRes, ovRes, ccmRes, dzRes, itvRes]) {
    if (res.status === 'fulfilled') {
      pool.push(...res.value.tracks);
    }
  }

  let ranked = rankOfflineAudioCandidates(track, pool);

  // Secondary query retry if primary "artist title" yielded no direct full candidate
  const hasFullRanked = ranked.some((c) => !isPreviewOnlyTrack(c));
  if (!hasFullRanked && searchQueries.length > 1) {
    const extraQueries = searchQueries.slice(1, 3);
    const extraPool: Track[] = [...pool];
    await Promise.all(
      extraQueries.map(async (altQ) => {
        const [aud2, arc2, dz2, itv2] = await Promise.allSettled([
          onlineStreamingService.searchAudiusTracks(altQ, 8),
          internetArchiveService.searchTracks(altQ, 5),
          deezerService.searchTracks(altQ, 6),
          catalogSearchService.searchTracks(altQ, 6),
        ]);
        for (const res of [aud2, arc2, dz2, itv2]) {
          if (res.status === 'fulfilled') extraPool.push(...res.value.tracks);
        }
      })
    );
    ranked = rankOfflineAudioCandidates(track, extraPool);
  }

  for (const cand of ranked.slice(0, 8)) {
    if (!cand.streamUrl) continue;
    const ext = inferAudioExtension(cand.streamUrl);
    const entry = {
      fetchUrl: buildProxyDownloadUrl(cand.streamUrl, buildDownloadFilename(track, ext)),
      resolvedFrom: cand,
      hint: cand.streamUrl,
    };
    if (isPreviewOnlyTrack(cand)) previewAttempts.push(entry);
    else fullAttempts.push(entry);
  }

  // Always exhaust ALL full-length open stream candidates before touching 30s previews
  const attempts = [...fullAttempts, ...previewAttempts];

  let lastError: Error | null = null;
  for (const attempt of attempts) {
    try {
      const audioBlob = await fetchAudioBlob(attempt.fetchUrl);
      return {
        audioBlob,
        resolvedFrom: attempt.resolvedFrom,
        resolvedHint: attempt.hint,
      };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('Download failed.');
    }
  }

  throw lastError ??
    new Error(
      track.source === 'youtube'
        ? `No downloadable open stream or preview found for "${track.title}".`
        : `No downloadable audio file is available for "${track.title}".`
    );
}

async function fetchAudioBlob(url: string): Promise<Blob> {
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Download failed (${resp.status}).`);
  }
  const blob = await resp.blob();
  if (blob.size < 1024 || (blob.type && blob.type.includes('text/html'))) {
    throw new Error('Source did not return valid audio data.');
  }
  return blob;
}

async function tryFetchArtworkBlob(imageUrl?: string): Promise<Blob | undefined> {
  if (!imageUrl || imageUrl.startsWith('blob:') || imageUrl.startsWith('data:')) return undefined;
  try {
    const resp = await fetch(imageUrl);
    if (!resp.ok) return undefined;
    const blob = await resp.blob();
    if (blob.type.startsWith('image/') && blob.size > 0 && blob.size < 4 * 1024 * 1024) {
      return blob;
    }
  } catch {
    // Ignore CORS errors on remote cover art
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

export async function saveTrackOffline(track: Track): Promise<Track> {
  const existingBlob = await getOfflineAudioBlob(track.id);
  if (existingBlob) {
    const existingRecordTrack: Track = {
      ...track,
      playable: true,
      blobUrl: track.blobUrl || URL.createObjectURL(existingBlob),
      offlineCached: true,
      offlineSizeBytes: existingBlob.size,
    };
    if (existingRecordTrack.durationSec <= 35 && existingBlob.size > 950_000) {
      const measured = await measureAudioBlobDurationSec(existingBlob);
      existingRecordTrack.durationSec =
        measured && measured > 35
          ? measured
          : track.fullDurationSec && track.fullDurationSec > 35
          ? track.fullDurationSec
          : existingRecordTrack.durationSec;
      existingRecordTrack.isPreview = false;
      existingRecordTrack.offlineIsPreview = false;
    }
    return existingRecordTrack;
  }

  const { audioBlob, resolvedFrom } = await resolveAudioBlobForTrack(track);
  const measuredDuration = await measureAudioBlobDurationSec(audioBlob);
  const coverUrl = track.artwork?.imageUrl || resolvedFrom?.artwork?.imageUrl;
  const artBlob = await tryFetchArtworkBlob(coverUrl);

  const resolvedIsPreview = resolvedFrom ? isPreviewOnlyTrack(resolvedFrom) : isPreviewOnlyTrack(track);
  const actualIsPreview =
    measuredDuration !== null
      ? measuredDuration <= 35 && resolvedIsPreview
      : resolvedIsPreview && audioBlob.size <= 950_000;

  // Preserve full track duration when caching a 30s preview fallback for a YouTube track,
  // or upgrade 0:30 preview entries when a real full-length open stream was cached.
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

  const upgradedFromPreview = isPreviewOnlyTrack(track) && !actualIsPreview;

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
      upgradedFromPreview && resolvedFrom && resolvedFrom.source !== 'deezer' && resolvedFrom.source !== 'preview'
        ? resolvedFrom.source
        : track.source,
    formatLabel:
      upgradedFromPreview && resolvedFrom?.formatLabel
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

export async function downloadTrackFileToDevice(track: Track): Promise<{ filename: string; bytes: number }> {
  let blob = await getOfflineAudioBlob(track.id);
  let resolvedHint = track.streamUrl || track.filePath || '';

  if (!blob) {
    const res = await resolveAudioBlobForTrack(track);
    blob = res.audioBlob;
    if (res.resolvedHint) resolvedHint = res.resolvedHint;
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
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }
  return { filename, bytes: blob.size };
}
