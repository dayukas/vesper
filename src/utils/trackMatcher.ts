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

function normalizeIsrc(raw?: string): string {
  return raw ? raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() : '';
}

/**
 * Match a single Exportify CSV row against playable catalog tracks (local + jamendo + audius).
 * Order:
 *  1. Exact Spotify URI
 *  2. Exact ISRC (prevents covers, remixes, and live bootlegs from hijacking playlists)
 *  3. Exact title + artist (within sane duration tolerance when both known)
 *  4. Normalized title + primary artist (duration tolerance ±12s)
 *  5. Token Jaccard fuzzy score (strict duration guard ±20s)
 */
export interface MatchOptions {
  /** When true, also consider YouTube, Deezer, and preview sources (Spotify link import & Auto-Match All). */
  includeExtendedSources?: boolean;
}

const SOURCE_PRIORITY: Record<Track['source'], number> = {
  local: 0,
  youtube: 1,
  audius: 2,
  jamendo: 3,
  ccmixter: 4,
  openverse: 4,
  archive: 5,
  deezer: 6,
  preview: 7,
  radio: 99,
  imported: 99,
};

const NOISE_VERSION_RE =
  /\b(karaoke|8d\s*audio|nightcore|slowed|reverb|sped\s*up|speed\s*up|instrumental|backing\s*track|tribute|cover|piano\s*tutorial|piano\s*cover|guitar\s*lesson|guitar\s*cover|fingerstyle|violin\s*cover|viol[ií]n|flute\s*cover|harp\s*cover|drum\s*cover|music\s*box|lullaby|reaction|chords?|tutorial|mashup|shorts|1\s*hour|10\s*hours?|extended|loop)\b|#shorts|аккорды|на\s+гитаре/i;

