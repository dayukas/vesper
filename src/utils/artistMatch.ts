import type { AlbumSummary, AudioSourceType, Track } from '../types/music';
import { formatDisplayArtist, formatDisplayTitle, normalizeText } from './formatters';
import { isJunkHomeTrack, pickPreferredArtwork } from './officialArtwork';

export interface ArtistCreditPart {
  name: string;
  separator: string;
  clickable: boolean;
}

const NON_CLICKABLE_ARTIST_KEYS = new Set([
  'unknown artist',
  'various artists',
  'various',
  'youtube music',
  'youtube',
  'spotify',
  'soundcloud',
  'independent artist',
]);

const COMPOUND_ARTISTS = new Set([
  'earth wind & fire',
  'earth wind and fire',
  'tyler the creator',
  'simon & garfunkel',
  'simon and garfunkel',
  'hall & oates',
  'daryl hall & john oates',
  'above & beyond',
  'florence + the machine',
  'florence and the machine',
  'bob marley & the wailers',
  'bob marley and the wailers',
  'tom petty & the heartbreakers',
  'tom petty and the heartbreakers',
  'huey lewis & the news',
  'echo & the bunnymen',
  'nick cave & the bad seeds',
  'mumford & sons',
  'brooks & dunn',
  'belle & sebastian',
  'tegan & sara',
  'tegan and sara',
  'of monsters and men',
  'kool & the gang',
  'sly & the family stone',
  'crosby stills & nash',
  'crosby stills nash & young',
  'emerson lake & palmer',
  'peter paul and mary',
  'peter bjorn and john',
  'chase & status',
  'angus & julia stone',
  'portugal the man',
  'the mamas & the papas',
  'ike & tina turner',
  'sonny & cher',
  'captain & tennille',
  'tears for fears',
  'martha & the vandellas',
  'gladys knight & the pips',
  'siouxsie and the banshees',
  'florence + machine',
  'damon & naomi',
  'me and my',
  'christine and the queens',
]);

