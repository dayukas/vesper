import type { Track } from '../types/music';
import { formatDisplayArtist, normalizeText } from './formatters';

const GENERIC_GENRES_RE = /\b(unknown|other|general|creative commons|imported|youtube music|music)\b/i;

export interface TasteProfile {
  topArtists: string[];
  topGenres: string[];
  artistWeights: Map<string, number>;
  genreWeights: Map<string, number>;
  tagWeights: Map<string, number>;
  avgEnergy: number | null;
  hasSignal: boolean;
  summaryLabel: string;
}

function getPrimaryArtist(raw: string): string {
  return formatDisplayArtist(raw.split(/[,&]| feat\.?| ft\.?/i)[0].trim());
}

function getValidGenre(raw?: string): string {
  const clean = (raw || '').trim();
  if (!clean || GENERIC_GENRES_RE.test(clean) || clean.length > 26) return '';
  return clean;
}

/**
 * Builds a personalized listening profile from liked tracks, recent listening history,
 * followed artists, and local play counts so Home adapts to the user's real taste.
 */
export function buildTasteProfile(
  tracks: Track[],
  likedTrackIds: Set<string>,
  recentIds: string[],
  followedArtists: string[] = []
): TasteProfile {
  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const artistWeights = new Map<string, number>();
  const artistDisplay = new Map<string, string>();
  const genreWeights = new Map<string, number>();
  const genreDisplay = new Map<string, string>();
  const tagWeights = new Map<string, number>();
  let energySum = 0;
  let energyCount = 0;
  let signalCount = 0;

  const boostTrack = (track: Track, weight: number) => {
    const artist = getPrimaryArtist(track.artist);
    const artistKey = normalizeText(artist);
    if (artistKey) {
      artistWeights.set(artistKey, (artistWeights.get(artistKey) ?? 0) + weight);
      if (!artistDisplay.has(artistKey)) artistDisplay.set(artistKey, artist);
    }

    const genre = getValidGenre(track.genre);
    const genreKey = normalizeText(genre);
    if (genreKey) {
      genreWeights.set(genreKey, (genreWeights.get(genreKey) ?? 0) + weight);
      if (!genreDisplay.has(genreKey)) genreDisplay.set(genreKey, genre);
    }

    if (track.tags?.length) {
      for (const tag of track.tags) {
        const tagKey = normalizeText(tag);
        if (tagKey && tagKey.length >= 3) {
          tagWeights.set(tagKey, (tagWeights.get(tagKey) ?? 0) + weight * 0.6);
        }
      }
    }

    if (typeof track.energy === 'number') {
      energySum += track.energy * weight;
      energyCount += weight;
    }
    signalCount += 1;
  };

  // Followed artists carry strong intent
  for (const name of followedArtists) {
    const clean = getPrimaryArtist(name);
    const key = normalizeText(clean);
    if (!key) continue;
    artistWeights.set(key, (artistWeights.get(key) ?? 0) + 5);
    if (!artistDisplay.has(key)) artistDisplay.set(key, clean);
    signalCount += 1;
  }

  // Liked songs (strongest track signal)
  likedTrackIds.forEach((id) => {
    const track = trackById.get(id);
    if (track) boostTrack(track, 3.5);
  });

  // Recently played (recency-weighted)
  recentIds.slice(0, 16).forEach((id, idx) => {
    const track = trackById.get(id);
    if (track) {
      const recencyWeight = Math.max(0.8, 2.5 - idx * 0.12);
      boostTrack(track, recencyWeight);
    }
  });

  const topArtists = Array.from(artistWeights.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => artistDisplay.get(k)!)
    .filter(Boolean)
    .slice(0, 6);

  const topGenres = Array.from(genreWeights.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => genreDisplay.get(k)!)
    .filter(Boolean)
    .slice(0, 4);

  const hasSignal = signalCount > 0 && (topArtists.length > 0 || topGenres.length > 0);
  const labelParts = [topArtists[0], topGenres[0]].filter(Boolean);
  const summaryLabel =
    labelParts.length > 0
      ? `Inspired by ${labelParts.join(' · ')}`
      : hasSignal
      ? 'Tailored to your recent listening'
      : 'Top playable picks to get started';

  return {
    topArtists,
    topGenres,
    artistWeights,
    genreWeights,
    tagWeights,
    avgEnergy: energyCount > 0 ? energySum / energyCount : null,
    hasSignal,
    summaryLabel,
  };
}

/**
 * Ranks playable catalog tracks against the user's TasteProfile to fill the Home
 * "For Your Taste" shelf with relevant songs (favoring full streams and variety).
 */
export function getTasteRecommendations(
  tracks: Track[],
  profile: TasteProfile,
  likedTrackIds: Set<string>,
  recentIds: string[],
  excludeIds: string[] = [],
  limit = 8
): Track[] {
  const excluded = new Set(excludeIds);
  const recentSet = new Set(recentIds.slice(0, 6));
  const candidates = tracks.filter(
    (t) => t.playable && t.source !== 'radio' && !t.isLive && !excluded.has(t.id)
  );

  const scored = candidates.map((track) => {
    const artistKey = normalizeText(getPrimaryArtist(track.artist));
    const genreKey = normalizeText(getValidGenre(track.genre));
    let score = 0;

    // Strong preference for full playable audio over 30s previews
    if (!track.isPreview) score += 35;
    if (track.source === 'youtube' || track.source === 'audius' || track.source === 'local') score += 10;

    // Personal taste affinity
    score += (profile.artistWeights.get(artistKey) ?? 0) * 9;
    score += (profile.genreWeights.get(genreKey) ?? 0) * 7;

    if (track.tags?.length) {
      let tagScore = 0;
      for (const tag of track.tags) {
        tagScore += profile.tagWeights.get(normalizeText(tag)) ?? 0;
      }
      score += Math.min(20, tagScore * 4);
    }

    if (profile.avgEnergy !== null && typeof track.energy === 'number') {
      score += Math.max(0, 12 - Math.abs(profile.avgEnergy - track.energy) * 18);
    }

    if (likedTrackIds.has(track.id)) score += 6;
    if (recentSet.has(track.id)) score -= 12; // gently favor fresh discoveries from your taste
    if (track.artwork?.imageUrl) score += 4;
    if (track.plays > 0) score += Math.min(6, Math.log10(track.plays + 1) * 1.8);

    return { track, score, artistKey };
  });

  scored.sort((a, b) => b.score - a.score);

  // Deduplicate by title and cap per-artist count so the shelf has real variety
  const out: Track[] = [];
  const seenTitles = new Set<string>();
  const artistCounts = new Map<string, number>();

  for (const item of scored) {
    const titleKey = normalizeText(item.track.title);
    if (!titleKey || seenTitles.has(titleKey)) continue;
    const count = artistCounts.get(item.artistKey) ?? 0;
    if (count >= 2 && scored.length > limit * 2) continue;

    seenTitles.add(titleKey);
    artistCounts.set(item.artistKey, count + 1);
    out.push(item.track);
    if (out.length >= limit) break;
  }

  return out;
}

/**
 * Merges the user's top/followed artists with fallback popular artists without duplicates.
 */
export function getPersonalizedArtists(
  profile: TasteProfile,
  fallbackArtists: string[],
  limit = 8
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of [...profile.topArtists, ...fallbackArtists]) {
    const clean = getPrimaryArtist(name);
    const key = normalizeText(clean);
    if (!clean || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= limit) break;
  }
  return out;
}
