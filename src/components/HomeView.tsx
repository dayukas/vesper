import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Link2,
  Loader2,
  Pause,
  Play,
  Plus,
  Search,
  Shuffle,
  Sparkles,
} from 'lucide-react';
import type { NavRoute, Playlist, Track } from '../types/music';
import { theAudioDbService } from '../services/theAudioDbService';
import {
  expandMixToTarget,
  fetchRelatedArtistsPreview,
  getCachedMixEntry,
  getCachedStationRelated,
} from '../services/mixExpanderService';
import { filterTracksByMood, MOOD_TABS, type MoodId } from '../utils/mixGenerator';
import { formatDisplayArtist, formatDisplayTitle, formatTime, normalizeText } from '../utils/formatters';
import { splitArtistCredits } from '../utils/artistMatch';
import {
  fetchArtistPortrait,
  getCoreTrackKey,
  getUserShowcasePlaylists,
  hasRealUserMusic,
  isDemoSeedTrack,
  isJunkHomeTrack,
  isVideoThumbnailUrl,
} from '../utils/officialArtwork';
import {
  buildTasteProfile,
  formatPlaylistSpotlightSubtitle,
  getPersonalizedArtists,
  scoreTrackForTaste,
} from '../utils/taste';
import { buildCuratedHomeShelves, buildMixSubtitle, type CuratedMixCard, type MoreLikeShelfItem } from '../utils/discoveryEngine';
import type { PublicPlaylistDoc } from '../utils/communityPlaylist';
import { Artwork } from './Artwork';
import { ArtistLinks } from './ArtistLinks';
import {
  MadeForShelf,
  MiniCommunityShelf,
  MoreLikeArtistShelfSection,
  RecommendedStationsShelf,
  TopMixesShelf,
} from './DiscoveryShelves';
import { RecentPlaylistsGrid } from './RecentPlaylistsGrid';
import { ResilientCoverImg } from './ResilientCoverImg';
import { VESPER_RELOAD_COVERS_EVENT } from '../utils/artworkCandidates';
import {
  buildHomeRecentShortcuts,
  isCollectionActivelyPlaying,
  type RecentCollectionEntry,
} from '../utils/recentPlaylists';
import { isArtistBlocked, isTrackHidden, type VibeBoostEntry } from '../utils/playbackTools';
import { getPlaylistOfflineSummary, isTrackAvailableOffline } from '../utils/offline';
import {
  DEFAULT_HOME_SHELVES,
  normalizeHomeShelves,
  type HomeShelfConfig,
  type HomeShelfId,
} from '../utils/customization';

const POPULAR_ARTISTS = [
  'The Weeknd',
  'Daft Punk',
  'Tame Impala',
  'SZA',
  'Billie Eilish',
  'Frank Ocean',
  'Fred again..',
  'Drake',
];

export interface AutoMatchProgress {
  running: boolean;
  done: number;
  total: number;
}

interface HomeViewProps {
  tracks: Track[];
  playlists: Playlist[];
  recentIds: string[];
  likedTrackIds?: Set<string>;
  followedArtists?: string[];
  playCounts?: Record<string, number>;
  blockedTrackIds?: Set<string>;
  blockedTrackKeys?: ReadonlySet<string>;
  blockedArtistKeys?: Set<string>;
  vibeBoosts?: VibeBoostEntry[];
  userName?: string;
  loadingCuratedMixId?: string | null;
  onOpenCuratedMix?: (mix: CuratedMixCard, initialTracks: Track[]) => void;
  onMoreLikeThis?: (track: Track) => void;
  currentTrackId: string | null;
  isPlaying: boolean;
  liveStatus?: 'loading' | 'online' | 'offline';
  autoMatchProgress?: AutoMatchProgress;
  onAutoMatchAll?: () => void;
  onAddOnlineTracks?: (newTracks: Track[]) => void;
  onPlayTrack: (track: Track, contextTracks: Track[], contextLabel?: string) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[]) => void;
  onNavigate: (route: NavRoute) => void;
  onOpenSpotify: (track: Track) => void;
  effectiveOffline?: boolean;
  onNotifyOffline?: () => void;
  recentCollections?: RecentCollectionEntry[];
  activeCollectionKey?: string | null;
  onOpenRecentCollection?: (entry: RecentCollectionEntry, resolvedMix?: CuratedMixCard) => void;
  onPlayRecentCollection?: (entry: RecentCollectionEntry, resolvedMix?: CuratedMixCard) => void;
  onClearRecentCollections?: () => void;
  onRecordRecentMix?: (mix: CuratedMixCard, resolvedCover?: string) => void;
  onCreatePlaylist?: () => void;
  onOpenImportLink?: () => void;
  onOpenImportCsv?: () => void;
  communityPlaylists?: PublicPlaylistDoc[];
  communityLoading?: boolean;
  loadingCommunityId?: string | null;
  onOpenCommunityPlaylist?: (doc: PublicPlaylistDoc) => void;
  onPlayCommunityPlaylist?: (doc: PublicPlaylistDoc) => void;
  onOpenPublishCommunity?: () => void;
  onRefreshCommunity?: () => void;
  currentUserUid?: string | null;
  homeShelves?: HomeShelfConfig[];
}

function getArtistInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((part) => /[a-z0-9]/i.test(part));
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export const HomeView = memo(function HomeView({
  tracks,
  playlists,
  recentIds,
  likedTrackIds = new Set(),
  followedArtists = [],
  playCounts = {},
  blockedTrackIds,
  blockedTrackKeys,
  blockedArtistKeys,
  vibeBoosts = [],
  userName,
  loadingCuratedMixId = null,
  onOpenCuratedMix,
  onMoreLikeThis,
  currentTrackId,
  isPlaying,
  liveStatus = 'loading',
  autoMatchProgress,
  onAutoMatchAll,
  onAddOnlineTracks,
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onNavigate,
  effectiveOffline = false,
  onNotifyOffline,
  recentCollections = [],
  activeCollectionKey = null,
  onOpenRecentCollection,
  onPlayRecentCollection,
  onClearRecentCollections,
  onRecordRecentMix,
  onCreatePlaylist,
  onOpenImportLink,
  onOpenImportCsv,
  communityPlaylists = [],
  communityLoading = false,
  loadingCommunityId = null,
  onOpenCommunityPlaylist,
  onPlayCommunityPlaylist,
  onOpenPublishCommunity,
  onRefreshCommunity,
  currentUserUid = null,
  homeShelves,
}: HomeViewProps) {
  const openArtist = useCallback(
    (artistName: string) => onNavigate({ view: 'artist', artistName }),
    [onNavigate]
  );
  const [selectedMood, setSelectedMood] = useState<MoodId>('all');
  const [artistImages, setArtistImages] = useState<Record<string, string>>({});
  const [failedArtistImages, setFailedArtistImages] = useState<Record<string, boolean>>({});
  const [stationRelatedMap, setStationRelatedMap] = useState<Record<string, string[]>>({});
  const [stationRelatedTracksMap, setStationRelatedTracksMap] = useState<Record<string, Track[]>>({});
  const [heroPlaylistIdx, setHeroPlaylistIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [loadingLocalMixId, setLoadingLocalMixId] = useState<string | null>(null);
  const [curatedCacheVersion, setCuratedCacheVersion] = useState(0);
  const [portraitReloadNonce, setPortraitReloadNonce] = useState(0);
  const artistImagesRef = useRef<Record<string, string>>(artistImages);
  artistImagesRef.current = artistImages;
  const failedArtistImagesRef = useRef<Record<string, boolean>>(failedArtistImages);
  failedArtistImagesRef.current = failedArtistImages;
  const tracksRef = useRef<Track[]>(tracks);
  tracksRef.current = tracks;
  const relatedAttemptedRef = useRef<Set<string>>(new Set());
  const portraitAttemptedRef = useRef<Set<string>>(new Set());
  const portraitAbortRef = useRef<AbortController | null>(null);
  if (!portraitAbortRef.current) {
    portraitAbortRef.current = new AbortController();
  }

  useEffect(() => {
    const handleReloadCovers = () => {
      portraitAbortRef.current?.abort();
      portraitAbortRef.current = new AbortController();
      portraitAttemptedRef.current.clear();
      setFailedArtistImages({});
      setPortraitReloadNonce((n) => n + 1);
    };
    window.addEventListener(VESPER_RELOAD_COVERS_EVENT, handleReloadCovers);
    return () => {
      window.removeEventListener(VESPER_RELOAD_COVERS_EVENT, handleReloadCovers);
      portraitAbortRef.current?.abort();
    };
  }, []);

  const showcasePlaylists = useMemo(
    () => getUserShowcasePlaylists(playlists),
    [playlists]
  );

  useEffect(() => {
    if (showcasePlaylists.length === 0) {
      setHeroPlaylistIdx(0);
      return;
    }
    setHeroPlaylistIdx((prev) => (prev >= showcasePlaylists.length ? 0 : prev));
  }, [showcasePlaylists.length]);

  useEffect(() => {
    // Only auto-cycle when the user has MORE than one playlist
    if (showcasePlaylists.length <= 1 || heroPaused) return;
    const id = window.setInterval(() => {
      setHeroPlaylistIdx((prev) => (prev + 1) % showcasePlaylists.length);
    }, 6000);
    return () => window.clearInterval(id);
  }, [showcasePlaylists.length, heroPaused]);

  const tasteProfile = useMemo(
    () =>
      buildTasteProfile(
        tracks,
        likedTrackIds,
        recentIds,
        followedArtists,
        playlists,
        playCounts,
        vibeBoosts,
        blockedArtistKeys ?? new Set()
      ),
    [tracks, likedTrackIds, recentIds, followedArtists, playlists, playCounts, vibeBoosts, blockedArtistKeys]
  );

  const personalizedArtists = useMemo(() => {
    const allowedFallbacks = blockedArtistKeys
      ? POPULAR_ARTISTS.filter((a) => !isArtistBlocked(a, blockedArtistKeys))
      : POPULAR_ARTISTS;
    return getPersonalizedArtists(tasteProfile, allowedFallbacks, 6).filter(
      (a) => !(blockedArtistKeys && isArtistBlocked(a, blockedArtistKeys))
    );
  }, [tasteProfile, blockedArtistKeys]);

  useEffect(() => {
    const signal = portraitAbortRef.current?.signal;
    if (!signal || signal.aborted) return;
    const pending = personalizedArtists.filter(
      (name) =>
        Boolean(name) &&
        !artistImagesRef.current[name] &&
        !failedArtistImagesRef.current[name] &&
        !portraitAttemptedRef.current.has(name)
    );
    if (pending.length === 0) return;

    let cancelled = false;
    const runBatch = async () => {
      const BATCH_SIZE = 3;
      const BATCH_GAP_MS = 180;
      for (let i = 0; i < pending.length; i += BATCH_SIZE) {
        if (cancelled || signal.aborted) return;
        const batch = pending.slice(i, i + BATCH_SIZE);
        await Promise.all(
          batch.map(async (name) => {
            if (cancelled || signal.aborted || portraitAttemptedRef.current.has(name)) return;
            portraitAttemptedRef.current.add(name);
            const norm = normalizeText(name);
            try {
              // 1. Official Deezer artist portrait (highest hit rate for real global artists)
              const deezerUrl = await fetchArtistPortrait(name);
              if (cancelled || signal.aborted) {
                portraitAttemptedRef.current.delete(name);
                return;
              }
              if (deezerUrl) {
                setArtistImages((prev) => (prev[name] === deezerUrl ? prev : { ...prev, [name]: deezerUrl }));
                return;
              }
              // 2. Fallback to TheAudioDB
              const { artist } = await theAudioDbService.fetchArtistProfile(name, signal);
              if (cancelled || signal.aborted) {
                portraitAttemptedRef.current.delete(name);
                return;
              }
              const url = artist?.thumbUrl || artist?.fanartUrl;
              if (url) {
                setArtistImages((prev) => (prev[name] === url ? prev : { ...prev, [name]: url }));
                return;
              }
              // 3. Fallback to official square cover from one of the artist's own tracks
              const trackMatch = tracksRef.current.find(
                (t) =>
                  t.artwork?.imageUrl &&
                  !isVideoThumbnailUrl(t.artwork.imageUrl) &&
                  !isDemoSeedTrack(t) &&
                  normalizeText(formatDisplayArtist(t.artist)).includes(norm)
              );
              if (trackMatch?.artwork?.imageUrl) {
                setArtistImages((prev) =>
                  prev[name] === trackMatch.artwork.imageUrl
                    ? prev
                    : { ...prev, [name]: trackMatch.artwork.imageUrl! }
                );
              }
            } catch {
              portraitAttemptedRef.current.delete(name);
            }
          })
        );
        if (i + BATCH_SIZE < pending.length && !cancelled && !signal.aborted) {
          await new Promise<void>((resolve) => {
            const id = window.setTimeout(resolve, BATCH_GAP_MS);
            signal.addEventListener('abort', () => {
              window.clearTimeout(id);
              resolve();
            }, { once: true });
          });
        }
      }
    };
    void runBatch();
    return () => {
      cancelled = true;
    };
  }, [personalizedArtists, portraitReloadNonce]);

  const trackFallbackArtMap = useMemo(() => {
    const map = new Map<string, string>();
    const addFromList = (list: Track[]) => {
      for (const t of list) {
        if (!t.artwork?.imageUrl || isDemoSeedTrack(t)) continue;
        const primaryArtist = normalizeText(
          splitArtistCredits(formatDisplayArtist(t.artist))[0] || t.artist
        );
        if (!primaryArtist) continue;
        const existing = map.get(primaryArtist);
        // Prefer official square cover over video thumbnail
        if (!existing || (isVideoThumbnailUrl(existing) && !isVideoThumbnailUrl(t.artwork.imageUrl))) {
          map.set(primaryArtist, t.artwork.imageUrl);
        }
      }
    };
    addFromList(tracks);
    return map;
  }, [tracks]);

  const getResolvedArtistImage = useCallback(
    (name?: string): string | undefined => {
      if (!name) return undefined;
      const primary = artistImages[name];
      if (primary && !failedArtistImages[name] && !failedArtistImages[primary]) return primary;
      const norm = normalizeText(formatDisplayArtist(name));
      const fallback = trackFallbackArtMap.get(norm);
      if (fallback && fallback !== primary && !failedArtistImages[fallback]) return fallback;
      return undefined;
    },
    [artistImages, failedArtistImages, trackFallbackArtMap]
  );

  const baseCuratedShelves = useMemo(
    () =>
      buildCuratedHomeShelves({
        tracks,
        playlists,
        likedTrackIds,
        recentIds,
        followedArtists,
        playCounts,
        blockedTrackIds,
        blockedTrackKeys,
        blockedArtistKeys,
        tasteProfile,
        personalizedArtists,
      }),
    [
      tracks,
      playlists,
      likedTrackIds,
      recentIds,
      followedArtists,
      playCounts,
      blockedTrackIds,
      blockedTrackKeys,
      blockedArtistKeys,
      tasteProfile,
      personalizedArtists,
    ]
  );

  const curatedShelves = useMemo(() => {
    const overlayCached = (card: CuratedMixCard): CuratedMixCard => {
      const cached = getCachedMixEntry(card.id, card.refreshKey);
      const leadName = card.seedArtists[0] ?? card.title;
      const leadKey = normalizeText(leadName);
      const liveRelated =
        stationRelatedMap[leadKey] ?? getCachedStationRelated(leadName)?.relatedArtists;
      const featuredFromRelated =
        card.kind === 'radio-station'
          ? liveRelated && liveRelated.length > 0
            ? liveRelated.slice(0, 3)
            : undefined
          : card.kind === 'daily-mix'
          ? liveRelated && liveRelated.length > 0
            ? [leadName, ...liveRelated.slice(0, 2)]
            : undefined
          : undefined;

      if (!cached || cached.tracks.length === 0) {
        if (featuredFromRelated) {
          return {
            ...card,
            featuredArtists: featuredFromRelated,
            subtitle:
              card.kind === 'radio-station'
                ? buildMixSubtitle(featuredFromRelated, 'with')
                : buildMixSubtitle(featuredFromRelated, 'artists'),
          };
        }
        return card;
      }
      const featured =
        card.kind === 'radio-station'
          ? featuredFromRelated ??
            cached.relatedArtists.filter((a) => normalizeText(a) !== leadKey).slice(0, 3)
          : card.kind === 'daily-mix' && featuredFromRelated
          ? featuredFromRelated
          : cached.relatedArtists.length > 0
          ? cached.relatedArtists.slice(0, 3)
          : card.featuredArtists;
      const safeFeatured = featured.length > 0 ? featured : card.featuredArtists;
      const emptyIds = blockedTrackIds ?? new Set<string>();
      const emptyArtists = blockedArtistKeys ?? new Set<string>();
      const visibleCachedTracks = cached.tracks
        .filter((t) => !isTrackHidden(t, emptyIds, emptyArtists, blockedTrackKeys))
        .slice(0, card.targetCount);
      return {
        ...card,
        tracks: visibleCachedTracks,
        featuredArtists: safeFeatured,
        subtitle:
          card.kind === 'radio-station'
            ? buildMixSubtitle(safeFeatured, 'with')
            : card.kind === 'daily-mix'
            ? buildMixSubtitle(safeFeatured, 'artists')
            : card.subtitle,
      };
    };
    const emptyIds = blockedTrackIds ?? new Set<string>();
    const emptyArtists = blockedArtistKeys ?? new Set<string>();
    const moreLikeArtists = baseCuratedShelves.moreLikeArtists.map((shelf) => {
      const cachedRel = getCachedStationRelated(shelf.artistName);
      const livePeers = stationRelatedMap[shelf.artistKey] ?? cachedRel?.relatedArtists ?? [];
      const liveTracksRaw = stationRelatedTracksMap[shelf.artistKey] ?? cachedRel?.relatedTracks ?? [];
      const liveTracks = liveTracksRaw.filter(
        (t) =>
          t &&
          t.playable &&
          (t.durationSec ?? 0) <= 540 &&
          !isTrackHidden(t, emptyIds, emptyArtists, blockedTrackKeys)
      );
      const effectivePeers =
        livePeers.length > 0
          ? Array.from(new Set([...livePeers, ...shelf.relatedArtists])).slice(0, 6)
          : shelf.relatedArtists;
      const existingIds = new Set(shelf.allTracks.map((t) => t.id));
      const mergedTracks = [
        ...liveTracks.filter((t) => !existingIds.has(t.id)),
        ...shelf.allTracks.filter((t) => !isTrackHidden(t, emptyIds, emptyArtists, blockedTrackKeys)),
      ].slice(0, 50);

      if (livePeers.length === 0 && liveTracks.length === 0) return shelf;

      const updatedRadio = {
        ...shelf.radioMix,
        featuredArtists: effectivePeers.slice(0, 3),
        subtitle: buildMixSubtitle(effectivePeers.slice(0, 3), 'with'),
        tracks: mergedTracks,
      };
      const seenCore = new Set<string>();
      const seenTitle = new Set<string>();
      const trackCandidates: Track[] = [];
      const combinedCandidates = [
        ...liveTracks,
        ...shelf.items
          .filter((it): it is Extract<MoreLikeShelfItem, { kind: 'track' }> => it.kind === 'track')
          .map((it) => it.track),
      ];
      for (const tr of combinedCandidates) {
        if (!tr || !tr.playable || (tr.durationSec ?? 0) > 540) continue;
        const core = getCoreTrackKey(tr);
        const titleKey = normalizeText(
          formatDisplayTitle(tr.title, tr.artist).replace(/\([^)]*$/g, '').trim()
        );
        if (core !== '::' && seenCore.has(core)) continue;
        if (titleKey && titleKey.length >= 3 && seenTitle.has(titleKey)) continue;
        if (core !== '::') seenCore.add(core);
        if (titleKey) seenTitle.add(titleKey);
        trackCandidates.push(tr);
      }

      const usedCoversInRow = new Set<string>();
      if (trackCandidates[0]?.artwork?.imageUrl) usedCoversInRow.add(trackCandidates[0].artwork.imageUrl);
      if (trackCandidates[1]?.artwork?.imageUrl) usedCoversInRow.add(trackCandidates[1].artwork.imageUrl);

      const mixItems = shelf.items
        .filter((it): it is Extract<MoreLikeShelfItem, { kind: 'mix' }> => it.kind === 'mix')
        .map((it) => {
          if (it.mix.coverUrl && !usedCoversInRow.has(it.mix.coverUrl)) {
            usedCoversInRow.add(it.mix.coverUrl);
            return it;
          }
          const alt = mergedTracks.find((t) => t.artwork?.imageUrl && !usedCoversInRow.has(t.artwork.imageUrl));
          if (alt?.artwork?.imageUrl) {
            usedCoversInRow.add(alt.artwork.imageUrl);
            return { ...it, mix: { ...it.mix, coverUrl: alt.artwork.imageUrl } };
          }
          return it;
        });

      const nextItems: MoreLikeShelfItem[] = [];
      if (trackCandidates[0]) {
        nextItems.push({
          kind: 'track',
          id: `${shelf.id}-lt0-${trackCandidates[0].id}`,
          title: formatDisplayTitle(trackCandidates[0].title, trackCandidates[0].artist),
          subtitle: formatDisplayArtist(trackCandidates[0].artist),
          track: trackCandidates[0],
        });
      }
      if (mixItems[0]) nextItems.push(mixItems[0]);
      if (trackCandidates[1]) {
        nextItems.push({
          kind: 'track',
          id: `${shelf.id}-lt1-${trackCandidates[1].id}`,
          title: formatDisplayTitle(trackCandidates[1].title, trackCandidates[1].artist),
          subtitle: formatDisplayArtist(trackCandidates[1].artist),
          track: trackCandidates[1],
        });
      }
      nextItems.push({
        kind: 'radio',
        id: `${shelf.id}-radio`,
        title: `${shelf.artistName} Radio`,
        subtitle: updatedRadio.subtitle,
        mix: updatedRadio,
      });
      if (mixItems[1]) nextItems.push(mixItems[1]);
      effectivePeers.slice(0, 2).forEach((peerName, pIdx) => {
        nextItems.push({
          kind: 'artist',
          id: `${shelf.id}-la-${pIdx}-${normalizeText(peerName)}`,
          artistName: peerName,
          subtitle: 'Artist',
        });
      });
      trackCandidates.slice(2, 5).forEach((tr, tIdx) => {
        nextItems.push({
          kind: 'track',
          id: `${shelf.id}-ltx-${tIdx}-${tr.id}`,
          title: formatDisplayTitle(tr.title, tr.artist),
          subtitle: formatDisplayArtist(tr.artist),
          track: tr,
        });
      });

      return {
        ...shelf,
        relatedArtists: effectivePeers,
        radioMix: updatedRadio,
        items: nextItems,
        allTracks: mergedTracks,
      };
    });

    return {
      madeFor: baseCuratedShelves.madeFor.map(overlayCached),
      stations: baseCuratedShelves.stations.map(overlayCached),
      topMixes: baseCuratedShelves.topMixes.map(overlayCached),
      moreLikeArtists,
    };
    // curatedCacheVersion triggers refresh after quick-playing a newly expanded mix
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseCuratedShelves, stationRelatedMap, stationRelatedTracksMap, curatedCacheVersion, blockedTrackIds, blockedTrackKeys, blockedArtistKeys]);

  // Enrich Recommended Stations in throttled batches of 3 with real related artists + portraits
  useEffect(() => {
    if (effectiveOffline) return;
    const controller = new AbortController();
    const pendingArtists = curatedShelves.stations
      .map((s) => s.seedArtists[0] ?? s.title)
      .filter((name) => {
        const key = normalizeText(name);
        if (!key || relatedAttemptedRef.current.has(key)) return false;
        const cached = getCachedStationRelated(name);
        if (cached) {
          relatedAttemptedRef.current.add(key);
          setStationRelatedMap((prev) => (prev[key] ? prev : { ...prev, [key]: cached.relatedArtists }));
          if (cached.relatedTracks && cached.relatedTracks.length > 0) {
            setStationRelatedTracksMap((prev) =>
              prev[key] ? prev : { ...prev, [key]: cached.relatedTracks! }
            );
          }
          if (Object.keys(cached.portraitUpdates).length > 0) {
            setArtistImages((prev) => ({ ...cached.portraitUpdates, ...prev }));
          }
          return false;
        }
        return true;
      });

    if (pendingArtists.length === 0) return () => controller.abort();

    const run = async () => {
      const BATCH_SIZE = 3;
      for (let i = 0; i < pendingArtists.length; i += BATCH_SIZE) {
        if (controller.signal.aborted) break;
        const batch = pendingArtists.slice(i, i + BATCH_SIZE);
        batch.forEach((n) => relatedAttemptedRef.current.add(normalizeText(n)));
        const results = await Promise.allSettled(
          batch.map((artist) => fetchRelatedArtistsPreview(artist, controller.signal))
        );
        if (controller.signal.aborted) break;
        const relatedUpdates: Record<string, string[]> = {};
        const trackUpdates: Record<string, Track[]> = {};
        const portraitUpdates: Record<string, string> = {};
        results.forEach((res, idx) => {
          if (res.status !== 'fulfilled') return;
          const artistKey = normalizeText(batch[idx]);
          if (res.value.relatedArtists.length > 0) {
            relatedUpdates[artistKey] = res.value.relatedArtists;
          }
          if (res.value.relatedTracks && res.value.relatedTracks.length > 0) {
            trackUpdates[artistKey] = res.value.relatedTracks;
          }
          Object.assign(portraitUpdates, res.value.portraitUpdates);
        });
        if (Object.keys(relatedUpdates).length > 0) {
          setStationRelatedMap((prev) => ({ ...prev, ...relatedUpdates }));
        }
        if (Object.keys(trackUpdates).length > 0) {
          setStationRelatedTracksMap((prev) => ({ ...prev, ...trackUpdates }));
        }
        if (Object.keys(portraitUpdates).length > 0) {
          setArtistImages((prev) => {
            let changed = false;
            const next = { ...prev };
            for (const [k, v] of Object.entries(portraitUpdates)) {
              if (!next[k] && v) {
                next[k] = v;
                changed = true;
              }
            }
            return changed ? next : prev;
          });
        }
      }
    };
    void run();

    return () => {
      controller.abort();
    };
  }, [curatedShelves.stations.length, effectiveOffline]);

  // Prefetch artist portraits for all curated shelf cards (Made For, Recommended Stations, Top Mixes)
  useEffect(() => {
    if (effectiveOffline) return;
    const signal = portraitAbortRef.current?.signal;
    if (!signal || signal.aborted) return;
    const names = new Set<string>();
    const allCards = [
      ...curatedShelves.madeFor,
      ...curatedShelves.stations,
      ...curatedShelves.topMixes,
    ];
    for (const card of allCards) {
      card.seedArtists.slice(0, 3).forEach((n) => names.add(n));
      card.featuredArtists.slice(0, 3).forEach((n) => names.add(n));
    }

    const pending = Array.from(names).filter(
      (artistName) =>
        Boolean(artistName) &&
        !artistImagesRef.current[artistName] &&
        !failedArtistImagesRef.current[artistName] &&
        !portraitAttemptedRef.current.has(artistName)
    );
    if (pending.length === 0) return;

    let cancelled = false;
    const runBatch = async () => {
      const BATCH_SIZE = 3;
      const BATCH_GAP_MS = 180;
      for (let i = 0; i < pending.length; i += BATCH_SIZE) {
        if (cancelled || signal.aborted) return;
        const batch = pending.slice(i, i + BATCH_SIZE);
        await Promise.all(
          batch.map(async (artistName) => {
            if (cancelled || signal.aborted || portraitAttemptedRef.current.has(artistName)) return;
            portraitAttemptedRef.current.add(artistName);
            try {
              const url = await fetchArtistPortrait(artistName);
              if (cancelled || signal.aborted) {
                portraitAttemptedRef.current.delete(artistName);
                return;
              }
              if (url) {
                setArtistImages((prev) => (prev[artistName] ? prev : { ...prev, [artistName]: url }));
                return;
              }
              const { artist } = await theAudioDbService.fetchArtistProfile(artistName, signal);
              if (cancelled || signal.aborted) {
                portraitAttemptedRef.current.delete(artistName);
                return;
              }
              const adbUrl = artist?.thumbUrl || artist?.fanartUrl;
              if (adbUrl) {
                setArtistImages((prev) => (prev[artistName] ? prev : { ...prev, [artistName]: adbUrl }));
              }
            } catch {
              portraitAttemptedRef.current.delete(artistName);
            }
          })
        );
        if (i + BATCH_SIZE < pending.length && !cancelled && !signal.aborted) {
          await new Promise<void>((resolve) => {
            const id = window.setTimeout(resolve, BATCH_GAP_MS);
            signal.addEventListener('abort', () => {
              window.clearTimeout(id);
              resolve();
            }, { once: true });
          });
        }
      }
    };
    void runBatch();
    return () => {
      cancelled = true;
    };
  }, [curatedShelves, effectiveOffline, portraitReloadNonce]);

  const handleOpenCuratedCard = useCallback(
    (mix: CuratedMixCard) => {
      if (onOpenCuratedMix) {
        onOpenCuratedMix(mix, mix.tracks);
        return;
      }
      const cover =
        mix.coverUrl ??
        (mix.seedArtists[0] ? getResolvedArtistImage(mix.seedArtists[0]) : undefined) ??
        mix.artwork.imageUrl;
      const mixPlaylist: Playlist = {
        id: mix.id,
        name: mix.kind === 'radio-station' ? `${mix.title} Radio` : mix.title,
        description: mix.description,
        trackIds: mix.tracks.map((t) => t.id),
        createdAt: new Date().toISOString().slice(0, 10),
        updatedAt: mix.updatedLabel,
        origin: 'curated',
        artwork: cover ? { ...mix.artwork, imageUrl: cover } : mix.artwork,
      };
      onNavigate({ view: 'mix', playlist: mixPlaylist, tracks: mix.tracks });
    },
    [onOpenCuratedMix, getResolvedArtistImage, onNavigate]
  );

  const handlePlayCuratedCard = useCallback(
    async (mix: CuratedMixCard) => {
      const displayName = mix.kind === 'radio-station' ? `${mix.title} Radio` : mix.title;
      const resolvedCover =
        mix.coverUrl ??
        (mix.seedArtists[0] ? getResolvedArtistImage(mix.seedArtists[0]) : undefined) ??
        mix.artwork.imageUrl;
      const mixIsActive = isCollectionActivelyPlaying({
        collectionKind: 'mix',
        collectionId: mix.id,
        activeCollectionKey,
        isPlaying,
      });
      if (mixIsActive) {
        onTogglePlay();
        return;
      }
      const emptyIds = blockedTrackIds ?? new Set<string>();
      const emptyArtists = blockedArtistKeys ?? new Set<string>();
      const existing = mix.tracks.filter(
        (t) =>
          t.playable &&
          (!effectiveOffline || isTrackAvailableOffline(t) || t.source === 'local') &&
          !isTrackHidden(t, emptyIds, emptyArtists, blockedTrackKeys)
      );
      if (existing.length > 0) {
        onRecordRecentMix?.(mix, resolvedCover);
        onAddOnlineTracks?.(existing);
        onPlayTrack(existing[0], existing, displayName);
        return;
      }
      if (effectiveOffline) {
        onNotifyOffline?.();
        return;
      }
      setLoadingLocalMixId(mix.id);
      try {
        const result = await expandMixToTarget(mix, tracks, {
          targetCount: mix.targetCount,
          excludeIds: mix.excludePlayed ? new Set([...likedTrackIds, ...recentIds.slice(0, 20)]) : undefined,
          blockedTrackIds,
          blockedArtistKeys,
        });
        if (result.tracks.length > 0) {
          setCuratedCacheVersion((v) => v + 1);
          onRecordRecentMix?.(mix, resolvedCover);
          onAddOnlineTracks?.(result.tracks);
          onPlayTrack(result.tracks[0], result.tracks, displayName);
        }
      } finally {
        setLoadingLocalMixId((prev) => (prev === mix.id ? null : prev));
      }
    },
    [
      tracks,
      likedTrackIds,
      recentIds,
      blockedTrackIds,
      blockedTrackKeys,
      blockedArtistKeys,
      activeCollectionKey,
      isPlaying,
      effectiveOffline,
      onNotifyOffline,
      onTogglePlay,
      onAddOnlineTracks,
      onPlayTrack,
      getResolvedArtistImage,
      onRecordRecentMix,
    ]
  );

  const getArtistImageForShelf = useCallback(
    (name: string) => getResolvedArtistImage(name) ?? null,
    [getResolvedArtistImage]
  );
  const handleArtistImageError = useCallback((name: string, failedUrl?: string) => {
    setFailedArtistImages((prev) => {
      if (failedUrl) {
        if (prev[failedUrl]) return prev;
        return { ...prev, [failedUrl]: true };
      }
      if (prev[name]) return prev;
      return { ...prev, [name]: true };
    });
  }, []);

  // Candidate pool uses the persisted catalog directly
  const mergedTracks = tracks;

  // Hide fictional demo tracks once the user has real music so Home feels authentic
  const useRealOnly = useMemo(
    () => hasRealUserMusic(mergedTracks, likedTrackIds, recentIds),
    [mergedTracks, likedTrackIds, recentIds]
  );

  const cleanTracks = useMemo(() => {
    const emptyIds = blockedTrackIds ?? new Set<string>();
    const emptyArtists = blockedArtistKeys ?? new Set<string>();
    return mergedTracks.filter(
      (t) =>
        t.source !== 'radio' &&
        !isJunkHomeTrack(t) &&
        !isTrackHidden(t, emptyIds, emptyArtists, blockedTrackKeys) &&
        (!useRealOnly || !isDemoSeedTrack(t))
    );
  }, [mergedTracks, useRealOnly, blockedTrackIds, blockedTrackKeys, blockedArtistKeys]);

  // Unified prioritized playable pool (never exposing provider names on Home)
  const playableCatalog = useMemo(() => {
    const pool = cleanTracks.length > 0 ? cleanTracks : mergedTracks;
    const ytFull = pool.filter((t) => t.playable && t.source === 'youtube' && Boolean(t.youtubeVideoId));
    const fullStreams = pool.filter(
      (t) =>
        t.playable &&
        (t.source === 'audius' ||
          t.source === 'hearthis' ||
          t.source === 'jamendo' ||
          t.source === 'openverse' ||
          t.source === 'ccmixter' ||
          t.source === 'fma' ||
          t.source === 'archive') &&
        Boolean(t.streamUrl)
    );
    const localPlayable = pool.filter((t) => t.playable && t.source === 'local');
    const previews = pool.filter((t) => t.playable && Boolean(t.streamUrl) && (t.isPreview || t.source === 'deezer'));
    const combined = [...ytFull, ...fullStreams, ...localPlayable, ...previews];
    const ranked = tasteProfile.hasSignal
      ? [...combined].sort(
          (a, b) =>
            scoreTrackForTaste(b, tasteProfile, likedTrackIds, recentIds, playCounts) -
            scoreTrackForTaste(a, tasteProfile, likedTrackIds, recentIds, playCounts)
        )
      : combined;

    // Deduplicate core song keys so remixes/duplicates never pile up on Home
    const out: Track[] = [];
    const seenCore = new Set<string>();
    for (const t of ranked) {
      const ck = getCoreTrackKey(t);
      if (ck !== '::' && seenCore.has(ck)) continue;
      if (ck !== '::') seenCore.add(ck);
      out.push(t);
    }
    return out;
  }, [cleanTracks, mergedTracks, tasteProfile, likedTrackIds, recentIds, playCounts]);

  const trackById = useMemo(() => new Map(mergedTracks.map((t) => [t.id, t])), [mergedTracks]);

  const allCuratedMixes = useMemo(
    () => [
      ...curatedShelves.madeFor,
      ...curatedShelves.topMixes,
      ...curatedShelves.stations,
    ],
    [curatedShelves]
  );

  const curatedMixById = useMemo(
    () => new Map(allCuratedMixes.map((m) => [m.id, m])),
    [allCuratedMixes]
  );

  const homeRecentShortcuts = useMemo(() => {
    const usedCovers = new Set<string>();
    return buildHomeRecentShortcuts(
      recentCollections,
      playlists,
      allCuratedMixes,
      (mix) => {
        // Discover Weekly renders its bespoke geometric crimson cover directly in RecentCoverThumb
        if (mix.kind === 'discover-weekly') {
          return mix.coverUrl ?? mix.artwork.imageUrl;
        }
        if (mix.coverUrl && !usedCovers.has(mix.coverUrl)) {
          usedCovers.add(mix.coverUrl);
          return mix.coverUrl;
        }
        for (const artist of mix.seedArtists) {
          const portrait = getResolvedArtistImage(artist);
          if (portrait && !usedCovers.has(portrait)) {
            usedCovers.add(portrait);
            return portrait;
          }
        }
        return mix.coverUrl ?? mix.artwork.imageUrl;
      },
      8
    );
  }, [recentCollections, playlists, allCuratedMixes, getResolvedArtistImage]);

  const handleOpenShortcut = useCallback(
    (entry: RecentCollectionEntry) => {
      const liveMix = entry.kind === 'mix' ? curatedMixById.get(entry.id) : undefined;
      if (onOpenRecentCollection) {
        onOpenRecentCollection(entry, liveMix);
        return;
      }
      if (entry.kind === 'playlist') {
        onNavigate({ view: 'playlist', playlistId: entry.id });
        return;
      }
      if (liveMix) {
        handleOpenCuratedCard(liveMix);
      }
    },
    [curatedMixById, onOpenRecentCollection, onNavigate, handleOpenCuratedCard]
  );

  const handlePlayShortcut = useCallback(
    (entry: RecentCollectionEntry) => {
      const liveMix = entry.kind === 'mix' ? curatedMixById.get(entry.id) : undefined;
      if (onPlayRecentCollection) {
        onPlayRecentCollection(entry, liveMix);
        return;
      }
      if (entry.kind === 'playlist') {
        const pl = playlists.find((p) => p.id === entry.id);
        if (!pl) return;
        const emptyIds = blockedTrackIds ?? new Set<string>();
        const emptyArtists = blockedArtistKeys ?? new Set<string>();
        const plTracks = pl.trackIds
          .map((id) => trackById.get(id))
          .filter(
            (t): t is Track =>
              Boolean(t && t.playable && !isTrackHidden(t, emptyIds, emptyArtists, blockedTrackKeys))
          );
        if (plTracks.length > 0) {
          onPlayTrack(plTracks[0], plTracks, pl.name);
        } else {
          onNavigate({ view: 'playlist', playlistId: pl.id });
        }
        return;
      }
      if (liveMix) {
        void handlePlayCuratedCard(liveMix);
      }
    },
    [
      curatedMixById,
      onPlayRecentCollection,
      playlists,
      trackById,
      blockedTrackIds,
      blockedTrackKeys,
      blockedArtistKeys,
      onPlayTrack,
      onNavigate,
      handlePlayCuratedCard,
    ]
  );

  // Unified "Trending Now" shelf blending top taste-aligned full tracks & global releases
  const trendingTracks = useMemo(() => {
    const exclude = new Set<string>();
    const excludeCores = new Set<string>();
    const out: Track[] = [];
    for (const t of playableCatalog) {
      if (exclude.has(t.id)) continue;
      const ck = getCoreTrackKey(t);
      if (ck !== '::' && excludeCores.has(ck)) continue;
      exclude.add(t.id);
      if (ck !== '::') excludeCores.add(ck);
      out.push(t);
      if (out.length >= 8) break;
    }
    return out;
  }, [playableCatalog]);

  const moodTracks = useMemo(() => {
    const pool = cleanTracks.length > 0 ? cleanTracks : mergedTracks;
    const filtered = filterTracksByMood(pool, selectedMood);
    const ranked = tasteProfile.hasSignal
      ? [...filtered].sort(
          (a, b) =>
            scoreTrackForTaste(b, tasteProfile, likedTrackIds, recentIds, playCounts) -
            scoreTrackForTaste(a, tasteProfile, likedTrackIds, recentIds, playCounts)
        )
      : filtered;
    const out: Track[] = [];
    const deferred: Track[] = [];
    const seenCore = new Set<string>();
    const artistCounts = new Map<string, number>();
    for (const t of ranked) {
      const ck = getCoreTrackKey(t);
      if (ck !== '::' && seenCore.has(ck)) continue;
      if (ck !== '::') seenCore.add(ck);
      const primaryArtist = normalizeText(
        splitArtistCredits(formatDisplayArtist(t.artist))[0] || t.artist
      );
      const count = artistCounts.get(primaryArtist) ?? 0;
      if (count >= 1) {
        deferred.push(t);
        continue;
      }
      artistCounts.set(primaryArtist, count + 1);
      out.push(t);
      if (out.length >= 8) return out;
    }
    for (const t of deferred) {
      out.push(t);
      if (out.length >= 8) break;
    }
    return out;
  }, [cleanTracks, mergedTracks, selectedMood, tasteProfile, likedTrackIds, recentIds, playCounts]);

  const unmatchedTracks = useMemo(
    () => tracks.filter((t) => !t.playable && t.source === 'imported'),
    [tracks]
  );

  const matchingBusy = Boolean(autoMatchProgress?.running);

  const activeSpotlightPlaylist =
    showcasePlaylists.length > 0
      ? showcasePlaylists[heroPlaylistIdx % showcasePlaylists.length]
      : null;

  const activeSpotlightTracks = useMemo(() => {
    if (!activeSpotlightPlaylist) return [];
    return activeSpotlightPlaylist.trackIds
      .map((id) => trackById.get(id))
      .filter((t): t is Track => Boolean(t));
  }, [activeSpotlightPlaylist, trackById]);

  const activeSpotlightPlayable = useMemo(
    () => activeSpotlightTracks.filter((t) => t.playable),
    [activeSpotlightTracks]
  );

  const activeSpotlightCoverUrl = useMemo(() => {
    if (!activeSpotlightPlaylist) return null;
    if (activeSpotlightPlaylist.artwork?.imageUrl) return activeSpotlightPlaylist.artwork.imageUrl;
    const official = activeSpotlightTracks.find(
      (t) => t.artwork?.imageUrl && !isVideoThumbnailUrl(t.artwork.imageUrl)
    );
    return official?.artwork?.imageUrl ?? activeSpotlightTracks.find((t) => t.artwork?.imageUrl)?.artwork?.imageUrl ?? null;
  }, [activeSpotlightPlaylist, activeSpotlightTracks]);

  const activeSpotlightDurationSec = useMemo(
    () => activeSpotlightTracks.reduce((sum, t) => sum + (t.durationSec || 0), 0),
    [activeSpotlightTracks]
  );

  const activeSpotlightPlaying = Boolean(
    activeSpotlightPlaylist &&
      isCollectionActivelyPlaying({
        collectionKind: 'playlist',
        collectionId: activeSpotlightPlaylist.id,
        activeCollectionKey,
        isPlaying,
      })
  );

  const activeSpotlightSubtitle = useMemo(() => {
    if (!activeSpotlightPlaylist) return '';
    return formatPlaylistSpotlightSubtitle(
      activeSpotlightPlaylist,
      activeSpotlightTracks.length,
      activeSpotlightPlayable.length
    );
  }, [activeSpotlightPlaylist, activeSpotlightTracks.length, activeSpotlightPlayable.length]);

  const activeSpotlightOffline = useMemo(() => {
    if (!activeSpotlightPlaylist) return null;
    return getPlaylistOfflineSummary(activeSpotlightPlaylist.trackIds, trackById);
  }, [activeSpotlightPlaylist, trackById]);

  const orderedShelves = useMemo(
    () => (homeShelves ? normalizeHomeShelves(homeShelves) : [...DEFAULT_HOME_SHELVES]),
    [homeShelves]
  );

  const spotlightSection = activeSpotlightPlaylist ? (
        <section
          aria-label="Your playlists spotlight"
          onClick={() => onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id })}
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          onFocusCapture={() => setHeroPaused(true)}
          onBlurCapture={() => setHeroPaused(false)}
          className="vesper-spotlight-card group relative -mx-4 cursor-pointer overflow-hidden px-4 pt-5 pb-6 sm:-mx-5 sm:px-5 sm:pt-6 sm:pb-6 xl:-mx-6 xl:px-6"
        >
          {/* Soft atmospheric wash from playlist cover bleeding cleanly into #070709 */}
          {activeSpotlightCoverUrl && (
            <div className="vesper-spotlight-bleed pointer-events-none absolute inset-0 overflow-hidden opacity-25" aria-hidden="true">
              <ResilientCoverImg
                key={activeSpotlightPlaylist.id}
                src={activeSpotlightCoverUrl}
                alt=""
                decorative
                priority
                targetPx={160}
                className="h-full w-full scale-110 object-cover object-center blur-2xl transform-gpu"
              />
            </div>
          )}
          <div
            className="vesper-home-hero-glow pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 70% 80% at 18% 25%, rgba(var(--vesper-ambient-rgb, 208, 24, 64), 0.22) 0%, transparent 65%), linear-gradient(180deg, rgba(7,7,9,0.28) 0%, rgba(7,7,9,0.62) 60%, #070709 100%)',
            }}
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-white/[0.08] to-transparent"
            aria-hidden="true"
          />

          {/* Discrete corner switcher only when 2+ playlists exist */}
          {showcasePlaylists.length > 1 && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative z-20 mb-4 flex items-center justify-end gap-2 sm:absolute sm:top-6 sm:right-5 sm:mb-0 xl:right-6"
            >
              <span className="font-mono text-[11px] text-[#B8B8C0]/75 tabular-nums">
                {heroPlaylistIdx + 1} / {showcasePlaylists.length}
              </span>
              <div className="flex items-center gap-1" role="group" aria-label="Switch featured playlist">
                <button
                  type="button"
                  aria-label="Previous playlist"
                  onClick={(e) => {
                    e.stopPropagation();
                    setHeroPlaylistIdx(
                      (prev) => (prev - 1 + showcasePlaylists.length) % showcasePlaylists.length
                    );
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.07] text-[#FCFCFC]/85 transition-colors hover:bg-white/[0.14] hover:text-[#FCFCFC]"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Next playlist"
                  onClick={(e) => {
                    e.stopPropagation();
                    setHeroPlaylistIdx((prev) => (prev + 1) % showcasePlaylists.length);
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.07] text-[#FCFCFC]/85 transition-colors hover:bg-white/[0.14] hover:text-[#FCFCFC]"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          <div
            key={`slide-${activeSpotlightPlaylist.id}`}
            className="vesper-view-enter relative z-10 flex flex-col gap-4 sm:flex-row sm:items-end sm:gap-5"
          >
            {/* Left-anchored album sleeve framing (keeps light or detailed covers looking deliberate and grounded) */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id });
              }}
              aria-label={`Open ${activeSpotlightPlaylist.name}`}
              className="group/cover relative h-[112px] w-[112px] shrink-0 overflow-hidden rounded-lg bg-[#111116] ring-1 ring-white/[0.12] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.9)] transition-transform duration-300 hover:scale-[1.02] sm:h-[132px] sm:w-[132px] lg:h-[140px] lg:w-[140px]"
            >
              <Artwork
                artwork={
                  activeSpotlightCoverUrl
                    ? { ...activeSpotlightPlaylist.artwork, imageUrl: activeSpotlightCoverUrl }
                    : activeSpotlightPlaylist.artwork
                }
                alt={activeSpotlightPlaylist.name}
                sizeClass="h-full w-full"
                roundedClass="rounded-xl"
                priority
                targetPx={544}
              />
            </button>

            <div className="min-w-0 flex-1 sm:pb-1">
              <p className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-medium text-[#B8B8C0]">
                <span className="text-[#F06078]">
                  {activeSpotlightPlaylist.origin === 'spotify_link'
                    ? 'Spotify Import'
                    : activeSpotlightPlaylist.origin === 'exportify'
                    ? 'Imported Playlist'
                    : 'Your Playlist'}
                </span>
                <span className="text-[#565660]" aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {activeSpotlightPlaylist.trackIds.length}{' '}
                  {activeSpotlightPlaylist.trackIds.length === 1 ? 'song' : 'songs'}
                </span>
                {activeSpotlightDurationSec > 0 && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span className="font-mono text-[12px] tabular-nums">{formatTime(activeSpotlightDurationSec)}</span>
                  </>
                )}
                {activeSpotlightOffline?.status === 'full' && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-medium text-[#70d69c]">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Offline</span>
                    </span>
                  </>
                )}
                {activeSpotlightOffline?.status === 'partial' && (
                  <>
                    <span className="text-[#565660]" aria-hidden="true">·</span>
                    <span className="text-[#70d69c] tabular-nums">
                      {activeSpotlightOffline.availableOfflineCount}/{activeSpotlightOffline.totalCount} offline
                    </span>
                  </>
                )}
              </p>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id });
                }}
                className="block max-w-full text-left focus-visible:outline-2 focus-visible:outline-[#F06078]"
              >
                <h1 className="line-clamp-2 max-w-[22ch] text-balance font-display text-[clamp(1.5rem,2.4vw,2.15rem)] leading-[1.08] font-bold tracking-[-0.03em] text-[#FCFCFC] transition-colors group-hover:text-[#F06078]">
                  {activeSpotlightPlaylist.name}
                </h1>
              </button>

              {activeSpotlightTracks.length > 0 ? (
                <p className="mt-2 line-clamp-1 max-w-[58ch] text-[13.5px] text-[#9c9ca8]">
                  <span className="text-[#c8c8d2]">
                    {activeSpotlightTracks.slice(0, 3).map((t, sIdx) => (
                      <span key={t.id}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPlayTrack(
                              t,
                              activeSpotlightPlayable.length > 0 ? activeSpotlightPlayable : activeSpotlightTracks,
                              activeSpotlightPlaylist.name
                            );
                          }}
                          className="transition-colors hover:text-[#F06078] hover:underline"
                        >
                          {formatDisplayTitle(t.title, t.artist)}
                        </button>
                        {sIdx < Math.min(activeSpotlightTracks.length, 3) - 1 && (
                          <span className="text-[#6d6d7a]"> · </span>
                        )}
                      </span>
                    ))}
                  </span>
                  {activeSpotlightTracks.length > 3 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id });
                      }}
                      className="ml-1.5 text-[#7a7a88] transition-colors hover:text-[#FCFCFC] hover:underline"
                    >
                      +{activeSpotlightTracks.length - 3} more inside
                    </button>
                  )}
                </p>
              ) : (
                activeSpotlightSubtitle && (
                  <p className="mt-2 line-clamp-1 max-w-[52ch] text-[14px] text-[#9c9ca8]">
                    {activeSpotlightSubtitle}
                  </p>
                )
              )}

              <div className="mt-3.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={activeSpotlightTracks.length === 0}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (activeSpotlightTracks.length === 0) {
                      onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id });
                      return;
                    }
                    if (activeSpotlightPlaying) {
                      onTogglePlay();
                      return;
                    }
                    const first = activeSpotlightPlayable[0] ?? activeSpotlightTracks[0];
                    const queue = activeSpotlightPlayable.length > 0 ? activeSpotlightPlayable : activeSpotlightTracks;
                    onPlayTrack(first, queue, activeSpotlightPlaylist.name);
                  }}
                  className="vesper-crimson-glow inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-[#D01840] px-6 text-[13.5px] font-semibold text-[#FCFCFC] transition-all duration-150 hover:bg-[#F06078] hover:text-[#070709] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                >
                  {activeSpotlightPlaying ? (
                    <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                  )}
                  <span>{activeSpotlightPlaying ? 'Pause' : 'Play Now'}</span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (activeSpotlightPlayable.length > 1) {
                      onSmartShufflePlay(activeSpotlightPlayable);
                    } else if (activeSpotlightTracks.length > 0) {
                      const first = activeSpotlightPlayable[0] ?? activeSpotlightTracks[0];
                      onPlayTrack(first, activeSpotlightTracks, activeSpotlightPlaylist.name);
                    } else {
                      onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id });
                    }
                  }}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-white/[0.08] px-4.5 text-[13.5px] font-medium text-[#FCFCFC] backdrop-blur-md transition-colors hover:bg-white/[0.14] whitespace-nowrap"
                >
                  <Shuffle className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
                  <span>Shuffle</span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onNavigate({ view: 'playlist', playlistId: activeSpotlightPlaylist.id });
                  }}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.05] hover:text-[#FCFCFC] whitespace-nowrap"
                >
                  <span>View playlist</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </section>
      ) : (
        <section
          aria-label="Welcome"
          className="relative -mx-4 overflow-hidden px-4 pt-5 pb-6 sm:-mx-5 sm:px-5 sm:pt-6 sm:pb-6 xl:-mx-6 xl:px-6"
        >
          <div
            className="vesper-home-hero-glow pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 65% 85% at 15% 20%, rgba(208, 24, 64, 0.16) 0%, transparent 65%), linear-gradient(180deg, rgba(16,16,22,0.45) 0%, #070709 100%)',
            }}
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-white/[0.08] to-transparent"
            aria-hidden="true"
          />

          <div className="relative z-10 flex flex-col gap-3">
            <div>
              <p className="mb-1.5 text-[12.5px] font-medium text-[#F06078]">
                {userName ? `Welcome back, ${userName}` : 'Your Home'}
                {liveStatus === 'offline' && (
                  <span className="ml-2 text-[#70d69c]">· Offline</span>
                )}
              </p>
              <h1 className="font-display text-[clamp(1.4rem,2.2vw,1.9rem)] leading-[1.12] font-bold tracking-[-0.03em] text-[#FCFCFC]">
                Your playlists live here
              </h1>
              <p className="mt-1.5 max-w-[54ch] text-[13.5px] text-[#9c9ca8]">
                Create a playlist or import one from Spotify or CSV to spotlight it at the top of Home.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {onCreatePlaylist && (
                <button
                  type="button"
                  onClick={onCreatePlaylist}
                  className="vesper-crimson-glow inline-flex h-10 items-center gap-2 rounded-full bg-[#D01840] px-5 text-[13.5px] font-semibold text-[#FCFCFC] transition-all duration-150 hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Create Playlist</span>
                </button>
              )}
              {(onOpenImportLink || onOpenImportCsv) && (
                <button
                  type="button"
                  onClick={onOpenImportLink ?? onOpenImportCsv}
                  className="inline-flex h-10 items-center gap-2 rounded-full bg-white/[0.08] px-4.5 text-[13.5px] font-medium text-[#FCFCFC] backdrop-blur-md transition-colors hover:bg-white/[0.14] whitespace-nowrap"
                >
                  <Link2 className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
                  <span>Import Spotify / CSV</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate({ view: 'search', query: '' })}
                className="inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.05] hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Search Music</span>
              </button>
            </div>
          </div>
        </section>
      );

  const recentSection = (
      <RecentPlaylistsGrid
        entries={homeRecentShortcuts}
        activeKey={activeCollectionKey}
        isPlaying={isPlaying}
        loadingKey={
          (loadingCuratedMixId ?? loadingLocalMixId)
            ? `mix:${loadingCuratedMixId ?? loadingLocalMixId}`
            : null
        }
        onOpen={handleOpenShortcut}
        onPlay={handlePlayShortcut}
        onClear={onClearRecentCollections}
      />
  );

  const madeForSection = (
      <MadeForShelf
        id="heading-made-for"
        eyebrow="Made For"
        title={userName || 'You'}
        mixes={curatedShelves.madeFor}
        currentTrackId={currentTrackId}
        activeCollectionKey={activeCollectionKey}
        isPlaying={isPlaying}
        loadingMixId={loadingCuratedMixId ?? loadingLocalMixId}
        getArtistImage={getArtistImageForShelf}
        onArtistImageError={handleArtistImageError}
        onOpenMix={handleOpenCuratedCard}
        onPlayMix={(mix) => void handlePlayCuratedCard(mix)}
        onOpenArtist={openArtist}
      />
  );

  const communitySection =
      onOpenCommunityPlaylist && onPlayCommunityPlaylist && onOpenPublishCommunity ? (
        <MiniCommunityShelf
          id="heading-mini-community"
          items={communityPlaylists}
          loading={communityLoading}
          effectiveOffline={effectiveOffline}
          activeCollectionKey={activeCollectionKey}
          isPlaying={isPlaying}
          loadingPublicId={loadingCommunityId}
          tasteProfile={tasteProfile}
          currentUserUid={currentUserUid}
          onOpenPlaylist={onOpenCommunityPlaylist}
          onPlayPlaylist={onPlayCommunityPlaylist}
          onOpenPublish={onOpenPublishCommunity}
          onRefresh={onRefreshCommunity}
        />
      ) : null;

  const topMixesSection = (
      <TopMixesShelf
        id="heading-top-mixes"
        title="Your top mixes"
        mixes={curatedShelves.topMixes}
        currentTrackId={currentTrackId}
        activeCollectionKey={activeCollectionKey}
        isPlaying={isPlaying}
        loadingMixId={loadingCuratedMixId ?? loadingLocalMixId}
        getArtistImage={getArtistImageForShelf}
        onArtistImageError={handleArtistImageError}
        onOpenMix={handleOpenCuratedCard}
        onPlayMix={(mix) => void handlePlayCuratedCard(mix)}
        onOpenArtist={openArtist}
      />
  );

  const stationsSection = (
      <RecommendedStationsShelf
        id="heading-recommended-stations"
        eyebrow="Non-stop music based on your favorite songs and artists."
        title="Recommended Stations"
        mixes={curatedShelves.stations}
        currentTrackId={currentTrackId}
        activeCollectionKey={activeCollectionKey}
        isPlaying={isPlaying}
        loadingMixId={loadingCuratedMixId ?? loadingLocalMixId}
        getArtistImage={getArtistImageForShelf}
        onArtistImageError={handleArtistImageError}
        onOpenMix={handleOpenCuratedCard}
        onPlayMix={(mix) => void handlePlayCuratedCard(mix)}
        onOpenArtist={openArtist}
      />
  );

  const moreLikeSection = (
      <div className="space-y-6">
        {curatedShelves.moreLikeArtists.map((shelf) => (
          <MoreLikeArtistShelfSection
            key={shelf.id}
            shelf={shelf}
            currentTrackId={currentTrackId}
            activeCollectionKey={activeCollectionKey}
            isPlaying={isPlaying}
            loadingMixId={loadingCuratedMixId ?? loadingLocalMixId}
            getArtistImage={getArtistImageForShelf}
            onArtistImageError={handleArtistImageError}
            onOpenMix={handleOpenCuratedCard}
            onPlayMix={(mix) => void handlePlayCuratedCard(mix)}
            onPlayTrack={(track, ctx, label) => {
              onAddOnlineTracks?.([track, ...ctx.slice(0, 12)]);
              onPlayTrack(track, ctx, label);
            }}
            onTogglePlay={onTogglePlay}
            onOpenArtist={openArtist}
          />
        ))}
      </div>
  );

  const trendingSection = trendingTracks.length > 0 ? (
        <section aria-labelledby="heading-trending-now">
          <div className="mb-2.5 flex items-baseline justify-between">
            <h2 id="heading-trending-now" className="font-display text-[18.5px] font-bold tracking-tight text-[#FCFCFC]">
              Trending Now
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ view: 'explore' })}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#8a8a96] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <span>Explore all</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-x-6 gap-y-0.5 lg:grid-cols-2">
            {trendingTracks.slice(0, 6).map((track, idx) => {
              const isCurrent = currentTrackId === track.id;
              const active = isCurrent && isPlaying;
              const displayTitle = formatDisplayTitle(track.title, track.artist);
              const displayArtist = formatDisplayArtist(track.artist);
              return (
                <div
                  key={track.id}
                  className={`group flex items-center gap-3 rounded-lg px-2 py-2 transition-colors ${
                    isCurrent ? 'bg-[#1f1217]' : 'hover:bg-white/[0.045]'
                  }`}
                >
                  <span
                    className={`w-5 shrink-0 text-center font-mono text-[12px] tabular-nums ${
                      idx < 3 ? 'font-semibold text-[#F06078]' : 'text-[#6c6c78]'
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md bg-[#121218]">
                    <Artwork
                      artwork={track.artwork}
                      alt={displayTitle}
                      sizeClass="w-11 h-11"
                      roundedClass="rounded-md"
                    />
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, trendingTracks, 'Trending Now'))}
                      aria-label={active ? `Pause ${displayTitle}` : `Play ${displayTitle}`}
                      className={`absolute inset-0 flex items-center justify-center bg-black/55 text-[#FCFCFC] transition-opacity ${
                        active ? 'opacity-100' : 'opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100'
                      }`}
                    >
                      {active ? (
                        <Pause className="h-3.5 w-3.5 fill-current text-[#F06078]" aria-hidden="true" />
                      ) : (
                        <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, trendingTracks, 'Trending Now'))}
                      className={`block w-full truncate text-left text-[13.5px] font-semibold transition-colors hover:text-[#F06078] ${
                        isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                      }`}
                    >
                      {displayTitle}
                    </button>
                    <div className="block max-w-full truncate text-left text-[12px] text-[#7e7e8a]">
                      <ArtistLinks artist={track.artist} onOpenArtist={openArtist} />
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[11.5px] text-[#6e6e7a] tabular-nums">
                    {track.isPreview ? '0:30' : formatTime(track.durationSec)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      ) : null;

  const moodsSection = (
      <section aria-labelledby="heading-mood-browse">
        <div className="mb-2.5 flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.06]">
          <h2 id="heading-mood-browse" className="pb-2 font-display text-[18.5px] font-bold tracking-tight text-[#FCFCFC]">
            Moods
          </h2>
          <div className="no-scrollbar -mx-4 flex items-center gap-5 overflow-x-auto px-4 sm:mx-0 sm:px-0" role="tablist" aria-label="Filter tracks by mood">
            {MOOD_TABS.map((mood) => {
              const active = selectedMood === mood.id;
              return (
                <button
                  key={mood.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedMood(mood.id)}
                  className={`relative shrink-0 pb-2.5 text-[13px] font-medium transition-colors whitespace-nowrap ${
                    active ? 'text-[#FCFCFC]' : 'text-[#80808a] hover:text-[#FCFCFC]'
                  }`}
                >
                  {mood.label}
                  {active && (
                    <span
                      className="absolute right-0 bottom-[-1px] left-0 h-[2px] rounded-full bg-[#D01840]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
          {moodTracks.map((track) => {
            const isCurrent = currentTrackId === track.id;
            const active = isCurrent && isPlaying;
            return (
              <div
                key={track.id}
                className={`group flex items-center gap-3 rounded-lg p-2 transition-colors ${
                  isCurrent ? 'bg-[#1f1217]' : 'hover:bg-white/[0.045]'
                }`}
              >
                <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md">
                  <Artwork
                    artwork={track.artwork}
                    alt={track.title}
                    sizeClass="w-10 h-10"
                    roundedClass="rounded-md"
                  />
                  <button
                    type="button"
                    onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, moodTracks))}
                    aria-label={active ? `Pause ${track.title}` : `Play ${track.title}`}
                    className={`absolute inset-0 flex items-center justify-center bg-black/55 text-[#FCFCFC] transition-opacity ${
                      active
                        ? 'opacity-100'
                        : 'opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100'
                    }`}
                  >
                    {active ? (
                      <Pause className="h-3.5 w-3.5 fill-current text-[#F06078]" aria-hidden="true" />
                    ) : (
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => (isCurrent ? onTogglePlay() : onPlayTrack(track, moodTracks))}
                    className={`block w-full truncate text-left text-[13px] font-medium ${
                      isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                    }`}
                  >
                    {formatDisplayTitle(track.title, track.artist)}
                  </button>
                  <div className="block max-w-full truncate text-left text-[11.5px] text-[#7e7e8a]">
                    <ArtistLinks artist={track.artist} onOpenArtist={openArtist} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
  );

  const artistsSection = (
      <section aria-labelledby="heading-home-artists">
        <h2 id="heading-home-artists" className="mb-3 font-display text-[18.5px] font-bold tracking-tight text-[#FCFCFC]">
          {tasteProfile.hasSignal ? 'Your Artists' : 'Popular Artists'}
        </h2>
        <div className="grid grid-cols-3 gap-4 sm:grid-cols-6">
          {personalizedArtists.map((name, idx) => {
            const hues = [
              'from-[#3a1220] to-[#170c12]',
              'from-[#241432] to-[#100c18]',
              'from-[#1c2330] to-[#0e1118]',
              'from-[#381818] to-[#160e0e]',
            ];
            const imageUrl = getResolvedArtistImage(name);
            return (
              <button
                key={name}
                type="button"
                onClick={() => onNavigate({ view: 'artist', artistName: name })}
                className="group flex flex-col items-center text-center"
              >
                <div className="relative aspect-square w-full max-w-[136px] overflow-hidden rounded-full bg-[#14141b] ring-1 ring-white/[0.08] shadow-[0_12px_28px_-10px_rgba(0,0,0,0.75)] transition-transform duration-200 group-hover:scale-[1.04] group-hover:ring-[#F06078]/40">
                  {imageUrl ? (
                    <ResilientCoverImg
                      src={imageUrl}
                      alt={name}
                      targetPx={280}
                      onAllFailed={() => handleArtistImageError(name, imageUrl)}
                      className="h-full w-full object-cover object-top"
                      fallback={
                        <span
                          className={`flex h-full w-full items-center justify-center bg-gradient-to-br ${hues[idx % hues.length]} font-display text-[20px] font-semibold tracking-wide text-[#FCFCFC] group-hover:text-[#F06078]`}
                          aria-hidden="true"
                        >
                          {getArtistInitials(name)}
                        </span>
                      }
                    />
                  ) : (
                    <span
                      className={`flex h-full w-full items-center justify-center bg-gradient-to-br ${hues[idx % hues.length]} font-display text-[20px] font-semibold tracking-wide text-[#FCFCFC] group-hover:text-[#F06078]`}
                      aria-hidden="true"
                    >
                      {getArtistInitials(name)}
                    </span>
                  )}
                </div>
                <span className="mt-2.5 w-full truncate text-[13px] font-medium text-[#D0D0D8] transition-colors group-hover:text-[#FCFCFC]">
                  {name}
                </span>
              </button>
            );
          })}
        </div>
      </section>
  );

  const shelfNodeMap: Record<HomeShelfId, React.ReactNode> = {
    spotlight: spotlightSection,
    recent: recentSection,
    madeFor: madeForSection,
    community: communitySection,
    topMixes: topMixesSection,
    stations: stationsSection,
    moreLike: moreLikeSection,
    trending: trendingSection,
    moods: moodsSection,
    artists: artistsSection,
  };

  return (
    <div className="vesper-view-enter vesper-home-container mx-auto max-w-[1220px] min-w-0 space-y-6 overflow-x-clip px-4 pb-8 sm:px-5 sm:pb-10 xl:px-6">
      {orderedShelves.map((shelf) =>
        shelf.visible ? (
          <div key={shelf.id} data-home-shelf={shelf.id}>
            {shelfNodeMap[shelf.id]}
          </div>
        ) : null
      )}

      {/* Quiet single-line Unmatched banner (only when unmatched tracks exist) */}
      {unmatchedTracks.length > 0 && (
        <section
          aria-label="Unmatched tracks"
          className="flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.06] pt-6"
        >
          <div className="min-w-0">
            <p className="text-[14px] font-medium text-[#FCFCFC]">
              {unmatchedTracks.length} imported {unmatchedTracks.length === 1 ? 'track needs' : 'tracks need'} a playable match
            </p>
            <p className="mt-0.5 text-[12.5px] text-[#7e7e88]">
              Match them automatically against playable streams or review them manually in Library.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            {onAutoMatchAll && (
              <button
                type="button"
                disabled={matchingBusy}
                onClick={onAutoMatchAll}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-60 whitespace-nowrap"
              >
                {matchingBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {matchingBusy
                    ? `Matching ${autoMatchProgress?.done ?? 0}/${autoMatchProgress?.total ?? unmatchedTracks.length}…`
                    : 'Auto-Match All'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate({ view: 'library', sourceFilter: 'unmatched' })}
              className="inline-flex h-9 items-center rounded-full bg-white/[0.07] px-4 text-[12.5px] font-medium text-[#D8D8E0] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC] whitespace-nowrap"
            >
              Review
            </button>
          </div>
        </section>
      )}
    </div>
  );
});
