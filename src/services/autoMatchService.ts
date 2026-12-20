import type { ExportifyRow, Track } from '../types/music';
import { matchRowToCatalog } from '../utils/trackMatcher';
import { onlineStreamingService } from './onlineStreamingService';
import { internetArchiveService } from './internetArchiveService';
import { youtubeService } from './youtubeService';

export interface AutoMatchItemResult {
  unmatchedId: string;
  matchedTrack: Track;
}

export interface AutoMatchSummary {
  matches: AutoMatchItemResult[];
  checked: number;
  matchedCount: number;
}

export interface AutoMatchOptions {
  onProgress?: (done: number, total: number, currentTitle: string) => void;
  signal?: AbortSignal;
  /** Optional custom resolver for testing or future desktop backend */
  lookupCandidates?: (query: string, title: string, artist: string, signal?: AbortSignal) => Promise<Track[]>;
}

const DEFAULT_CONCURRENCY = 2;

function toExportifyRow(track: Track): ExportifyRow {
  return {
    trackUri: track.spotifyUri,
    isrc: track.isrc,
    trackName: track.title,
    artistNames: track.artist,
    albumName: track.album,
    durationMs: Math.max(0, Math.round((track.durationSec || 0) * 1000)),
  };
}

async function defaultLookupCandidates(
  query: string,
  title: string,
  artist: string,
  signal?: AbortSignal
): Promise<Track[]> {
  const pool = new Map<string, Track>();
  const [fallbackRes, audRes, jamRes, arcTrack] = await Promise.allSettled([
    onlineStreamingService.searchWithFallback(query, 6, signal),
    onlineStreamingService.searchAudiusTracks(query, 4, signal),
    onlineStreamingService.searchJamendoTracks(query, 4, signal),
    internetArchiveService.findBestTrack(title, artist, signal),
  ]);

  if (fallbackRes.status === 'fulfilled') {
    for (const t of fallbackRes.value.tracks) {
      if (t.playable) pool.set(t.id, t);
    }
  }
  if (audRes.status === 'fulfilled') {
    for (const t of audRes.value.tracks) {
      if (t.playable) pool.set(t.id, t);
    }
  }
  if (jamRes.status === 'fulfilled') {
    for (const t of jamRes.value.tracks) {
      if (t.playable) pool.set(t.id, t);
    }
  }
  if (arcTrack.status === 'fulfilled' && arcTrack.value?.playable) {
    pool.set(arcTrack.value.id, arcTrack.value);
  }

  return Array.from(pool.values());
}

/**
 * Matches all unmatched imported tracks in one pass against:
 * 1) Already-loaded playable tracks in the user's library (instant)
 * 2) Live prioritized online sources (validated by normalized title, artist, and duration)
 */
export async function autoMatchUnmatchedTracks(
  unmatchedTracks: Track[],
  catalog: Track[],
  options: AutoMatchOptions = {}
): Promise<AutoMatchSummary> {
  const { onProgress, signal, lookupCandidates = defaultLookupCandidates } = options;
  const targets = unmatchedTracks.filter((t) => !t.playable && t.source === 'imported');
  if (targets.length === 0) {
    return { matches: [], checked: 0, matchedCount: 0 };
  }

  const playableCatalog = catalog.filter((t) => t.playable && t.source !== 'radio');
  const matches: AutoMatchItemResult[] = [];
  const stillUnmatched: Track[] = [];
  let done = 0;

  // Phase 1: Instant local catalog matching (only accept full tracks immediately; keep previews for online upgrade)
  const isFullTrack = (t: Track): boolean =>
    t.playable &&
    !t.isPreview &&
    t.source !== 'deezer' &&
    t.source !== 'preview' &&
    t.source !== 'radio' &&
    t.source !== 'imported';

  for (const track of targets) {
    if (signal?.aborted) break;
    const row = toExportifyRow(track);
    const localHit = matchRowToCatalog(row, playableCatalog, { includeExtendedSources: true });
    if (localHit.matchedTrack && isFullTrack(localHit.matchedTrack)) {
      matches.push({ unmatchedId: track.id, matchedTrack: localHit.matchedTrack });
      done += 1;
      onProgress?.(done, targets.length, track.title);
    } else {
      stillUnmatched.push(track);
    }
  }

  // Phase 2: Bounded live lookup across enabled online sources
  const queue = [...stillUnmatched];
  const workerCount = Math.min(DEFAULT_CONCURRENCY, queue.length);

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (queue.length > 0 && !signal?.aborted) {
        const track = queue.shift();
        if (!track) return;
        const primaryArtist = track.artist.split(',')[0]?.trim() || track.artist;
        const query = `${primaryArtist} ${track.title}`.trim();
        onProgress?.(done, targets.length, track.title);

        try {
          const candidates = await lookupCandidates(query, track.title, primaryArtist, signal);
          const row = toExportifyRow(track);
          let hit =
            candidates.length > 0
              ? matchRowToCatalog(row, candidates, { includeExtendedSources: true })
              : null;

          // If default lookup missed (e.g. YouTube surfaced shorts/live clips), retry with "official audio"
          if (!hit?.matchedTrack && lookupCandidates === defaultLookupCandidates && !signal?.aborted) {
            const ytAudio = await youtubeService.searchTracks(`${query} official audio`, 6, signal);
            if (ytAudio.tracks.length > 0) {
              hit = matchRowToCatalog(row, [...candidates, ...ytAudio.tracks], {
                includeExtendedSources: true,
              });
            }
          }

          if (hit?.matchedTrack) {
            matches.push({ unmatchedId: track.id, matchedTrack: hit.matchedTrack });
          }
        } catch {
          // Leave track unmatched gracefully if a lookup fails
        } finally {
          done += 1;
          onProgress?.(done, targets.length, track.title);
        }
      }
    })
  );

  return {
    matches,
    checked: done,
    matchedCount: matches.length,
  };
}
