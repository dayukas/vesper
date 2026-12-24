import type { Playlist, Track } from '../types/music';
import { formatDisplayArtist, normalizeText } from './formatters';
import {
  getCoreTrackKey,
  hasRealUserMusic,
  isDemoArtistName,
  isDemoSeedTrack,
  isJunkHomeTrack,
} from './officialArtwork';
import { isArtistBlocked, type VibeBoostEntry } from './playbackTools';
import { matchesArtistName, splitArtistCredits } from './artistMatch';
import {
  getTrackQualityScore,
  isCleanMusicTrack,
  isLikelyAiOrSlopTrack,
  isSlopArtistName,
} from './trackQuality';

const GENERIC_GENRES_RE =
  /\b(unknown|other|general|creative commons|imported|youtube music|youtube|music|playlist|spotify|deezer|audius|audio|local|radio|topic|vevo|official|various)\b/i;

export interface TasteProfile {
  topArtists: string[];
  topGenres: string[];
  topTags: string[];
  seedTracks: Track[];
  artistWeights: Map<string, number>;
  genreWeights: Map<string, number>;
  tagWeights: Map<string, number>;
  avgEnergy: number | null;
  avgBpm: number | null;
  hasSignal: boolean;
  signature: string;
  summaryLabel: string;
}

/**
 * Splits multi-artist credits like "Ricky Rich, ARAM Mafia feat. Guest" into clean individual names,
 * while keeping compound artist names like "Earth, Wind & Fire" intact.
 */
export function splitArtistNames(raw: string): string[] {
  return splitArtistCredits(raw).filter((s) => !/^various artists?$/i.test(s));
}

function getPrimaryArtist(raw: string): string {
  const parts = splitArtistNames(raw);
  return parts[0] || formatDisplayArtist(raw);
}

function getValidGenre(raw?: string): string {
  const clean = (raw || '').trim();
  if (!clean || GENERIC_GENRES_RE.test(clean) || clean.length > 26) return '';
  return clean;
}

/**
 * Builds a personalized listening profile from liked tracks, recent listening history,
 * followed artists, user playlists (including Spotify imports), and personal play counts
 * so Vesper surfaces music matching what the user actually hears.
 */
