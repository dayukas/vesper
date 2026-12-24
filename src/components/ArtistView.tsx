import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowUpNarrowWide,
  Check,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Heart,
  Loader2,
  Pause,
  Play,
  Plus,
  Share2,
  Shuffle,
  X,
} from 'lucide-react';
import type { AlbumSummary, ArtistProfile, Playlist, Track } from '../types/music';
import { catalogSearchService } from '../services/catalogSearchService';
import { onlineStreamingService } from '../services/onlineStreamingService';
import { youtubeService } from '../services/youtubeService';
import { deezerService } from '../services/deezerService';
import { internetArchiveService } from '../services/internetArchiveService';
import { theAudioDbService } from '../services/theAudioDbService';
import { formatTime, normalizeText } from '../utils/formatters';
import {
  dedupeAndRankArtistTracks,
  filterAndDedupeArtistAlbums,
  isAudioDbArtistMatch,
  matchesArtistName,
  sortArtistTracksByMode,
} from '../utils/artistMatch';
import { Artwork } from './Artwork';
import { ArtistLinks } from './ArtistLinks';
import { ResilientCoverImg } from './ResilientCoverImg';
import { fetchArtistPortrait } from '../utils/officialArtwork';
import { getTrackFallbackArtworkUrl, reportBrokenTrackArtwork } from '../utils/artworkCandidates';
import { filterHiddenTracks, isArtistBlocked } from '../utils/playbackTools';

const FOLLOWED_ARTISTS_KEY = 'vesper_followed_artists_v1';

