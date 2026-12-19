import type { Track } from '../types/music';
import { normalizeText } from './formatters';

/**
 * Picks the best next playable track for Infinite Autoplay when the queue reaches the end.
 * Prefers full-length tracks matching genre, artist, or energy while avoiding recently played songs.
 */
export function pickNextAutoplayTrack(
  currentTrack: Track | null,
  catalog: Track[],
  recentIds: string[],
  excludeIds: string[] = []
): Track | null {
  const excluded = new Set([...excludeIds, ...(currentTrack ? [currentTrack.id] : [])]);
  const recentSet = new Set(recentIds.slice(0, 12));

  const candidates = catalog.filter(
    (t) => t.playable && t.source !== 'radio' && !t.isLive && !excluded.has(t.id)
  );
  if (candidates.length === 0) return null;

  const curArtist = currentTrack ? normalizeText(currentTrack.artist) : '';
  const curGenre = currentTrack ? normalizeText(currentTrack.genre || '') : '';
  const curEnergy = typeof currentTrack?.energy === 'number' ? currentTrack.energy : null;

  const scored = candidates.map((track) => {
    const tArtist = normalizeText(track.artist);
    const tGenre = normalizeText(track.genre || '');
    let score = 0;

    // Prefer full-length streams over 30s previews
    if (!track.isPreview) score += 32;

    // Genre & artist similarity
    if (curGenre && tGenre && (tGenre === curGenre || tGenre.includes(curGenre) || curGenre.includes(tGenre))) {
      score += 28;
    }
    if (curArtist && tArtist && tArtist === curArtist) {
      // Mild bonus — keep variety while still feeling related
      score += 14;
    }

    // Energy flow
    if (curEnergy !== null && typeof track.energy === 'number') {
      score += Math.max(0, 15 - Math.abs(curEnergy - track.energy) * 20);
    }

    // Avoid repeating tracks just heard
    if (recentSet.has(track.id)) score -= 45;

    // Small popularity lift
    if (track.plays > 0) score += Math.min(8, Math.log10(track.plays + 1) * 2.5);

    return { track, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.track ?? null;
}

/**
 * Generates a concise search query for fetching fresh tracks online when Autoplay exhausts local picks.
 */
export function buildAutoplaySeedQuery(currentTrack: Track | null): string {
  if (!currentTrack) return 'trending music';
  const genre = (currentTrack.genre || '').trim();
  const blocked = /\b(unknown|other|general|creative commons|imported)\b/i;
  if (genre && !blocked.test(genre) && genre.length <= 24) {
    return `${currentTrack.artist.split(',')[0].trim()} ${genre}`.trim();
  }
  return currentTrack.artist.split(',')[0].trim() || 'trending music';
}
