import type { Track } from '../types/music';
import {
  buildDownloadFilename,
  buildProxyDownloadUrl,
  inferAudioExtension,
  isDirectDownloadableTrack,
} from '../utils/offline';
import { buildCleanResolverQuery } from './fullTrackResolverService';
import { onlineStreamingService } from './onlineStreamingService';
import { internetArchiveService } from './internetArchiveService';
import { ccmixterService } from './ccmixterService';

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

  return {
    ...record.trackSnapshot,
    playable: true,
    blobUrl: audioUrl,
    offlineCached: true,
    offlineSizeBytes: record.sizeBytes,
    artwork: {
      ...record.trackSnapshot.artwork,
      imageUrl: artUrl,
    },
  };
}

/**
 * Resolves a downloadable direct audio stream for tracks that have an open stream
 * (Audius / Jamendo / Archive / Openverse / ccMixter / Deezer) or searches open sources
 * when requested on a YouTube-only track.
 */
async function resolveAudioFetchUrl(track: Track): Promise<{ fetchUrl: string; resolvedFrom?: Track }> {
  if (track.blobUrl) {
    return { fetchUrl: track.blobUrl };
  }
  if (isDirectDownloadableTrack(track) && track.streamUrl) {
    const ext = inferAudioExtension(track.streamUrl);
    return {
      fetchUrl: buildProxyDownloadUrl(track.streamUrl, buildDownloadFilename(track, ext)),
    };
  }

  // Try matching an open downloadable audio stream (Audius / Jamendo / Archive / ccMixter)
  const cleanQuery = buildCleanResolverQuery(track.title, track.artist);
  const [streamRes, arcRes, ccmRes] = await Promise.all([
    onlineStreamingService.searchWithFallback(cleanQuery, 6).catch(() => ({ tracks: [] as Track[] })),
    internetArchiveService.searchTracks(cleanQuery, 4).catch(() => ({ tracks: [] as Track[] })),
    ccmixterService.searchTracks(cleanQuery, 4).catch(() => ({ tracks: [] as Track[] })),
  ]);

  const candidates = [...streamRes.tracks, ...arcRes.tracks, ...ccmRes.tracks].filter((c) =>
    isDirectDownloadableTrack(c)
  );
  const titleNeedle = cleanQuery.toLowerCase().split(' ').filter((w) => w.length > 2);
  const best = candidates.find((c) => {
    const hay = `${c.title} ${c.artist}`.toLowerCase();
    return titleNeedle.some((tok) => hay.includes(tok));
  });

  if (best && best.streamUrl) {
    const ext = inferAudioExtension(best.streamUrl);
    return {
      fetchUrl: buildProxyDownloadUrl(best.streamUrl, buildDownloadFilename(track, ext)),
      resolvedFrom: best,
    };
  }

  throw new Error(
    track.source === 'youtube'
      ? 'YouTube streams require internet playback and have no open audio download available for this song.'
      : 'No downloadable audio file is available for this track.'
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
    return {
      ...track,
      playable: true,
      blobUrl: track.blobUrl || URL.createObjectURL(existingBlob),
      offlineCached: true,
      offlineSizeBytes: existingBlob.size,
    };
  }

  const { fetchUrl, resolvedFrom } = await resolveAudioFetchUrl(track);
  const audioBlob = await fetchAudioBlob(fetchUrl);
  const artBlob = await tryFetchArtworkBlob(track.artwork?.imageUrl);

  const snapshot = stripTransientUrls({
    ...track,
    playable: true,
    durationSec: resolvedFrom?.durationSec || track.durationSec,
    isPreview: resolvedFrom ? resolvedFrom.isPreview : track.isPreview,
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

export async function clearAllOfflineMedia(): Promise<void> {
  const db = await openOfflineDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await idbReq(tx.objectStore(STORE_NAME).clear());
}

export async function downloadTrackFileToDevice(track: Track): Promise<{ filename: string; bytes: number }> {
  let blob = await getOfflineAudioBlob(track.id);
  let resolvedHint = track.streamUrl || track.filePath || '';

  if (!blob) {
    const { fetchUrl, resolvedFrom } = await resolveAudioFetchUrl(track);
    if (resolvedFrom?.streamUrl) resolvedHint = resolvedFrom.streamUrl;
    blob = await fetchAudioBlob(fetchUrl);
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
