import type { Track } from '../types/music';
import { splitArtistCredits } from './artistMatch';
import { formatDisplayTitle, normalizeText } from './formatters';
import {
  getCoreTrackKey,
  isJunkHomeTrack,
  isOverlongForVibe,
  MAX_CURATED_TRACK_SEC,
} from './officialArtwork';
import { isArtistBlocked } from './playbackTools';
import {
  getTrackQualityScore,
  isLikelyAiOrSlopTrack,
  isLowTrustAlgorithmicTrack,
} from './trackQuality';

export const MAX_VIBE_TRACK_DURATION_SEC = MAX_CURATED_TRACK_SEC;

const NOISE_VERSION_RE =
  /\b(karaoke|8d\s*audio|nightcore|backing\s*track|tribute|piano\s*tutorial|guitar\s*lesson|drum\s*cover|reaction|lyrics?\s*tutorial|type\s+(?:[\w-]+\s+){0,3}beat|full\s*album|dj\s*set|live\s*set|megamix|mega\s*mix|continuous\s+mix|non[\s-]*stop)\b/i;

const EDIT_VIBE_RE = /\b(slowed|reverb|sped\s*up|speed\s*up|nightcore|bass\s*boosted|phonk|lofi|lo-fi|acoustic|live|unplugged|instrumental|remix|extended|club\s*mix|dub\s*mix|radio\s*edit)\b/gi;

const MASHUP_TITLE_RE = /\b(?:mashup|bootleg|cortisol|tiktok\s*remix|mega\s*mix)\b|\s+(?:x|vs\.?)\s+/i;

const GENERIC_GENRES_RE =
  /\b(unknown|other|general|creative commons|imported|youtube music|youtube|music|playlist|spotify|deezer|audius|audio|songs?|tracks?|local|trending|popular|hits|recommended|radio|topic|vevo|official|various)\b/i;

const VIBE_KEYWORDS = [
  'phonk',
  'drill',
  'trap',
  'boom bap',
  'synthwave',
  'retrowave',
  'vaporwave',
  'dream pop',
  'shoegaze',
  'indie',
  'alt',
  'ambient',
  'downtempo',
  'chill',
  'lofi',
  'house',
  'deep house',
  'tech house',
  'techno',
  'trance',
  'garage',
  'dnb',
  'drum and bass',
  'afrobeat',
  'afrobeats',
  'amapiano',
  'reggaeton',
  'bachata',
  'salsa',
  'latin',
  'rnb',
  'neo soul',
  'soul',
  'funk',
  'disco',
  'jazz',
  'blues',
  'rock',
  'punk',
  'grunge',
  'metal',
  'folk',
  'country',
  'acoustic',
  'piano',
  'classical',
  'score',
  'soundtrack',
  'slowed',
  'reverb',
  'sped up',
  'bass boosted',
  'dark',
  'late night',
  'workout',
  'gym',
  'party',
  'club',
  'driving',
  'sad',
  'melancholic',
  'nostalgic',
  'summer',
  'focus',
  'study',
  'rain',
  'raï',
  'rai',
  'chaabi',
  'arabic',
  'french rap',
  'uk rap',
  'gnawa',
  'maghreb',
  'afroswing',
  'alt rnb',
  'bedroom pop',
  'hyperpop',
  'jersey club',
  'baile funk',
  'bossa nova',
  'city pop',
  'breakbeat',
  'uk garage',
  'deep house',
  'melodic techno',
  'minimal',
  'dubstep',
  'grime',
  'cloud rap',
  'pluggnb',
  'lo fi',
  'unplugged',
  'acoustic',
  'speed up',
  'slowed reverb',
  'moody',
  'dreamy',
  'energetic',
  'chillout',
  'night drive',
  'road trip',
] as const;

export interface SkipFeedbackState {
  skippedTrackIds: Set<string>;
  artistPenalties: Map<string, number>;
  genrePenalties: Map<string, number>;
}

export interface PlaylistTasteCentroid {
  /** Normalized primary & collaborator artist weights (IDF-dampened so one artist can't drown out variety) */
  artistWeights: Map<string, number>;
  /** Display names aligned with artistWeights keys */
  topArtists: string[];
  /** Normalized genre distribution (0..1 relative mass) */
  genreWeights: Map<string, number>;
  topGenres: string[];
  /** Tag & semantic vibe tokens extracted from tags, genres, titles, and playlist label */
  vibeTokens: Map<string, number>;
  topVibeTokens: string[];
  /** Weighted audio averages across tracks that carry metrics */
  avgEnergy: number | null;
  avgBpm: number | null;
  medianYear: number | null;
  /** True when the playlist itself intentionally contains slowed/sped-up/phonk/instrumental edits */
  allowsEdits: boolean;
  allowsInstrumental: boolean;
  /** Track IDs and core keys inside the source playlist so continuation never replays them */
  sourceTrackIds: Set<string>;
  sourceCoreKeys: Set<string>;
  /** Human-readable label for queue UI ("Chill Late Night", "Daily Mix 01", etc.) */
  label: string;
}

export function createEmptySkipFeedback(): SkipFeedbackState {
  return {
    skippedTrackIds: new Set<string>(),
    artistPenalties: new Map<string, number>(),
    genrePenalties: new Map<string, number>(),
  };
}

/**
 * Records an immediate negative signal when a user skips a continuation/autoplay
 * track within the first ~25 seconds so the next queue items adapt away immediately.
 */