const BACKING_GROUP_SUFFIX_RE =
  /^(?:the\s+\p{L}[\p{L}\p{N}\s.'-]{1,36}|sons|friends|co\.?|company)$/iu;

function normalizeCompoundLookup(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`´.,]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeSingleArtistKey(raw: string): string {
  const cleaned = formatDisplayArtist(raw)
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`´]/g, '')
    .replace(/[^\p{L}\p{N}\s&+]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isCompoundArtistName(raw: string): boolean {
  const key = normalizeCompoundLookup(formatDisplayArtist(raw));
  if (!key) return false;
  if (COMPOUND_ARTISTS.has(key)) return true;

  // Match "<Lead> & The <Backing Band>" or "<Lead>, The Creator"
  if (/,\s*the\s+creator$/i.test(raw.trim())) return true;
  const ampMatch = formatDisplayArtist(raw).match(/^(.+?)\s+(?:&|\+|and)\s+(.+)$/i);
  if (ampMatch) {
    const right = ampMatch[2].trim();
    if (/^the\s+\p{L}/iu.test(right) && BACKING_GROUP_SUFFIX_RE.test(right)) {
      return true;
    }
  }
  return false;
}

export function isClickableArtistCredit(raw: string): boolean {
  const cleaned = formatDisplayArtist(raw).trim();
  if (!cleaned || cleaned.length < 2 || cleaned.length > 64) return false;
  const key = normalizeText(cleaned);
  if (!key || key.length < 2) return false;
  if (NON_CLICKABLE_ARTIST_KEYS.has(key)) return false;
  return true;
}

/**
 * Splits a multi-artist credit string (e.g. "Stormy, Draganov", "Ricky Rich, ARAM Mafia",
 * "Artist (feat. Guest)") into clickable individual artist tokens + original separators,
 * while keeping known compound bands like "Earth, Wind & Fire" or "Simon & Garfunkel" intact.
 */
export function parseArtistCreditParts(raw: string): ArtistCreditPart[] {
  const cleaned = formatDisplayArtist(raw);
  if (!cleaned) return [];

  if (isCompoundArtistName(cleaned)) {
    return [
      {
        name: cleaned,
        separator: '',
        clickable: isClickableArtistCredit(cleaned),
      },
    ];
  }

  // Unwrap parenthesized "(feat. X, Y)" / "[ft. X]" so collaborator credits aren't dropped
  const unwrapped = cleaned
    .replace(/\s*[\(\[]\s*((?:feat\.?|ft\.?|featuring|with)\s+[^\)\]]+?)\s*[\)\]]/gi, ' $1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Split only at explicit credit separators outside compound phrases
  const splitRegex =
    /(\s+(?:feat\.?|ft\.?|featuring|with|vs\.?|x|&|\+)\s+|\s*[,;/]\s*)/gi;
  const segments = unwrapped.split(splitRegex).filter((s) => s !== undefined && s !== '');

  if (segments.length <= 1) {
    return [
      {
        name: unwrapped,
        separator: '',
        clickable: isClickableArtistCredit(unwrapped),
      },
    ];
  }

  // Recombine adjacent pairs if a prefix forms a protected compound name (e.g., "Earth, Wind & Fire" inside "Earth, Wind & Fire feat. Guest")
  const merged: string[] = [];
  for (let i = 0; i < segments.length; i += 1) {
    const part = segments[i];
    if (i % 2 === 0 && i + 2 < segments.length) {
      const pair3 = `${part}${segments[i + 1]}${segments[i + 2]}`;
      if (i + 4 < segments.length) {
        const pair5 = `${pair3}${segments[i + 3]}${segments[i + 4]}`;
        if (isCompoundArtistName(pair5)) {
          merged.push(pair5);
          if (i + 5 < segments.length) merged.push(segments[i + 5]);
          i += 5;
          continue;
        }
      }
      if (isCompoundArtistName(pair3)) {
        merged.push(pair3);
        if (i + 3 < segments.length) merged.push(segments[i + 3]);
        i += 3;
        continue;
      }
    }
    merged.push(part);
  }

  const result: ArtistCreditPart[] = [];
  for (let i = 0; i < merged.length; i += 2) {
    const name = merged[i]?.trim();
    if (!name) continue;
    const rawSep = merged[i + 1] ?? '';
    const separator =
      i + 2 < merged.length
        ? /^[,;/]\s*$/.test(rawSep.trim())
          ? `${rawSep.trim()} `
          : ` ${rawSep.trim()} `
        : '';
    result.push({
      name,
      separator,
      clickable: isClickableArtistCredit(name),
    });
  }

  return result;
}

/**
 * Convenience helper returning plain individual artist names (used by matching & taste scoring).
 */
export function splitArtistCredits(raw: string): string[] {
  return parseArtistCreditParts(raw)
    .filter((p) => p.clickable)
    .map((p) => p.name);
}

function keysMatchStrictly(aKey: string, bKey: string): boolean {
  if (!aKey || !bKey) return false;
  if (aKey === bKey) return true;
  // Allow optional leading "the " ONLY when the remaining core is identical and >= 3 chars
  const aNoThe = aKey.replace(/^the\s+/, '');
  const bNoThe = bKey.replace(/^the\s+/, '');
  if (aNoThe.length >= 3 && aNoThe === bNoThe && (aKey.startsWith('the ') || bKey.startsWith('the '))) {
    return true;
  }
  return false;
}

/**
 * Strictly checks whether `creditedArtist` actually credits `targetArtist`
 * (either as the full artist string, or as one of the individual collaborator slots).
 * Never uses loose substring inclusion (so "SNK SOUND TEAM" never matches "Stormy",
 * and "Lil Nas X" never matches "Nas").
 */
export function matchesArtistName(creditedArtist: string, targetArtist: string): boolean {
  const targetClean = formatDisplayArtist(targetArtist).trim();
  const creditedClean = formatDisplayArtist(creditedArtist).trim();
  if (!targetClean || !creditedClean) return false;

  const targetKey = normalizeSingleArtistKey(targetClean);
  const creditedFullKey = normalizeSingleArtistKey(creditedClean);
  if (keysMatchStrictly(creditedFullKey, targetKey)) return true;

  // Also compare with punctuation-stripped normalizeText
  const targetNorm = normalizeText(targetClean);
  const creditedFullNorm = normalizeText(creditedClean);
  if (targetNorm && keysMatchStrictly(creditedFullNorm, targetNorm)) return true;

  const credits = parseArtistCreditParts(creditedClean);
  for (const part of credits) {
    if (!part.clickable) continue;
    const partKey = normalizeSingleArtistKey(part.name);
    const partNorm = normalizeText(part.name);
    if (keysMatchStrictly(partKey, targetKey) || (targetNorm && keysMatchStrictly(partNorm, targetNorm))) {
      return true;
    }
  }

  return false;
}

/**
 * Checks if `targetArtist` is the primary (first listed) credited artist.
 */
export function isPrimaryArtistCredit(creditedArtist: string, targetArtist: string): boolean {
  const parts = splitArtistCredits(creditedArtist);
  if (parts.length === 0) return matchesArtistName(creditedArtist, targetArtist);
  return matchesArtistName(parts[0], targetArtist);
}

/**
 * Verifies an AudioDB artist profile candidate genuinely matches the requested artist name.
 */
export function isAudioDbArtistMatch(candidateName: string | undefined, targetArtist: string): boolean {
  if (!candidateName) return false;
  return matchesArtistName(candidateName, targetArtist);
}

/**
 * Picks the closest matching AudioDB artist object from an array of search candidates,
 * returning null if none actually match `targetArtist`.
 */
export function pickMatchingAudioDbArtist<T extends { strArtist?: unknown }>(
  artists: T[] | null | undefined,
  targetArtist: string
): T | null {
  if (!Array.isArray(artists) || artists.length === 0) return null;
  const targetNorm = normalizeSingleArtistKey(targetArtist);
  if (!targetNorm) return null;

  // Exact match first
  const exact = artists.find(
    (a) => typeof a?.strArtist === 'string' && normalizeSingleArtistKey(a.strArtist) === targetNorm
  );
  if (exact) return exact;

  // Strict artist match second (e.g. "The Weeknd" vs "Weeknd", punctuation differences)
  const strict = artists.find(
    (a) => typeof a?.strArtist === 'string' && isAudioDbArtistMatch(a.strArtist, targetArtist)
  );
  return strict ?? null;
}

const SOURCE_PRIORITY: Record<AudioSourceType, number> = {
  local: 100,
  youtube: 92,
  audius: 84,
  hearthis: 82,
  jamendo: 78,
  fma: 74,
  openverse: 72,
  ccmixter: 70,
  archive: 68,
  deezer: 45,
  preview: 42,
  radio: 35,
  imported: 10,
};

function getTrackQualityWeight(track: Track): number {
  if (!track.playable) return 0;
  if (track.isPreview) return Math.min(SOURCE_PRIORITY[track.source] ?? 40, 46);
  return SOURCE_PRIORITY[track.source] ?? 50;
}

function getTitleDedupeKey(track: Track): string {
  const display = formatDisplayTitle(track.title, track.artist);
  const stripped = display
    .replace(/\([^)]*(?:official|lyrics?|audio|video|hd|4k|visualizer|remaster(?:ed)?|clean|explicit)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalizeText(stripped || display || track.title);
}

const ARTIST_SPAM_RE = /\b(type beat|karaoke|instrumental cover|8d audio|nightcore|sped up|slowed \+ reverb|tribute to)\b/i;

/**
 * Filters, deduplicates, and ranks an artist's catalog strictly:
 * 1. Never leaks tracks that only mention the artist in the title (e.g. "Stormy Saxphone" by "SNK SOUND TEAM").
 * 2. Deduplicates cross-provider duplicates of the same song, keeping full playable versions while
 *    inheriting official square artwork & higher play counts from metadata/preview sources.
 * 3. Ranks lead/primary artist tracks and popular hits cleanly above obscure uploads.
 */
export function dedupeAndRankArtistTracks(tracks: Track[], targetArtist: string): Track[] {
  const strict = tracks.filter(
    (t) =>
      t.source !== 'radio' &&
      !t.isLive &&
      matchesArtistName(t.artist, targetArtist) &&
      !isJunkHomeTrack(t) &&
      !ARTIST_SPAM_RE.test(t.title)
  );

  const byKey = new Map<string, Track>();
  for (const track of strict) {
    const key = getTitleDedupeKey(track);
    if (!key) continue;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, track);
      continue;
    }

    const existingW = getTrackQualityWeight(existing);
    const nextW = getTrackQualityWeight(track);
    if (nextW > existingW || (nextW === existingW && (track.plays || 0) > (existing.plays || 0))) {
      byKey.set(key, {
        ...track,
        artwork: pickPreferredArtwork(track.artwork, existing.artwork),
        isrc: track.isrc || existing.isrc,
        fullDurationSec: track.fullDurationSec || existing.fullDurationSec,
        plays: Math.max(track.plays || 0, existing.plays || 0),
        year: track.year ?? existing.year,
        releaseDate: track.releaseDate || existing.releaseDate,
        album:
          track.album && !/^youtube music$/i.test(track.album)
            ? track.album
            : existing.album || track.album,
      });
    } else {
      byKey.set(key, {
        ...existing,
        artwork: pickPreferredArtwork(existing.artwork, track.artwork),
        isrc: existing.isrc || track.isrc,
        fullDurationSec: existing.fullDurationSec || track.fullDurationSec,
        plays: Math.max(existing.plays || 0, track.plays || 0),
        year: existing.year ?? track.year,
        releaseDate: existing.releaseDate || track.releaseDate,
        album:
          existing.album && !/^youtube music$/i.test(existing.album)
            ? existing.album
            : track.album || existing.album,
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    const aPlayable = a.playable ? 1 : 0;
    const bPlayable = b.playable ? 1 : 0;
    if (aPlayable !== bPlayable) return bPlayable - aPlayable;

    const aFull = a.playable && !a.isPreview ? 1 : 0;
    const bFull = b.playable && !b.isPreview ? 1 : 0;
    if (aFull !== bFull) return bFull - aFull;

    const aPrimary = isPrimaryArtistCredit(a.artist, targetArtist) ? 1 : 0;
    const bPrimary = isPrimaryArtistCredit(b.artist, targetArtist) ? 1 : 0;
    if (aPrimary !== bPrimary) return bPrimary - aPrimary;

    return (b.plays || 0) - (a.plays || 0);
  });
}

const RELEASE_SUFFIX_RE = /\s*(?:[-–—]\s*(?:Single|EP)|[\(\[]\s*(?:Single|EP)\s*[\)\]])\s*$/i;

/**
 * Strips distribution noise like " - Single" or " - EP" for clean display titles
 * (e.g. "Blast Off / Lamb Truck - Single" -> "Blast Off / Lamb Truck").
 */
export function formatReleaseTitle(rawTitle: string): string {
  const trimmed = (rawTitle || '').trim();
  if (!trimmed) return 'Untitled Release';
  const stripped = trimmed.replace(RELEASE_SUFFIX_RE, '').trim();
  return stripped || trimmed;
}

/**
 * Detects whether an album entry represents a Single or EP rather than a full-length album.
 */
export function isSingleOrEpRelease(album: Pick<AlbumSummary, 'title' | 'trackCount'>): boolean {
  if (RELEASE_SUFFIX_RE.test(album.title) || /\b-\s*(?:single|ep)\b/i.test(album.title)) {
    return true;
  }
  return typeof album.trackCount === 'number' && album.trackCount > 0 && album.trackCount < 7;
}

/**
 * Filters and deduplicates albums strictly by credited artist name, normalizing out
 * "- Single" / "- EP" store suffixes so Deezer & iTunes duplicates merge cleanly.
 */
export function filterAndDedupeArtistAlbums(
  albums: AlbumSummary[],
  targetArtist: string
): AlbumSummary[] {
  const byTitle = new Map<string, AlbumSummary>();
  for (const alb of albums) {
    if (!matchesArtistName(alb.artist, targetArtist)) continue;
    const key = normalizeText(formatReleaseTitle(alb.title));
    if (!key) continue;
    const existing = byTitle.get(key);
    if (!existing) {
      byTitle.set(key, alb);
      continue;
    }
    const existingScore =
      (existing.releaseDate ? 12 : existing.year ? 6 : 0) +
      (existing.coverUrl ? 10 : 0) +
      (existing.trackCount ?? 0) +
      (RELEASE_SUFFIX_RE.test(existing.title) ? 0 : 2);
    const nextScore =
      (alb.releaseDate ? 12 : alb.year ? 6 : 0) +
      (alb.coverUrl ? 10 : 0) +
      (alb.trackCount ?? 0) +
      (RELEASE_SUFFIX_RE.test(alb.title) ? 0 : 2);
    if (nextScore > existingScore) {
      byTitle.set(key, {
        ...alb,
        coverUrl: alb.coverUrl || existing.coverUrl,
        year: alb.year || existing.year,
        releaseDate: alb.releaseDate || existing.releaseDate,
        trackCount: Math.max(alb.trackCount ?? 0, existing.trackCount ?? 0) || undefined,
      });
    } else {
      byTitle.set(key, {
        ...existing,
        coverUrl: existing.coverUrl || alb.coverUrl,
        year: existing.year || alb.year,
        releaseDate: existing.releaseDate || alb.releaseDate,
        trackCount: Math.max(existing.trackCount ?? 0, alb.trackCount ?? 0) || undefined,
      });
    }
  }
  return Array.from(byTitle.values()).sort((a, b) => {
    const aDate = a.releaseDate || (a.year ? `${a.year}-01-01` : '');
    const bDate = b.releaseDate || (b.year ? `${b.year}-01-01` : '');
    if (aDate !== bDate) return bDate.localeCompare(aDate);
    return (b.year ?? 0) - (a.year ?? 0);
  });
}

const GENERIC_ALBUM_NAME_RE = /^(?:youtube music|single|deezer release|untitled album)$/i;

/**
 * Enriches deduped artist tracks (especially YouTube full-track winners that lack dates/albums)
 * with release year, releaseDate, and real album names from artist releases & supplemental provider tracks.
 */
export function enrichArtistTrackYearsAndAlbums(
  tracks: Track[],
  albums: AlbumSummary[],
  supplementalTracks: Track[] = []
): Track[] {
  const baseAlbumKey = (raw: string) =>
    normalizeText(
      formatReleaseTitle(raw)
        .replace(/\s*\([^)]*(?:deluxe|edition|remaster(?:ed)?|explicit|clean)[^)]*\)\s*$/i, '')
        .trim()
    );

  const albumMetaByKey = new Map<string, { year?: number; releaseDate?: string; title?: string }>();
  for (const alb of albums) {
    const cleanAlbTitle = formatReleaseTitle(alb.title);
    const meta = {
      year: alb.year && alb.year > 1900 ? alb.year : undefined,
      releaseDate: alb.releaseDate,
      title: cleanAlbTitle,
    };
    const exactKey = normalizeText(alb.title);
    const strippedKey = baseAlbumKey(alb.title);
    for (const k of [exactKey, strippedKey]) {
      if (!k) continue;
      const prev = albumMetaByKey.get(k);
      if (!prev || (!prev.year && meta.year) || (!prev.releaseDate && meta.releaseDate)) {
        albumMetaByKey.set(k, meta);
      }
    }
  }

  const trackMetaByTitleKey = new Map<
    string,
    { year?: number; releaseDate?: string; album?: string }
  >();
  for (const src of [...supplementalTracks, ...tracks]) {
    if (!src?.title) continue;
    const key = getTitleDedupeKey(src);
    if (!key) continue;
    const srcYear = src.year && src.year > 1900 ? src.year : undefined;
    const srcAlb =
      src.album && !GENERIC_ALBUM_NAME_RE.test(src.album.trim())
        ? formatReleaseTitle(src.album)
        : undefined;
    const albFallback = srcAlb ? albumMetaByKey.get(normalizeText(srcAlb)) : undefined;
    const resolvedYear = srcYear ?? albFallback?.year;
    const resolvedDate = src.releaseDate || albFallback?.releaseDate;
    if (!resolvedYear && !resolvedDate && !srcAlb) continue;

    const prev = trackMetaByTitleKey.get(key);
    if (!prev) {
      trackMetaByTitleKey.set(key, {
        year: resolvedYear,
        releaseDate: resolvedDate,
        album: srcAlb,
      });
    } else {
      trackMetaByTitleKey.set(key, {
        year: prev.year ?? resolvedYear,
        releaseDate: prev.releaseDate || resolvedDate,
        album: prev.album || srcAlb,
      });
    }
  }

  return tracks.map((t) => {
    const rawAlb = (t.album || '').trim();
    const isGenericAlb = !rawAlb || GENERIC_ALBUM_NAME_RE.test(rawAlb);
    const titleKey = getTitleDedupeKey(t);
    const fromTrackMeta = titleKey ? trackMetaByTitleKey.get(titleKey) : undefined;
    const fromAlbKey = !isGenericAlb
      ? albumMetaByKey.get(normalizeText(rawAlb)) || albumMetaByKey.get(baseAlbumKey(rawAlb))
      : undefined;
    const fromTitleAsSingle = titleKey ? albumMetaByKey.get(titleKey) : undefined;

    const nextYear =
      (t.year && t.year > 1900 ? t.year : undefined) ??
      fromAlbKey?.year ??
      fromTrackMeta?.year ??
      fromTitleAsSingle?.year;
    const nextDate =
      t.releaseDate ||
      fromAlbKey?.releaseDate ||
      fromTrackMeta?.releaseDate ||
      fromTitleAsSingle?.releaseDate;
    const nextAlbum = !isGenericAlb
      ? formatReleaseTitle(rawAlb)
      : fromTrackMeta?.album || fromTitleAsSingle?.title || t.album;

    if (nextYear === t.year && nextDate === t.releaseDate && nextAlbum === t.album) {
      return t;
    }
    return {
      ...t,
      year: nextYear,
      releaseDate: nextDate,
      album: nextAlbum,
    };
  });
}