function stripEditionSuffixes(raw: string): string {
  return raw
    .replace(/\s*\(with\s+[^)]*\)/gi, ' ')
    .replace(/\s*\[\s*with\s+[^\]]*\]/gi, ' ')
    .replace(/\s*[\(\[](?:from|feat\.?|ft\.?|ost|original(?:\s+soundtrack|\s+motion\s+picture\s+soundtrack|\s+mix|\s+version)?|sub\.?\s*espa[ñn]ol|lyrics?|chinese\s+version|english\s+version|spanish\s+version)[^)\]]*[\)\]]/gi, ' ')
    .replace(
      /\s+[-—–]\s+(?:\d{4}\s+)?(?:original(?:\s+mix|\s+version|\s+soundtrack)?|remaster(?:ed)?(?:\s+\d{4})?|radio\s+edit|single\s+version|album\s+version|deluxe(?:\s+edition)?|explicit|clean|mono|stereo|acoustic|theme|ost|live(?:\s+at\s+.*)?|bonus\s+track|extended\s+mix|from\s+["“].*)$/i,
      ''
    )
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function matchNormalize(raw: string): string {
  return normalizeText(stripEditionSuffixes(raw));
}

function splitArtistTokens(artistNames: string): string[] {
  return artistNames
    .split(/[,&;/]|\bfeat\.?\b|\bft\.?\b|\bwith\b/i)
    .map((a) => normalizeText(a))
    .filter((a) => a.length >= 2);
}

function isImpostorVersion(rowTitle: string, candidateTitle: string, candidateSubtitle?: string): boolean {
  const rowLower = rowTitle.toLowerCase();
  const candText = `${candidateTitle} ${candidateSubtitle ?? ''}`;
  const match = candText.match(NOISE_VERSION_RE);
  if (!match) return false;
  // Allow only if the user's source track actually asks for that variant (e.g. "Instrumental")
  return !rowLower.includes((match[1] ?? match[0]).toLowerCase().trim());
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
  const normTitle = matchNormalize(row.trackName);
  const normArtist = normalizeText(row.artistNames.split(',')[0] ?? row.artistNames);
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

  const filteredCatalog = options.includeExtendedSources
    ? playableCatalog.filter((t) => !isImpostorVersion(row.trackName, t.title, t.subtitle))
    : playableCatalog;

  const durationWithin = (candidate: Track, toleranceSec: number): boolean => {
    if (rowDurSec <= 0 || candidate.durationSec <= 0) return true;
    // Official Deezer / iTunes previews are capped at 30s — allow them only as ranked-last fallbacks.
    if (options.includeExtendedSources && isPreviewTrack(candidate)) return true;
    // Official YouTube music videos often carry 20–65s of intro/outro credits compared to studio audio.
    const effectiveTol =
      options.includeExtendedSources && candidate.source === 'youtube'
        ? Math.max(toleranceSec, 75)
        : toleranceSec;
    return Math.abs(candidate.durationSec - rowDurSec) <= effectiveTol;
  };

  // 3. Exact title + artist match (prefer full streams, then closest duration)
  const exactMatches = filteredCatalog.filter(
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

  // 4. Normalized title + any artist match (handles "(feat. ...)", "- Original", "- Remastered", and YouTube titles containing artist)
  const normMatches =
    normTitle.length > 0 && rowArtists.length > 0
      ? filteredCatalog.filter((t) => {
          const tTitle = matchNormalize(t.title);
          const tArtist = normalizeText(t.artist);
          const tCombined = `${tArtist} ${normalizeText(t.title)} ${normalizeText(t.subtitle || '')}`;
          if (!tTitle) return false;
          const titleOk =
            tTitle === normTitle ||
            (normTitle.length >= 6 &&
              tTitle.includes(normTitle) &&
              tTitle.length <= normTitle.length + 24);
          if (!titleOk) return false;
          const artistOk = rowArtists.some(
            (a) =>
              tArtist === a ||
              (a.length >= 3 && (tCombined.includes(a) || (tArtist.length >= 3 && a.includes(tArtist))))
          );
          return artistOk && durationWithin(t, 12);
        })
      : [];
  if (normMatches.length > 0) {
    normMatches.sort((a, b) => compareCandidates(a, b, rowDurSec));
    return { row, matchedTrack: normMatches[0], confidence: 0.92, matchReason: 'normalized' };
  }

  // 5. Token Jaccard fuzzy score with source-priority tie breaking
  let bestTrack: Track | null = null;
  let bestScore = 0;

  for (const candidate of filteredCatalog) {
    if (!durationWithin(candidate, 20)) continue;
    const tTitle = matchNormalize(candidate.title);
    const tArtist = normalizeText(candidate.artist);
    const tCombined = `${tArtist} ${tTitle}`;
    const titleScore = tokenJaccard(normTitle, tTitle);

    let artistScore = tokenJaccard(normArtist, tArtist);
    for (const a of rowArtists) {
      const aJaccard = tokenJaccard(a, tArtist);
      if (aJaccard > artistScore) artistScore = aJaccard;
      if (a.length >= 3 && tCombined.includes(a)) {
        artistScore = Math.max(artistScore, 0.78);
      }
    }

    const preview = isPreviewTrack(candidate);
    const durDiff =
      !preview && rowDurSec > 0 && candidate.durationSec > 0
        ? Math.abs(candidate.durationSec - rowDurSec)
        : 999;
    const durBonus = durDiff <= 2 ? 0.14 : durDiff <= 5 ? 0.09 : durDiff <= 15 ? 0.04 : 0;
    const sourceBonus = options.includeExtendedSources
      ? Math.max(0, (6 - (SOURCE_PRIORITY[candidate.source] ?? 6)) * 0.015)
      : 0;

    const score = titleScore * 0.6 + artistScore * 0.32 + durBonus + sourceBonus;
    if (titleScore >= 0.5 && artistScore >= 0.45) {
      const betterScore = score > bestScore + 0.001;
      const tiedBetterSource =
        Math.abs(score - bestScore) <= 0.001 &&
        bestTrack !== null &&
        compareCandidates(candidate, bestTrack, rowDurSec) < 0;
      if (betterScore || tiedBetterSource) {
        bestScore = score;
        bestTrack = candidate;
      }
    }
  }

  if (bestTrack && bestScore >= 0.66) {
    return {
      row,
      matchedTrack: bestTrack,
      confidence: Math.min(0.9, Number(bestScore.toFixed(2))),
      matchReason: 'fuzzy',
    };
  }

  // 6. High-confidence title + tight duration match (handles OSTs, romanizations like Hutari/Futari, and misspelled artists like Innuyasha)
  if (options.includeExtendedSources && rowDurSec >= 45 && normTitle.length >= 5) {
    const durMatches: Array<{ track: Track; titleScore: number; durDiff: number }> = [];
    for (const candidate of filteredCatalog) {
      if (isPreviewTrack(candidate) || candidate.durationSec < 45) continue;
      const durDiff = Math.abs(candidate.durationSec - rowDurSec);
      if (durDiff > 10) continue;
      const tTitle = matchNormalize(candidate.title);
      const tScore = tokenJaccard(normTitle, tTitle);
      const containsTitle = tTitle.includes(normTitle) || normTitle.includes(tTitle);
      if (tScore >= 0.65 || (containsTitle && normTitle.length >= 6)) {
        durMatches.push({ track: candidate, titleScore: containsTitle ? Math.max(tScore, 0.85) : tScore, durDiff });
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
