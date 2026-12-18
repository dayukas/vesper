import type { ExportifyRow, ImportPreview, MatchCandidateResult, Track } from '../types/music';
import { normalizeText } from './formatters';

function tokenJaccard(a: string, b: string): number {
  const tokensA = new Set(a.split(' ').filter(Boolean));
  const tokensB = new Set(b.split(' ').filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Match a single Exportify CSV row against playable catalog tracks (local + audius).
 */
export function matchRowToCatalog(row: ExportifyRow, catalog: Track[]): MatchCandidateResult {
  const playableCatalog = catalog.filter(
    (t) => t.playable && (t.source === 'local' || t.source === 'audius')
  );

  const rawTitle = row.trackName.toLowerCase().trim();
  const rawArtist = row.artistNames.toLowerCase().trim();
  const normTitle = normalizeText(row.trackName);
  const normArtist = normalizeText(row.artistNames.split(',')[0] ?? row.artistNames);

  // 1. Exact Spotify URI match
  if (row.trackUri) {
    const uriMatch = playableCatalog.find((t) => t.spotifyUri && t.spotifyUri === row.trackUri);
    if (uriMatch) {
      return { row, matchedTrack: uriMatch, confidence: 1, matchReason: 'exact' };
    }
  }

  // 2. Exact title + artist match
  const exact = playableCatalog.find(
    (t) => t.title.toLowerCase().trim() === rawTitle && t.artist.toLowerCase().trim() === rawArtist
  );
  if (exact) {
    return { row, matchedTrack: exact, confidence: 0.99, matchReason: 'exact' };
  }

  // 3. Normalized title + primary artist match
  const normalized = playableCatalog.find((t) => {
    const tTitle = normalizeText(t.title);
    const tArtist = normalizeText(t.artist.split(',')[0] ?? t.artist);
    return tTitle === normTitle && tArtist === normArtist;
  });
  if (normalized) {
    return { row, matchedTrack: normalized, confidence: 0.92, matchReason: 'normalized' };
  }

  // 4. Token Jaccard fuzzy score with duration sanity bonus
  let bestTrack: Track | null = null;
  let bestScore = 0;

  for (const candidate of playableCatalog) {
    const tTitle = normalizeText(candidate.title);
    const tArtist = normalizeText(candidate.artist);
    const titleScore = tokenJaccard(normTitle, tTitle);
    const artistScore = tokenJaccard(normArtist, tArtist);
    const rowDurSec = row.durationMs / 1000;
    const durDiff = Math.abs(candidate.durationSec - rowDurSec);
    const durBonus = durDiff <= 5 ? 0.1 : durDiff <= 15 ? 0.04 : 0;

    const score = titleScore * 0.62 + artistScore * 0.33 + durBonus;
    if (titleScore >= 0.5 && artistScore >= 0.5 && score > bestScore) {
      bestScore = score;
      bestTrack = candidate;
    }
  }

  if (bestTrack && bestScore >= 0.68) {
    return {
      row,
      matchedTrack: bestTrack,
      confidence: Math.min(0.9, Number(bestScore.toFixed(2))),
      matchReason: 'fuzzy',
    };
  }

  return { row, matchedTrack: null, confidence: 0, matchReason: 'unmatched' };
}

/**
 * Build a complete import preview summarizing matched vs. unmatched Exportify tracks.
 */
export function buildImportPreview(
  playlistName: string,
  rows: ExportifyRow[],
  skippedRows: number,
  catalog: Track[]
): ImportPreview {
  const results = rows.map((row) => matchRowToCatalog(row, catalog));
  const matchedCount = results.filter((r) => r.matchedTrack !== null).length;
  const unmatchedCount = results.length - matchedCount;

  return {
    playlistName: playlistName.trim() || 'Imported Playlist',
    totalRows: results.length,
    matchedCount,
    unmatchedCount,
    skippedRows,
    results,
  };
}