export function buildTasteProfile(
  tracks: Track[],
  likedTrackIds: Set<string>,
  recentIds: string[],
  followedArtists: string[] = [],
  playlists: Playlist[] = [],
  playCounts: Record<string, number> = {},
  vibeBoosts: VibeBoostEntry[] = [],
  blockedArtistKeys: ReadonlySet<string> = new Set()
): TasteProfile {
  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const useRealOnly = hasRealUserMusic(tracks, likedTrackIds, recentIds);
  const artistWeights = new Map<string, number>();
  const artistDisplay = new Map<string, string>();
  const genreWeights = new Map<string, number>();
  const genreDisplay = new Map<string, string>();
  const tagWeights = new Map<string, number>();
  const seedScores = new Map<string, number>();
  let energySum = 0;
  let energyWeight = 0;
  let bpmSum = 0;
  let bpmWeight = 0;
  let signalCount = 0;

  const boostTrack = (track: Track, weight: number, seedBonus = 0) => {
    if (weight <= 0) return;
    if (useRealOnly && isDemoSeedTrack(track)) return;
    // Never let accidental playback of AI slop, noise farms, or 12m+ junk poison user taste
    if (isLikelyAiOrSlopTrack(track) || isJunkHomeTrack(track)) return;

    const artists = splitArtistNames(track.artist);
    artists.forEach((artist, idx) => {
      const key = normalizeText(artist);
      if (!key) return;
      const share = idx === 0 ? 1 : 0.45;
      artistWeights.set(key, (artistWeights.get(key) ?? 0) + weight * share);
      if (!artistDisplay.has(key)) artistDisplay.set(key, artist);
    });

    const genre = getValidGenre(track.genre);
    const genreKey = normalizeText(genre);
    if (genreKey) {
      genreWeights.set(genreKey, (genreWeights.get(genreKey) ?? 0) + weight);
      if (!genreDisplay.has(genreKey)) genreDisplay.set(genreKey, genre);
    }

    if (track.tags?.length) {
      for (const tag of track.tags) {
        const tagKey = normalizeText(tag);
        if (tagKey && tagKey.length >= 3 && !GENERIC_GENRES_RE.test(tagKey)) {
          tagWeights.set(tagKey, (tagWeights.get(tagKey) ?? 0) + weight * 0.6);
        }
      }
    }

    if (typeof track.energy === 'number' && Number.isFinite(track.energy)) {
      energySum += track.energy * weight;
      energyWeight += weight;
    }

    if (typeof track.bpm === 'number' && track.bpm > 40 && track.bpm < 240) {
      bpmSum += track.bpm * weight;
      bpmWeight += weight;
    }

    if (track.playable && track.source !== 'radio' && !track.isLive && !track.isPreview) {
      seedScores.set(track.id, (seedScores.get(track.id) ?? 0) + weight + seedBonus);
    }

    signalCount += 1;
  };

  // Followed artists carry strong deliberate intent
  for (const name of followedArtists) {
    const clean = getPrimaryArtist(name);
    if (isSlopArtistName(clean)) continue;
    const key = normalizeText(clean);
    if (!key) continue;
    artistWeights.set(key, (artistWeights.get(key) ?? 0) + 5.5);
    if (!artistDisplay.has(key)) artistDisplay.set(key, clean);
    signalCount += 1;
  }

  // Personal play counts (tracks the user keeps coming back to)
  for (const [id, rawCount] of Object.entries(playCounts)) {
    const count = Number(rawCount);
    if (!Number.isFinite(count) || count <= 0) continue;
    const track = trackById.get(id);
    if (!track) continue;
    const playWeight = Math.min(5.2, Math.log2(count + 1) * 1.9);
    boostTrack(track, playWeight, 2.2);
  }

  // Liked tracks (strongest explicit song signal)
  likedTrackIds.forEach((id) => {
    const track = trackById.get(id);
    if (track) boostTrack(track, 3.8, 3);
  });

  // Recently played (strong recency curve so Home shifts quickly with what you hear)
  recentIds.slice(0, 20).forEach((id, idx) => {
    const track = trackById.get(id);
    if (track) {
      const recencyWeight = Math.max(0.75, 3.4 - idx * 0.16);
      const bonus = idx < 4 ? 2.5 - idx * 0.4 : 0.5;
      boostTrack(track, recencyWeight, bonus);
    }
  });

  // User playlists (especially imported Spotify / CSV / custom playlists) teach taste immediately
  for (const pl of playlists) {
    if (pl.origin === 'curated') continue;
    const originWeight = pl.origin === 'spotify_link' || pl.origin === 'exportify' ? 1.15 : 1.0;
    for (const id of pl.trackIds.slice(0, 35)) {
      const track = trackById.get(id);
      if (track) boostTrack(track, originWeight, track.source === 'youtube' ? 0.6 : 0.2);
    }
  }

  // Explicit "More like this" vibe boosts carry highest immediate influence
  vibeBoosts.slice(0, 20).forEach((boost, idx) => {
    if (blockedArtistKeys.size > 0 && isArtistBlocked(boost.artist, blockedArtistKeys)) return;
    const recencyWeight = Math.max(2.0, 5.2 - idx * 0.25);
    const liveTrack = trackById.get(boost.trackId);
    if (liveTrack) {
      boostTrack(liveTrack, recencyWeight, 4.0);
    } else {
      const artists = splitArtistNames(boost.artist);
      artists.forEach((artist, aIdx) => {
        const key = normalizeText(artist);
        if (!key) return;
        artistWeights.set(key, (artistWeights.get(key) ?? 0) + recencyWeight * (aIdx === 0 ? 1 : 0.45));
        if (!artistDisplay.has(key)) artistDisplay.set(key, artist);
      });
      const genre = getValidGenre(boost.genre);
      const genreKey = normalizeText(genre);
      if (genreKey) {
        genreWeights.set(genreKey, (genreWeights.get(genreKey) ?? 0) + recencyWeight * 0.85);
        if (!genreDisplay.has(genreKey)) genreDisplay.set(genreKey, genre);
      }
      signalCount += 1;
    }
  });

  // Remove any blocked artists from topArtists & artistWeights so they never appear on Home
  if (blockedArtistKeys.size > 0) {
    for (const key of Array.from(artistWeights.keys())) {
      const display = artistDisplay.get(key) ?? key;
      if (isArtistBlocked(display, blockedArtistKeys) || isArtistBlocked(key, blockedArtistKeys)) {
        artistWeights.delete(key);
        artistDisplay.delete(key);
      }
    }
  }

  const topArtists = Array.from(artistWeights.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => artistDisplay.get(k)!)
    .filter(Boolean)
    .slice(0, 8);

  const topGenres = Array.from(genreWeights.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => genreDisplay.get(k)!)
    .filter(Boolean)
    .slice(0, 5);

  const topTags = Array.from(tagWeights.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k)
    .slice(0, 8);

  // Pick diverse top seed tracks (avoid 3 seeds from the same artist)
  const seedTracks: Track[] = [];
  const usedSeedArtists = new Set<string>();
  const sortedSeeds = Array.from(seedScores.entries()).sort((a, b) => b[1] - a[1]);
  for (const [id] of sortedSeeds) {
    const track = trackById.get(id);
    if (!track) continue;
    const ak = normalizeText(getPrimaryArtist(track.artist));
    if (usedSeedArtists.has(ak) && seedTracks.length < 3) continue;
    seedTracks.push(track);
    if (ak) usedSeedArtists.add(ak);
    if (seedTracks.length >= 4) break;
  }

  // Fallback for desktop / static web catalogs that only have clean official previews so far
  if (seedTracks.length === 0) {
    const fallbackSeeds = [...recentIds, ...Array.from(likedTrackIds)]
      .map((id) => trackById.get(id))
      .filter((t): t is Track => Boolean(t && isCleanMusicTrack(t) && (!useRealOnly || !isDemoSeedTrack(t))));
    for (const t of fallbackSeeds) {
      const ak = normalizeText(getPrimaryArtist(t.artist));
      if (usedSeedArtists.has(ak) && seedTracks.length < 2) continue;
      seedTracks.push(t);
      if (ak) usedSeedArtists.add(ak);
      if (seedTracks.length >= 3) break;
    }
  }

  const hasSignal = signalCount > 0 && (topArtists.length > 0 || topGenres.length > 0);
  const labelParts = [topArtists[0], topGenres[0]].filter(Boolean);
  const summaryLabel =
    topArtists.length >= 3
      ? `Based on ${topArtists[0]}, ${topArtists[1]} & ${topArtists[2]}`
      : topArtists.length === 2
      ? `Based on ${topArtists[0]} & ${topArtists[1]}`
      : labelParts.length > 0
      ? `Based on ${labelParts.join(' · ')}`
      : hasSignal
      ? 'Based on your listening'
      : '';

  const signature = [
    topArtists.slice(0, 3).map(normalizeText).join(','),
    topGenres.slice(0, 2).map(normalizeText).join(','),
    vibeBoosts[0]?.trackId ?? '',
    seedTracks[0]?.id ?? '',
  ].join('|');

  return {
    topArtists,
    topGenres,
    topTags,
    seedTracks,
    artistWeights,
    genreWeights,
    tagWeights,
    avgEnergy: energyWeight > 0 ? energySum / energyWeight : null,
    avgBpm: bpmWeight > 0 ? bpmSum / bpmWeight : null,
    hasSignal,
    signature,
    summaryLabel,
  };
}