export function recordEarlySkipFeedback(
  prev: SkipFeedbackState,
  track: Track
): SkipFeedbackState {
  const skippedTrackIds = new Set(prev.skippedTrackIds);
  skippedTrackIds.add(track.id);

  const artistPenalties = new Map(prev.artistPenalties);
  const primary = getPrimaryArtistName(track.artist);
  const artistKey = normalizeText(primary);
  if (artistKey) {
    artistPenalties.set(artistKey, Math.min(4, (artistPenalties.get(artistKey) ?? 0) + 1));
  }

  const genrePenalties = new Map(prev.genrePenalties);
  const genreKey = normalizeText(getCleanGenre(track.genre));
  if (genreKey) {
    genrePenalties.set(genreKey, Math.min(4, (genrePenalties.get(genreKey) ?? 0) + 1));
  }

  return { skippedTrackIds, artistPenalties, genrePenalties };
}

export function getPrimaryArtistName(rawArtist: string): string {
  const parts = splitArtistCredits(rawArtist).filter((s) => !/^various artists?$/i.test(s));
  return parts[0] || rawArtist.trim();
}

export function getCleanGenre(raw?: string): string {
  const clean = (raw || '').trim();
  if (!clean || GENERIC_GENRES_RE.test(clean) || clean.length > 28) return '';
  if (/^\s*all\s*$/i.test(clean) || /^\s*pop music\s*$/i.test(clean)) return '';
  return clean;
}

function extractVibeTokensFromText(text: string): string[] {
  const norm = normalizeText(text);
  if (!norm) return [];
  const hits: string[] = [];
  for (const kw of VIBE_KEYWORDS) {
    const kwNorm = normalizeText(kw);
    if (!kwNorm) continue;
    if (norm === kwNorm || norm.includes(` ${kwNorm} `) || norm.startsWith(`${kwNorm} `) || norm.endsWith(` ${kwNorm}`) || norm.includes(kwNorm)) {
      hits.push(kwNorm);
    }
  }
  return hits;
}

/**
 * Computes a forward-only queue slice from `clickedIdx` onward without wrapping around
 * to earlier songs in the playlist.
 * When the playlist finishes, Autoplay continues with same-taste tracks instead of replaying.
 */
export function buildForwardQueueIds(
  playableContext: Track[],
  clickedTrackId: string,
  replacementTrackId?: string
): string[] {
  const clickedIdx = playableContext.findIndex((t) => t.id === clickedTrackId);
  if (clickedIdx >= 0) {
    return playableContext
      .slice(clickedIdx)
      .map((t) => (t.id === clickedTrackId && replacementTrackId ? replacementTrackId : t.id));
  }
  const headId = replacementTrackId || clickedTrackId;
  return [
    headId,
    ...playableContext.filter((t) => t.id !== clickedTrackId && t.id !== headId).map((t) => t.id),
  ];
}

export const TARGET_QUEUE_UP_NEXT = 20;
export const QUEUE_REFILL_THRESHOLD = 10;

/**
 * Computes how many continuation/recommended tracks to fetch so the upcoming queue
 * stays stocked at `targetUpNext` (default 20):
 * - Random/single playback immediately tops up to 20 upcoming tracks.
 * - Short/medium playlists keep all remaining playlist tracks FIRST, then immediately
 *   append recommended continuation tracks right underneath to reach 20 upcoming.
 * - Large playlists (20+ remaining) wait until winding down (<= threshold) to avoid
 *   unnecessary requests, then refill back up to 20 in one batch.
 */
export function computeQueueTopUpCount(
  queueLength: number,
  currentIdx: number,
  options?: {
    targetUpNext?: number;
    refillThreshold?: number;
    hasContinuation?: boolean;
  }
): number {
  const target = Math.max(1, options?.targetUpNext ?? TARGET_QUEUE_UP_NEXT);
  const threshold = Math.max(0, options?.refillThreshold ?? QUEUE_REFILL_THRESHOLD);
  const hasContinuation = Boolean(options?.hasContinuation);
  const safeQueueLen = Math.max(0, queueLength);
  const remainingAfter =
    currentIdx >= 0 ? Math.max(0, safeQueueLen - 1 - currentIdx) : safeQueueLen;

  if (remainingAfter >= target) return 0;
  if (!hasContinuation) return target - remainingAfter;
  if (remainingAfter <= threshold) return target - remainingAfter;
  return 0;
}

/**
 * Computes a research-backed Playlist Taste Centroid across the full source playlist
 * (with sub-linear artist dampening so a single artist with 10 tracks doesn't crowd out
 * the playlist's true vibe blend).
 */
