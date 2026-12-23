import type { ArtworkVariant, Playlist } from '../types/music';
import type { CuratedMixCard, CuratedMixKind } from './discoveryEngine';

export type RecentCollectionKind = 'playlist' | 'mix' | 'album';
export type RecentGridLayout = 'empty' | 'single' | 'pair' | 'trio' | 'grid';

export interface RecentCollectionEntry {
  /** Stable unique ID prefixed by kind (e.g. "pl:123", "mix:daily-1", "alb:456") */
  key: string;
  id: string;
  kind: RecentCollectionKind;
  title: string;
  subtitle?: string;
  coverUrl?: string;
  artwork: ArtworkVariant;
  trackCount?: number;
  playedAt: number;
  /** Optional curated mix styling hints so Recent renders rich editorial artwork */
  mixKind?: CuratedMixKind;
  shortNumber?: string;
  accentColor?: string;
  surfaceColor?: string;
}

export const RECENT_COLLECTIONS_STORAGE_KEY = 'vesper_recent_collections_v1';
export const MAX_STORED_RECENT_COLLECTIONS = 16;
export const MAX_HOME_RECENT_GRID = 8;

const DEFAULT_ARTWORK: ArtworkVariant = {
  palette: ['#180b12', '#4a1023', '#f06078'],
  motif: 'waves',
  monogram: 'V',
};

const VALID_MIX_KINDS = new Set<CuratedMixKind>([
  'discover-weekly',
  'daily-mix',
  'release-radar',
  'radio-station',
  'top-mix',
]);

export function makeRecentCollectionKey(kind: RecentCollectionKind, id: string): string {
  return `${kind}:${id}`;
}

export function isCollectionActivelyPlaying(options: {
  collectionKind: RecentCollectionKind;
  collectionId: string;
  activeCollectionKey: string | null | undefined;
  isPlaying: boolean;
}): boolean {
  if (!options.isPlaying || !options.activeCollectionKey || !options.collectionId) {
    return false;
  }
  return (
    options.activeCollectionKey ===
    makeRecentCollectionKey(options.collectionKind, options.collectionId)
  );
}

function normalizeCollectionText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function isAutoplayOrVibeLabel(label?: string | null): boolean {
  if (!label) return false;
  const norm = normalizeCollectionText(label);
  return (
    norm.startsWith('more like ') ||
    norm.startsWith('continuing from ') ||
    norm.startsWith('continuing with ') ||
    norm.startsWith('similar to ') ||
    norm === 'autoplay' ||
    norm === 'offline autoplay' ||
    norm === 'recently played'
  );
}

export function shouldClearActiveCollectionForQueuePick(options: {
  trackId: string;
  isContinuationTrack: boolean;
  contextTrackIds: Iterable<string>;
}): boolean {
  if (options.isContinuationTrack) return true;
  for (const id of options.contextTrackIds) {
    if (id === options.trackId) return false;
  }
  return true;
}

export function sanitizeRestoredActiveCollectionKey(options: {
  activeCollectionKey: string | null | undefined;
  currentTrackId: string | null | undefined;
  queueContextLabel?: string | null;
  continuationStartTrackId?: string | null;
  continuationLabel?: string | null;
  playlists: Pick<Playlist, 'id' | 'name' | 'trackIds'>[];
}): string | null {
  const {
    activeCollectionKey,
    currentTrackId,
    queueContextLabel,
    continuationStartTrackId,
    continuationLabel,
    playlists,
  } = options;
  if (!activeCollectionKey || !currentTrackId) return null;
  if (continuationStartTrackId && continuationStartTrackId === currentTrackId) return null;
  if (isAutoplayOrVibeLabel(continuationLabel) || isAutoplayOrVibeLabel(queueContextLabel)) {
    return null;
  }
  if (activeCollectionKey.startsWith('playlist:')) {
    const playlistId = activeCollectionKey.slice('playlist:'.length);
    const playlist = playlists.find((p) => p.id === playlistId);
    if (!playlist) return null;
    if (!playlist.trackIds.includes(currentTrackId)) return null;
    if (
      queueContextLabel &&
      normalizeCollectionText(queueContextLabel) !== normalizeCollectionText(playlist.name)
    ) {
      return null;
    }
  }
  return activeCollectionKey;
}

export function isSafeRecentCoverUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  return /^https?:\/\//i.test(url) || url.startsWith('/') || url.startsWith('data:image/');
}

