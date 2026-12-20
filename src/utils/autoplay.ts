import type { Track } from '../types/music';
import { normalizeText } from './formatters';

const NOISE_VERSION_RE =
  /\b(karaoke|8d\s*audio|nightcore|slowed|reverb|sped\s*up|instrumental|backing\s*track|tribute|piano\s*tutorial|guitar\s*lesson|drum\s*cover|reaction)\b/i;

const GENERIC_GENRES_RE = /\b(unknown|other|general|creative commons|imported|youtube music|music)\b/i;

function getPrimaryArtist(artist: string): string {
  return artist.split(/[,&]| feat\.?| ft\.?/i)[0].trim();
}

function getCleanGenre(genre?: string): string {
  const g = (genre || '').trim();
  if (!g || GENERIC_GENRES_RE.test(g) || g.length > 28) return '';
  return g;
}

/**
 * Computes a similarity score between a seed track and a candidate track
 * using genre, tags, artist overlap, energy, and BPM.
 */
export function scoreTrackSimilarity(seed: Track | null, candidate: Track): number {
  if (!seed) return candidate.isPreview ? 0 : 10;

  let score = 0;
  const seedArtist = normalizeText(getPrimaryArtist(seed.artist));
  const candArtist = normalizeText(getPrimaryArtist(candidate.artist));
  const seedGenre = normalizeText(getCleanGenre(seed.genre));
  const candGenre = normalizeText(getCleanGenre(candidate.genre));

  // Genre similarity (strongest signal for consistent vibe)
  if (seedGenre && candGenre) {
    if (seedGenre === candGenre) score += 32;
    else if (seedGenre.includes(candGenre) || candGenre.includes(seedGenre)) score += 22;
  }

  // Shared tag overlap
  if (seed.tags?.length && candidate.tags?.length) {
    const seedTags = new Set(seed.tags.map((t) => normalizeText(t)).filter(Boolean));
    let overlap = 0;
    for (const tag of candidate.tags) {
      if (seedTags.has(normalizeText(tag))) overlap += 1;
    }
    score += Math.min(24, overlap * 8);
  }

  // Same primary artist (moderate lift so autoplay feels cohesive without repeating one artist forever)
  if (seedArtist && candArtist && (seedArtist === candArtist || seedArtist.includes(candArtist) || candArtist.includes(seedArtist))) {
    score += 18;
  }

  // Energy flow
  if (typeof seed.energy === 'number' && typeof candidate.energy === 'number') {
    score += Math.max(0, 16 - Math.abs(seed.energy - candidate.energy) * 24);
  }

  // BPM flow
  if (seed.bpm && candidate.bpm && seed.bpm > 0 && candidate.bpm > 0) {
    const diff = Math.abs(seed.bpm - candidate.bpm);
    if (diff <= 15) score += 14;
    else if (diff <= 30) score += 7;
  }

  return score;
}

export interface AutoplayPickOptions {
  /** When true, only return a local track if it actually matches the seed track's vibe (score >= 42). */
  requireSimilar?: boolean;
}

/**
 * Picks the best next playable track for Infinite Autoplay when the queue reaches the end.
 * Prefers full-length similar tracks (genre, tags, energy, BPM, artist) while avoiding recently played songs.
 */
export function pickNextAutoplayTrack(
  currentTrack: Track | null,
  catalog: Track[],
  recentIds: string[],
  excludeIds: string[] = [],
  options: AutoplayPickOptions = {}
): Track | null {
  const excluded = new Set([...excludeIds, ...(currentTrack ? [currentTrack.id] : [])]);
  const recentSet = new Set(recentIds.slice(0, 14));
  const curTitleNorm = currentTrack ? normalizeText(currentTrack.title) : '';

  const candidates = catalog.filter(
    (t) =>
      t.playable &&
      t.source !== 'radio' &&
      !t.isLive &&
      !excluded.has(t.id) &&
      (!curTitleNorm || normalizeText(t.title) !== curTitleNorm)
  );
  if (candidates.length === 0) return null;

  const scored = candidates.map((track) => {
    const sim = scoreTrackSimilarity(currentTrack, track);
    let score = sim;

    // Prefer full-length streams over 30s previews
    if (!track.isPreview) score += 32;

    // Avoid repeating tracks just heard
    if (recentSet.has(track.id)) score -= 45;

    // Small popularity lift
    if (track.plays > 0) score += Math.min(8, Math.log10(track.plays + 1) * 2.5);

    return { track, score, sim };
  });

  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  if (!top) return null;

  // When requiring a real similarity match (so App can fetch fresh similar music online if local lacks a match)
  if (options.requireSimilar && currentTrack && (top.sim < 16 || recentSet.has(top.track.id))) {
    return null;
  }

  return top.track;
}

/**
 * Ranks online candidates returned for Autoplay similarity discovery,
 * skipping duplicate titles, impostor versions, and already-heard songs.
 */