export function buildPlaylistTasteCentroid(
  sourceTracks: Track[],
  label = 'Your playlist',
  options?: {
    likedTrackIds?: ReadonlySet<string>;
    anchorTrack?: Track | null;
    skipFeedback?: SkipFeedbackState;
  }
): PlaylistTasteCentroid {
  const liked = options?.likedTrackIds;
  const artistRawCounts = new Map<string, number>();
  const artistWeightSum = new Map<string, number>();
  const artistDisplay = new Map<string, string>();
  const genreWeightSum = new Map<string, number>();
  const genreDisplay = new Map<string, string>();
  const vibeTokens = new Map<string, number>();
  const sourceTrackIds = new Set<string>();
  const sourceCoreKeys = new Set<string>();
  const years: number[] = [];

  let energySum = 0;
  let energyWeight = 0;
  let bpmSum = 0;
  let bpmWeight = 0;
  let editTrackCount = 0;
  let instrumentalCount = 0;

  // Playlist title itself often carries strong mood intent (e.g. "Late Night Drive", "Gym Phonk")
  for (const kw of extractVibeTokensFromText(label)) {
    vibeTokens.set(kw, (vibeTokens.get(kw) ?? 0) + 2.4);
  }

  const allTracks =
    options?.anchorTrack && !sourceTracks.some((t) => t.id === options.anchorTrack!.id)
      ? [...sourceTracks, options.anchorTrack]
      : sourceTracks;

  const trackCount = allTracks.length;
  const hasEarlySkips = Boolean(options?.skipFeedback && options.skipFeedback.skippedTrackIds.size > 0);

  for (let i = 0; i < trackCount; i++) {
    const track = allTracks[i];
    if (!track) continue;
    sourceTrackIds.add(track.id);
    const ck = getCoreTrackKey(track);
    if (ck && ck !== '::') sourceCoreKeys.add(ck);

    // Recency weighting: closing 3 tracks gently steer the mood bridge while the full
    // playlist centroid anchors against Markov drift. On early skips, snap back to core taste.
    const isAnchor = options?.anchorTrack?.id === track.id;
    const distFromEnd = trackCount - 1 - i;
    const recencyBoost =
      !hasEarlySkips && trackCount >= 4 && distFromEnd < 3
        ? 1 + (3 - distFromEnd) * 0.1
        : 1.0;
    const anchorBoost = isAnchor ? (hasEarlySkips ? 1.0 : 1.35) : 1.0;
    const baseW = anchorBoost * recencyBoost * (liked?.has(track.id) ? 1.25 : 1.0);

    if (EDIT_VIBE_RE.test(track.title)) editTrackCount += 1;
    EDIT_VIBE_RE.lastIndex = 0;
    if (/\binstrumental\b/i.test(track.title) || /\binstrumental\b/i.test(track.genre || '')) {
      instrumentalCount += 1;
    }

    const credits = splitArtistCredits(track.artist).filter((s) => !/^various artists?$/i.test(s));
    credits.forEach((name, cIdx) => {
      const key = normalizeText(name);
      if (!key || key.length < 2) return;
      artistRawCounts.set(key, (artistRawCounts.get(key) ?? 0) + 1);
      // Sub-linear dampening: repeated tracks by one artist contribute diminishing marginal weight
      const repeatDamp = 1 / Math.sqrt(artistRawCounts.get(key) ?? 1);
      const roleShare = cIdx === 0 ? 1.0 : 0.55;
      artistWeightSum.set(key, (artistWeightSum.get(key) ?? 0) + baseW * roleShare * repeatDamp);
      if (!artistDisplay.has(key)) artistDisplay.set(key, name);
    });

    const genre = getCleanGenre(track.genre);
    const genreKey = normalizeText(genre);
    if (genreKey) {
      genreWeightSum.set(genreKey, (genreWeightSum.get(genreKey) ?? 0) + baseW);
      if (!genreDisplay.has(genreKey)) genreDisplay.set(genreKey, genre);
      for (const kw of extractVibeTokensFromText(genre)) {
        vibeTokens.set(kw, (vibeTokens.get(kw) ?? 0) + baseW * 0.9);
      }
    }

    if (Array.isArray(track.tags)) {
      for (const tag of track.tags) {
        const tagKey = normalizeText(tag);
        if (tagKey && tagKey.length >= 3 && !GENERIC_GENRES_RE.test(tagKey)) {
          vibeTokens.set(tagKey, (vibeTokens.get(tagKey) ?? 0) + baseW * 0.85);
        }
      }
    }

    for (const kw of extractVibeTokensFromText(track.title)) {
      vibeTokens.set(kw, (vibeTokens.get(kw) ?? 0) + baseW * 0.7);
    }

    if (typeof track.energy === 'number' && Number.isFinite(track.energy)) {
      energySum += track.energy * baseW;
      energyWeight += baseW;
    }

    if (typeof track.bpm === 'number' && track.bpm > 40 && track.bpm < 240) {
      bpmSum += track.bpm * baseW;
      bpmWeight += baseW;
    }

    if (typeof track.year === 'number' && track.year >= 1950 && track.year <= 2030) {
      years.push(track.year);
    }
  }

  // Apply gentle negative adjustment if the user skipped an artist or genre early in this session
  if (options?.skipFeedback) {
    for (const [aKey, pen] of options.skipFeedback.artistPenalties.entries()) {
      const cur = artistWeightSum.get(aKey);
      if (cur !== undefined) artistWeightSum.set(aKey, Math.max(0, cur - pen * 0.9));
    }
    for (const [gKey, pen] of options.skipFeedback.genrePenalties.entries()) {
      const cur = genreWeightSum.get(gKey);
      if (cur !== undefined) genreWeightSum.set(gKey, Math.max(0, cur - pen * 0.8));
    }
  }

  // Normalize genre weights to 0..1 distribution
  const totalGenreMass = Array.from(genreWeightSum.values()).reduce((s, v) => s + v, 0);
  const genreWeights = new Map<string, number>();
  if (totalGenreMass > 0) {
    for (const [k, v] of genreWeightSum.entries()) {
      genreWeights.set(k, v / totalGenreMass);
    }
  }

  const topArtists = Array.from(artistWeightSum.entries())
    .filter(([, w]) => w > 0.05)
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => artistDisplay.get(k) ?? k)
    .slice(0, 8);

  const topGenres = Array.from(genreWeights.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => genreDisplay.get(k) ?? k)
    .slice(0, 5);

  const topVibeTokens = Array.from(vibeTokens.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k)
    .slice(0, 8);

  let medianYear: number | null = null;
  if (years.length > 0) {
    years.sort((a, b) => a - b);
    medianYear = years[Math.floor(years.length / 2)];
  }

  const totalCount = Math.max(1, allTracks.length);
  return {
    artistWeights: artistWeightSum,
    topArtists,
    genreWeights,
    topGenres,
    vibeTokens,
    topVibeTokens,
    avgEnergy: energyWeight > 0 ? energySum / energyWeight : null,
    avgBpm: bpmWeight > 0 ? bpmSum / bpmWeight : null,
    medianYear,
    allowsEdits: editTrackCount / totalCount >= 0.2,
    allowsInstrumental: instrumentalCount / totalCount >= 0.25,
    sourceTrackIds,
    sourceCoreKeys,
    label,
  };
}

