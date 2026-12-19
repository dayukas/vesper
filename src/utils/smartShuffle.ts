import type { SmartShuffleSummary, Track } from '../types/music';

/**
 * Simple deterministic PRNG (Mulberry32) so tests and smart-shuffle previews are reproducible.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SmartShuffleOptions {
  currentTrackId?: string;
  seed?: number;
  fewerRepeats?: boolean;
  recentlyPlayedIds?: string[];
  mode?: 'smart' | 'random';
}

function buildGreedyCandidate(
  playable: Track[],
  rand: () => number,
  currentTrackId: string | undefined,
  fewerRepeats: boolean,
  recencyRank: Map<string, number>
): Track[] {
  const pool = [...playable];
  const ordered: Track[] = [];

  if (currentTrackId) {
    const idx = pool.findIndex((t) => t.id === currentTrackId);
    if (idx !== -1) {
      ordered.push(pool.splice(idx, 1)[0]);
    }
  }

  if (ordered.length === 0) {
    // Prefer a less-recently-played starting track when Fewer Repeats is active
    if (fewerRepeats && recencyRank.size > 0) {
      const fresh = pool.filter((t) => !recencyRank.has(t.id));
      const pickPool = fresh.length > 0 ? fresh : pool;
      const pick = pickPool[Math.floor(rand() * pickPool.length)];
      const idx = pool.indexOf(pick);
      ordered.push(pool.splice(idx, 1)[0]);
    } else {
      const firstIdx = Math.floor(rand() * pool.length);
      ordered.push(pool.splice(firstIdx, 1)[0]);
    }
  }

  while (pool.length > 0) {
    const prev = ordered[ordered.length - 1];
    const recentArtists = new Set(
      ordered.slice(fewerRepeats ? -4 : -2).map((t) => t.artist.toLowerCase().trim())
    );
    const posIndex = ordered.length;

    let bestIdx = 0;
    let bestScore = -Infinity;

    for (let i = 0; i < pool.length; i++) {
      const candidate = pool[i];
      const candArtist = candidate.artist.toLowerCase().trim();
      const prevArtist = prev.artist.toLowerCase().trim();

      const sameArtistPenalty =
        candArtist === prevArtist
          ? fewerRepeats
            ? -7
            : -4.2
          : recentArtists.has(candArtist)
          ? fewerRepeats
            ? -3.5
            : -1.8
          : fewerRepeats
          ? 1.7
          : 1.2;

      const sameAlbumPenalty = candidate.album.toLowerCase() === prev.album.toLowerCase() ? -1.5 : 0.4;
      const sourceVarietyBonus = candidate.source !== prev.source ? 0.55 : 0;

      // Recency penalty: push recently played tracks further down the queue
      let recencyPenalty = 0;
      if (fewerRepeats && recencyRank.has(candidate.id)) {
        const rank = recencyRank.get(candidate.id)!; // 0 = most recent
        const earlyFactor = Math.max(0, 1 - posIndex / Math.max(3, Math.min(8, playable.length)));
        recencyPenalty = -(3.2 / (rank + 1)) * (0.45 + earlyFactor);
      }

      const prevEnergy = prev.energy ?? 0.5;
      const candEnergy = candidate.energy ?? 0.5;
      const energyFlowBonus = 1 - Math.abs(candEnergy - prevEnergy);

      const jitter = rand() * 1.1;
      const score =
        sameArtistPenalty +
        sameAlbumPenalty +
        sourceVarietyBonus +
        recencyPenalty +
        energyFlowBonus * 0.85 +
        jitter;

      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    ordered.push(pool.splice(bestIdx, 1)[0]);
  }

  return ordered;
}

/**
 * Score a candidate ordering globally (higher = fresher, fewer repeats, smoother transitions).
 */
function scoreCandidateOrder(ordered: Track[], recencyRank: Map<string, number>): number {
  let score = 0;
  for (let i = 1; i < ordered.length; i++) {
    const curr = ordered[i];
    const prev = ordered[i - 1];
    const currArtist = curr.artist.toLowerCase().trim();
    const prevArtist = prev.artist.toLowerCase().trim();

    if (currArtist === prevArtist) score -= 8;
    if (i >= 2 && ordered[i - 2].artist.toLowerCase().trim() === currArtist) score -= 3.5;
    if (i >= 3 && ordered[i - 3].artist.toLowerCase().trim() === currArtist) score -= 1.5;
    if (curr.album.toLowerCase() === prev.album.toLowerCase()) score -= 1.2;
    if (curr.source !== prev.source) score += 0.6;

    const eDiff = Math.abs((curr.energy ?? 0.5) - (prev.energy ?? 0.5));
    score += 0.8 * (1 - eDiff);

    if (recencyRank.has(curr.id)) {
      const rank = recencyRank.get(curr.id)!;
      if (i <= 3) score -= (3.5 - i * 0.6) / (rank + 1);
    }
  }
  return score;
}

/**
 * Smart shuffle algorithm (inspired by Spotify's "Fewer Repeats" multi-candidate scorer):
 * - Filters out unplayable/unmatched tracks
 * - Keeps the optional pinned current track at index 0
 * - Supports pure Fisher-Yates `mode: 'random'` or multi-candidate `mode: 'smart'`
 * - Penalizes recently played tracks and back-to-back artist/album collisions while preserving energy flow.
 */
export function computeSmartShuffleOrder(
  tracks: Track[],
  options: SmartShuffleOptions = {}
): SmartShuffleSummary {
  const playable = tracks.filter((t) => t.playable);
  if (playable.length <= 1) {
    return {
      active: true,
      orderedTrackIds: playable.map((t) => t.id),
      note: 'Too few playable tracks to reorder.',
    };
  }

  const baseSeed = options.seed ?? Date.now();
  const mode = options.mode ?? 'smart';
  const fewerRepeats = options.fewerRepeats ?? true;

  if (mode === 'random') {
    const rand = mulberry32(baseSeed);
    const pool = [...playable];
    const pinned: Track[] = [];
    if (options.currentTrackId) {
      const idx = pool.findIndex((t) => t.id === options.currentTrackId);
      if (idx !== -1) pinned.push(pool.splice(idx, 1)[0]);
    }
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return {
      active: true,
      orderedTrackIds: [...pinned, ...pool].map((t) => t.id),
      note: 'True random shuffle order.',
    };
  }

  const recencyRank = new Map<string, number>();
  (options.recentlyPlayedIds ?? []).forEach((id, idx) => {
    if (!recencyRank.has(id)) recencyRank.set(id, idx);
  });

  // Generate several candidate orderings and pick the highest-scoring fresh queue
  const candidateCount = fewerRepeats ? 6 : 1;
  let bestOrder: Track[] = [];
  let bestScore = -Infinity;

  for (let c = 0; c < candidateCount; c++) {
    const rand = mulberry32((baseSeed + Math.imul(c, 0x9e3779b1)) >>> 0);
    const candidate = buildGreedyCandidate(
      playable,
      rand,
      options.currentTrackId,
      fewerRepeats,
      recencyRank
    );
    const score = scoreCandidateOrder(candidate, recencyRank);
    if (score > bestScore) {
      bestScore = score;
      bestOrder = candidate;
    }
  }

  return {
    active: true,
    orderedTrackIds: bestOrder.map((t) => t.id),
    note: fewerRepeats
      ? 'Fewer Repeats: balanced artist spacing, recency, energy flow, and source mix.'
      : 'Balanced artist spacing and source mix.',
  };
}
