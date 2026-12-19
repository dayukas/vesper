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

/**
 * Smart shuffle algorithm:
 * - Filters out unplayable/unmatched tracks
 * - Keeps the optional pinned current track at index 0
 * - Greedily selects the next track to avoid back-to-back same artist/album
 *   while encouraging smooth energy transitions and source variety.
 */
export function computeSmartShuffleOrder(
  tracks: Track[],
  options: { currentTrackId?: string; seed?: number; fewerRepeats?: boolean } = {}
): SmartShuffleSummary {
  const playable = tracks.filter((t) => t.playable);
  if (playable.length <= 1) {
    return {
      active: true,
      orderedTrackIds: playable.map((t) => t.id),
      note: 'Too few playable tracks to reorder.',
    };
  }

  const fewerRepeats = options.fewerRepeats ?? true;
  const rand = mulberry32(options.seed ?? Date.now());
  const pool = [...playable];
  const ordered: Track[] = [];

  if (options.currentTrackId) {
    const idx = pool.findIndex((t) => t.id === options.currentTrackId);
    if (idx !== -1) {
      ordered.push(pool.splice(idx, 1)[0]);
    }
  }

  if (ordered.length === 0) {
    const firstIdx = Math.floor(rand() * pool.length);
    ordered.push(pool.splice(firstIdx, 1)[0]);
  }

  while (pool.length > 0) {
    const prev = ordered[ordered.length - 1];
    const recentArtists = new Set(
      ordered.slice(fewerRepeats ? -4 : -2).map((t) => t.artist.toLowerCase().trim())
    );

    let bestIdx = 0;
    let bestScore = -Infinity;

    for (let i = 0; i < pool.length; i++) {
      const candidate = pool[i];
      const sameArtistPenalty = candidate.artist.toLowerCase().trim() === prev.artist.toLowerCase().trim()
        ? (fewerRepeats ? -6 : -4)
        : recentArtists.has(candidate.artist.toLowerCase().trim())
        ? (fewerRepeats ? -3.2 : -1.8)
        : (fewerRepeats ? 1.6 : 1.2);

      const sameAlbumPenalty = candidate.album.toLowerCase() === prev.album.toLowerCase() ? -1.4 : 0.4;
      const sourceVarietyBonus = candidate.source !== prev.source ? 0.55 : 0;

      const prevEnergy = prev.energy ?? 0.5;
      const candEnergy = candidate.energy ?? 0.5;
      const energyFlowBonus = 1 - Math.abs(candEnergy - prevEnergy);

      const jitter = rand() * 0.85;
      const score = sameArtistPenalty + sameAlbumPenalty + sourceVarietyBonus + energyFlowBonus * 0.9 + jitter;

      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    ordered.push(pool.splice(bestIdx, 1)[0]);
  }

  return {
    active: true,
    orderedTrackIds: ordered.map((t) => t.id),
    note: 'Balanced artist spacing, energy flow, and source mix.',
  };
}