/**
 * Picks complementary, non-redundant anchor tracks from a finished playlist so
 * collaborative "Up Next" lookups don't drift off the playlist's real core taste
 * if the final track happens to be an outlier.
 */
export function pickDiverseAnchorSeeds(
  sourceTracks: Track[],
  tailTrack: Track | null,
  centroid: PlaylistTasteCentroid,
  maxSeeds = 2
): Track[] {
  const seeds: Track[] = [];
  const usedIds = new Set<string>();
  const usedArtists = new Set<string>();

  if (tailTrack && tailTrack.playable && !tailTrack.isLive) {
    seeds.push(tailTrack);
    usedIds.add(tailTrack.id);
    const tailArtist = normalizeText(getPrimaryArtistName(tailTrack.artist));
    if (tailArtist) usedArtists.add(tailArtist);
  }

  if (seeds.length >= maxSeeds || sourceTracks.length === 0) {
    return seeds;
  }

  // Score remaining playlist tracks by how well they represent the playlist's core centroid
  const scored = sourceTracks
    .filter((t) => t && t.playable && !t.isLive && !isOverlongForVibe(t, MAX_VIBE_TRACK_DURATION_SEC) && !usedIds.has(t.id))
    .map((track) => {
      const primaryKey = normalizeText(getPrimaryArtistName(track.artist));
      let rep = 0;
      const artistW = centroid.artistWeights.get(primaryKey) ?? 0;
      rep += artistW * 12;
      const genreKey = normalizeText(getCleanGenre(track.genre));
      if (genreKey) rep += (centroid.genreWeights.get(genreKey) ?? 0) * 18;
      if (track.youtubeVideoId) rep += 8;
      if (!track.isPreview) rep += 5;
      if (primaryKey && usedArtists.has(primaryKey)) rep -= 20;
      return { track, rep, primaryKey };
    })
    .sort((a, b) => b.rep - a.rep);

  for (const item of scored) {
    if (seeds.length >= maxSeeds) break;
    if (item.primaryKey && usedArtists.has(item.primaryKey) && scored.length > maxSeeds) {
      continue;
    }
    seeds.push(item.track);
    usedIds.add(item.track.id);
    if (item.primaryKey) usedArtists.add(item.primaryKey);
  }

  return seeds;
}

interface CandidateEvaluation {
  score: number;
  affinityHits: number;
}