export type ArtistTrackSortMode = 'popular' | 'recent' | 'oldest';

/**
 * Scores how strongly an artist's candidate discography overlaps known seed track/album titles
 * (used to disambiguate homonyms such as Moroccan rapper "Stormy" vs unrelated artists named "Stormy").
 */
export function scoreArtistCatalogOverlap(
  items: Array<{ title?: string; album?: string }>,
  seedTitles: string[]
): number {
  if (!items.length || !seedTitles.length) return 0;
  const seedKeys = new Set(
    seedTitles
      .map((s) => normalizeText(s))
      .filter((k) => k.length >= 2)
  );
  if (seedKeys.size === 0) return 0;
  let score = 0;
  const matched = new Set<string>();
  for (const item of items) {
    const tk = item.title ? normalizeText(item.title) : '';
    const ak = item.album ? normalizeText(item.album) : '';
    if (tk && seedKeys.has(tk) && !matched.has(`t:${tk}`)) {
      matched.add(`t:${tk}`);
      score += 10;
    }
    if (ak && seedKeys.has(ak) && !matched.has(`a:${ak}`)) {
      matched.add(`a:${ak}`);
      score += 6;
    }
  }
  return score;
}

/**
 * Sorts an artist's tracks for display:
 * - 'popular': preserves the ranked popularity order returned by dedupeAndRankArtistTracks
 * - 'recent': newest releases first (by exact releaseDate YYYY-MM-DD, then year, then addedAt, then plays)
 * - 'oldest': oldest releases first (dated tracks ascending, undated tracks after)
 */