/**
 * Generates concise search queries for fetching fresh online music aligned with the user's taste.
 */
export function buildTasteDiscoveryQueries(profile: TasteProfile, max = 3): string[] {
  const queries: string[] = [];
  const primaryGenre = profile.topGenres[0];
  const realArtists = profile.topArtists.filter((a) => !isDemoArtistName(a));

  if (realArtists[0]) {
    queries.push(
      primaryGenre
        ? `${realArtists[0]} ${primaryGenre}`
        : `${realArtists[0]} similar songs`
    );
  }
  if (realArtists[1]) {
    queries.push(`${realArtists[1]} top songs`);
  }
  if (primaryGenre) {
    queries.push(`best ${primaryGenre} songs`);
  }
  if (profile.topGenres[1]) {
    queries.push(`${profile.topGenres[1]} music`);
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const q of queries) {
    const clean = q.trim();
    const key = normalizeText(clean);
    if (!clean || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Returns a short, understated reason describing why a track matches the user's listening taste.
 */
export function getTasteMatchReason(track: Track, profile: TasteProfile): string {
  if (!profile.hasSignal) return formatDisplayArtist(track.artist);
  const genre = getValidGenre(track.genre);
  if (genre && (profile.genreWeights.get(normalizeText(genre)) ?? 0) >= 1.8) {
    return genre;
  }
  if (track.tags?.length && profile.tagWeights.size > 0) {
    let bestTag = '';
    let bestWeight = 0;
    for (const rawTag of track.tags) {
      const key = normalizeText(rawTag);
      const w = key ? profile.tagWeights.get(key) ?? 0 : 0;
      if (w >= 1.8 && w > bestWeight) {
        bestWeight = w;
        bestTag = rawTag.trim();
      }
    }
    if (bestTag) {
      return `${bestTag.charAt(0).toUpperCase()}${bestTag.slice(1)}`;
    }
  }
  const primary = getPrimaryArtist(track.artist);
  const artistWeight = primary ? profile.artistWeights.get(normalizeText(primary)) ?? 0 : 0;
  if (artistWeight >= 4.0) {
    return `More ${primary}`;
  }
  return formatDisplayArtist(track.artist);
}

/**
 * Scores a single playable track against a TasteProfile for unified ranking across Home,
 * Explore, Moods, and Daily Mixes.
 */
export function scoreTrackForTaste(
  track: Track,
  profile: TasteProfile,
  likedTrackIds: Set<string>,
  recentIds: string[],
  playCounts: Record<string, number> = {}
): number {
  let score = 0;

  // Strongly prefer full playable streams over 30s previews, calibrated by source trust
  if (!track.isPreview) score += 36;
  score += getTrackQualityScore(track);

  // Personal artist affinity (checks collaborators too)
  const artists = splitArtistNames(track.artist);
  let artistBoost = 0;
  artists.forEach((artist, idx) => {
    const w = profile.artistWeights.get(normalizeText(artist)) ?? 0;
    artistBoost += w * (idx === 0 ? 10 : 5);
  });
  score += Math.min(85, artistBoost);

  // Personal genre affinity
  const genreKey = normalizeText(getValidGenre(track.genre));
  if (genreKey) {
    score += Math.min(48, (profile.genreWeights.get(genreKey) ?? 0) * 8);
  }

  // Tag overlap
  if (track.tags?.length) {
    let tagScore = 0;
    for (const tag of track.tags) {
      tagScore += profile.tagWeights.get(normalizeText(tag)) ?? 0;
    }
    score += Math.min(24, tagScore * 4.5);
  }

  // Energy & tempo cohesion
  if (profile.avgEnergy !== null && typeof track.energy === 'number') {
    score += Math.max(0, 14 - Math.abs(profile.avgEnergy - track.energy) * 20);
  }
  if (profile.avgBpm !== null && typeof track.bpm === 'number' && track.bpm > 40) {
    const diff = Math.abs(profile.avgBpm - track.bpm);
    if (diff <= 14) score += 10;
    else if (diff <= 28) score += 5;
  }

  // Explicit likes & replay lift
  if (likedTrackIds.has(track.id)) score += 8;
  const personalPlays = playCounts[track.id] ?? 0;
  if (personalPlays > 0) score += Math.min(10, Math.log2(personalPlays + 1) * 3);

  // Gently push brand-new discoveries ahead of the last few played tracks
  const recentIdx = recentIds.slice(0, 8).indexOf(track.id);
  if (recentIdx >= 0) {
    score -= Math.max(6, 18 - recentIdx * 2);
  }

  return score;
}

/**
 * Ranks playable catalog tracks against the user's TasteProfile to fill personalized
 * recommendation shelves (favoring full streams, freshness, and artist variety).
 */
export function getTasteRecommendations(
  tracks: Track[],
  profile: TasteProfile,
  likedTrackIds: Set<string>,
  recentIds: string[],
  excludeIds: string[] = [],
  limit = 8,
  playCounts: Record<string, number> = {}
): Track[] {
  const excluded = new Set(excludeIds);
  const useRealOnly = hasRealUserMusic(tracks, likedTrackIds, recentIds);
  const candidates = tracks.filter(
    (t) =>
      isCleanMusicTrack(t, { strictSourceTrust: false }) &&
      !excluded.has(t.id) &&
      (!useRealOnly || !isDemoSeedTrack(t))
  );

  const scored = candidates.map((track) => ({
    track,
    score:
      scoreTrackForTaste(track, profile, likedTrackIds, recentIds, playCounts) +
      (track.artwork?.imageUrl && !/ytimg\.com/i.test(track.artwork.imageUrl) ? 14 : 0),
    artistKey: normalizeText(getPrimaryArtist(track.artist)),
  }));

  scored.sort((a, b) => b.score - a.score);

  const out: Track[] = [];
  const deferred: Track[] = [];
  const seenCoreKeys = new Set<string>();
  const artistCounts = new Map<string, number>();

  for (const item of scored) {
    const coreKey = getCoreTrackKey(item.track);
    if (!coreKey || coreKey === '::' || seenCoreKeys.has(coreKey)) continue;
    const count = artistCounts.get(item.artistKey) ?? 0;
    if (count >= 2 && scored.length > limit * 2) {
      deferred.push(item.track);
      continue;
    }

    seenCoreKeys.add(coreKey);
    artistCounts.set(item.artistKey, count + 1);
    out.push(item.track);
    if (out.length >= limit) break;
  }

  for (const t of deferred) {
    if (out.length >= limit) break;
    const coreKey = getCoreTrackKey(t);
    if (seenCoreKeys.has(coreKey)) continue;
    seenCoreKeys.add(coreKey);
    out.push(t);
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
  const realTop = profile.topArtists.filter((name) => !isDemoArtistName(name));
  for (const name of [...realTop, ...fallbackArtists]) {
    const clean = getPrimaryArtist(name);
    const key = normalizeText(clean);
    if (!clean || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= limit) break;
  }
  return out;
}

const RAW_IMPORT_DESC_RE =
  /^(?:imported\s+(?:metadata\s+)?from\s+(?:spotify|exportify)|.*\(\d+\s*matched,\s*\d+\s*unmatched\))/i;

/**
 * Replaces raw import status strings (e.g. "Imported metadata from Spotify link on ... (0 matched, 7 unmatched)")
 * with crisp, user-facing editorial copy while preserving custom playlist descriptions.
 */
export function formatPlaylistSpotlightSubtitle(
  playlist: Pick<Playlist, 'description' | 'origin'>,
  totalTracks: number,
  playableTracks: number
): string {
  const raw = (playlist.description || '').trim();
  const isRawImport = raw.length > 0 && RAW_IMPORT_DESC_RE.test(raw);
  const isImportedOrigin = playlist.origin === 'spotify_link' || playlist.origin === 'exportify';

  if (raw && !isRawImport) {
    return raw;
  }

  if (isImportedOrigin || isRawImport) {
    if (totalTracks > 0 && playableTracks === 0) {
      return 'Press play to auto-match and listen right away';
    }
    if (totalTracks > playableTracks) {
      return `${playableTracks} of ${totalTracks} ready to play · more match on demand`;
    }
    return 'Your imported collection';
  }

  return '';
}

const NON_ARTIST_CREDITS = new Set([
  'youtube music',
  'youtube',
  'various artists',
  'unknown artist',
  'independent artist',
  'colors',
  'colorsxstudios',
  'vevo',
  'spotify',
  'deezer',
  'soundcloud',
  'audius',
  'jamendo',
  'netflix',
  'disney',
  'pixar',
  'marvel',
  'warner bros',
  'universal music',
  'sony music',
  'release',
  'auto generated',
  'auto-generated',
  'suno',
  'udio',
  'ai music',
  'ncs',
  'no copyright sounds',
  'deep house chill',
  'lofi beats',
  'lofi girl',
  'chill vibes',
  'true chad',
]);

const NON_ARTIST_CREDIT_RE =
  /(?:^[$@#]|\b(?:topic|vevo|soundtrack|original\s+score|motion\s+picture|grand\s+theft\s+auto|video\s+game|official\s+channel|playlists?|compilation|podcast|suno\s*ai|udio\s*ai|ai\s+music|no\s*copyright|royalty\s*free)\b)/i;

export function isNonArtistCredit(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 2) return true;
  if (NON_ARTIST_CREDIT_RE.test(trimmed)) return true;
  const key = normalizeText(trimmed);
  if (!key || key.length < 2) return true;
  if (NON_ARTIST_CREDITS.has(key)) return true;
  if (isDemoArtistName(trimmed)) return true;
  if (isSlopArtistName(trimmed)) return true;
  return false;
}

/**
 * Extracts distinct related artist names from a list of similar tracks,
 * excluding the seed artist itself and generic channel/soundtrack credits.
 */
export function extractRelatedArtistNames(
  seedArtist: string,
  tracks: Track[],
  limit = 3
): string[] {
  const seedKey = normalizeText(getPrimaryArtist(seedArtist));
  const seedFullKey = normalizeText(seedArtist);
  const seen = new Set<string>();
  const out: string[] = [];

  for (const track of tracks) {
    for (const part of splitArtistNames(track.artist)) {
      const key = normalizeText(part);
      if (!key || key.length < 2) continue;
      if (key === seedKey || key === seedFullKey) continue;
      if (isNonArtistCredit(part)) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(part);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/**
 * Builds a Spotify-style mix subtitle like "With Shaw, Draganov, Dizzy DROS and more".
 */
export function buildArtistMixSubtitle(
  seedArtist: string,
  relatedArtists: string[]
): string {
  const seedKey = normalizeText(getPrimaryArtist(seedArtist));
  const seen = new Set<string>([seedKey]);
  const clean: string[] = [];
  for (const name of relatedArtists) {
    const trimmed = name.trim();
    const key = normalizeText(trimmed);
    if (!trimmed || !key || seen.has(key)) continue;
    seen.add(key);
    clean.push(trimmed);
    if (clean.length >= 3) break;
  }

  if (clean.length === 0) return '';
  if (clean.length === 1) return `With ${clean[0]}`;
  if (clean.length === 2) return `With ${clean[0]}, ${clean[1]}`;
  return `With ${clean[0]}, ${clean[1]}, ${clean[2]} and more`;
}

/**
 * Builds a guaranteed mix seed from playlists, collaborations, and matching genres in the catalog
 * whenever external similar-track discovery is sparse or offline.
 */
export function buildLocalArtistMixSeed(
  seedArtist: string,
  catalog: Track[],
  playlists: Playlist[] = [],
  blockedTrackIds: ReadonlySet<string> = new Set(),
  blockedArtistKeys: ReadonlySet<string> = new Set(),
  limit = 12
): { tracks: Track[]; relatedArtists: string[] } {
  const seedKey = normalizeText(getPrimaryArtist(seedArtist));
  if (!seedKey) return { tracks: [], relatedArtists: [] };

  const byId = new Map(catalog.map((t) => [t.id, t]));
  const useRealOnly = catalog.some((t) => !isDemoSeedTrack(t) && t.playable);
  const seedGenres = new Set<string>();
  const seedOwnTracks: Track[] = [];

  for (const t of catalog) {
    if (useRealOnly && isDemoSeedTrack(t)) continue;
    if (!matchesArtistName(t.artist, seedArtist)) continue;
    if (isCleanMusicTrack(t) && !isJunkHomeTrack(t)) {
      seedOwnTracks.push(t);
    }
    const g = normalizeText(getValidGenre(t.genre));
    if (g) seedGenres.add(g);
  }

  const coTracks: Track[] = [];
  for (const pl of playlists) {
    if (pl.origin === 'curated') continue;
    const plItems = pl.trackIds
      .map((id) => byId.get(id))
      .filter((t): t is Track => Boolean(t));
    const hasSeed = plItems.some((t) => matchesArtistName(t.artist, seedArtist));
    if (!hasSeed) continue;
    for (const t of plItems) {
      if (isCleanMusicTrack(t)) {
        coTracks.push(t);
      }
    }
  }

  const genrePeers: Track[] = [];
  if (seedGenres.size > 0) {
    for (const t of catalog) {
      if (useRealOnly && isDemoSeedTrack(t)) continue;
      if (!isCleanMusicTrack(t)) continue;
      const g = normalizeText(getValidGenre(t.genre));
      if (g && seedGenres.has(g) && !matchesArtistName(t.artist, seedArtist)) {
        genrePeers.push(t);
      }
    }
  }

  const combined = [...seedOwnTracks.slice(0, 3), ...coTracks, ...genrePeers];
  const seenKeys = new Set<string>();
  const seenIds = new Set<string>();
  const tracks: Track[] = [];

  for (const t of combined) {
    if (seenIds.has(t.id)) continue;
    if (blockedTrackIds.has(t.id)) continue;
    if (blockedArtistKeys.size > 0 && isArtistBlocked(t.artist, blockedArtistKeys)) continue;
    const coreKey = getCoreTrackKey(t);
    if (!coreKey || seenKeys.has(coreKey)) continue;
    seenIds.add(t.id);
    seenKeys.add(coreKey);
    tracks.push(t);
    if (tracks.length >= limit) break;
  }

  const relatedArtists = extractRelatedArtistNames(seedArtist, tracks, 3);
  return { tracks, relatedArtists };
}