function evaluateCandidateForCentroid(
  candidate: Track,
  centroid: PlaylistTasteCentroid,
  options?: {
    anchorTrack?: Track | null;
    relatedArtistKeys?: ReadonlySet<string>;
    skipFeedback?: SkipFeedbackState;
    automixRankIndex?: number;
    consensusCount?: number;
  }
): CandidateEvaluation {
  let score = 0;
  let affinityHits = 0;

  // 1. Artist graph affinity (moderate lift for seed artists, strong lift for related peers)
  const candCredits = splitArtistCredits(candidate.artist).filter((s) => !/^various artists?$/i.test(s));
  let artistMatchScore = 0;
  let matchedRelatedPeer = false;
  candCredits.forEach((name, idx) => {
    const key = normalizeText(name);
    if (!key) return;
    const share = idx === 0 ? 1 : 0.6;
    const seedW = centroid.artistWeights.get(key) ?? 0;
    if (seedW > 0) {
      affinityHits += 1;
      artistMatchScore += Math.min(28, seedW * 11) * share;
    }
    if (options?.relatedArtistKeys?.has(key)) {
      affinityHits += 1;
      matchedRelatedPeer = true;
      artistMatchScore += 32 * share;
    }
  });
  score += Math.min(52, artistMatchScore);

  // 2. Genre distribution similarity
  const genreKey = normalizeText(getCleanGenre(candidate.genre));
  if (genreKey) {
    const mass = centroid.genreWeights.get(genreKey) ?? 0;
    if (mass > 0) {
      affinityHits += 1;
      score += 20 + mass * 28;
    } else {
      for (const [gKey, gMass] of centroid.genreWeights.entries()) {
        if (gKey && (gKey.includes(genreKey) || genreKey.includes(gKey))) {
          affinityHits += 1;
          score += 14 + gMass * 18;
          break;
        }
      }
    }
  }

  // 3. Semantic vibe & tag overlap
  const candTokens = new Set<string>([
    ...(candidate.tags ?? []).map((t) => normalizeText(t)).filter(Boolean),
    ...extractVibeTokensFromText(`${candidate.genre || ''} ${candidate.title}`),
  ]);
  let vibeScore = 0;
  for (const tok of candTokens) {
    const w = centroid.vibeTokens.get(tok) ?? 0;
    if (w > 0) vibeScore += Math.min(10, w * 4);
  }
  if (vibeScore > 0) affinityHits += 1;
  score += Math.min(30, vibeScore);

  // 4. Energy continuity (blend centroid + anchor track for smooth transition)
  const targetEnergy =
    options?.anchorTrack && typeof options.anchorTrack.energy === 'number' && centroid.avgEnergy !== null
      ? centroid.avgEnergy * 0.6 + options.anchorTrack.energy * 0.4
      : centroid.avgEnergy ?? (typeof options?.anchorTrack?.energy === 'number' ? options.anchorTrack.energy : null);
  if (targetEnergy !== null && typeof candidate.energy === 'number') {
    const energyDiff = Math.abs(targetEnergy - candidate.energy);
    score += Math.max(0, 20 - energyDiff * 30);
    if (energyDiff <= 0.22) affinityHits += 1;
    else if (energyDiff > 0.48) score -= 12;
  }

  // 5. BPM / tempo stepping
  const targetBpm =
    options?.anchorTrack && options.anchorTrack.bpm && options.anchorTrack.bpm > 40 && centroid.avgBpm !== null
      ? centroid.avgBpm * 0.55 + options.anchorTrack.bpm * 0.45
      : centroid.avgBpm ?? (options?.anchorTrack?.bpm && options.anchorTrack.bpm > 40 ? options.anchorTrack.bpm : null);
  if (targetBpm !== null && candidate.bpm && candidate.bpm > 40) {
    const diff = Math.abs(targetBpm - candidate.bpm);
    // Account for half-time / double-time feel (e.g. 75 BPM trap vs 150 BPM trap)
    const harmonicDiff = Math.min(diff, Math.abs(targetBpm - candidate.bpm * 2), Math.abs(targetBpm * 2 - candidate.bpm));
    if (harmonicDiff <= 12) {
      affinityHits += 1;
      score += 18;
    } else if (harmonicDiff <= 24) {
      score += 10;
    } else if (harmonicDiff > 45) {
      score -= 10;
    }
  }

  // 6. Era / year closeness (prevent 1980s tracks randomly jumping into modern vibes)
  if (centroid.medianYear !== null && typeof candidate.year === 'number' && candidate.year >= 1950) {
    const yearDiff = Math.abs(centroid.medianYear - candidate.year);
    if (yearDiff <= 4) score += 10;
    else if (yearDiff <= 10) score += 5;
    else if (yearDiff >= 25) score -= 14;
  }

  // 7. Listener-overlap prior (e.g. YouTube Music getUpNext ordering)
  if (typeof options?.automixRankIndex === 'number' && options.automixRankIndex >= 0) {
    affinityHits += 1;
    score += Math.max(0, 30 - options.automixRankIndex * 1.6);
  }

  // 7b. Multi-source collaborative consensus lift (confirmed by ≥2 anchors/providers)
  if (typeof options?.consensusCount === 'number' && options.consensusCount >= 2) {
    affinityHits += 1;
    score += Math.min(28, (options.consensusCount - 1) * 14);
  }

  // Gentle penalty against mashup uploads & overly long tracks (> 6:30) when seed isn't an edit mix
  const effectiveDuration =
    candidate.isPreview && candidate.fullDurationSec && candidate.fullDurationSec > 0
      ? candidate.fullDurationSec
      : candidate.durationSec;
  if (effectiveDuration > 390) {
    score -= Math.min(22, (effectiveDuration - 390) / 8);
  }
  if (!centroid.allowsEdits && MASHUP_TITLE_RE.test(candidate.title)) {
    score -= 18;
  } else if (centroid.allowsEdits && EDIT_VIBE_RE.test(candidate.title)) {
    EDIT_VIBE_RE.lastIndex = 0;
    affinityHits += 1;
    score += 12;
  } else {
    EDIT_VIBE_RE.lastIndex = 0;
  }

  // Strong anti-drift guardrail: zero similarity/collaborative hits cannot beat on-vibe songs
  if (affinityHits === 0 && (centroid.topArtists.length > 0 || centroid.topGenres.length > 0)) {
    score -= 65;
  }

  // 8. Quality preference: prefer vetted studio tracks over low-play Audius/open dumps without overriding vibe match
  if (!candidate.isPreview) score += 18;
  score += Math.round(getTrackQualityScore(candidate) * 0.55);

  // Bonus for introducing fresh related peers instead of repeating only the playlist's lead artist
  if (matchedRelatedPeer) score += 8;

  // 9. Negative feedback penalty from early skips in this session
  if (options?.skipFeedback) {
    if (options.skipFeedback.skippedTrackIds.has(candidate.id)) score -= 140;
    const primaryKey = normalizeText(getPrimaryArtistName(candidate.artist));
    const aPen = primaryKey ? options.skipFeedback.artistPenalties.get(primaryKey) ?? 0 : 0;
    if (aPen > 0) score -= aPen * 28;
    const gPen = genreKey ? options.skipFeedback.genrePenalties.get(genreKey) ?? 0 : 0;
    if (gPen > 0) score -= gPen * 18;
  }

  return { score, affinityHits };
}

