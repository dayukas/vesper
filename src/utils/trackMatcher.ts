import type { ExportifyRow, ImportPreview, MatchCandidateResult, Track } from '../types/music';
import { normalizeText } from './formatters';

/**
 * Fold stylized punctuation/symbols often found in artist & song titles
 * (e.g. A$AP -> asap, Ke$ha -> kesha, P!nk -> pink, & -> and, Pt. -> part)
 * while preserving Unicode letters (Arabic, Japanese, Korean, Cyrillic, etc.).
 */
export function foldStylizedText(raw: string): string {
  return (raw || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\$/g, (match, offset: number, str: string) => {
      const next = str[offset + 1] ?? '';
      return next && next === next.toUpperCase() && next !== next.toLowerCase() ? 'S' : 's';
    })
    .replace(/(\p{L})!(\p{L})/gu, '$1i$2')
    .replace(/(\p{L})@(\p{L})/gu, '$1a$2')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\bpt\.?\s*(\d+)/gi, 'part $1')
    .replace(/\bvol\.?\s*(\d+)/gi, 'volume $1')
    .replace(/\bno\.?\s*(\d+)/gi, 'number $1');
}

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
 * Character Dice bigram similarity (handles typos, romanization variants like
 * Hutari/Futari, Innuyasha/Inuyasha, and non-spaced CJK/Arabic scripts).
 */
export function computeDiceSimilarity(rawA: string, rawB: string): number {
  const a = rawA.replace(/\s+/g, '');
  const b = rawB.replace(/\s+/g, '');
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) {
    return a.includes(b) || b.includes(a) ? 0.7 : 0;
  }

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) ?? 0) + 1);
  }

  let matches = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) ?? 0;
    if (count > 0) {
      matches++;
      bigramsA.set(bg, count - 1);
    }
  }

  return (2 * matches) / (a.length - 1 + (b.length - 1));
}

function combinedTextSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const jac = tokenJaccard(a, b);
  const dice = computeDiceSimilarity(a, b);
  return Math.max(jac, dice * 0.96, jac * 0.5 + dice * 0.5);
}

function normalizeIsrc(raw?: string): string {
  return raw ? raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() : '';
}

/**
 * Match a single Exportify CSV or Spotify link row against playable catalog tracks.
 * Order:
 *  1. Exact Spotify URI
 *  2. Exact ISRC (prevents covers, remixes, and live bootlegs from hijacking playlists)
 *  3. Exact title + artist (within sane duration tolerance when both known)
 *  4. Normalized title + any credited artist (handles feat., Remastered, symbol folding)
 *  5. Combined Token Jaccard + Dice bigram fuzzy score (catches typos & non-Latin scripts)
 *  6. High-confidence title + tight duration match (OSTs, romanizations, channel uploads)
 *  7. Optional smart best-playable fallback (`allowBestPlayableFallback`) so imports never miss a track
 */
export interface MatchOptions {
  /** When true, also consider YouTube, Deezer, and preview sources (Spotify link import & Auto-Match All). */
  includeExtendedSources?: boolean;
  /** When true, runs a final smart similarity pass rejecting only hard-noise uploads (tutorials/karaoke/1-hour loops). */
  allowBestPlayableFallback?: boolean;
}

const SOURCE_PRIORITY: Record<Track['source'], number> = {
  local: 0,
  youtube: 1,
  audius: 2,
  hearthis: 2,
  jamendo: 3,
  ccmixter: 4,
  openverse: 4,
  fma: 4,
  archive: 5,
  deezer: 6,
  preview: 7,
  radio: 99,
  imported: 99,
};

// Always reject garbage non-song uploads
const HARD_NOISE_RE =
  /\b(karaoke|8d\s*audio|backing\s*track|piano\s*tutorial|guitar\s*lesson|violin\s*cover|flute\s*cover|harp\s*cover|drum\s*cover|music\s*box|lullaby|reaction|chords?|tutorial|1\s*hour|10\s*hours?|loop\s*version)\b|#shorts|аккорды|на\s+гитаре/i;

// Soft-penalize alternate versions unless the user's source title actually asks for them
const SOFT_VARIANT_RE =
  /\b(nightcore|slowed|reverb|sped\s*up|speed\s*up|instrumental|tribute|fingerstyle|mashup|extended\s+mix|cover\s+by|acoustic\s+version)\b|\(\s*cover\s*\)|\[\s*cover\s*\]/i;