export function pickSimilarOnlineTracks(
  seed: Track | null,
  candidates: Track[],
  existingIds: Set<string>,
  maxCount = 5
): Track[] {
  const seedTitle = seed ? normalizeText(seed.title) : '';
  const seedWantsNoise = seed ? NOISE_VERSION_RE.test(seed.title) : false;
  const seenTitles = new Set<string>(seedTitle ? [seedTitle] : []);

  const ranked: Array<{ track: Track; score: number }> = [];

  for (const track of candidates) {
    if (!track.playable || track.source === 'radio' || track.isLive) continue;
    if (existingIds.has(track.id)) continue;
    if (!seedWantsNoise && NOISE_VERSION_RE.test(track.title)) continue;

    const titleNorm = normalizeText(track.title);
    if (!titleNorm || seenTitles.has(titleNorm)) continue;
    seenTitles.add(titleNorm);

    let score = scoreTrackSimilarity(seed, track);
    if (!track.isPreview) score += 40;
    if (track.source === 'youtube' || track.source === 'audius') score += 16;
    if (track.artwork?.imageUrl) score += 4;
    if (track.plays > 0) score += Math.min(8, Math.log10(track.plays + 1) * 2);

    ranked.push({ track, score });
  }

  ranked.sort((a, b) => b.score - a.score);
  return ranked.slice(0, maxCount).map((r) => r.track);
}

/**
 * Preserves the server's real listener-overlap ordering (YouTube Music getUpNext automix)
 * while removing duplicates, already-heard tracks, and karaoke/slowed/nightcore noise,
 * and preventing back-to-back songs by the same primary artist.
 */
export function filterAndDiversifySimilarTracks(
  seed: Track | null,
  candidates: Track[],
  existingIds: Set<string>,
  maxCount = 6
): Track[] {
  const seedTitle = seed ? normalizeText(seed.title) : '';
  const seedArtist = seed ? normalizeText(getPrimaryArtist(seed.artist)) : '';
  const seedWantsNoise = seed ? NOISE_VERSION_RE.test(seed.title) : false;
  const seenTitles = new Set<string>(seedTitle ? [seedTitle] : []);

  const clean: Track[] = [];
  for (const track of candidates) {
    if (!track.playable || track.source === 'radio' || track.isLive) continue;
    if (existingIds.has(track.id)) continue;
    if (!seedWantsNoise && NOISE_VERSION_RE.test(track.title)) continue;

    const titleNorm = normalizeText(track.title);
    if (!titleNorm || seenTitles.has(titleNorm)) continue;
    seenTitles.add(titleNorm);
    clean.push(track);
  }

  const picked: Track[] = [];
  const deferred: Track[] = [];
  const artistCounts = new Map<string, number>();

  for (const track of clean) {
    if (picked.length >= maxCount) break;
    const artistKey = normalizeText(getPrimaryArtist(track.artist));
    const prevKey =
      picked.length > 0
        ? normalizeText(getPrimaryArtist(picked[picked.length - 1].artist))
        : seedArtist;
    const count = artistCounts.get(artistKey) || 0;

    if ((artistKey && artistKey === prevKey) || count >= 2) {
      deferred.push(track);
      continue;
    }

    picked.push(track);
    if (artistKey) artistCounts.set(artistKey, count + 1);
  }

  for (const track of deferred) {
    if (picked.length >= maxCount) break;
    picked.push(track);
  }

  return picked;
}

/**
 * Generates a concise search query for fetching similar tracks online when Autoplay advances.
 */
export function buildAutoplaySeedQuery(currentTrack: Track | null): string {
  if (!currentTrack) return 'trending music';
  const artist = getPrimaryArtist(currentTrack.artist);
  const genre = getCleanGenre(currentTrack.genre);
  if (artist && genre) {
    return `${artist} ${genre}`.trim();
  }
  if (artist) {
    return `${artist} mix`.trim();
  }
  if (genre) return genre;
  return 'trending music';
}

/**
 * Generates up to 2 complementary search queries to discover truly similar songs online
 * (e.g. same artist deep cuts + genre/style neighbors).
 */
export function buildAutoplaySeedQueries(currentTrack: Track | null): string[] {
  if (!currentTrack) return ['trending music'];
  const artist = getPrimaryArtist(currentTrack.artist);
  const genre = getCleanGenre(currentTrack.genre);
  const queries: string[] = [];

  if (artist && genre) {
    queries.push(`${artist} ${genre}`);
    queries.push(`${genre} music`);
  } else if (artist) {
    queries.push(artist);
    if (currentTrack.title) {
      queries.push(`${artist} ${currentTrack.title}`);
    }
  } else if (genre) {
    queries.push(`${genre} music`);
  } else {
    queries.push('trending music');
  }

  return Array.from(new Set(queries.map((q) => q.trim()).filter(Boolean))).slice(0, 2);
}