/**
 * Scores a candidate track against the active Playlist Taste Centroid + optional anchor track
 * + related artist graph + multi-source collaborative consensus + early-skip negative feedback.
 */
export function scoreCandidateForCentroid(
  candidate: Track,
  centroid: PlaylistTasteCentroid,
  options?: {
    anchorTrack?: Track | null;
    relatedArtistKeys?: ReadonlySet<string>;
    skipFeedback?: SkipFeedbackState;
    /** Preserved original ranking bonus from real listener-overlap sources (e.g. YouTube Music getUpNext) */
    automixRankIndex?: number;
    /** How many independent recommendation sources surfaced this track (multi-anchor consensus) */
    consensusCount?: number;
  }
): number {
  return evaluateCandidateForCentroid(candidate, centroid, options).score;
}

/**
 * Computes pairwise redundancy between two tracks for MMR diversity re-ranking.
 */
function trackRedundancy(a: Track, b: Track): number {
  let sim = 0;
  const aArtist = normalizeText(getPrimaryArtistName(a.artist));
  const bArtist = normalizeText(getPrimaryArtistName(b.artist));
  if (aArtist && bArtist && aArtist === bArtist) sim += 0.65;

  const aAlbum = normalizeText(a.album || '');
  const bAlbum = normalizeText(b.album || '');
  if (aAlbum && bAlbum && aAlbum === bAlbum && !GENERIC_GENRES_RE.test(aAlbum)) sim += 0.25;

  const aGenre = normalizeText(getCleanGenre(a.genre));
  const bGenre = normalizeText(getCleanGenre(b.genre));
  if (aGenre && bGenre && aGenre === bGenre) sim += 0.15;

  // Avoid queuing two different edits/remixes of the exact same song back-to-back
  const aBase = normalizeText(a.title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' '));
  const bBase = normalizeText(b.title.replace(/\([^)]*\)|\[[^\]]*\]/g, ' '));
  if (aBase && bBase && aBase.length >= 4 && aBase === bBase) sim += 0.55;

  return Math.min(1, sim);
}

/**
 * Selects the optimal next continuation / "More like this vibe" sequence using
 * Maximal Marginal Relevance (MMR) + hard artist spacing + strict core-key dedupe.
 */