function stripEditionSuffixes(raw: string): string {
  return raw
    .replace(/\s*\(with\s+[^)]*\)/gi, ' ')
    .replace(/\s*\[\s*with\s+[^\]]*\]/gi, ' ')
    .replace(
      /\s*[\(\[](?:from|feat\.?|ft\.?|ost|original(?:\s+soundtrack|\s+motion\s+picture\s+soundtrack|\s+mix|\s+version)?|sub\.?\s*espa[ñn]ol|lyrics?|official\s*(?:music\s*)?(?:video|audio)|visualizer|remaster(?:ed)?(?:\s+\d{4})?|radio\s+edit|album\s+version|single\s+version|explicit|clean|deluxe|chinese\s+version|english\s+version|spanish\s+version)[^)\]]*[\)\]]/gi,
      ' '
    )
    .replace(
      /\s+[-—–]\s+(?:\d{4}\s+)?(?:original(?:\s+mix|\s+version|\s+soundtrack)?|remaster(?:ed)?(?:\s+\d{4})?|radio\s+edit|single\s+version|album\s+version|deluxe(?:\s+edition)?|explicit|clean|mono|stereo|acoustic|theme|ost|live(?:\s+at\s+.*)?|bonus\s+track|extended\s+mix|from\s+["“].*)$/i,
      ''
    )
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function normalizeMatchKey(raw: string): string {
  return normalizeText(foldStylizedText(stripEditionSuffixes(raw)));
}

function splitArtistTokens(artistNames: string): string[] {
  return artistNames
    .split(/[,&;/]|\bfeat\.?\b|\bft\.?\b|\bwith\b|\bx\b/i)
    .map((a) => normalizeText(foldStylizedText(a)))
    .filter((a) => a.length >= 2);
}

function isHardNoiseVersion(rowTitle: string, candidateTitle: string): boolean {
  const rowLower = rowTitle.toLowerCase();
  const match = candidateTitle.match(HARD_NOISE_RE);
  if (!match) return false;
  return !rowLower.includes((match[1] ?? match[0]).toLowerCase().trim());
}

function hasSoftVariantPenalty(rowTitle: string, candidateTitle: string): boolean {
  const rowLower = rowTitle.toLowerCase();
  const match = candidateTitle.match(SOFT_VARIANT_RE);
  if (!match) return false;
  const token = (match[1] ?? match[0]).toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').trim();
  return token.length > 0 && !rowLower.includes(token);
}

function isPreviewTrack(t: Track): boolean {
  return Boolean(t.isPreview || t.source === 'deezer' || t.source === 'preview');
}

function compareCandidates(a: Track, b: Track, rowDurSec: number): number {
  const pa = SOURCE_PRIORITY[a.source] ?? 10;
  const pb = SOURCE_PRIORITY[b.source] ?? 10;
  if (pa !== pb) return pa - pb;
  if (rowDurSec > 0) {
    const da = a.durationSec > 0 ? Math.abs(a.durationSec - rowDurSec) : 9999;
    const db = b.durationSec > 0 ? Math.abs(b.durationSec - rowDurSec) : 9999;
    if (da !== db) return da - db;
  }
  return (b.plays ?? 0) - (a.plays ?? 0);
}

export function matchRowToCatalog(
  row: ExportifyRow,
  catalog: Track[],
  options: MatchOptions = {}
): MatchCandidateResult {
  const playableCatalog = catalog.filter(
    (t) =>
      t.playable &&
      (options.includeExtendedSources
        ? t.source !== 'radio' && t.source !== 'imported'
        : t.source === 'local' ||
          t.source === 'audius' ||
          t.source === 'archive' ||
          t.source === 'jamendo')
  );

  const rowIsrc = normalizeIsrc(row.isrc);
  const rawTitle = row.trackName.toLowerCase().trim();
  const rawArtist = row.artistNames.toLowerCase().trim();
  const normTitle = normalizeMatchKey(row.trackName);
  const normArtist = normalizeText(foldStylizedText(row.artistNames.split(',')[0] ?? row.artistNames));
  const rowDurSec = row.durationMs > 0 ? row.durationMs / 1000 : 0;

  // 1. Exact Spotify URI match
  if (row.trackUri) {
    const uriMatch = playableCatalog.find((t) => t.spotifyUri && t.spotifyUri === row.trackUri);
    if (uriMatch) {
      return { row, matchedTrack: uriMatch, confidence: 1, matchReason: 'exact' };
    }
  }

  // 2. Exact ISRC match (canonical cross-source recording identifier)
  if (rowIsrc.length >= 10) {
    const isrcMatches = playableCatalog.filter((t) => normalizeIsrc(t.isrc) === rowIsrc);
    if (isrcMatches.length > 0) {
      isrcMatches.sort((a, b) => compareCandidates(a, b, rowDurSec));
      return { row, matchedTrack: isrcMatches[0], confidence: 1, matchReason: 'isrc' };
    }
  }

  const hardFilteredCatalog = options.includeExtendedSources
    ? playableCatalog.filter((t) => !isHardNoiseVersion(row.trackName, t.title))
    : playableCatalog;

  // Prefer non-variant studio recordings first; keep soft variants as fallback
  const cleanCatalog = options.includeExtendedSources
    ? hardFilteredCatalog.filter((t) => !hasSoftVariantPenalty(row.trackName, t.title))
    : hardFilteredCatalog;

  const durationWithin = (candidate: Track, toleranceSec: number): boolean => {
    if (rowDurSec <= 0 || candidate.durationSec <= 0) return true;
    // Official Deezer / iTunes previews are capped at 30s — allow them only as ranked-last fallbacks.
    if (options.includeExtendedSources && isPreviewTrack(candidate)) return true;
    // Official YouTube music videos often carry 20–90s of intro/outro credits compared to studio audio.
    const effectiveTol =
      options.includeExtendedSources && candidate.source === 'youtube'
        ? Math.max(toleranceSec, 90)
        : toleranceSec;
    return Math.abs(candidate.durationSec - rowDurSec) <= effectiveTol;
  };

  // 3. Exact title + artist match (prefer full streams, then closest duration)
  const exactMatches = cleanCatalog.filter(
    (t) =>
      t.title.toLowerCase().trim() === rawTitle &&
      t.artist.toLowerCase().trim() === rawArtist &&
      durationWithin(t, 15)
  );
  if (exactMatches.length > 0) {
    exactMatches.sort((a, b) => compareCandidates(a, b, rowDurSec));
    return { row, matchedTrack: exactMatches[0], confidence: 0.99, matchReason: 'exact' };
  }

  const rowArtists = splitArtistTokens(row.artistNames);

  // 4. Normalized title + any artist match (handles "(feat. ...)", "- Original", "- Remastered", symbol folding, YouTube titles)
  const normMatches =
    normTitle.length > 0 && rowArtists.length > 0
      ? cleanCatalog.filter((t) => {
          const tTitle = normalizeMatchKey(t.title);
          const tArtist = normalizeText(foldStylizedText(t.artist));
          const tCombined = `${tArtist} ${normalizeText(foldStylizedText(t.title))} ${normalizeText(foldStylizedText(t.subtitle || ''))}`;
          if (!tTitle) return false;
          const titleOk =
            tTitle === normTitle ||
            (normTitle.length >= 5 &&
              (tTitle.includes(normTitle) || normTitle.includes(tTitle)) &&
              Math.abs(tTitle.length - normTitle.length) <= 28);
          if (!titleOk) return false;
          const artistOk = rowArtists.some(
            (a) =>
              tArtist === a ||
              (a.length >= 2 && (tCombined.includes(a) || (tArtist.length >= 3 && a.includes(tArtist)))) ||
              computeDiceSimilarity(a, tArtist) >= 0.78
          );
          return artistOk && durationWithin(t, 15);
        })
      : [];
  if (normMatches.length > 0) {
    normMatches.sort((a, b) => compareCandidates(a, b, rowDurSec));
    return { row, matchedTrack: normMatches[0], confidence: 0.92, matchReason: 'normalized' };
  }

  // 5. Combined Token Jaccard + Dice bigram fuzzy score with source-priority tie breaking
  const scoreCandidate = (candidate: Track, enforceDuration: boolean): { score: number; titleScore: number; artistScore: number } | null => {
    if (enforceDuration && !durationWithin(candidate, 25)) return null;
    const tTitle = normalizeMatchKey(candidate.title);
    const tArtist = normalizeText(foldStylizedText(candidate.artist));
    const tCombined = `${tArtist} ${tTitle}`;
    const titleScore = combinedTextSimilarity(normTitle, tTitle);

    let artistScore = combinedTextSimilarity(normArtist, tArtist);
    for (const a of rowArtists) {
      const aSim = combinedTextSimilarity(a, tArtist);
      if (aSim > artistScore) artistScore = aSim;
      if (a.length >= 3 && tCombined.includes(a)) {
        artistScore = Math.max(artistScore, 0.8);
      }
    }

    const preview = isPreviewTrack(candidate);
    const durDiff =
      !preview && rowDurSec > 0 && candidate.durationSec > 0
        ? Math.abs(candidate.durationSec - rowDurSec)
        : 999;
    const durBonus = durDiff <= 3 ? 0.14 : durDiff <= 8 ? 0.09 : durDiff <= 20 ? 0.04 : 0;
    const sourceBonus = options.includeExtendedSources
      ? Math.max(0, (6 - (SOURCE_PRIORITY[candidate.source] ?? 6)) * 0.018)
      : 0;
    const variantPenalty = hasSoftVariantPenalty(row.trackName, candidate.title) ? -0.18 : 0;

    return {
      score: titleScore * 0.6 + artistScore * 0.32 + durBonus + sourceBonus + variantPenalty,
      titleScore,
      artistScore,
    };
  };

  let bestTrack: Track | null = null;
  let bestScore = 0;

  for (const candidate of cleanCatalog) {
    const scored = scoreCandidate(candidate, true);
    if (!scored) continue;
    if (scored.titleScore >= 0.48 && scored.artistScore >= 0.42) {
      const betterScore = scored.score > bestScore + 0.001;
      const tiedBetterSource =
        Math.abs(scored.score - bestScore) <= 0.001 &&
        bestTrack !== null &&
        compareCandidates(candidate, bestTrack, rowDurSec) < 0;
      if (betterScore || tiedBetterSource) {
        bestScore = scored.score;
        bestTrack = candidate;
      }
    }
  }

  if (bestTrack && bestScore >= 0.63) {
    return {
      row,
      matchedTrack: bestTrack,
      confidence: Math.min(0.9, Number(bestScore.toFixed(2))),
      matchReason: 'fuzzy',
    };
  }

  // 6. High-confidence title + tight duration match (handles OSTs, romanizations like Hutari/Futari, and misspelled artists like Innuyasha)
  if (options.includeExtendedSources && rowDurSec >= 40 && normTitle.length >= 4) {
    const durMatches: Array<{ track: Track; titleScore: number; durDiff: number }> = [];
    for (const candidate of cleanCatalog) {
      if (isPreviewTrack(candidate) || candidate.durationSec < 40) continue;
      const durDiff = Math.abs(candidate.durationSec - rowDurSec);
      if (durDiff > 14) continue;
      const tTitle = normalizeMatchKey(candidate.title);
      const tScore = combinedTextSimilarity(normTitle, tTitle);
      const containsTitle = tTitle.includes(normTitle) || normTitle.includes(tTitle);
      if (tScore >= 0.6 || (containsTitle && normTitle.length >= 5)) {
        durMatches.push({
          track: candidate,
          titleScore: containsTitle ? Math.max(tScore, 0.85) : tScore,
          durDiff,
        });
      }
    }
    if (durMatches.length > 0) {
      durMatches.sort((a, b) => {
        if (Math.abs(b.titleScore - a.titleScore) > 0.05) return b.titleScore - a.titleScore;
        if (a.durDiff !== b.durDiff) return a.durDiff - b.durDiff;
        return compareCandidates(a.track, b.track, rowDurSec);
      });
      return {
        row,
        matchedTrack: durMatches[0].track,
        confidence: 0.78,
        matchReason: 'fuzzy',
      };
    }
  }

  // 7. Smart best-playable fallback: only when explicitly requested after multi-pass search.
  //    Ensures rare/stylized/foreign/remixed Spotify imports still resolve instead of staying dead.
  if (options.includeExtendedSources && options.allowBestPlayableFallback && hardFilteredCatalog.length > 0) {
    let fallbackTrack: Track | null = null;
    let fallbackScore = -Infinity;

    for (const candidate of hardFilteredCatalog) {
      if (candidate.durationSec > 0 && candidate.durationSec < 25) continue;
      if (candidate.durationSec > 900 && rowDurSec > 0 && rowDurSec < 600) continue;

      const scored = scoreCandidate(candidate, false);
      if (!scored) continue;

      // Require at least some real similarity in title OR combined artist+title so we never pick a totally unrelated track
      const tTitle = normalizeMatchKey(candidate.title);
      const tFull = normalizeText(foldStylizedText(`${candidate.artist} ${candidate.title}`));
      const rowFull = normalizeText(foldStylizedText(`${row.artistNames} ${row.trackName}`));
      const fullSim = combinedTextSimilarity(rowFull, tFull);
      const substringHit =
        (normTitle.length >= 4 && (tTitle.includes(normTitle) || normTitle.includes(tTitle))) ||
        (normArtist.length >= 4 && tFull.includes(normArtist) && scored.titleScore >= 0.25);

      if (scored.titleScore < 0.3 && fullSim < 0.36 && !substringHit) continue;

      const finalScore = Math.max(scored.score, fullSim * 0.92 + (isPreviewTrack(candidate) ? -0.1 : 0.05));
      const fullBonus = isPreviewTrack(candidate) ? -0.06 : 0.06;
      const total = finalScore + fullBonus;

      if (total > fallbackScore) {
        fallbackScore = total;
        fallbackTrack = candidate;
      }
    }

    if (fallbackTrack && fallbackScore >= 0.4) {
      return {
        row,
        matchedTrack: fallbackTrack,
        confidence: Math.min(0.75, Math.max(0.45, Number(fallbackScore.toFixed(2)))),
        matchReason: 'fuzzy',
      };
    }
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
  catalog: Track[],
  options: MatchOptions = {}
): ImportPreview {
  const results = rows.map((row) => matchRowToCatalog(row, catalog, options));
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