export function sortArtistTracksByMode(
  tracks: Track[],
  mode: ArtistTrackSortMode
): Track[] {
  if (mode === 'popular') return tracks;

  const getDateKey = (t: Track): string => {
    if (t.releaseDate && /^\d{4}-\d{2}-\d{2}/.test(t.releaseDate)) {
      return t.releaseDate.slice(0, 10);
    }
    if (typeof t.year === 'number' && t.year > 1900) {
      return `${String(t.year).padStart(4, '0')}-01-01`;
    }
    return '';
  };

  const copy = [...tracks];
  copy.sort((a, b) => {
    const aDate = getDateKey(a);
    const bDate = getDateKey(b);

    if (mode === 'recent') {
      if (aDate && bDate && aDate !== bDate) return bDate.localeCompare(aDate);
      if (aDate && !bDate) return -1;
      if (!aDate && bDate) return 1;
      if (a.addedAt && b.addedAt && a.addedAt !== b.addedAt) {
        return b.addedAt.localeCompare(a.addedAt);
      }
      return (b.plays || 0) - (a.plays || 0);
    }

    // 'oldest': dated tracks ascending, undated tracks after
    if (aDate && bDate && aDate !== bDate) return aDate.localeCompare(bDate);
    if (aDate && !bDate) return -1;
    if (!aDate && bDate) return 1;
    if (a.addedAt && b.addedAt && a.addedAt !== b.addedAt) {
      return a.addedAt.localeCompare(b.addedAt);
    }
    return (b.plays || 0) - (a.plays || 0);
  });
  return copy;
}