export function rerankWithMMRAndDiversity(
  candidates: Track[],
  centroid: PlaylistTasteCentroid,
  options: {
    excludeIds?: ReadonlySet<string>;
    excludeCoreKeys?: ReadonlySet<string>;
    blockedArtistKeys?: ReadonlySet<string>;
    anchorTrack?: Track | null;
    relatedArtists?: string[];
    skipFeedback?: SkipFeedbackState;
    automixRankMap?: ReadonlyMap<string, number>;
    /** Tracks confirmed across multiple seeds/providers get extra collaborative confidence */
    automixConsensusMap?: ReadonlyMap<string, number>;
    maxCount?: number;
    /** Lambda in [0..1]: higher = stricter vibe relevance, lower = wider artist diversity */
    lambda?: number;
    /** Minimum spacing before the same primary artist may repeat */
    artistCooldown?: number;
    /** Max tracks allowed from any single primary artist in the selected window */
    maxPerArtist?: number;
    /** Hard duration ceiling in seconds (default 540s / 9m to block DJ sets & 12m+ uploads) */
    maxDurationSec?: number;
    /** When true, drop zero-affinity random tracks if enough matching tracks exist */
    strictVibe?: boolean;
  } = {}
): Track[] {
  const maxCount = options.maxCount ?? 10;
  const maxDurationSec = options.maxDurationSec ?? MAX_VIBE_TRACK_DURATION_SEC;
  const hasEarlySkips = Boolean(options.skipFeedback && options.skipFeedback.skippedTrackIds.size > 0);
  // Early-skip adaptation: pivot toward wider variety and stricter artist spacing right away
  const lambda = hasEarlySkips ? Math.min(options.lambda ?? 0.72, 0.64) : options.lambda ?? 0.72;
  const artistCooldown = hasEarlySkips
    ? Math.max(options.artistCooldown ?? 2, 3)
    : options.artistCooldown ?? 2;
  const maxPerArtist = options.maxPerArtist ?? 2;

  const relatedArtistKeys = new Set(
    (options.relatedArtists ?? []).map((n) => normalizeText(n)).filter(Boolean)
  );
  const excludedIds = new Set<string>([
    ...centroid.sourceTrackIds,
    ...(options.excludeIds ? Array.from(options.excludeIds) : []),
  ]);
  const excludedCores = new Set<string>([
    ...centroid.sourceCoreKeys,
    ...(options.excludeCoreKeys ? Array.from(options.excludeCoreKeys) : []),
  ]);

  const seenPoolIds = new Set<string>();
  const seenPoolCores = new Set<string>();
  const rawPool: Array<{ track: Track; baseScore: number; affinityHits: number; artistKey: string }> = [];

  for (const track of candidates) {
    if (!track || !track.playable || track.source === 'radio' || track.isLive) continue;
    if (isOverlongForVibe(track, maxDurationSec)) continue;
    if (isJunkHomeTrack(track)) continue;
    if (isLikelyAiOrSlopTrack(track)) continue;
    if (excludedIds.has(track.id) || seenPoolIds.has(track.id)) continue;
    if (options.blockedArtistKeys && options.blockedArtistKeys.size > 0) {
      if (isArtistBlocked(track.artist, options.blockedArtistKeys)) continue;
    }
    if (!centroid.allowsEdits && NOISE_VERSION_RE.test(track.title)) continue;
    if (!centroid.allowsInstrumental && /\binstrumental\b/i.test(track.title)) continue;

    const ck = getCoreTrackKey(track);
    if (ck && ck !== '::' && (excludedCores.has(ck) || seenPoolCores.has(ck))) continue;

    seenPoolIds.add(track.id);
    if (ck && ck !== '::') seenPoolCores.add(ck);

    const evaluation = evaluateCandidateForCentroid(track, centroid, {
      anchorTrack: options.anchorTrack,
      relatedArtistKeys,
      skipFeedback: options.skipFeedback,
      automixRankIndex: options.automixRankMap?.get(track.id),
      consensusCount: options.automixConsensusMap?.get(track.id),
    });

    rawPool.push({
      track,
      baseScore: evaluation.score,
      affinityHits: evaluation.affinityHits,
      artistKey: normalizeText(getPrimaryArtistName(track.artist)),
    });
  }

  if (rawPool.length === 0) return [];

  // Prefer vetted sources (exclude unvetted Jamendo/Archive/low-play Audius spam) whenever enough clean tracks exist
  const trustedOnly = rawPool.filter(
    (item) => !isLowTrustAlgorithmicTrack(item.track, { minAudiusPlays: 250 })
  );
  const candidateBase = trustedOnly.length >= Math.min(maxCount, 4) ? trustedOnly : rawPool;

  // Prefer strictly on-vibe candidates (≥1 musical/collaborative affinity hit) whenever enough exist
  const hasSeedSignals = centroid.topArtists.length > 0 || centroid.topGenres.length > 0 || relatedArtistKeys.size > 0;
  const onVibeOnly = hasSeedSignals ? candidateBase.filter((item) => item.affinityHits >= 1) : candidateBase;
  const minOnVibeThreshold = options.strictVibe ? 1 : Math.min(maxCount, 4);
  const vibePool = onVibeOnly.length >= minOnVibeThreshold ? onVibeOnly : candidateBase;

  const isPreviewCandidate = (track: Track): boolean =>
    Boolean(
      track.isPreview ||
        track.source === 'preview' ||
        (track.source === 'deezer' && (!track.durationSec || track.durationSec <= 35))
    );

  // Always prefer full-length streams over 30s previews; previews only backfill tail slots when full picks < maxCount
  const fullOnVibe = vibePool.filter((item) => !isPreviewCandidate(item.track));
  const previewOnVibe =
    fullOnVibe.length >= Math.min(maxCount, 6)
      ? []
      : vibePool.filter((item) => isPreviewCandidate(item.track));
  const pool = fullOnVibe.length > 0 ? [...fullOnVibe, ...previewOnVibe] : vibePool;

  // Normalize base scores to 0..1 range for balanced MMR tradeoff
  let minScore = Infinity;
  let maxScore = -Infinity;
  for (const item of pool) {
    if (item.baseScore < minScore) minScore = item.baseScore;
    if (item.baseScore > maxScore) maxScore = item.baseScore;
  }
  const span = Math.max(1, maxScore - minScore);

  const selected: Track[] = [];
  const fullRemaining = fullOnVibe.length > 0 ? [...fullOnVibe] : [...pool];
  const previewRemaining = fullOnVibe.length > 0 ? [...previewOnVibe] : [];
  const artistCounts = new Map<string, number>();
  const recentArtistHistory: string[] = options.anchorTrack
    ? [normalizeText(getPrimaryArtistName(options.anchorTrack.artist))]
    : [];

  const pickNextFromBucket = (bucket: typeof fullRemaining): boolean => {
    if (bucket.length === 0) return false;
    let bestIdx = -1;
    let bestMmr = -Infinity;

    for (let i = 0; i < bucket.length; i++) {
      const cand = bucket[i];
      const count = cand.artistKey ? artistCounts.get(cand.artistKey) ?? 0 : 0;
      const inCooldown =
        cand.artistKey.length > 0 &&
        recentArtistHistory.slice(-artistCooldown).includes(cand.artistKey);

      const rel = (cand.baseScore - minScore) / span;
      let maxRedundancy = 0;
      for (const prev of selected.slice(-4)) {
        const r = trackRedundancy(cand.track, prev);
        if (r > maxRedundancy) maxRedundancy = r;
      }

      let mmr = lambda * rel - (1 - lambda) * maxRedundancy;

      // Transition-smoothness step bonus relative to the immediately preceding track
      const prevTrack = selected.length > 0 ? selected[selected.length - 1] : options.anchorTrack ?? null;
      if (prevTrack) {
        const bpmA = typeof prevTrack.bpm === 'number' && prevTrack.bpm > 40 ? prevTrack.bpm : null;
        const bpmB = typeof cand.track.bpm === 'number' && cand.track.bpm > 40 ? cand.track.bpm : null;
        const eA = typeof prevTrack.energy === 'number' ? prevTrack.energy : null;
        const eB = typeof cand.track.energy === 'number' ? cand.track.energy : null;
        let bpmGap = 0;
        let energyGap = 0;
        if (bpmA && bpmB) {
          bpmGap = Math.min(
            Math.abs(bpmA - bpmB),
            Math.abs(bpmA - bpmB * 2),
            Math.abs(bpmA * 2 - bpmB)
          );
          if (bpmGap <= 14) mmr += 0.06;
        }
        if (eA !== null && eB !== null) {
          energyGap = Math.abs(eA - eB);
          if (energyGap <= 0.2) mmr += 0.05;
        }
        if (bpmA && bpmB && eA !== null && eB !== null && bpmGap > 42 && energyGap > 0.4) {
          mmr -= 0.07;
        }
      }

      // Soft-hard artist spacing penalties so we strongly prefer variety unless pool is tiny
      if (inCooldown) mmr -= 0.9;
      if (count >= maxPerArtist) mmr -= 1.25;

      if (mmr > bestMmr) {
        bestMmr = mmr;
        bestIdx = i;
      }
    }

    if (bestIdx < 0) return false;
    const picked = bucket.splice(bestIdx, 1)[0];
    selected.push(picked.track);
    if (picked.artistKey) {
      artistCounts.set(picked.artistKey, (artistCounts.get(picked.artistKey) ?? 0) + 1);
      recentArtistHistory.push(picked.artistKey);
    }
    return true;
  };

  while (selected.length < maxCount) {
    if (fullRemaining.length > 0) {
      if (!pickNextFromBucket(fullRemaining)) break;
    } else if (previewRemaining.length > 0) {
      if (!pickNextFromBucket(previewRemaining)) break;
    } else {
      break;
    }
  }

  return selected;
}