function readFollowedArtists(): Set<string> {
  try {
    const raw = localStorage.getItem(FOLLOWED_ARTISTS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function writeFollowedArtists(set: Set<string>): void {
  try {
    localStorage.setItem(FOLLOWED_ARTISTS_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // Ignore storage issues
  }
}

interface ArtistViewProps {
  artistName: string;
  catalog: Track[];
  playlists: Playlist[];
  likedTrackIds: Set<string>;
  currentTrackId: string | null;
  isPlaying: boolean;
  onBack: () => void;
  onOpenArtist?: (artistName: string) => void;
  onPlayTrack: (track: Track, contextTracks: Track[], contextLabel?: string) => void;
  onTogglePlay: () => void;
  onSmartShufflePlay: (contextTracks: Track[], contextLabel?: string) => void;
  onToggleLike: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onAddOnlineTracks: (newTracks: Track[]) => void;
  onOpenSpotify: (track: Track) => void;
  onLinkTrack?: (track: Track) => void;
  onShareTrack?: (track: Track) => void;
  onSaveTrackOffline?: (track: Track) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onDownloadTrackFile?: (track: Track) => void;
  onChooseDownloadSource?: (track: Track, mode?: 'offline' | 'file') => void;
  blockedTrackIds?: ReadonlySet<string>;
  blockedTrackKeys?: ReadonlySet<string>;
  blockedArtistKeys?: ReadonlySet<string>;
  onUnblockArtist?: (artistName: string) => void;
}

type ArtistCatalogView = 'popular' | 'all';
type ChronologicalOrder = 'recent' | 'oldest';

export function ArtistView({
  artistName,
  catalog,
  playlists,
  likedTrackIds,
  currentTrackId,
  isPlaying,
  onBack,
  onOpenArtist,
  onPlayTrack,
  onTogglePlay,
  onSmartShufflePlay,
  onToggleLike,
  onPlayNext,
  onAddToPlaylist,
  onAddOnlineTracks,
  onOpenSpotify,
  onShareTrack,
  onSaveTrackOffline,
  onRemoveOfflineTrack,
  onDownloadTrackFile,
  onChooseDownloadSource,
  blockedTrackIds,
  blockedTrackKeys,
  blockedArtistKeys,
  onUnblockArtist,
}: ArtistViewProps) {
  const [artistTracks, setArtistTracks] = useState<Track[]>([]);
  const [artistAlbums, setArtistAlbums] = useState<AlbumSummary[]>([]);
  const [artistProfile, setArtistProfile] = useState<ArtistProfile | null>(null);
  const [deezerPortrait, setDeezerPortrait] = useState<string | null>(null);
  const [bioExpanded, setBioExpanded] = useState(false);
  const [showAllTracks, setShowAllTracks] = useState(false);
  const [viewMode, setViewMode] = useState<ArtistCatalogView>('popular');
  const [chronOrder, setChronOrder] = useState<ChronologicalOrder>('recent');
  const [selectedAlbum, setSelectedAlbum] = useState<AlbumSummary | null>(null);
  const [releaseFilter, setReleaseFilter] = useState<'all' | 'albums' | 'singles'>('all');
  const [loadingAlbumId, setLoadingAlbumId] = useState<string | null>(null);
  const [albumTracksMap, setAlbumTracksMap] = useState<Record<string, Track[]>>({});
  const [menuTrackId, setMenuTrackId] = useState<string | null>(null);
  const [followedSet, setFollowedSet] = useState<Set<string>>(() => readFollowedArtists());
  const [loading, setLoading] = useState(true);
  const [offlineNote, setOfflineNote] = useState<string | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);
  const releasesRailRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLogoFailed(false);
  }, [artistName, artistProfile?.logoUrl]);

  const artistKey = normalizeText(artistName);
  const isFollowed = followedSet.has(artistKey);

  const toggleFollow = () => {
    setFollowedSet((prev) => {
      const next = new Set(prev);
      if (next.has(artistKey)) next.delete(artistKey);
      else next.add(artistKey);
      writeFollowedArtists(next);
      return next;
    });
  };

  useEffect(() => {
    const controller = new AbortController();
    const localMatches = catalog.filter(
      (t) => t.source !== 'radio' && !t.isLive && matchesArtistName(t.artist, artistName)
    );

    setLoading(true);
    setOfflineNote(null);
    setArtistProfile(null);
    setDeezerPortrait(null);
    setArtistTracks(localMatches);
    setArtistAlbums([]);
    setBioExpanded(false);
    setShowAllTracks(false);
    setViewMode('popular');
    setChronOrder('recent');
    setSelectedAlbum(null);
    setReleaseFilter('all');
    setLoadingAlbumId(null);
    setAlbumTracksMap({});
    setMenuTrackId(null);

    const run = async () => {
      try {
        // Fetch fast artist portrait asynchronously (non-blocking)
        fetchArtistPortrait(artistName)
          .then((portraitUrl) => {
            if (!controller.signal.aborted && portraitUrl) {
              setDeezerPortrait(portraitUrl);
            }
          })
          .catch(() => {
            // Fallback to AudioDB or release cover
          });

        // Kick off profile + streaming sources in parallel; use local + YouTube matches as seeds
        // so the full iTunes artist lookup (up to 200 songs & 100 releases) always picks the exact
        // right artist when multiple artists share the same name.
        const ytPromise = youtubeService.searchTracks(artistName, 40, controller.signal);
        const audioDbPromise = theAudioDbService.fetchArtistProfile(artistName, controller.signal);
        const audiusPromise = onlineStreamingService.searchAudiusTracks(artistName, 12, controller.signal);
        const jamendoPromise = onlineStreamingService.searchJamendoTracks(artistName, 10, controller.signal);
        const archivePromise = internetArchiveService.searchTracks(artistName, 8, controller.signal);
        const deezerPromise = deezerService.fetchArtistCatalog(artistName, controller.signal);

        const ytRes = await ytPromise;
        if (controller.signal.aborted) return;

        const seedTitles: string[] = [];
        for (const t of [...localMatches, ...ytRes.tracks]) {
          if (matchesArtistName(t.artist, artistName)) {
            if (t.title) seedTitles.push(t.title);
            if (t.album && !/^youtube music|single$/i.test(t.album.trim())) {
              seedTitles.push(t.album);
            }
          }
        }

        const [audioDbRes, audiusRes, jamendoRes, archiveRes, deezerRes, itunesRes] =
          await Promise.all([
            audioDbPromise,
            audiusPromise,
            jamendoPromise,
            archivePromise,
            deezerPromise,
            catalogSearchService.fetchArtistCatalog(artistName, controller.signal, {
              seedTitles: seedTitles.slice(0, 30),
            }),
          ]);
        if (controller.signal.aborted) return;

        if (audioDbRes.artist && isAudioDbArtistMatch(audioDbRes.artist.name, artistName)) {
          setArtistProfile(audioDbRes.artist);
        }

        const dedupedAlbums = filterAndDedupeArtistAlbums(
          [...deezerRes.albums, ...itunesRes.albums],
          artistName
        );
        setArtistAlbums(dedupedAlbums);

        const baseAlbumKey = (raw: string) =>
          normalizeText(raw.replace(/\s*[-–—(]\s*(?:single|ep|deluxe(?:\s+edition)?)\s*\)?$/i, '').trim());
        const albumMetaByKey = new Map<string, { year?: number; releaseDate?: string }>();
        for (const alb of dedupedAlbums) {
          if (!alb.year && !alb.releaseDate) continue;
          const exactKey = normalizeText(alb.title);
          const strippedKey = baseAlbumKey(alb.title);
          if (exactKey && !albumMetaByKey.has(exactKey)) {
            albumMetaByKey.set(exactKey, { year: alb.year, releaseDate: alb.releaseDate });
          }
          if (strippedKey && !albumMetaByKey.has(strippedKey)) {
            albumMetaByKey.set(strippedKey, { year: alb.year, releaseDate: alb.releaseDate });
          }
        }

        const rawCombined = [
          ...ytRes.tracks,
          ...audiusRes.tracks,
          ...jamendoRes.tracks,
          ...archiveRes.tracks,
          ...localMatches,
          ...deezerRes.tracks,
          ...itunesRes.tracks,
        ];

        const strictTracks = dedupeAndRankArtistTracks(rawCombined, artistName).map((t) => {
          const albRaw = t.album || '';
          const matchedMeta =
            albumMetaByKey.get(normalizeText(albRaw)) || albumMetaByKey.get(baseAlbumKey(albRaw));
          const nextYear = t.year && t.year > 1900 ? t.year : matchedMeta?.year;
          const nextDate = t.releaseDate || matchedMeta?.releaseDate;
          if (nextYear === t.year && nextDate === t.releaseDate) return t;
          return { ...t, year: nextYear, releaseDate: nextDate };
        });
        setArtistTracks(strictTracks);

        const onlineNew = strictTracks.filter(
          (t) => t.source !== 'local' && t.source !== 'imported'
        );
        if (onlineNew.length > 0) onAddOnlineTracks(onlineNew);

        if (
          !ytRes.online &&
          !audiusRes.online &&
          !jamendoRes.online &&
          !archiveRes.online &&
          !deezerRes.online &&
          !itunesRes.online
        ) {
          setOfflineNote('Offline or online catalogs unreachable — showing saved matches only.');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    void run();

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artistName]);

  const emptySet = useMemo(() => new Set<string>(), []);
  const activeBlockedTrackIds = blockedTrackIds ?? emptySet;
  const activeBlockedTrackKeys = blockedTrackKeys ?? emptySet;
  const activeBlockedArtistKeys = blockedArtistKeys ?? emptySet;
  const isCurrentArtistHidden = useMemo(
    () => isArtistBlocked(artistName, activeBlockedArtistKeys),
    [artistName, activeBlockedArtistKeys]
  );

  const playableTracks = useMemo(
    () =>
      filterHiddenTracks(
        artistTracks.filter((t) => t.playable),
        activeBlockedTrackIds,
        activeBlockedArtistKeys,
        activeBlockedTrackKeys
      ),
    [artistTracks, activeBlockedTrackIds, activeBlockedArtistKeys, activeBlockedTrackKeys]
  );

  const sortedAllTracks = useMemo(
    () => sortArtistTracksByMode(playableTracks, chronOrder),
    [playableTracks, chronOrder]
  );

  const activeSelectedAlbumTracks = useMemo(() => {
    if (!selectedAlbum) return null;
    const loaded = albumTracksMap[selectedAlbum.id];
    if (loaded && loaded.length > 0) {
      return filterHiddenTracks(
        loaded,
        activeBlockedTrackIds,
        activeBlockedArtistKeys,
        activeBlockedTrackKeys
      );
    }
    const key = normalizeText(selectedAlbum.title);
    const local = playableTracks.filter((t) => normalizeText(t.album) === key);
    return local;
  }, [
    selectedAlbum,
    albumTracksMap,
    playableTracks,
    activeBlockedTrackIds,
    activeBlockedArtistKeys,
    activeBlockedTrackKeys,
  ]);

  const displayTracks = useMemo(() => {
    if (selectedAlbum && activeSelectedAlbumTracks) return activeSelectedAlbumTracks;
    if (viewMode === 'all') return sortedAllTracks;
    return showAllTracks ? playableTracks.slice(0, 10) : playableTracks.slice(0, 5);
  }, [selectedAlbum, activeSelectedAlbumTracks, viewMode, sortedAllTracks, showAllTracks, playableTracks]);

  const canExpandPopular = !selectedAlbum && viewMode === 'popular' && playableTracks.length > 5;

  const handleOpenRelease = async (album: AlbumSummary) => {
    if (selectedAlbum?.id === album.id) {
      setSelectedAlbum(null);
      return;
    }
    setSelectedAlbum(album);
    setMenuTrackId(null);

    if (albumTracksMap[album.id]) return;

    const rawId = album.id.replace(/^(?:deezer|itunes)-alb-/, '');
    if (!rawId) return;

    setLoadingAlbumId(album.id);
    try {
      const res =
        album.source === 'deezer'
          ? await deezerService.fetchAlbumTracks(rawId)
          : album.source === 'itunes'
          ? await catalogSearchService.fetchItunesAlbumTracks(rawId)
          : null;

      if (res && res.tracks.length > 0) {
        const fetchedPlayable = res.tracks
          .map((item) => item.track)
          .filter((t): t is Track => Boolean(t && t.playable))
          .map((t) => ({
            ...t,
            year: t.year ?? res.year ?? album.year,
            album: t.album || album.title,
            artwork: t.artwork?.imageUrl
              ? t.artwork
              : {
                  ...t.artwork,
                  imageUrl: res.coverUrl || album.coverUrl,
                },
          }));
        if (fetchedPlayable.length > 0) {
          setAlbumTracksMap((prev) => ({ ...prev, [album.id]: fetchedPlayable }));
          onAddOnlineTracks(fetchedPlayable);
        }
      }
    } catch {
      // Fall back to album matches already in artistTracks
    } finally {
      setLoadingAlbumId((cur) => (cur === album.id ? null : cur));
    }
  };

  const scrollReleases = (direction: 'left' | 'right') => {
    const el = releasesRailRef.current;
    if (!el) return;
    el.scrollBy({ left: direction === 'right' ? 520 : -520, behavior: 'smooth' });
  };

  const likedByArtist = useMemo(
    () => artistTracks.filter((t) => likedTrackIds.has(t.id)),
    [artistTracks, likedTrackIds]
  );

  const filteredAlbums = useMemo(() => {
    if (releaseFilter === 'albums') {
      return artistAlbums.filter((a) => (a.trackCount ?? 0) >= 7 && !/\b-\s*single\b/i.test(a.title));
    }
    if (releaseFilter === 'singles') {
      return artistAlbums.filter((a) => (a.trackCount ?? 0) < 7 || /\b-\s*(?:single|ep)\b/i.test(a.title));
    }
    return artistAlbums;
  }, [artistAlbums, releaseFilter]);

  const isVerifiedArtistPhoto = Boolean(
    deezerPortrait && /(?:dzcdn\.net|deezer\.com|theaudiodb\.com)/i.test(deezerPortrait)
  );
  const heroArt =
    artistProfile?.thumbUrl ||
    (isVerifiedArtistPhoto ? deezerPortrait : undefined) ||
    artistAlbums.find((a) => a.coverUrl)?.coverUrl ||
    artistTracks.find((t) => t.artwork.imageUrl)?.artwork.imageUrl ||
    deezerPortrait ||
    undefined;
  const heroBanner = artistProfile?.bannerUrl || artistProfile?.fanartUrl || heroArt;
  const latestRelease = artistAlbums[0] ?? null;
  const heroActive = playableTracks.some((t) => t.id === currentTrackId) && isPlaying;
  const queueContextLabel = selectedAlbum
    ? `${artistName} · ${selectedAlbum.title}`
    : viewMode === 'all'
    ? `${artistName} · All Music`
    : `${artistName} · Popular`;

  const metaParts = [
    artistProfile?.genre || artistProfile?.style || null,
    artistProfile?.country || null,
    artistProfile?.formedYear ? `Since ${artistProfile.formedYear}` : null,
    !loading ? `${playableTracks.length} ${playableTracks.length === 1 ? 'track' : 'tracks'}` : null,
    !loading && artistAlbums.length > 0
      ? `${artistAlbums.length} ${artistAlbums.length === 1 ? 'release' : 'releases'}`
      : null,
  ].filter(Boolean);

  const queueSourceTracks =
    selectedAlbum && activeSelectedAlbumTracks && activeSelectedAlbumTracks.length > 0
      ? activeSelectedAlbumTracks
      : viewMode === 'all'
      ? sortedAllTracks
      : playableTracks;

  return (
    <div className="vesper-view-enter pb-16">
      {/* Upgraded Editorial Artist Hero */}
      <section className="relative overflow-hidden bg-[#0c0c12]">
        {heroBanner && (
          <>
            <div
              className={`pointer-events-none absolute inset-0 overflow-hidden ${
                artistProfile?.bannerUrl || artistProfile?.fanartUrl
                  ? 'opacity-45'
                  : 'opacity-35'
              }`}
              aria-hidden="true"
            >
              <ResilientCoverImg
                src={heroBanner}
                alt=""
                decorative
                priority
                targetPx={1000}
                className={`h-full w-full object-cover object-center ${
                  artistProfile?.bannerUrl || artistProfile?.fanartUrl
                    ? ''
                    : 'scale-125 blur-3xl saturate-125'
                }`}
              />
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'radial-gradient(900px 360px at 18% 35%, rgba(208,24,64,0.16) 0%, transparent 70%), linear-gradient(180deg, rgba(7,7,9,0.22) 0%, rgba(7,7,9,0.62) 60%, rgba(7,7,9,0.99) 100%)',
              }}
            />
          </>
        )}

        <div className="relative z-10 mx-auto flex min-h-[220px] max-w-[1220px] flex-col justify-between px-4 pt-4 pb-6 sm:min-h-[268px] sm:px-5 sm:pb-7 xl:px-6">
          <div className="flex items-center">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-full border border-white/[0.08] bg-black/45 px-3 text-[12.5px] font-medium text-[#E4E4E8] backdrop-blur-md transition-colors hover:border-white/[0.16] hover:bg-black/70 hover:text-[#FCFCFC]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back</span>
            </button>
          </div>

          <div className="mt-5 flex flex-col gap-5 sm:mt-8 sm:gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex items-center gap-3.5 sm:items-end sm:gap-6">
              {heroArt && (
                <div className="relative h-[88px] w-[88px] shrink-0 overflow-hidden rounded-full bg-[#181820] shadow-[0_20px_54px_rgba(0,0,0,0.65)] ring-1 ring-white/[0.14] sm:h-[156px] sm:w-[156px]">
                  <ResilientCoverImg
                    src={heroArt}
                    alt={artistName}
                    priority
                    targetPx={500}
                    className="h-full w-full object-cover"
                  />
                </div>
              )}

              <div className="min-w-0 flex-1 pb-1">
                <p className="mb-1 text-[11px] font-semibold tracking-[0.14em] text-[#F06078]/90 uppercase">
                  Artist
                </p>
                {artistProfile?.logoUrl && !logoFailed ? (
                  <div className="mb-1">
                    <ResilientCoverImg
                      src={artistProfile.logoUrl}
                      alt={artistName}
                      priority
                      targetPx={500}
                      onAllFailed={() => setLogoFailed(true)}
                      className="max-h-16 w-auto max-w-[320px] object-contain"
                    />
                    <h1 className="sr-only">{artistName}</h1>
                  </div>
                ) : (
                  <h1 className="text-balance font-display text-[clamp(1.85rem,6vw,4.15rem)] leading-[1.02] font-bold tracking-tight text-[#FCFCFC]">
                    {artistName}
                  </h1>
                )}
                <p className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13.5px] text-[#C8C8D0] tabular-nums">
                  {metaParts.length > 0 ? metaParts.join(' · ') : loading ? 'Loading artist catalog…' : 'Artist'}
                </p>
              </div>
            </div>

            {/* Latest Release Spotlight (fills right side cleanly with real artwork) */}
            {latestRelease && !loading && (
              <button
                type="button"
                onClick={() => void handleOpenRelease(latestRelease)}
                className="group hidden w-[290px] shrink-0 items-center gap-3.5 rounded-2xl border border-white/[0.1] bg-black/45 p-2.5 text-left backdrop-blur-md transition-all hover:border-[#F06078]/40 hover:bg-black/65 lg:flex"
              >
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-[#181820]">
                  {latestRelease.coverUrl ? (
                    <ResilientCoverImg
                      src={latestRelease.coverUrl}
                      alt={latestRelease.title}
                      targetPx={250}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[#70707c]">
                      <Disc3 className="h-6 w-6" aria-hidden="true" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1 pr-1">
                  <p className="text-[10.5px] font-semibold tracking-[0.12em] text-[#F06078] uppercase">
                    Latest Release
                  </p>
                  <p className="mt-0.5 truncate font-display text-[14px] font-semibold text-[#FCFCFC] group-hover:underline">
                    {latestRelease.title}
                  </p>
                  <p className="mt-0.5 text-[12px] text-[#A2A2AE] tabular-nums">
                    {[
                      latestRelease.year ? String(latestRelease.year) : null,
                      latestRelease.trackCount
                        ? `${latestRelease.trackCount} ${latestRelease.trackCount === 1 ? 'track' : 'tracks'}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'View release'}
                  </p>
                </div>
              </button>
            )}
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1220px] space-y-10 px-4 pt-5 sm:px-5 xl:px-6">
        {/* Action Bar (Play / Shuffle / Follow / All Music quick switch) */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              disabled={playableTracks.length === 0}
              onClick={() => {
                if (heroActive) onTogglePlay();
                else if (queueSourceTracks[0]) {
                  onPlayTrack(queueSourceTracks[0], queueSourceTracks, queueContextLabel);
                }
              }}
              aria-label={heroActive ? `Pause ${artistName}` : `Play ${artistName}`}
              className="vesper-crimson-glow flex h-13 w-13 shrink-0 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] transition-transform duration-150 hover:scale-105 hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-40 disabled:hover:scale-100"
            >
              {heroActive ? (
                <Pause className="h-5.5 w-5.5 fill-current" aria-hidden="true" />
              ) : (
                <Play className="ml-0.5 h-5.5 w-5.5 fill-current" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              disabled={playableTracks.length < 2}
              onClick={() => onSmartShufflePlay(queueSourceTracks, queueContextLabel)}
              aria-label={`Shuffle ${artistName}`}
              title="Shuffle artist"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#B8B8C0] transition-colors hover:bg-[#191922] hover:text-[#F06078] disabled:opacity-35"
            >
              <Shuffle className="h-5 w-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={toggleFollow}
              aria-pressed={isFollowed}
              className={`inline-flex h-8.5 items-center gap-1.5 rounded-full border px-4 text-[13px] font-semibold transition-colors whitespace-nowrap ${
                isFollowed
                  ? 'border-[#F06078]/50 bg-[#24151b] text-[#F06078]'
                  : 'border-white/[0.22] bg-transparent text-[#FCFCFC] hover:border-white/[0.45]'
              }`}
            >
              {isFollowed && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{isFollowed ? 'Following' : 'Follow'}</span>
            </button>
          </div>

          {/* Popular / All Music (Recent → Old) switcher */}
          {!loading && playableTracks.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex rounded-full border border-white/[0.08] bg-[#121218] p-0.5"
                role="tablist"
                aria-label="Artist catalog view"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={!selectedAlbum && viewMode === 'popular'}
                  onClick={() => {
                    setSelectedAlbum(null);
                    setViewMode('popular');
                  }}
                  className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
                    !selectedAlbum && viewMode === 'popular'
                      ? 'bg-white/[0.12] text-[#FCFCFC]'
                      : 'text-[#90909c] hover:text-[#FCFCFC]'
                  }`}
                >
                  Popular
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={!selectedAlbum && viewMode === 'all'}
                  onClick={() => {
                    setSelectedAlbum(null);
                    setViewMode('all');
                  }}
                  className={`rounded-full px-3.5 py-1.5 text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
                    !selectedAlbum && viewMode === 'all'
                      ? 'bg-[#D01840] text-[#FCFCFC]'
                      : 'text-[#90909c] hover:text-[#FCFCFC]'
                  }`}
                >
                  All Music ({playableTracks.length})
                </button>
              </div>

              {!selectedAlbum && viewMode === 'all' && (
                <button
                  type="button"
                  onClick={() => setChronOrder((prev) => (prev === 'recent' ? 'oldest' : 'recent'))}
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#121218] px-3 text-[12px] font-medium text-[#D6D6DE] transition-colors hover:border-[#F06078]/45 hover:text-[#FCFCFC] whitespace-nowrap"
                  title="Toggle chronological sort order"
                >
                  {chronOrder === 'recent' ? (
                    <>
                      <ArrowDownWideNarrow className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                      <span>Recent → Old</span>
                    </>
                  ) : (
                    <>
                      <ArrowUpNarrowWide className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                      <span>Old → Recent</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}
        </div>

        {isCurrentArtistHidden && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/[0.04] px-4 py-3 text-[13px] text-[#c8c8d4]"
          >
            <span>
              <strong className="font-semibold text-[#FCFCFC]">{artistName}</strong> is hidden and won&apos;t play in queues or recommendations.
            </span>
            {onUnblockArtist && (
              <button
                type="button"
                onClick={() => onUnblockArtist(artistName)}
                className="rounded-lg bg-white/[0.1] px-3 py-1.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.16]"
              >
                Unhide artist
              </button>
            )}
          </div>
        )}

        {offlineNote && (
          <p className="text-[13px] text-[#9898a2]" role="status">
            {offlineNote}
          </p>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2.5 py-16 text-[13.5px] text-[#B8B8C0]">
            <Loader2 className="h-4 w-4 animate-spin text-[#F06078]" aria-hidden="true" />
            <span>Loading {artistName} releases…</span>
          </div>
        ) : (
          <>
            {/* Tracks Section (Popular / All Music Recent→Old / Selected Release) */}
            <section aria-labelledby="artist-tracks-heading">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <h2
                    id="artist-tracks-heading"
                    className="font-display text-[22px] font-bold tracking-tight text-[#FCFCFC]"
                  >
                    {selectedAlbum
                      ? selectedAlbum.title
                      : viewMode === 'all'
                      ? 'All Music'
                      : 'Popular'}
                  </h2>
                  {selectedAlbum && selectedAlbum.year && (
                    <span className="font-mono text-[12.5px] text-[#8a8a98] tabular-nums">
                      {selectedAlbum.year}
                    </span>
                  )}
                  {!selectedAlbum && viewMode === 'all' && (
                    <span className="text-[12.5px] text-[#8a8a98]">
                      {chronOrder === 'recent' ? 'Newest to oldest' : 'Oldest to newest'}
                    </span>
                  )}
                </div>

                {selectedAlbum && (
                  <button
                    type="button"
                    onClick={() => setSelectedAlbum(null)}
                    className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 text-[12px] font-medium text-[#C8C8D0] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Clear filter</span>
                  </button>
                )}
              </div>

              {loadingAlbumId === selectedAlbum?.id && displayTracks.length === 0 ? (
                <div className="flex items-center gap-2 py-10 text-[13px] text-[#9898a2]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#F06078]" aria-hidden="true" />
                  <span>Loading release tracks…</span>
                </div>
              ) : displayTracks.length === 0 ? (
                <p className="py-10 text-[13.5px] text-[#7e7e88]">
                  {selectedAlbum
                    ? `No playable tracks available yet for "${selectedAlbum.title}".`
                    : `No playable tracks found for ${artistName}.`}
                </p>
              ) : (
                <>
                  <div className="space-y-0.5">
                    {displayTracks.map((track, idx) => {
                      const isCurrent = currentTrackId === track.id;
                      const active = isCurrent && isPlaying;
                      const liked = likedTrackIds.has(track.id);
                      const hasRealAlbum =
                        track.album && !/^youtube music|single|deezer release$/i.test(track.album.trim());
                      return (
                        <div
                          key={track.id}
                          className={`group grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3.5 rounded-lg px-2.5 py-2 transition-colors ${
                            viewMode === 'all' || selectedAlbum
                              ? 'md:grid-cols-[28px_minmax(0,1.6fr)_minmax(0,1fr)_56px_auto]'
                              : 'sm:grid-cols-[28px_minmax(0,1fr)_72px_auto]'
                          } ${isCurrent ? 'bg-[#1c1116]' : 'hover:bg-[#14141b]'}`}
                        >
                          {/* Index / Play / EQ */}
                          <div className="flex items-center justify-center">
                            {active ? (
                              <>
                                <div className="flex h-3.5 items-end gap-[2px] group-hover:hidden" aria-label="Playing">
                                  <span className="eq-bar-1 h-full w-[2.5px] rounded-full bg-[#D01840]" />
                                  <span className="eq-bar-2 h-full w-[2.5px] rounded-full bg-[#F06078]" />
                                  <span className="eq-bar-3 h-full w-[2.5px] rounded-full bg-[#D01840]" />
                                </div>
                                <button
                                  type="button"
                                  onClick={onTogglePlay}
                                  aria-label={`Pause ${track.title}`}
                                  className="hidden items-center justify-center text-[#FCFCFC] group-hover:flex"
                                >
                                  <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                                </button>
                              </>
                            ) : (
                              <>
                                <span
                                  className={`font-mono text-[13px] tabular-nums group-hover:hidden ${
                                    isCurrent ? 'text-[#F06078]' : 'text-[#80808a]'
                                  }`}
                                >
                                  {idx + 1}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    isCurrent
                                      ? onTogglePlay()
                                      : onPlayTrack(track, queueSourceTracks, queueContextLabel)
                                  }
                                  aria-label={`Play ${track.title}`}
                                  className="hidden items-center justify-center text-[#FCFCFC] group-hover:flex"
                                >
                                  <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                                </button>
                              </>
                            )}
                          </div>

                          {/* Artwork + Title + Clickable Artist Credits */}
                          <div className="flex min-w-0 items-center gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                isCurrent
                                  ? onTogglePlay()
                                  : onPlayTrack(track, queueSourceTracks, queueContextLabel)
                              }
                              aria-label={active ? `Pause ${track.title}` : `Play ${track.title}`}
                              className="shrink-0 rounded focus-visible:outline-2 focus-visible:outline-[#F06078]"
                            >
                              <Artwork
                                artwork={track.artwork}
                                alt={track.album}
                                sizeClass="w-10 h-10 shrink-0"
                                roundedClass="rounded-md"
                                priority={idx < 6}
                                targetPx={250}
                                fallbackImageUrl={getTrackFallbackArtworkUrl(track)}
                                onPrimaryFailed={(failedUrl) => reportBrokenTrackArtwork(track.id, failedUrl)}
                                onImageExhausted={(failedUrl) => reportBrokenTrackArtwork(track.id, failedUrl)}
                              />
                            </button>
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() =>
                                  isCurrent
                                    ? onTogglePlay()
                                    : onPlayTrack(track, queueSourceTracks, queueContextLabel)
                                }
                                className={`block max-w-full truncate text-left text-[14.5px] font-medium hover:underline ${
                                  isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                                }`}
                              >
                                {track.title}
                              </button>
                              <p className="flex items-center gap-1.5 truncate text-[12.5px] text-[#80808a]">
                                <ArtistLinks
                                  artist={track.artist}
                                  onOpenArtist={onOpenArtist}
                                  className="truncate"
                                />
                                {track.offlineCached && (
                                  <span className="inline-flex shrink-0 items-center rounded bg-[#18241d] px-1.5 py-0.5 text-[10px] font-medium text-[#70d69c]">
                                    Offline
                                  </span>
                                )}
                              </p>
                            </div>
                          </div>

                          {/* Album (shown in All Music / Release mode) */}
                          {(viewMode === 'all' || selectedAlbum) && (
                            <span className="hidden truncate text-[12.5px] text-[#888894] md:block">
                              {hasRealAlbum ? track.album : ''}
                            </span>
                          )}

                          {/* Release Year (subtle, clean tabular numeral) */}
                          <span
                            className={`text-right font-mono text-[12px] text-[#7c7c88] tabular-nums ${
                              viewMode === 'all' || selectedAlbum ? 'hidden md:block' : 'hidden sm:block'
                            }`}
                          >
                            {track.year && track.year > 1900 ? track.year : ''}
                          </span>

                          {/* Hover Actions + Duration */}
                          <div className="relative flex items-center justify-end gap-2">
                            {onShareTrack && (
                              <button
                                type="button"
                                onClick={() => onShareTrack(track)}
                                aria-label={`Share ${track.title}`}
                                title="Share track"
                                className="hidden p-1 text-[#80808a] opacity-0 transition-opacity hover:text-[#F06078] sm:inline-flex md:group-hover:opacity-100 focus-visible:opacity-100"
                              >
                                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => onToggleLike(track.id)}
                              aria-label={liked ? `Unlike ${track.title}` : `Like ${track.title}`}
                              aria-pressed={liked}
                              className={`p-1 transition-opacity ${
                                liked
                                  ? 'text-[#F06078] opacity-100'
                                  : 'text-[#8e8e9c] opacity-85 hover:text-[#FCFCFC] md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100'
                              }`}
                            >
                              <Heart className={`h-4 w-4 ${liked ? 'fill-current' : ''}`} aria-hidden="true" />
                            </button>

                            <span className="w-10 text-right font-mono text-[12.5px] text-[#80808a] tabular-nums">
                              {track.isLive
                                ? 'Live'
                                : formatTime(
                                    track.isPreview && track.fullDurationSec
                                      ? track.fullDurationSec
                                      : track.durationSec
                                  )}
                            </span>

                            <div className="relative">
                              <button
                                type="button"
                                onClick={() => setMenuTrackId(menuTrackId === track.id ? null : track.id)}
                                aria-label={`More options for ${track.title}`}
                                className="p-1 text-[#8e8e9c] opacity-85 transition-opacity hover:text-[#FCFCFC] md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100"
                              >
                                <Plus className="h-4 w-4" aria-hidden="true" />
                              </button>
                              {menuTrackId === track.id && (
                                <div
                                  role="menu"
                                  className="absolute top-8 right-0 z-30 max-h-72 w-48 max-w-[calc(100vw-32px)] overflow-y-auto rounded-xl border border-white/[0.08] bg-[#14141a] p-1.5 shadow-2xl"
                                >
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onPlayNext(track.id);
                                      setMenuTrackId(null);
                                    }}
                                    className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#FCFCFC] hover:bg-[#22222a]"
                                  >
                                    Play next
                                  </button>
                                  {onShareTrack && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onShareTrack(track);
                                        setMenuTrackId(null);
                                      }}
                                      className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#F06078] hover:bg-[#22222a]"
                                    >
                                      Share song
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onOpenSpotify(track);
                                      setMenuTrackId(null);
                                    }}
                                    className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#FCFCFC] hover:bg-[#22222a]"
                                  >
                                    Open in Spotify
                                  </button>
                                  {track.offlineCached && onRemoveOfflineTrack ? (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onRemoveOfflineTrack(track.id);
                                        setMenuTrackId(null);
                                      }}
                                      className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#B8B8C0] hover:bg-[#22222a] hover:text-[#F85038]"
                                    >
                                      Remove offline copy
                                    </button>
                                  ) : onSaveTrackOffline ? (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onSaveTrackOffline(track);
                                        setMenuTrackId(null);
                                      }}
                                      className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#FCFCFC] hover:bg-[#22222a]"
                                    >
                                      Save offline in app
                                    </button>
                                  ) : null}
                                  {onDownloadTrackFile && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onDownloadTrackFile(track);
                                        setMenuTrackId(null);
                                      }}
                                      className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#70d69c] hover:bg-[#22222a]"
                                    >
                                      Download file
                                    </button>
                                  )}
                                  {onChooseDownloadSource && (
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onChooseDownloadSource(track, 'offline');
                                        setMenuTrackId(null);
                                      }}
                                      className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#d4d4de] hover:bg-[#22222a] hover:text-[#FCFCFC]"
                                    >
                                      {track.offlineCached ? 'Replace / choose source…' : 'Choose source…'}
                                    </button>
                                  )}
                                  {playlists.length > 0 && (
                                    <div className="my-1 border-t border-white/[0.06]" />
                                  )}
                                  {playlists.map((pl) => (
                                    <button
                                      key={pl.id}
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        onAddToPlaylist(track.id, pl.id);
                                        setMenuTrackId(null);
                                      }}
                                      className="flex w-full items-center truncate rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-[#C8C8D0] hover:bg-[#22222a] hover:text-[#FCFCFC]"
                                    >
                                      {pl.name}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {!selectedAlbum && viewMode === 'popular' && (
                    <div className="mt-3.5 flex flex-wrap items-center gap-5 px-2.5">
                      {canExpandPopular && (
                        <button
                          type="button"
                          onClick={() => setShowAllTracks((prev) => !prev)}
                          className="text-[12.5px] font-semibold text-[#9898a2] transition-colors hover:text-[#FCFCFC]"
                        >
                          {showAllTracks ? 'Show less' : 'See more'}
                        </button>
                      )}
                      {playableTracks.length > 5 && (
                        <button
                          type="button"
                          onClick={() => {
                            setViewMode('all');
                            setChronOrder('recent');
                          }}
                          className="text-[12.5px] font-semibold text-[#F06078] transition-colors hover:underline"
                        >
                          Show all {playableTracks.length} songs (recent → old)
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>

            {/* Discography / Releases Shelf (sorted Recent → Old) */}
            {artistAlbums.length > 0 && (
              <section aria-labelledby="artist-discography">
                <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2
                      id="artist-discography"
                      className="font-display text-[21px] font-bold tracking-tight text-[#FCFCFC]"
                    >
                      Releases
                    </h2>
                    <p className="mt-0.5 text-[12.5px] text-[#80808a]">
                      Newest to oldest · Click any release to view its tracks
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div
                      className="inline-flex rounded-full border border-white/[0.08] bg-[#121218] p-0.5"
                      role="group"
                      aria-label="Filter releases"
                    >
                      {([
                        { id: 'all', label: `All (${artistAlbums.length})` },
                        { id: 'albums', label: 'Albums' },
                        { id: 'singles', label: 'Singles & EPs' },
                      ] as const).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setReleaseFilter(opt.id)}
                          className={`rounded-full px-3 py-1 text-[12px] font-medium transition-colors whitespace-nowrap ${
                            releaseFilter === opt.id
                              ? 'bg-white/[0.12] text-[#FCFCFC]'
                              : 'text-[#90909c] hover:text-[#FCFCFC]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    {filteredAlbums.length > 4 && (
                      <div className="hidden items-center gap-1.5 sm:flex">
                        <button
                          type="button"
                          onClick={() => scrollReleases('left')}
                          aria-label="Scroll releases left"
                          className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-[#B8B8C0] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC]"
                        >
                          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => scrollReleases('right')}
                          aria-label="Scroll releases right"
                          className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-[#B8B8C0] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC]"
                        >
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div
                  ref={releasesRailRef}
                  className="no-scrollbar -mx-4 flex gap-3.5 overflow-x-auto px-4 pb-2 sm:mx-0 sm:gap-4 sm:px-0"
                >
                  {filteredAlbums.map((alb) => {
                    const isSelected = selectedAlbum?.id === alb.id;
                    return (
                      <button
                        key={alb.id}
                        type="button"
                        onClick={() => void handleOpenRelease(alb)}
                        className={`vesper-card-lift group w-[156px] shrink-0 rounded-xl border p-2.5 text-left transition-colors sm:w-[172px] ${
                          isSelected
                            ? 'border-[#F06078]/60 bg-[#1e1218]'
                            : 'border-white/[0.05] bg-[#111117] hover:border-white/[0.12] hover:bg-[#171720]'
                        }`}
                      >
                        <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#1a1a22]">
                          {alb.coverUrl ? (
                            <ResilientCoverImg
                              src={alb.coverUrl}
                              alt={alb.title}
                              targetPx={250}
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[#686874]">
                              <Disc3 className="h-8 w-8" aria-hidden="true" />
                            </div>
                          )}
                          {isSelected && (
                            <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                              <span className="rounded-full bg-[#D01840] px-2.5 py-1 text-[11px] font-semibold text-[#FCFCFC]">
                                Viewing
                              </span>
                            </div>
                          )}
                        </div>
                        <p className="mt-2.5 truncate text-[13.5px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                          {alb.title}
                        </p>
                        <p className="mt-0.5 truncate text-[12px] text-[#858592] tabular-nums">
                          {[
                            alb.year ? String(alb.year) : 'Release',
                            alb.trackCount
                              ? `${alb.trackCount} ${alb.trackCount === 1 ? 'track' : 'tracks'}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* You Liked */}
            {likedByArtist.length > 0 && (
              <section aria-labelledby="artist-liked">
                <h2 id="artist-liked" className="mb-3 font-display text-[19px] font-bold tracking-tight text-[#FCFCFC]">
                  You Liked
                </h2>
                <button
                  type="button"
                  onClick={() => onPlayTrack(likedByArtist[0], likedByArtist, `${artistName} Favorites`)}
                  className="group flex items-center gap-4 rounded-xl p-2 text-left transition-colors hover:bg-[#14141b]"
                >
                  <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-full">
                    <Artwork
                      artwork={{
                        imageUrl: heroArt,
                        palette: ['#280c16', '#5a162c', '#f06078'],
                        motif: 'rings',
                        monogram: artistName.slice(0, 2).toUpperCase(),
                      }}
                      alt={`${artistName} liked songs`}
                      sizeClass="w-14 h-14"
                      roundedClass="rounded-full"
                    />
                    <span className="absolute right-0 bottom-0 flex h-5 w-5 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC]">
                      <Heart className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                    </span>
                  </div>
                  <div>
                    <p className="text-[14.5px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                      You&apos;ve liked {likedByArtist.length} {likedByArtist.length === 1 ? 'song' : 'songs'}
                    </p>
                    <p className="text-[12.5px] text-[#80808a]">By {artistName}</p>
                  </div>
                </button>
              </section>
            )}

            {/* About */}
            {artistProfile?.bio && (
              <section className="max-w-3xl border-t border-white/[0.06] pt-6">
                <h2 className="font-display text-[20px] font-bold tracking-tight text-[#FCFCFC]">
                  About
                </h2>
                <p
                  className={`mt-2.5 text-[13.5px] leading-relaxed text-[#B8B8C0] ${
                    bioExpanded ? '' : 'line-clamp-4'
                  }`}
                >
                  {artistProfile.bio}
                </p>
                {artistProfile.bio.length > 260 && (
                  <button
                    type="button"
                    onClick={() => setBioExpanded((prev) => !prev)}
                    className="mt-2 text-[12.5px] font-semibold text-[#F06078] hover:underline"
                  >
                    {bioExpanded ? 'Show less' : 'Read more'}
                  </button>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