export function getRecentGridLayout(count: number): RecentGridLayout {
  if (count <= 0) return 'empty';
  if (count === 1) return 'single';
  if (count === 2) return 'pair';
  if (count === 3) return 'trio';
  return 'grid';
}

export function formatRecentCollectionMeta(entry: RecentCollectionEntry): string {
  const songLabel = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;

  if (entry.kind === 'playlist') {
    return typeof entry.trackCount === 'number' && entry.trackCount > 0
      ? `Playlist · ${songLabel(entry.trackCount)}`
      : 'Playlist';
  }

  if (entry.kind === 'album') {
    if (entry.subtitle?.trim()) return `Album · ${entry.subtitle.trim()}`;
    return typeof entry.trackCount === 'number' && entry.trackCount > 0
      ? `Album · ${songLabel(entry.trackCount)}`
      : 'Album';
  }

  if (entry.mixKind === 'discover-weekly') {
    return typeof entry.trackCount === 'number' && entry.trackCount > 0
      ? `Weekly Mix · ${songLabel(entry.trackCount)}`
      : 'Weekly Mix';
  }
  if (entry.mixKind === 'release-radar') return 'New Releases';
  if (entry.mixKind === 'radio-station') return 'Radio Station';
  if (entry.mixKind === 'daily-mix') {
    return typeof entry.trackCount === 'number' && entry.trackCount > 0
      ? `Daily Mix · ${songLabel(entry.trackCount)}`
      : 'Daily Mix';
  }

  return typeof entry.trackCount === 'number' && entry.trackCount > 0
    ? `Mix · ${songLabel(entry.trackCount)}`
    : 'Mix';
}

export function recordRecentCollection(
  existing: RecentCollectionEntry[],
  entry: Omit<RecentCollectionEntry, 'key' | 'playedAt'> & { playedAt?: number }
): RecentCollectionEntry[] {
  const cleanId = entry.id.trim();
  const cleanTitle = entry.title.trim();
  if (!cleanId || !cleanTitle) return existing;

  const key = makeRecentCollectionKey(entry.kind, cleanId);
  const safeCover = isSafeRecentCoverUrl(entry.coverUrl) ? entry.coverUrl : undefined;
  const safeArtwork: ArtworkVariant = {
    palette: entry.artwork?.palette ?? DEFAULT_ARTWORK.palette,
    motif: entry.artwork?.motif ?? DEFAULT_ARTWORK.motif,
    monogram: entry.artwork?.monogram ?? cleanTitle.slice(0, 2).toUpperCase(),
    imageUrl: isSafeRecentCoverUrl(entry.artwork?.imageUrl) ? entry.artwork.imageUrl : safeCover,
  };

  const nextEntry: RecentCollectionEntry = {
    key,
    id: cleanId,
    kind: entry.kind,
    title: cleanTitle,
    subtitle: entry.subtitle?.trim() || undefined,
    coverUrl: safeCover ?? safeArtwork.imageUrl,
    artwork: safeArtwork,
    trackCount:
      typeof entry.trackCount === 'number' && Number.isFinite(entry.trackCount)
        ? Math.max(0, Math.round(entry.trackCount))
        : undefined,
    playedAt: entry.playedAt ?? Date.now(),
    mixKind: entry.mixKind && VALID_MIX_KINDS.has(entry.mixKind) ? entry.mixKind : undefined,
    shortNumber: entry.shortNumber?.trim() || undefined,
    accentColor: entry.accentColor?.trim() || undefined,
    surfaceColor: entry.surfaceColor?.trim() || undefined,
  };

  return [nextEntry, ...existing.filter((item) => item.key !== key)].slice(
    0,
    MAX_STORED_RECENT_COLLECTIONS
  );
}

export function removeRecentCollection(
  existing: RecentCollectionEntry[],
  key: string
): RecentCollectionEntry[] {
  return existing.filter((item) => item.key !== key);
}