/**
 * Generates complementary search queries to fetch a rich pool of same-taste songs
 * when continuing after a playlist finishes.
 */
export function buildContinuationQueries(
  centroid: PlaylistTasteCentroid,
  anchorTrack?: Track | null,
  relatedArtists: string[] = [],
  max = 4
): string[] {
  const queries: string[] = [];
  const topGenre = centroid.topGenres[0];
  const topVibe = centroid.topVibeTokens[0];
  const anchorArtist = anchorTrack ? getPrimaryArtistName(anchorTrack.artist) : '';

  if (relatedArtists[0] && relatedArtists[1]) {
    queries.push(`${relatedArtists[0]} ${relatedArtists[1]} vibe`);
  } else if (relatedArtists[0]) {
    queries.push(`${relatedArtists[0]} ${topGenre || 'similar songs'}`.trim());
  }

  if (centroid.topArtists[0] && topVibe && normalizeText(centroid.topArtists[0]) !== normalizeText(topVibe)) {
    queries.push(`${centroid.topArtists[0]} ${topVibe}`);
  } else if (centroid.topArtists[0] && topGenre) {
    queries.push(`${centroid.topArtists[0]} ${topGenre}`);
  } else if (centroid.topArtists[0]) {
    queries.push(`${centroid.topArtists[0]} ${centroid.topArtists[1] || 'top songs'}`.trim());
  }

  if (topGenre && topVibe && normalizeText(topGenre) !== normalizeText(topVibe)) {
    queries.push(`${topVibe} ${topGenre} songs`);
  } else if (topGenre) {
    queries.push(`best ${topGenre} songs`);
  } else if (topVibe) {
    queries.push(`${topVibe} songs`);
  }

  if (anchorArtist && normalizeText(anchorArtist) !== normalizeText(centroid.topArtists[0] || '')) {
    queries.push(`${anchorArtist} radio`);
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const q of queries) {
    const clean = q.replace(/\s{2,}/g, ' ').trim();
    const key = normalizeText(clean);
    if (!clean || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out.length > 0 ? out : ['trending music'];
}

/**
 * Generates multi-angle queries for "More like this vibe" on a single track.
 */
export function buildEnhancedVibeQueries(
  seedTrack: Track,
  relatedArtists: string[] = [],
  max = 3
): string[] {
  const queries: string[] = [];
  const primaryArtist = getPrimaryArtistName(seedTrack.artist);
  const cleanTitle = formatDisplayTitle(seedTrack.title, seedTrack.artist).trim();
  const genre = getCleanGenre(seedTrack.genre);
  const vibeTokens = extractVibeTokensFromText(`${cleanTitle} ${seedTrack.genre || ''} ${(seedTrack.tags ?? []).join(' ')}`);

  if (relatedArtists[0]) {
    queries.push(`${relatedArtists[0]} ${genre || 'top songs'}`.trim());
  }
  if (primaryArtist && vibeTokens[0]) {
    queries.push(`${primaryArtist} ${vibeTokens[0]} songs`);
  } else if (primaryArtist && genre) {
    queries.push(`${primaryArtist} ${genre} similar songs`);
  } else if (primaryArtist && cleanTitle) {
    queries.push(`${primaryArtist} ${cleanTitle} similar songs`);
  }
  if (genre && vibeTokens[0] && normalizeText(genre) !== normalizeText(vibeTokens[0])) {
    queries.push(`${vibeTokens[0]} ${genre} songs`);
  } else if (genre && cleanTitle) {
    queries.push(`songs like ${cleanTitle} ${genre}`);
  } else if (relatedArtists[1]) {
    queries.push(`${relatedArtists[1]} best songs`);
  }

  const seen = new Set<string>();
  const out: string[] = [];
  for (const q of queries) {
    const clean = q.replace(/\s{2,}/g, ' ').trim();
    const key = normalizeText(clean);
    if (!clean || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out.length > 0 ? out : [primaryArtist || 'trending music'];
}