export function loadRecentCollections(): RecentCollectionEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_COLLECTIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: RecentCollectionEntry[] = [];
    for (const item of parsed) {
      if (
        !item ||
        typeof item.id !== 'string' ||
        typeof item.title !== 'string' ||
        (item.kind !== 'playlist' && item.kind !== 'mix')
      ) {
        continue;
      }
      const key = makeRecentCollectionKey(item.kind, item.id);
      if (seen.has(key)) continue;
      seen.add(key);
      const coverUrl = isSafeRecentCoverUrl(item.coverUrl) ? item.coverUrl : undefined;
      out.push({
        key,
        id: item.id,
        kind: item.kind,
        title: item.title,
        subtitle: typeof item.subtitle === 'string' ? item.subtitle : undefined,
        coverUrl,
        artwork: {
          palette:
            Array.isArray(item.artwork?.palette) && item.artwork.palette.length === 3
              ? (item.artwork.palette as [string, string, string])
              : DEFAULT_ARTWORK.palette,
          motif: item.artwork?.motif ?? DEFAULT_ARTWORK.motif,
          monogram:
            typeof item.artwork?.monogram === 'string'
              ? item.artwork.monogram
              : item.title.slice(0, 2).toUpperCase(),
          imageUrl: isSafeRecentCoverUrl(item.artwork?.imageUrl)
            ? item.artwork.imageUrl
            : coverUrl,
        },
        trackCount:
          typeof item.trackCount === 'number' && Number.isFinite(item.trackCount)
            ? Math.max(0, Math.round(item.trackCount))
            : undefined,
        playedAt: typeof item.playedAt === 'number' ? item.playedAt : 0,
        mixKind:
          typeof item.mixKind === 'string' && VALID_MIX_KINDS.has(item.mixKind as CuratedMixKind)
            ? (item.mixKind as CuratedMixKind)
            : undefined,
        shortNumber: typeof item.shortNumber === 'string' ? item.shortNumber : undefined,
        accentColor: typeof item.accentColor === 'string' ? item.accentColor : undefined,
        surfaceColor: typeof item.surfaceColor === 'string' ? item.surfaceColor : undefined,
      });
      if (out.length >= MAX_STORED_RECENT_COLLECTIONS) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function saveRecentCollections(entries: RecentCollectionEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      RECENT_COLLECTIONS_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_STORED_RECENT_COLLECTIONS))
    );
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Builds the ordered list of ONLY the user's genuinely recently opened or played
 * playlists, mixes, and albums (newest first).
 *
 * Strictly does NOT backfill with unvisited playlists or curated mixes—when the
 * user has no recent history, returns `[]` so the Home Recent section stays hidden.
 */
export function buildHomeRecentShortcuts(
  stored: RecentCollectionEntry[],
  playlists: Playlist[],
  curatedMixes: CuratedMixCard[],
  resolveMixCover: (mix: CuratedMixCard) => string | undefined,
  maxItems = MAX_HOME_RECENT_GRID
): RecentCollectionEntry[] {
  if (stored.length === 0 || maxItems <= 0) return [];

  const playlistById = new Map(playlists.map((p) => [p.id, p]));
  const mixById = new Map(curatedMixes.map((m) => [m.id, m]));
  const out: RecentCollectionEntry[] = [];
  const seenKeys = new Set<string>();
  const seenTitles = new Set<string>();

  const pushUnique = (entry: RecentCollectionEntry) => {
    const titleKey = entry.title.trim().toLowerCase();
    if (!entry.id || !titleKey || seenKeys.has(entry.key) || seenTitles.has(titleKey)) return;
    seenKeys.add(entry.key);
    seenTitles.add(titleKey);
    out.push(entry);
  };

  for (const item of stored) {
    if (out.length >= maxItems) break;
    if (item.kind === 'album') continue;
    if (item.kind === 'playlist') {
      const livePl = playlistById.get(item.id);
      if (!livePl) continue; // Playlist was deleted
      pushUnique({
        ...item,
        title: livePl.name,
        coverUrl: livePl.artwork?.imageUrl ?? item.coverUrl,
        artwork: livePl.artwork?.imageUrl ? livePl.artwork : item.artwork,
        trackCount: livePl.trackIds.length,
      });
      continue;
    }
    if (item.kind === 'mix') {
      const liveMix = mixById.get(item.id);
      if (liveMix) {
        const displayName =
          liveMix.kind === 'radio-station' ? `${liveMix.title} Radio` : liveMix.title;
        const resolvedCover = resolveMixCover(liveMix) ?? item.coverUrl ?? liveMix.artwork.imageUrl;
        pushUnique({
          ...item,
          title: displayName,
          subtitle: liveMix.subtitle,
          coverUrl: resolvedCover,
          artwork: resolvedCover ? { ...liveMix.artwork, imageUrl: resolvedCover } : liveMix.artwork,
          trackCount: liveMix.tracks.length || liveMix.targetCount || item.trackCount,
          mixKind: liveMix.kind,
          shortNumber: liveMix.shortNumber,
          accentColor: liveMix.accentColor,
          surfaceColor: liveMix.surfaceColor,
        });
      } else {
        pushUnique(item);
      }
      continue;
    }
    pushUnique(item);
  }

  return out.slice(0, maxItems);
}
