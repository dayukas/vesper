import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AlbumSummary,
  AppSettings,
  CacheStats,
  EQSettings,
  ImportPreview,
  LibrarySourceFilter,
  LyricLine,
  MiniPlayerCorner,
  NavRoute,
  Playlist,
  ProviderStatus,
  RepeatMode,
  RightPanelTab,
  Track,
  UnmatchedLinkPayload,
  YouTubeMiniPlayerMode,
} from './types/music';
import { SEED_TRACKS } from './data/mockCatalog';
import { createMockMusicService, DEFAULT_EQ, DEFAULT_SETTINGS } from './services/musicService';
import { onlineStreamingService } from './services/onlineStreamingService';
import { catalogSearchService } from './services/catalogSearchService';
import { lyricsService } from './services/lyricsService';
import { youtubeService } from './services/youtubeService';
import { deezerService } from './services/deezerService';
import { fetchProviderStatus } from './services/providerConfigService';
import { youtubePlayerController } from './services/youtubePlayerService';
import { autoMatchUnmatchedTracks } from './services/autoMatchService';
import { pickBestFullTrackMatch, resolveFullTrack } from './services/fullTrackResolverService';
import { listenBrainzService } from './services/listenBrainzService';
import {
  clearRecentSearches,
  loadRecentSearches,
  removeRecentSearch,
  runUnifiedSearch,
  saveRecentSearch,
  type UnifiedSearchSnapshot,
} from './services/unifiedSearchService';
import { audioEngine } from './services/audioEngine';
import { computeSmartShuffleOrder } from './utils/smartShuffle';
import { formatCacheSize } from './utils/cacheSharding';
import { getAmbientRgbFromArtwork, sampleAmbientRgbFromImage } from './utils/accentColor';
import {
  buildAutoplaySeedQueries,
  filterAndDiversifySimilarTracks,
  pickNextAutoplayTrack,
  pickSimilarOnlineTracks,
} from './utils/autoplay';
import {
  buildBackupPayload,
  loadFollowedArtistsFromStorage,
  parseAndValidateBackup,
  saveFollowedArtistsToStorage,
} from './utils/backup';
import {
  fetchOfficialCoverForTrack,
  pickPreferredArtwork,
  trackNeedsOfficialCover,
} from './utils/officialArtwork';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { PlayerBar } from './components/PlayerBar';
import { RightPanel } from './components/RightPanel';
import { HomeView } from './components/HomeView';
import { ExploreView } from './components/ExploreView';
import { LibraryView } from './components/LibraryView';
import { AlbumDetailView } from './components/AlbumDetailView';
import { ArtistView } from './components/ArtistView';
import { PlaylistView } from './components/PlaylistView';
import { SearchView } from './components/SearchView';
import { SettingsView } from './components/SettingsView';
import {
  AddLocalFilesModal,
  CreatePlaylistModal,
  DeletePlaylistModal,
  ImportCsvModal,
  LinkUnmatchedModal,
  SpotifyHandoffModal,
} from './components/Modals';
import { FullscreenLyricsModal } from './components/FullscreenLyricsModal';
import { YouTubeMiniDock } from './components/YouTubeMiniDock';

const PLAY_COUNTS_KEY = 'vesper_play_counts_v1';

function loadPlayCounts(): Record<string, number> {
  try {
    const raw = localStorage.getItem(PLAY_COUNTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

const musicService = createMockMusicService();
const SEED_IDS = new Set(SEED_TRACKS.map((t) => t.id));

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [tracks, setTracks] = useState<Track[]>(SEED_TRACKS);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [likedTrackIds, setLikedTrackIds] = useState<Set<string>>(new Set());
  const [recentIds, setRecentIds] = useState<string[]>([]);

  // Navigation history stack
  const [history, setHistory] = useState<NavRoute[]>([{ view: 'home' }]);
  const [historyIndex, setHistoryIndex] = useState(0);
  const currentRoute = history[historyIndex];
  const [searchQuery, setSearchQuery] = useState('');

  // Right dock panel (docked open by default on wide desktops; drawer closed by default on <1280px)
  const [rightPanelOpen, setRightPanelOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>('now_playing');

  // Playback state
  const [queueIds, setQueueIds] = useState<string[]>(['loc-01', 'aud-02', 'loc-02', 'aud-01', 'loc-03']);
  const [queueContextLabel, setQueueContextLabel] = useState<string>('Your Library');
  const [currentTrackId, setCurrentTrackId] = useState<string | null>('loc-01');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [liveStatus, setLiveStatus] = useState<'loading' | 'online' | 'offline'>('loading');
  const [autoMatchProgress, setAutoMatchProgress] = useState<{ running: boolean; done: number; total: number }>({
    running: false,
    done: 0,
    total: 0,
  });
  const hasUserInteractedPlaybackRef = useRef(false);
  const [volume, setVolume] = useState(0.72);
  const [muted, setMuted] = useState(false);
  const [smartShuffle, setSmartShuffle] = useState(true);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [eq, setEq] = useState<EQSettings>(DEFAULT_EQ);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus>({
    youtube: false,
    jamendo: false,
    audius: true,
    deezer: true,
  });
  const lastVideoSizeRef = useRef<'compact' | 'expanded'>('compact');
  const [cacheStats, setCacheStats] = useState<CacheStats>({
    entries: 0,
    usedBytes: 0,
    usedMb: 0,
    activeBuckets: 0,
    totalBuckets: 256,
  });

  // Modals & toast feedback
  const [importModalTab, setImportModalTab] = useState<'link' | 'csv' | null>(null);
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [addLocalOpen, setAddLocalOpen] = useState(false);
  const [spotifyTrack, setSpotifyTrack] = useState<Track | null>(null);
  const [linkTrackTarget, setLinkTrackTarget] = useState<Track | null>(null);
  const [exploreSeedQuery, setExploreSeedQuery] = useState('');
  const [searchSnapshot, setSearchSnapshot] = useState<UnifiedSearchSnapshot | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [freshReleases, setFreshReleases] = useState<AlbumSummary[]>([]);
  const [freshReleasesLoading, setFreshReleasesLoading] = useState(false);
  const [ambientRgb, setAmbientRgb] = useState<string>('208, 24, 64');
  const [remoteLyrics, setRemoteLyrics] = useState<Record<string, LyricLine[]>>({});
  const [fullscreenLyricsOpen, setFullscreenLyricsOpen] = useState(false);
  const [playCounts, setPlayCounts] = useState<Record<string, number>>(() => loadPlayCounts());
  const [deletePlaylistTarget, setDeletePlaylistTarget] = useState<Playlist | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastAction, setToastAction] = useState<{ label: string; onClick: () => void } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const mainScrollRef = useRef<HTMLElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(PLAY_COUNTS_KEY, JSON.stringify(playCounts));
    } catch {
      // Ignore storage quota issues
    }
  }, [playCounts]);

  const recordTrackPlay = useCallback((trackId: string) => {
    setPlayCounts((prev) => ({
      ...prev,
      [trackId]: (prev[trackId] ?? 0) + 1,
    }));
  }, []);

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [currentRoute]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 1280px)');
    const onChange = (e: MediaQueryListEvent) => {
      if (!e.matches) {
        setRightPanelOpen(false);
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const showToast = useCallback(
    (message: string, action?: { label: string; onClick: () => void }) => {
      setToast(message);
      setToastAction(action ?? null);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(
        () => {
          setToast(null);
          setToastAction(null);
        },
        action ? 5200 : 2600
      );
    },
    []
  );

  // Load initial state from MusicService (localStorage-backed mock ready for Tauri v2)
  useEffect(() => {
    musicService.loadInitialState().then((initial) => {
      setTracks(initial.tracks);
      setPlaylists(initial.playlists);
      setLikedTrackIds(new Set(initial.likedTrackIds));
      setRecentIds(initial.recentlyPlayedIds);
      setEq(initial.eq);
      setVolume(initial.volume);
      setSmartShuffle(initial.smartShuffle);
      setRepeatMode(initial.repeatMode);
      setSettings(initial.settings);
      audioEngine.setEq(initial.eq);
      audioEngine.setVolume(initial.volume);
      audioEngine.setCrossfadeSec(initial.settings.crossfadeSec);
      audioEngine.setAudioOutput(initial.settings.audioOutputDevice, initial.settings.wasapiExclusive);
      setCacheStats(musicService.getCacheStats());
      setHydrated(true);
    });
  }, []);

  // Merge ephemeral online tracks without duplicating IDs, upgrading to official studio covers when available
  const handleAddOnlineTracks = useCallback((newTracks: Track[]) => {
    if (newTracks.length === 0) return;
    setTracks((prev) => {
      const incomingById = new Map(newTracks.map((t) => [t.id, t]));
      let changed = false;
      const updated = prev.map((existing) => {
        const inc = incomingById.get(existing.id);
        if (!inc) return existing;
        const preferred = pickPreferredArtwork(existing.artwork, inc.artwork);
        if (preferred.imageUrl !== existing.artwork?.imageUrl) {
          changed = true;
          return { ...existing, artwork: preferred };
        }
        return existing;
      });
      const existingIds = new Set(prev.map((t) => t.id));
      const unique: Track[] = [];
      for (const t of newTracks) {
        if (existingIds.has(t.id)) continue;
        existingIds.add(t.id);
        unique.push(t);
      }
      if (unique.length === 0) return changed ? updated : prev;
      return [...updated, ...unique];
    });
  }, []);

  // Quietly upgrade YouTube 16:9 video stills & missing covers to official square studio album artwork
  const attemptedOfficialCoverIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!hydrated) return;
    const targets = tracks
      .filter((t) => trackNeedsOfficialCover(t) && !attemptedOfficialCoverIdsRef.current.has(t.id))
      .slice(0, 20);
    if (targets.length === 0) return;

    let cancelled = false;
    targets.forEach((t) => attemptedOfficialCoverIdsRef.current.add(t.id));

    (async () => {
      const updates = new Map<string, string>();
      await Promise.all(
        targets.map(async (track) => {
          const officialUrl = await fetchOfficialCoverForTrack(track);
          if (officialUrl) updates.set(track.id, officialUrl);
        })
      );
      if (cancelled || updates.size === 0) return;
      setTracks((prev) =>
        prev.map((t) => {
          const nextUrl = updates.get(t.id);
          if (!nextUrl || t.artwork?.imageUrl === nextUrl) return t;
          return { ...t, artwork: { ...t.artwork, imageUrl: nextUrl } };
        })
      );
    })();

    return () => {
      cancelled = true;
    };
  }, [hydrated, tracks]);

  // Fetch real live music on startup: YouTube trending, Audius 320kbps, Jamendo proxy, Deezer charts, iTunes previews
  useEffect(() => {
    if (!hydrated) return;
    const controller = new AbortController();
    setLiveStatus('loading');

    fetchProviderStatus(controller.signal).then((status) => {
      if (!controller.signal.aborted) setProviderStatus(status);
    });

    Promise.all([
      youtubeService.fetchTrendingMusic(12, controller.signal),
      onlineStreamingService.fetchAudiusTrending(24, controller.signal),
      onlineStreamingService.searchJamendoTracks('', 16, controller.signal),
      deezerService.fetchCharts(12, controller.signal),
      catalogSearchService.fetchTopCharts(16, controller.signal),
    ])
      .then(([ytRes, audRes, jamRes, dzrRes, chartsRes]) => {
        if (controller.signal.aborted) return;
        const incoming = [
          ...ytRes.tracks,
          ...audRes.tracks,
          ...jamRes.tracks,
          ...dzrRes.tracks,
          ...chartsRes.tracks,
        ];
        if (incoming.length > 0) {
          handleAddOnlineTracks(incoming);
        }
        const anyOnline =
          (ytRes.online && ytRes.tracks.length > 0) ||
          (audRes.online && audRes.tracks.length > 0) ||
          (jamRes.online && jamRes.tracks.length > 0) ||
          (dzrRes.online && dzrRes.tracks.length > 0) ||
          (chartsRes.online && chartsRes.tracks.length > 0);
        setLiveStatus(anyOnline ? 'online' : 'offline');
        setCacheStats(musicService.getCacheStats());
      })
      .catch(() => {
        if (!controller.signal.aborted) setLiveStatus('offline');
      });

    return () => controller.abort();
  }, [hydrated, handleAddOnlineTracks]);

  // Persist changes back through MusicService (skip transient online tracks unless liked or in a playlist)
  useEffect(() => {
    if (!hydrated) return;
    const seedById = new Map(SEED_TRACKS.map((t) => [t.id, t]));
    const playlistTrackIds = new Set<string>();
    playlists.forEach((pl) => pl.trackIds.forEach((id) => playlistTrackIds.add(id)));
    const customTracks = tracks.filter((t) => {
      if (!SEED_IDS.has(t.id)) {
        const isEphemeralOnline =
          t.id.startsWith('yt-') ||
          t.id.startsWith('dzr-') ||
          t.id.startsWith('aud-live-') ||
          t.id.startsWith('rad-live-') ||
          t.id.startsWith('jam-') ||
          t.id.startsWith('itv-');
        if (isEphemeralOnline) {
          return likedTrackIds.has(t.id) || playlistTrackIds.has(t.id);
        }
        return true;
      }
      const seed = seedById.get(t.id);
      return Boolean(
        seed &&
          (seed.playable !== t.playable ||
            seed.source !== t.source ||
            seed.matchedTrackId !== t.matchedTrackId)
      );
    });
    musicService.saveState({
      customTracks,
      playlists,
      likedTrackIds: Array.from(likedTrackIds),
      recentlyPlayedIds: recentIds,
      eq,
      volume,
      smartShuffle,
      repeatMode,
      settings,
    });
  }, [hydrated, tracks, playlists, likedTrackIds, recentIds, eq, volume, smartShuffle, repeatMode, settings]);

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const currentTrack = currentTrackId ? trackById.get(currentTrackId) ?? null : null;

  // Compute dynamic subtle ambient glow from current track cover art
  useEffect(() => {
    const paletteRgb = getAmbientRgbFromArtwork(currentTrack?.artwork);
    setAmbientRgb(paletteRgb);

    const imgUrl = currentTrack?.artwork?.imageUrl;
    if (!imgUrl || !imgUrl.startsWith('https://')) return;
    const controller = new AbortController();
    sampleAmbientRgbFromImage(imgUrl, controller.signal).then((sampled) => {
      if (!controller.signal.aborted && sampled) {
        setAmbientRgb(sampled);
      }
    });
    return () => controller.abort();
  }, [currentTrack?.id, currentTrack?.artwork?.imageUrl, currentTrack?.artwork]);

  // Fetch real synced lyrics from LRCLIB when playing a track without seeded lyrics
  useEffect(() => {
    if (!currentTrack || currentTrack.isLive) return;
    const localSeed = musicService.getLyrics(currentTrack.id, currentTrack.durationSec);
    if (localSeed.length > 0 || remoteLyrics[currentTrack.id] !== undefined) return;

    const controller = new AbortController();
    lyricsService.fetchSyncedLyrics(currentTrack, controller.signal).then((lines) => {
      if (controller.signal.aborted) return;
      setRemoteLyrics((prev) => ({ ...prev, [currentTrack.id]: lines }));
    });
    return () => controller.abort();
  }, [currentTrack, remoteLyrics]);

  // Keep latest local tracks/playlists in refs so unified search never restarts mid-stream
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const playlistsRef = useRef(playlists);
  playlistsRef.current = playlists;

  // Load ListenBrainz Fresh Releases lazily when the user visits Search
  useEffect(() => {
    if (currentRoute.view !== 'search') return;
    if (freshReleases.length > 0) return;
    const controller = new AbortController();
    setFreshReleasesLoading(true);
    listenBrainzService
      .fetchFreshReleases(10, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted && res.albums.length > 0) {
          setFreshReleases(res.albums);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setFreshReleasesLoading(false);
      });
    return () => controller.abort();
  }, [currentRoute.view, freshReleases.length]);

  // Progressive parallel unified search across ALL legal music providers (180ms debounce)
  const activeSearchQuery = currentRoute.view === 'search' ? currentRoute.query : '';
  useEffect(() => {
    if (currentRoute.view !== 'search') return;
    const q = activeSearchQuery.trim();
    if (q.length < 2) {
      setSearchSnapshot(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      runUnifiedSearch({
        query: q,
        localTracks: tracksRef.current,
        playlists: playlistsRef.current,
        signal: controller.signal,
        onDiscoveredTracks: handleAddOnlineTracks,
        onUpdate: (snap) => {
          if (!controller.signal.aborted) {
            setSearchSnapshot(snap);
          }
        },
      });
    }, 90);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [currentRoute.view, activeSearchQuery, handleAddOnlineTracks]);

  const activeLyrics = useMemo(() => {
    if (!currentTrackId) return [];
    const seeded = musicService.getLyrics(currentTrackId, currentTrack?.durationSec);
    if (seeded.length > 0) return seeded;
    return remoteLyrics[currentTrackId] ?? [];
  }, [currentTrackId, currentTrack?.durationSec, remoteLyrics]);

  const queueTracks = useMemo(
    () => queueIds.map((id) => trackById.get(id)).filter((t): t is Track => Boolean(t)),
    [queueIds, trackById]
  );

  const recentTracks = useMemo(
    () =>
      recentIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t)),
    [recentIds, trackById]
  );

  // Navigation helpers
  const navigate = useCallback((nextRoute: NavRoute) => {
    setHistory((prev) => {
      const sliced = prev.slice(0, historyIndex + 1);
      return [...sliced, nextRoute];
    });
    setHistoryIndex((i) => i + 1);
    if (nextRoute.view === 'search') {
      setSearchQuery(nextRoute.query);
    }
  }, [historyIndex]);

  const goBack = () => {
    if (historyIndex > 0) setHistoryIndex((i) => i - 1);
  };

  const goForward = () => {
    if (historyIndex < history.length - 1) setHistoryIndex((i) => i + 1);
  };

  // Helper to route playback to either YouTube IFrame Player or internal VesperAudioEngine
  const startEngineForTrack = useCallback((track: Track, startSec = 0) => {
    if (track.source === 'youtube' && track.youtubeVideoId) {
      audioEngine.suspendForExternalPlayer();
      youtubePlayerController.loadAndPlay(track.youtubeVideoId, startSec);
    } else {
      youtubePlayerController.pause();
      audioEngine.play(track, startSec);
    }
  }, []);

  const upgradeTokenRef = useRef(0);
  const currentTrackIdRef = useRef<string | null>(null);
  const currentTimeSecRef = useRef(0);
  const isPlayingRef = useRef(false);

  useEffect(() => {
    currentTrackIdRef.current = currentTrackId;
  }, [currentTrackId]);

  useEffect(() => {
    currentTimeSecRef.current = currentTimeSec;
  }, [currentTimeSec]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  const autoAttemptedImportIdsRef = useRef<Set<string>>(new Set());

  // Quietly auto-resolve any unlinked "Metadata Only" imported tracks once per session
  useEffect(() => {
    if (!hydrated || autoMatchProgress.running) return;
    const pending = tracks
      .filter(
        (t) =>
          !t.playable &&
          t.source === 'imported' &&
          !autoAttemptedImportIdsRef.current.has(t.id)
      )
      .slice(0, 12);
    if (pending.length === 0) return;

    for (const t of pending) {
      autoAttemptedImportIdsRef.current.add(t.id);
    }

    let cancelled = false;
    autoMatchUnmatchedTracks(pending, tracks)
      .then((summary) => {
        if (cancelled || summary.matches.length === 0) return;
        const matchMap = new Map(summary.matches.map((m) => [m.unmatchedId, m.matchedTrack]));
        setTracks((prev) =>
          prev.map((t) => {
            const found = matchMap.get(t.id);
            return found ? musicService.linkUnmatchedTrack(t, { mode: 'audius', matchedTrack: found }) : t;
          })
        );
      })
      .catch(() => {
        // Leave gracefully if offline
      });

    return () => {
      cancelled = true;
    };
  }, [hydrated, tracks, autoMatchProgress.running]);

  // Playback helpers
  const playTrack = useCallback((track: Track, contextTracks?: Track[], contextLabel?: string) => {
    if (!track.playable) {
      if (track.source === 'imported') {
        showToast(`Finding playable audio for "${track.title}"…`);
        autoMatchUnmatchedTracks([track], tracks)
          .then((summary) => {
            const match = summary.matches[0]?.matchedTrack;
            if (!match) {
              setSpotifyTrack(track);
              return;
            }
            const linked = musicService.linkUnmatchedTrack(track, {
              mode: 'audius',
              matchedTrack: match,
            });
            setTracks((prev) => prev.map((t) => (t.id === track.id ? linked : t)));
            hasUserInteractedPlaybackRef.current = true;
            setCurrentTrackId(linked.id);
            setCurrentTimeSec(0);
            setIsPlaying(true);
            startEngineForTrack(linked, 0);
            setRecentIds((prev) => [linked.id, ...prev.filter((id) => id !== linked.id)].slice(0, 24));
            recordTrackPlay(linked.id);
            showToast(`Matched & playing "${linked.title}"`);
          })
          .catch(() => {
            setSpotifyTrack(track);
          });
        return;
      }
      setSpotifyTrack(track);
      return;
    }

    const token = ++upgradeTokenRef.current;
    let trackToPlay = track;
    let upgradedFromPreview = false;

    // Instant 0ms upgrade when a full-length playable version already exists in memory
    if ((track.isPreview || track.source === 'preview') && !track.isLive) {
      const localFull = pickBestFullTrackMatch(track, tracks);
      if (localFull) {
        trackToPlay = {
          ...localFull.track,
          artwork: localFull.track.artwork?.imageUrl ? localFull.track.artwork : track.artwork,
        };
        upgradedFromPreview = true;
      }
    }

    hasUserInteractedPlaybackRef.current = true;
    setCurrentTrackId(trackToPlay.id);
    setCurrentTimeSec(0);
    setIsPlaying(true);
    startEngineForTrack(trackToPlay, 0);

    if (upgradedFromPreview) {
      showToast(`Playing full version of "${track.title}"`);
    }

    setRecentIds((prev) => [trackToPlay.id, ...prev.filter((id) => id !== trackToPlay.id)].slice(0, 24));
    recordTrackPlay(trackToPlay.id);

    if (contextTracks && contextTracks.length > 0) {
      const playableContext = contextTracks.filter((t) => t.playable);
      // Ensure any just-fetched tracks exist in global state so Queue never drops them
      setTracks((prev) => {
        const existing = new Set(prev.map((t) => t.id));
        const additions = [trackToPlay, ...playableContext].filter((t) => !existing.has(t.id));
        return additions.length > 0 ? [...prev, ...additions] : prev;
      });

      const clickedIdx = playableContext.findIndex((t) => t.id === track.id);
      const orderedIds =
        clickedIdx >= 0
          ? [
              ...playableContext.slice(clickedIdx).map((t) => (t.id === track.id ? trackToPlay.id : t.id)),
              ...playableContext.slice(0, clickedIdx).map((t) => t.id),
            ]
          : [trackToPlay.id, ...playableContext.filter((t) => t.id !== track.id && t.id !== trackToPlay.id).map((t) => t.id)];

      setQueueIds(orderedIds);
      if (contextLabel) {
        setQueueContextLabel(contextLabel);
      } else {
        setQueueContextLabel(trackToPlay.artist);
      }
    } else {
      setTracks((prev) => (prev.some((t) => t.id === trackToPlay.id) ? prev : [...prev, trackToPlay]));
      setQueueIds((prev) => {
        const idx = prev.indexOf(trackToPlay.id);
        if (idx >= 0) {
          return [...prev.slice(idx), ...prev.slice(0, idx)];
        }
        return [trackToPlay.id, ...prev];
      });
    }

    // Background Smart Full-Track Upgrade for 30s previews (seamless swap if user is still listening)
    if (!upgradedFromPreview && (track.isPreview || track.source === 'preview') && !track.isLive) {
      resolveFullTrack(track, tracks)
        .then((hit) => {
          if (!hit || upgradeTokenRef.current !== token) return;
          if (currentTrackIdRef.current !== track.id) return;

          const fullTrack = hit.track;
          const resumeSec = Math.max(0, Math.min(fullTrack.durationSec - 2, currentTimeSecRef.current));

          setTracks((prev) => (prev.some((t) => t.id === fullTrack.id) ? prev : [...prev, fullTrack]));
          setQueueIds((prev) => {
            const seen = new Set<string>();
            return prev
              .map((id) => (id === track.id ? fullTrack.id : id))
              .filter((id) => (seen.has(id) ? false : (seen.add(id), true)));
          });
          setRecentIds((prev) => {
            const seen = new Set<string>();
            return prev
              .map((id) => (id === track.id ? fullTrack.id : id))
              .filter((id) => (seen.has(id) ? false : (seen.add(id), true)));
          });
          setCurrentTrackId(fullTrack.id);
          if (isPlayingRef.current) {
            startEngineForTrack(fullTrack, resumeSec);
          }
          showToast(`Playing full version of "${fullTrack.title}"`);
        })
        .catch(() => {
          // Preview keeps playing cleanly if background resolution fails
        });
    }
  }, [startEngineForTrack, tracks, showToast, recordTrackPlay]);

  const handleTogglePlay = useCallback(() => {
    if (!currentTrack) return;
    hasUserInteractedPlaybackRef.current = true;
    if (isPlaying) {
      if (currentTrack.source === 'youtube') {
        youtubePlayerController.pause();
      } else {
        audioEngine.pause();
      }
      setIsPlaying(false);
    } else {
      startEngineForTrack(currentTrack, currentTimeSec);
      setIsPlaying(true);
    }
  }, [currentTrack, isPlaying, currentTimeSec, startEngineForTrack]);

  const autoplayBusyRef = useRef(false);
  const prefetchedSeedIdsRef = useRef<Set<string>>(new Set());

  const fetchSimilarForAutoplay = useCallback(
    async (seedTrack: Track | null, existingIds: Set<string>, maxCount = 6): Promise<Track[]> => {
      if (seedTrack && !seedTrack.isLive) {
        const simRes = await youtubeService.fetchSimilarTracks({
          videoId: seedTrack.youtubeVideoId,
          artist: seedTrack.artist,
          title: seedTrack.title,
          limit: 16,
        });
        if (simRes.tracks.length > 0) {
          const picks = filterAndDiversifySimilarTracks(seedTrack, simRes.tracks, existingIds, maxCount);
          if (picks.length > 0) return picks;
        }
      }

      // Fallback when automix returns empty: query YouTube Music & Audius by artist/genre
      const queries = buildAutoplaySeedQueries(seedTrack);
      const results = await Promise.allSettled([
        ...queries.map((q) => youtubeService.searchTracks(q, 8)),
        onlineStreamingService.searchAudiusTracks(queries[0], 6),
      ]);
      const onlineCandidates: Track[] = [];
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value.tracks.length > 0) {
          onlineCandidates.push(...r.value.tracks);
        }
      }
      return pickSimilarOnlineTracks(seedTrack, onlineCandidates, existingIds, maxCount);
    },
    []
  );

  // Seamless Spotify-style prefetch: when Autoplay is on and the current track is the
  // last item in the queue, quietly load real similar songs ahead of time so there is
  // zero silence when the song ends or the user clicks Next.
  useEffect(() => {
    if (!settings.autoplay || !currentTrack || currentTrack.isLive) return;
    if (repeatMode === 'one' || repeatMode === 'all') return;
    const idx = currentTrackId ? queueIds.indexOf(currentTrackId) : -1;
    const remainingAfter = idx >= 0 ? queueIds.length - 1 - idx : 0;
    if (remainingAfter > 0) return;
    if (autoplayBusyRef.current) return;
    if (prefetchedSeedIdsRef.current.has(currentTrack.id)) return;

    prefetchedSeedIdsRef.current.add(currentTrack.id);
    if (prefetchedSeedIdsRef.current.size > 40) {
      const oldest = prefetchedSeedIdsRef.current.values().next().value;
      if (oldest) prefetchedSeedIdsRef.current.delete(oldest);
    }

    const seedTrack = currentTrack;
    const existingIds = new Set([...recentIds, ...queueIds, seedTrack.id]);
    let cancelled = false;

    fetchSimilarForAutoplay(seedTrack, existingIds, 6).then((picks) => {
      if (cancelled || picks.length === 0) return;
      handleAddOnlineTracks(picks);
      setQueueIds((prev) => {
        const additions = picks.map((t) => t.id).filter((id) => !prev.includes(id));
        return additions.length > 0 ? [...prev, ...additions] : prev;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [
    settings.autoplay,
    repeatMode,
    currentTrack,
    currentTrackId,
    queueIds,
    recentIds,
    fetchSimilarForAutoplay,
    handleAddOnlineTracks,
  ]);

  const handleNext = useCallback(() => {
    if (queueTracks.length === 0 && !settings.autoplay) return;
    if (repeatMode === 'one' && currentTrack) {
      setCurrentTimeSec(0);
      startEngineForTrack(currentTrack, 0);
      setIsPlaying(true);
      return;
    }
    const idx = currentTrackId ? queueTracks.findIndex((t) => t.id === currentTrackId) : -1;
    const nextTrack = queueTracks[idx + 1] ?? (repeatMode === 'all' ? queueTracks[0] : null);
    if (nextTrack) {
      setCurrentTrackId(nextTrack.id);
      setCurrentTimeSec(0);
      setIsPlaying(true);
      startEngineForTrack(nextTrack, 0);
      setRecentIds((prev) => [nextTrack.id, ...prev.filter((id) => id !== nextTrack.id)].slice(0, 24));
      recordTrackPlay(nextTrack.id);
      return;
    }

    // Infinite Autoplay: fetch real similar songs (YouTube Music getUpNext automix) first
    if (settings.autoplay) {
      if (!autoplayBusyRef.current) {
        autoplayBusyRef.current = true;
        const seedTrack = currentTrack;
        const existingIds = new Set([...recentIds, ...queueIds, ...(seedTrack ? [seedTrack.id] : [])]);

        fetchSimilarForAutoplay(seedTrack, existingIds, 6)
          .then((picks) => {
            if (picks.length > 0) {
              const first = picks[0];
              handleAddOnlineTracks(picks);
              setQueueIds((prev) => [...prev, ...picks.map((t) => t.id).filter((id) => !prev.includes(id))]);
              setQueueContextLabel(seedTrack ? `Similar to ${seedTrack.title}` : 'Autoplay');
              setCurrentTrackId(first.id);
              setCurrentTimeSec(0);
              setIsPlaying(true);
              startEngineForTrack(first, 0);
              setRecentIds((prev) => [first.id, ...prev.filter((id) => id !== first.id)].slice(0, 24));
              showToast(seedTrack ? `Playing similar to ${seedTrack.title}` : 'Autoplay added similar tracks');
              return;
            }

            // Offline / empty fallback: pick the closest playable track still in local library
            const fallbackPick = pickNextAutoplayTrack(seedTrack, tracks, recentIds, queueIds);
            if (!fallbackPick) {
              youtubePlayerController.pause();
              audioEngine.pause();
              setIsPlaying(false);
              setCurrentTimeSec(0);
              return;
            }
            setQueueIds((prev) => (prev.includes(fallbackPick.id) ? prev : [...prev, fallbackPick.id]));
            setQueueContextLabel('Autoplay');
            setCurrentTrackId(fallbackPick.id);
            setCurrentTimeSec(0);
            setIsPlaying(true);
            startEngineForTrack(fallbackPick, 0);
            setRecentIds((prev) => [fallbackPick.id, ...prev.filter((id) => id !== fallbackPick.id)].slice(0, 24));
          })
          .finally(() => {
            autoplayBusyRef.current = false;
          });
        return;
      }
    }

    youtubePlayerController.pause();
    audioEngine.pause();
    setIsPlaying(false);
    setCurrentTimeSec(0);
  }, [
    queueTracks,
    queueIds,
    repeatMode,
    currentTrack,
    currentTrackId,
    tracks,
    recentIds,
    settings.autoplay,
    startEngineForTrack,
    fetchSimilarForAutoplay,
    handleAddOnlineTracks,
    showToast,
    recordTrackPlay,
  ]);

  const handlePrev = useCallback(() => {
    if (currentTimeSec > 4 && currentTrack) {
      setCurrentTimeSec(0);
      if (currentTrack.source === 'youtube') youtubePlayerController.seek(0);
      else audioEngine.seek(0);
      return;
    }
    if (queueTracks.length === 0) return;
    const idx = currentTrackId ? queueTracks.findIndex((t) => t.id === currentTrackId) : 0;
    const prevTrack = queueTracks[idx - 1] ?? queueTracks[queueTracks.length - 1];
    if (prevTrack) {
      setCurrentTrackId(prevTrack.id);
      setCurrentTimeSec(0);
      setIsPlaying(true);
      startEngineForTrack(prevTrack, 0);
    }
  }, [currentTimeSec, currentTrack, queueTracks, currentTrackId, startEngineForTrack]);

  const handleNextRef = useRef<() => void>(() => {});
  useEffect(() => {
    handleNextRef.current = handleNext;
  }, [handleNext]);

  // Wire real HTMLAudioElement error notifications and ended auto-advance
  useEffect(() => {
    audioEngine.setCallbacks({
      onError: (msg) => showToast(msg),
      onEnded: () => handleNextRef.current(),
    });
    return () => {
      audioEngine.setCallbacks({});
    };
  }, [showToast]);

  // Sync playback clock to real YouTube IFrame / HTMLAudioElement position when streaming; timer fallback for mock local samples
  useEffect(() => {
    if (!isPlaying || !currentTrack || currentTrack.isLive) return;
    const interval = window.setInterval(() => {
      if (currentTrack.source === 'youtube') {
        const ytTime = youtubePlayerController.getCurrentTime();
        if (ytTime !== null) {
          setCurrentTimeSec(Math.min(currentTrack.durationSec, ytTime));
        }
        return;
      }
      if (audioEngine.hasRealMedia()) {
        const realTime = audioEngine.getCurrentTime();
        if (realTime !== null) {
          setCurrentTimeSec(Math.min(currentTrack.durationSec, realTime));
        }
        return;
      }
      setCurrentTimeSec((prev) => {
        const next = prev + 0.25;
        if (next >= currentTrack.durationSec) {
          handleNextRef.current();
          return 0;
        }
        return next;
      });
    }, 250);
    return () => window.clearInterval(interval);
  }, [isPlaying, currentTrack]);

  // Prefetch next queued track ~20s before current track ends for gapless transitions
  useEffect(() => {
    if (!isPlaying || !currentTrack || currentTrack.isLive || currentTrack.durationSec <= 0) return;
    if (currentTrack.durationSec - currentTimeSec > 20) return;
    const idx = queueTracks.findIndex((t) => t.id === currentTrack.id);
    const nextTrack =
      queueTracks[idx + 1] ?? (repeatMode === 'all' ? queueTracks[0] : null);
    if (nextTrack && nextTrack.id !== currentTrack.id) {
      audioEngine.prefetch(nextTrack);
    }
  }, [isPlaying, currentTrack, currentTimeSec, queueTracks, repeatMode]);

  // Global desktop keyboard shortcuts (ignores form inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowRight' && e.shiftKey) {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft' && e.shiftKey) {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'ArrowRight' && !e.metaKey && !e.ctrlKey && currentTrack && !currentTrack.isLive) {
        e.preventDefault();
        const clamped = Math.max(0, Math.min(currentTrack.durationSec, currentTimeSec + 5));
        setCurrentTimeSec(clamped);
        if (currentTrack.source === 'youtube') youtubePlayerController.seek(clamped);
        else audioEngine.seek(clamped);
      } else if (e.key === 'ArrowLeft' && !e.metaKey && !e.ctrlKey && currentTrack && !currentTrack.isLive) {
        e.preventDefault();
        const clamped = Math.max(0, Math.min(currentTrack.durationSec, currentTimeSec - 5));
        setCurrentTimeSec(clamped);
        if (currentTrack.source === 'youtube') youtubePlayerController.seek(clamped);
        else audioEngine.seek(clamped);
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'm') {
          setMuted((prev) => {
            const next = !prev;
            audioEngine.setMuted(next);
            youtubePlayerController.setMuted(next);
            return next;
          });
        } else if (lower === 'l') {
          setRightPanelTab('lyrics');
          setRightPanelOpen((prev) => (rightPanelTab === 'lyrics' ? !prev : true));
        } else if (lower === 'q') {
          setRightPanelTab('queue');
          setRightPanelOpen((prev) => (rightPanelTab === 'queue' ? !prev : true));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay, handleNext, handlePrev, currentTrack, currentTimeSec, rightPanelTab]);

  // Lock-screen & OS media key controls (Media Session API)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !currentTrack) {
      return;
    }
    const ms = navigator.mediaSession;
    try {
      const artwork: MediaImage[] = currentTrack.artwork.imageUrl
        ? [{ src: currentTrack.artwork.imageUrl, sizes: '512x512', type: 'image/jpeg' }]
        : [];
      ms.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        artwork,
      });
      ms.playbackState = isPlaying ? 'playing' : 'paused';
      ms.setActionHandler('play', () => {
        if (!isPlaying) handleTogglePlay();
      });
      ms.setActionHandler('pause', () => {
        if (isPlaying) handleTogglePlay();
      });
      ms.setActionHandler('previoustrack', () => handlePrev());
      ms.setActionHandler('nexttrack', () => handleNext());
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number' && !currentTrack.isLive) {
          const clamped = Math.max(0, Math.min(currentTrack.durationSec, details.seekTime));
          setCurrentTimeSec(clamped);
          if (currentTrack.source === 'youtube') youtubePlayerController.seek(clamped);
          else audioEngine.seek(clamped);
        }
      });
    } catch {
      // Ignore browsers with partial Media Session support
    }
  }, [currentTrack, isPlaying, handleTogglePlay, handlePrev, handleNext]);

  // Keep OS media overlay progress bar synced
  useEffect(() => {
    if (
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator) ||
      typeof navigator.mediaSession.setPositionState !== 'function' ||
      !currentTrack ||
      currentTrack.isLive ||
      currentTrack.durationSec <= 0
    ) {
      return;
    }
    try {
      navigator.mediaSession.setPositionState({
        duration: currentTrack.durationSec,
        playbackRate: isPlaying ? 1 : 0,
        position: Math.max(0, Math.min(currentTrack.durationSec, currentTimeSec)),
      });
    } catch {
      // Ignore browsers rejecting position state updates
    }
  }, [currentTrack, isPlaying, Math.floor(currentTimeSec)]);

  const handleSeek = (sec: number) => {
    if (!currentTrack || currentTrack.isLive) return;
    const clamped = Math.max(0, Math.min(currentTrack.durationSec, sec));
    setCurrentTimeSec(clamped);
    if (currentTrack.source === 'youtube') {
      youtubePlayerController.seek(clamped);
    } else {
      audioEngine.seek(clamped);
    }
  };

  const handleVolumeChange = (vol: number) => {
    setVolume(vol);
    setMuted(vol === 0);
    audioEngine.setVolume(vol);
    audioEngine.setMuted(vol === 0);
    youtubePlayerController.setVolume(vol);
    youtubePlayerController.setMuted(vol === 0);
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    audioEngine.setMuted(nextMuted);
    youtubePlayerController.setMuted(nextMuted);
  };

  const handleEqChange = (nextEq: EQSettings) => {
    setEq(nextEq);
    audioEngine.setEq(nextEq);
  };

  const handleToggleSmartShuffle = () => {
    setSmartShuffle((prev) => {
      const next = !prev;
      if (next && queueTracks.length > 2) {
        const shuffled = computeSmartShuffleOrder(queueTracks, {
          currentTrackId: currentTrackId ?? undefined,
          fewerRepeats: settings.fewerRepeats,
          recentlyPlayedIds: recentIds,
        });
        setQueueIds(shuffled.orderedTrackIds);
        showToast(
          settings.fewerRepeats
            ? 'Smart Shuffle enabled — Fewer Repeats active.'
            : 'Smart Shuffle enabled — balanced artist spacing.'
        );
      } else {
        showToast(next ? 'Smart Shuffle enabled.' : 'Smart Shuffle off.');
      }
      return next;
    });
  };

  const handleSmartShufflePlay = (contextTracks: Track[], contextLabel?: string) => {
    const playable = contextTracks.filter((t) => t.playable);
    if (playable.length === 0) return;
    const shuffled = computeSmartShuffleOrder(playable, {
      fewerRepeats: settings.fewerRepeats,
      recentlyPlayedIds: recentIds,
    });
    setSmartShuffle(true);
    setQueueIds(shuffled.orderedTrackIds);
    if (contextLabel) setQueueContextLabel(contextLabel);
    const first = trackById.get(shuffled.orderedTrackIds[0]) ?? playable.find((t) => t.id === shuffled.orderedTrackIds[0]);
    if (first) {
      hasUserInteractedPlaybackRef.current = true;
      setCurrentTrackId(first.id);
      setCurrentTimeSec(0);
      setIsPlaying(true);
      startEngineForTrack(first, 0);
      setRecentIds((prev) => [first.id, ...prev.filter((id) => id !== first.id)].slice(0, 24));
    }
    showToast(`Smart Shuffling ${shuffled.orderedTrackIds.length} tracks.`);
  };

  const handleCycleRepeat = () => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  };

  const handleToggleLike = (trackId: string) => {
    setLikedTrackIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) {
        next.delete(trackId);
      } else {
        next.add(trackId);
      }
      return next;
    });
  };

  const handlePlayNext = (trackId: string) => {
    const track = trackById.get(trackId);
    if (!track || !track.playable) return;
    setQueueIds((prev) => {
      const filtered = prev.filter((id) => id !== trackId);
      if (currentTrackId && filtered[0] === currentTrackId) {
        return [filtered[0], trackId, ...filtered.slice(1)];
      }
      return [trackId, ...filtered];
    });
    showToast(`Added "${track.title}" to play next.`);
  };

  const handleMoveQueueItem = (index: number, direction: 'up' | 'down') => {
    const target = direction === 'up' ? index - 1 : index + 1;
    setQueueIds((prev) => musicService.reorderQueue(prev, index, target));
  };

  const handleReorderQueueItem = (fromIndex: number, toIndex: number) => {
    setQueueIds((prev) => musicService.reorderQueue(prev, fromIndex, toIndex));
  };

  const handleRemoveQueueItem = (index: number) => {
    setQueueIds((prev) => prev.filter((_, i) => i !== index));
  };

  const handleClearQueue = () => {
    setQueueIds(currentTrackId ? [currentTrackId] : []);
  };

  const handleToggleRightPanel = (tab: RightPanelTab) => {
    if (rightPanelOpen && rightPanelTab === tab) {
      setRightPanelOpen(false);
    } else {
      setRightPanelTab(tab);
      setRightPanelOpen(true);
    }
  };

  // Playlist operations
  const handleCreatePlaylist = (name: string, description: string) => {
    const now = new Date().toISOString().slice(0, 10);
    const pl: Playlist = {
      id: `pl-${Date.now().toString(36)}`,
      name,
      description,
      trackIds: [],
      createdAt: now,
      updatedAt: now,
      origin: 'user',
      artwork: {
        palette: ['#18080e', '#381321', '#f06078'],
        motif: 'prism',
        monogram: name.slice(0, 2).toUpperCase(),
      },
    };
    setPlaylists((prev) => [pl, ...prev]);
    setCreatePlaylistOpen(false);
    navigate({ view: 'playlist', playlistId: pl.id });
    showToast(`Created playlist "${name}".`);
  };

  const handleAddToPlaylist = (trackId: string, playlistId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        if (pl.trackIds.includes(trackId)) return pl;
        return {
          ...pl,
          trackIds: [...pl.trackIds, trackId],
          updatedAt: new Date().toISOString().slice(0, 10),
        };
      })
    );
    const plName = playlists.find((p) => p.id === playlistId)?.name ?? 'playlist';
    showToast(`Added to ${plName}.`);
  };

  const handleMovePlaylistTrack = (playlistId: string, index: number, direction: 'up' | 'down') => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const ids = [...pl.trackIds];
        const target = direction === 'up' ? index - 1 : index + 1;
        if (target < 0 || target >= ids.length) return pl;
        [ids[index], ids[target]] = [ids[target], ids[index]];
        return { ...pl, trackIds: ids, updatedAt: new Date().toISOString().slice(0, 10) };
      })
    );
  };

  const handleReorderPlaylistTrack = (playlistId: string, fromIndex: number, toIndex: number) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const reordered = musicService.reorderQueue(pl.trackIds, fromIndex, toIndex);
        return { ...pl, trackIds: reordered, updatedAt: new Date().toISOString().slice(0, 10) };
      })
    );
  };

  const handleUpdatePlaylist = (playlistId: string, patch: { name: string; description: string }) => {
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId
          ? { ...pl, name: patch.name, description: patch.description, updatedAt: new Date().toISOString().slice(0, 10) }
          : pl
      )
    );
    showToast(`Saved changes to "${patch.name}".`);
  };

  const handleRemovePlaylistTrack = (playlistId: string, trackId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId
          ? { ...pl, trackIds: pl.trackIds.filter((id) => id !== trackId) }
          : pl
      )
    );
  };

  const requestDeletePlaylist = useCallback(
    (playlistId: string) => {
      const target = playlists.find((p) => p.id === playlistId);
      if (target) setDeletePlaylistTarget(target);
    },
    [playlists]
  );

  const handleDeletePlaylist = useCallback(
    (playlistId: string) => {
      const targetIndex = playlists.findIndex((p) => p.id === playlistId);
      if (targetIndex < 0) return;
      const target = playlists[targetIndex];
      setPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
      if (currentRoute.view === 'playlist' && currentRoute.playlistId === playlistId) {
        navigate({ view: 'library', sourceFilter: 'all' });
      }
      showToast(`Removed "${target.name}"`, {
        label: 'Undo',
        onClick: () => {
          setPlaylists((prev) => {
            if (prev.some((p) => p.id === target.id)) return prev;
            const copy = [...prev];
            copy.splice(Math.min(targetIndex, copy.length), 0, target);
            return copy;
          });
        },
      });
    },
    [playlists, currentRoute, navigate, showToast]
  );

  const handleExportCsv = (playlist: Playlist) => {
    const csv = musicService.exportPlaylistCsv(playlist, tracks);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${playlist.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported "${playlist.name}.csv".`);
  };

  const handleConfirmImport = (
    preview: ImportPreview,
    matchedNewTracks: Track[] = [],
    options?: { autoPlay?: boolean; startTrackId?: string }
  ) => {
    const existingIds = new Set(tracks.map((t) => t.id));
    const additions = matchedNewTracks.filter((t) => !existingIds.has(t.id));
    const baseTracks = additions.length > 0 ? [...tracks, ...additions] : tracks;
    const { playlist, newTracks } = musicService.materializeImport(preview, baseTracks);
    const mergedAll = [...baseTracks, ...newTracks];
    if (additions.length > 0 || newTracks.length > 0) {
      setTracks((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        const toAppend = [...additions, ...newTracks].filter((t) => !seen.has(t.id));
        return toAppend.length > 0 ? [...prev, ...toAppend] : prev;
      });
    }
    setPlaylists((prev) => [playlist, ...prev]);
    setImportModalTab(null);
    navigate({ view: 'playlist', playlistId: playlist.id });

    if (options?.autoPlay) {
      const byId = new Map(mergedAll.map((t) => [t.id, t]));
      const playablePlaylistTracks = playlist.trackIds
        .map((id) => byId.get(id))
        .filter((t): t is Track => Boolean(t && t.playable));
      const startTrack =
        (options.startTrackId ? playablePlaylistTracks.find((t) => t.id === options.startTrackId) : undefined) ??
        playablePlaylistTracks[0];
      if (startTrack) {
        playTrack(startTrack, playablePlaylistTracks, playlist.name);
        showToast(
          `Playing "${startTrack.title}" (${preview.matchedCount} of ${preview.totalRows} matched).`
        );
        return;
      }
    }

    showToast(
      `Imported "${playlist.name}" (${preview.matchedCount} matched, ${preview.unmatchedCount} unmatched).`
    );
  };

  const handleAddLocalTracks = (newTracks: Track[]) => {
    setTracks((prev) => [...newTracks, ...prev]);
    navigate({ view: 'library', sourceFilter: 'local' });
    showToast(`Indexed ${newTracks.length} local audio ${newTracks.length === 1 ? 'file' : 'files'}.`);
  };

  const handleLinkUnmatchedTrack = (trackId: string, payload: UnmatchedLinkPayload) => {
    const target = trackById.get(trackId);
    if (!target) return;
    const updated = musicService.linkUnmatchedTrack(target, payload);
    setTracks((prev) => prev.map((t) => (t.id === trackId ? updated : t)));
    showToast(
      payload.mode === 'audius'
        ? `Matched "${target.title}" to a playable stream.`
        : `Linked "${target.title}" to a local file.`
    );
  };

  const handleAutoMatchAll = async (subset?: Track[]) => {
    if (autoMatchProgress.running) return;
    const unmatched = (subset ?? tracks).filter((t) => !t.playable && t.source === 'imported');
    if (unmatched.length === 0) {
      showToast('All imported tracks are already matched.');
      return;
    }

    setAutoMatchProgress({ running: true, done: 0, total: unmatched.length });
    try {
      const summary = await autoMatchUnmatchedTracks(unmatched, tracks, {
        onProgress: (done, total) => setAutoMatchProgress({ running: true, done, total }),
      });

      if (summary.matches.length > 0) {
        const matchMap = new Map(summary.matches.map((m) => [m.unmatchedId, m.matchedTrack]));
        setTracks((prev) =>
          prev.map((t) => {
            const found = matchMap.get(t.id);
            return found ? musicService.linkUnmatchedTrack(t, { mode: 'audius', matchedTrack: found }) : t;
          })
        );
        showToast(
          `Matched ${summary.matchedCount} of ${unmatched.length} unmatched ${unmatched.length === 1 ? 'track' : 'tracks'}.`
        );
      } else {
        showToast('No automatic matches found. Try linking files or searching manually.');
      }
    } finally {
      setAutoMatchProgress({ running: false, done: 0, total: 0 });
    }
  };

  const handleUpdateSettings = (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if (typeof patch.crossfadeSec === 'number') {
        audioEngine.setCrossfadeSec(next.crossfadeSec);
      }
      if (typeof patch.audioOutputDevice === 'string' || typeof patch.wasapiExclusive === 'boolean') {
        audioEngine.setAudioOutput(next.audioOutputDevice, next.wasapiExclusive);
      }
      if (typeof patch.fewerRepeats === 'boolean') {
        setSmartShuffle(patch.fewerRepeats);
      }
      if (patch.youtubeMiniPlayerMode === 'compact' || patch.youtubeMiniPlayerMode === 'expanded') {
        lastVideoSizeRef.current = patch.youtubeMiniPlayerMode;
      }
      return next;
    });
  };

  const handleToggleVideoMiniPlayer = () => {
    const nextMode: YouTubeMiniPlayerMode =
      settings.youtubeMiniPlayerMode === 'audio' ? lastVideoSizeRef.current : 'audio';
    handleUpdateSettings({ youtubeMiniPlayerMode: nextMode });
  };

  const handleScanFolder = async (folderPath: string) => {
    const discovered = await musicService.scanLocalFolder(folderPath);
    setTracks((prev) => [...discovered, ...prev]);
    showToast(`Scanned ${folderPath} — added ${discovered.length} tracks.`);
  };

  const handleClearCache = async () => {
    const res = await musicService.clearDiskCache();
    setCacheStats(musicService.getCacheStats());
    const freedLabel = formatCacheSize({
      entries: 0,
      usedBytes: res.freedBytes,
      usedMb: res.freedMb,
      activeBuckets: 0,
      totalBuckets: 256,
    });
    showToast(`Cleared ${freedLabel} of cached metadata, lyrics & API responses.`);
  };

  const handleExportBackup = useCallback(() => {
    const payload = buildBackupPayload({
      customTracks: tracks.filter((t) => !SEED_IDS.has(t.id) || likedTrackIds.has(t.id)),
      playlists,
      likedTrackIds: Array.from(likedTrackIds),
      recentlyPlayedIds: recentIds,
      followedArtists: loadFollowedArtistsFromStorage(),
      eq,
      settings,
      volume,
      smartShuffle,
      repeatMode,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vesper-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Exported backup (${playlists.length} playlists, ${likedTrackIds.size} likes).`);
  }, [tracks, playlists, likedTrackIds, recentIds, eq, settings, volume, smartShuffle, repeatMode, showToast]);

  const handleImportBackup = useCallback((jsonText: string) => {
    const { payload, error } = parseAndValidateBackup(jsonText);
    if (!payload) {
      showToast(error || 'Could not read backup file.');
      return;
    }

    if (payload.customTracks.length > 0) {
      setTracks((prev) => {
        const byId = new Map(prev.map((t) => [t.id, t]));
        for (const t of payload.customTracks) {
          byId.set(t.id, t);
        }
        return Array.from(byId.values());
      });
    }
    if (payload.playlists.length > 0) {
      setPlaylists(payload.playlists);
    }
    setLikedTrackIds(new Set(payload.likedTrackIds));
    setRecentIds(payload.recentlyPlayedIds.slice(0, 24));
    if (payload.followedArtists.length > 0) {
      saveFollowedArtistsToStorage(payload.followedArtists);
    }
    if (payload.eq) setEq(payload.eq);
    if (payload.settings) {
      setSettings((prev) => ({ ...prev, ...payload.settings }));
    }
    if (typeof payload.volume === 'number') setVolume(payload.volume);
    if (typeof payload.smartShuffle === 'boolean') setSmartShuffle(payload.smartShuffle);
    if (payload.repeatMode) setRepeatMode(payload.repeatMode);

    showToast(
      `Restored ${payload.playlists.length} playlists, ${payload.likedTrackIds.length} likes & ${payload.followedArtists.length} followed artists.`
    );
  }, [showToast]);

  const handleOpenAlbumForTrack = useCallback(
    (track: Track) => {
      if (!track.album) {
        navigate({ view: 'artist', artistName: track.artist });
        return;
      }
      const source: AlbumSummary['source'] =
        track.source === 'deezer' || track.source === 'audius' || track.source === 'jamendo'
          ? track.source
          : 'local';
      navigate({
        view: 'album',
        album: {
          id: `alb-${track.artist.toLowerCase()}-${track.album.toLowerCase()}`.replace(/[^a-z0-9-]+/g, '-'),
          title: track.album,
          artist: track.artist,
          year: track.year,
          coverUrl: track.artwork?.imageUrl,
          palette: track.artwork.palette,
          motif: track.artwork.motif,
          monogram: track.artwork.monogram,
          source,
          genre: track.genre,
        },
      });
    },
    [navigate]
  );

  const handleSearchChange = (q: string) => {
    setSearchQuery(q);
    if (currentRoute.view === 'search') {
      setHistory((prev) =>
        prev.map((r, i) => (i === historyIndex ? { view: 'search', query: q } : r))
      );
    } else if (q.trim()) {
      navigate({ view: 'search', query: q });
    }
  };

  const handleSearchSubmit = (q: string) => {
    const clean = q.trim();
    setSearchQuery(q);
    if (clean.length >= 2) {
      setRecentSearches(saveRecentSearch(clean));
    }
    if (currentRoute.view === 'search') {
      setHistory((prev) =>
        prev.map((r, i) => (i === historyIndex ? { view: 'search', query: q } : r))
      );
    } else {
      navigate({ view: 'search', query: q });
    }
  };

  const handleSearchFocus = () => {
    if (currentRoute.view !== 'search') {
      navigate({ view: 'search', query: searchQuery });
    }
  };

  const activePlaylist =
    currentRoute.view === 'playlist'
      ? playlists.find((p) => p.id === currentRoute.playlistId) ?? null
      : null;

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden bg-[#070709] text-[#FCFCFC]"
      style={{ '--vesper-ambient-rgb': ambientRgb } as React.CSSProperties}
    >
      {/* Main Desktop Workspace Row */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar
          route={currentRoute}
          tracks={tracks}
          playlists={playlists}
          likedCount={likedTrackIds.size}
          onNavigate={navigate}
          onOpenImportCsv={() => setImportModalTab('csv')}
          onOpenPasteSpotifyLink={() => setImportModalTab('link')}
          onOpenCreatePlaylist={() => setCreatePlaylistOpen(true)}
          onOpenAddLocal={() => setAddLocalOpen(true)}
          onDeletePlaylist={requestDeletePlaylist}
        />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <TopBar
            searchQuery={searchQuery}
            canGoBack={historyIndex > 0}
            canGoForward={historyIndex < history.length - 1}
            onGoBack={goBack}
            onGoForward={goForward}
            onSearchChange={handleSearchChange}
            onSearchSubmit={handleSearchSubmit}
            onSearchFocus={handleSearchFocus}
            onOpenAddLocal={() => setAddLocalOpen(true)}
          />

          <main ref={mainScrollRef} className="vesper-ambient-canvas min-h-0 flex-1 overflow-y-auto">
            {currentRoute.view === 'home' && (
              <HomeView
                tracks={tracks}
                playlists={playlists}
                recentIds={recentIds}
                likedTrackIds={likedTrackIds}
                followedArtists={loadFollowedArtistsFromStorage()}
                playCounts={playCounts}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                liveStatus={liveStatus}
                autoMatchProgress={autoMatchProgress}
                onAutoMatchAll={handleAutoMatchAll}
                onAddOnlineTracks={handleAddOnlineTracks}
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
                onSmartShufflePlay={handleSmartShufflePlay}
                onNavigate={navigate}
                onOpenSpotify={setSpotifyTrack}
              />
            )}

            {currentRoute.view === 'explore' && (
              <ExploreView
                tracks={tracks}
                playlists={playlists}
                recentIds={recentIds}
                followedArtists={loadFollowedArtistsFromStorage()}
                playCounts={playCounts}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                likedTrackIds={likedTrackIds}
                initialOnlineQuery={exploreSeedQuery}
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
                onSmartShufflePlay={handleSmartShufflePlay}
                onToggleLike={handleToggleLike}
                onPlayNext={handlePlayNext}
                onAddToPlaylist={handleAddToPlaylist}
                onAddOnlineTracks={handleAddOnlineTracks}
                onOpenSpotify={setSpotifyTrack}
                onLinkTrack={setLinkTrackTarget}
                onOpenAlbum={(album: AlbumSummary) => navigate({ view: 'album', album })}
                onNavigate={navigate}
              />
            )}

            {currentRoute.view === 'library' && (
              <LibraryView
                tracks={tracks}
                recentIds={recentIds}
                playlists={playlists}
                likedTrackIds={likedTrackIds}
                sourceFilter={currentRoute.sourceFilter ?? 'all'}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                autoMatchProgress={autoMatchProgress}
                onAutoMatchAll={handleAutoMatchAll}
                onSourceFilterChange={(filter: LibrarySourceFilter) =>
                  navigate({ view: 'library', sourceFilter: filter })
                }
                onOpenAlbum={(album: AlbumSummary) => navigate({ view: 'album', album })}
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
                onSmartShufflePlay={handleSmartShufflePlay}
                onToggleLike={handleToggleLike}
                onPlayNext={handlePlayNext}
                onAddToPlaylist={handleAddToPlaylist}
                onOpenSpotify={setSpotifyTrack}
                onLinkTrack={setLinkTrackTarget}
                onOpenImportCsv={() => setImportModalTab('csv')}
                onOpenPasteSpotifyLink={() => setImportModalTab('link')}
                onOpenAddLocal={() => setAddLocalOpen(true)}
              />
            )}

            {currentRoute.view === 'album' && (
              <AlbumDetailView
                album={currentRoute.album}
                catalog={tracks}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                onBack={() => navigate({ view: 'library', sourceFilter: 'albums' })}
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
                onSmartShufflePlay={handleSmartShufflePlay}
                onSearchAudius={(q) => {
                  setExploreSeedQuery(q);
                  navigate({ view: 'explore' });
                }}
                onAddOnlineTracks={handleAddOnlineTracks}
              />
            )}

            {currentRoute.view === 'artist' && (
              <ArtistView
                artistName={currentRoute.artistName}
                catalog={tracks}
                playlists={playlists}
                likedTrackIds={likedTrackIds}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                onBack={goBack}
                onOpenAlbum={(album: AlbumSummary) => navigate({ view: 'album', album })}
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
                onSmartShufflePlay={handleSmartShufflePlay}
                onToggleLike={handleToggleLike}
                onPlayNext={handlePlayNext}
                onAddToPlaylist={handleAddToPlaylist}
                onAddOnlineTracks={handleAddOnlineTracks}
                onOpenSpotify={setSpotifyTrack}
                onLinkTrack={setLinkTrackTarget}
              />
            )}

            {currentRoute.view === 'playlist' && activePlaylist && (
              <PlaylistView
                playlist={activePlaylist}
                allTracks={tracks}
                playlists={playlists}
                likedTrackIds={likedTrackIds}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
                onSmartShufflePlay={handleSmartShufflePlay}
                onToggleLike={handleToggleLike}
                onPlayNext={handlePlayNext}
                onAddToPlaylist={handleAddToPlaylist}
                onOpenSpotify={setSpotifyTrack}
                onLinkTrack={setLinkTrackTarget}
                onMoveTrack={handleMovePlaylistTrack}
                onReorderTrack={handleReorderPlaylistTrack}
                onUpdatePlaylist={handleUpdatePlaylist}
                onRemoveTrack={handleRemovePlaylistTrack}
                onDeletePlaylist={requestDeletePlaylist}
                onExportCsv={handleExportCsv}
                autoMatchProgress={autoMatchProgress}
                onAutoMatchTracks={(targets) => void handleAutoMatchAll(targets)}
              />
            )}

            {currentRoute.view === 'search' && (
              <SearchView
                query={currentRoute.query}
                snapshot={searchSnapshot}
                recentSearches={recentSearches}
                globalHits={tracks
                  .filter((t) => t.playable && t.source !== 'radio' && (t.source === 'deezer' || t.featuredTag === 'Trending'))
                  .sort((a, b) => (b.plays || 0) - (a.plays || 0))
                  .slice(0, 12)}
                freshReleases={freshReleases}
                freshReleasesLoading={freshReleasesLoading}
                playlists={playlists}
                likedTrackIds={likedTrackIds}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                onSelectQuery={handleSearchSubmit}
                onRemoveRecentSearch={(q) => setRecentSearches(removeRecentSearch(q))}
                onClearRecentSearches={() => setRecentSearches(clearRecentSearches())}
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
                onToggleLike={handleToggleLike}
                onPlayNext={handlePlayNext}
                onAddToPlaylist={handleAddToPlaylist}
                onOpenSpotify={setSpotifyTrack}
                onLinkTrack={setLinkTrackTarget}
                onOpenAlbum={(album: AlbumSummary) => navigate({ view: 'album', album })}
                onNavigate={navigate}
              />
            )}

            {currentRoute.view === 'settings' && (
              <SettingsView
                settings={settings}
                cacheStats={cacheStats}
                providerStatus={providerStatus}
                onUpdateSettings={handleUpdateSettings}
                onScanFolder={handleScanFolder}
                onClearCache={handleClearCache}
                onExportBackup={handleExportBackup}
                onImportBackup={handleImportBackup}
              />
            )}
          </main>
        </div>

        {rightPanelOpen && (
          <>
            <div
              className="fixed inset-x-0 top-0 bottom-[84px] z-30 bg-black/50 md:hidden"
              aria-hidden="true"
              onClick={() => setRightPanelOpen(false)}
            />
            <RightPanel
              tab={rightPanelTab}
              currentTrack={currentTrack}
              currentTimeSec={currentTimeSec}
              lyrics={activeLyrics}
              queueTracks={queueTracks}
              recentTracks={recentTracks}
              queueContextLabel={queueContextLabel}
              smartShuffle={smartShuffle}
              isLiked={currentTrack ? likedTrackIds.has(currentTrack.id) : false}
              onToggleLike={() => currentTrack && handleToggleLike(currentTrack.id)}
              onOpenArtist={(artistName) => navigate({ view: 'artist', artistName })}
              onTabChange={setRightPanelTab}
              onClose={() => setRightPanelOpen(false)}
              onSeek={handleSeek}
              onPlayFromQueue={(t) => playTrack(t)}
              onPlayRecent={(t) => playTrack(t, recentTracks, 'Recently played')}
              onMoveQueueItem={handleMoveQueueItem}
              onReorderQueueItem={handleReorderQueueItem}
              onRemoveQueueItem={handleRemoveQueueItem}
              onClearQueue={handleClearQueue}
              onToggleSmartShuffle={handleToggleSmartShuffle}
              onOpenFullscreenLyrics={() => setFullscreenLyricsOpen(true)}
            />
          </>
        )}
      </div>

      {/* Persistent Transport Bar */}
      <PlayerBar
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        currentTimeSec={currentTimeSec}
        durationSec={currentTrack?.durationSec ?? 0}
        volume={volume}
        muted={muted}
        smartShuffle={smartShuffle}
        autoplay={settings.autoplay}
        repeatMode={repeatMode}
        isLiked={currentTrack ? likedTrackIds.has(currentTrack.id) : false}
        rightPanelOpen={rightPanelOpen}
        rightPanelTab={rightPanelTab}
        eq={eq}
        onTogglePlay={handleTogglePlay}
        onPrev={handlePrev}
        onNext={handleNext}
        onSeek={handleSeek}
        onVolumeChange={handleVolumeChange}
        onToggleMute={handleToggleMute}
        onToggleSmartShuffle={handleToggleSmartShuffle}
        onToggleAutoplay={() =>
          handleUpdateSettings({ autoplay: !settings.autoplay })
        }
        onCycleRepeat={handleCycleRepeat}
        onToggleLike={() => currentTrack && handleToggleLike(currentTrack.id)}
        onToggleRightPanel={handleToggleRightPanel}
        onEqChange={handleEqChange}
        onOpenFullscreenLyrics={() => setFullscreenLyricsOpen(true)}
        onOpenArtist={(artistName) => navigate({ view: 'artist', artistName })}
        onOpenAlbum={handleOpenAlbumForTrack}
        videoMiniPlayerOpen={settings.youtubeMiniPlayerMode !== 'audio'}
        onToggleVideoMiniPlayer={handleToggleVideoMiniPlayer}
      />

      {/* Persistent YouTube IFrame Host & Optional Draggable Mini-Player */}
      {currentTrack &&
        currentTrack.source === 'youtube' &&
        currentTrack.youtubeVideoId && (
          <YouTubeMiniDock
            track={currentTrack}
            isPlaying={isPlaying}
            currentTimeSec={currentTimeSec}
            durationSec={currentTrack.durationSec}
            volume={volume}
            muted={muted}
            rightPanelOpen={rightPanelOpen}
            mode={settings.youtubeMiniPlayerMode}
            corner={settings.youtubeMiniPlayerCorner}
            onStateChange={(state) => {
              if (state === 'playing') setIsPlaying(true);
              else if (state === 'paused') setIsPlaying(false);
              else if (state === 'ended') handleNextRef.current();
            }}
            onError={(msg) => showToast(msg)}
            onDuration={(dur) => {
              setTracks((prev) =>
                prev.map((t) =>
                  t.id === currentTrack.id && t.durationSec !== dur
                    ? { ...t, durationSec: dur }
                    : t
                )
              );
            }}
            onTogglePlay={handleTogglePlay}
            onSeek={handleSeek}
            onToggleMute={handleToggleMute}
            onModeChange={(nextMode: YouTubeMiniPlayerMode) =>
              handleUpdateSettings({ youtubeMiniPlayerMode: nextMode })
            }
            onCornerChange={(nextCorner: MiniPlayerCorner) =>
              handleUpdateSettings({ youtubeMiniPlayerCorner: nextCorner })
            }
          />
        )}

      {/* Fullscreen Lyrics Overlay */}
      {fullscreenLyricsOpen && currentTrack && (
        <FullscreenLyricsModal
          currentTrack={currentTrack}
          isPlaying={isPlaying}
          currentTimeSec={currentTimeSec}
          lyrics={activeLyrics}
          isLiked={likedTrackIds.has(currentTrack.id)}
          onTogglePlay={handleTogglePlay}
          onPrev={handlePrev}
          onNext={handleNext}
          onSeek={handleSeek}
          onToggleLike={() => handleToggleLike(currentTrack.id)}
          onOpenArtist={(artistName) => navigate({ view: 'artist', artistName })}
          onClose={() => setFullscreenLyricsOpen(false)}
        />
      )}

      {/* Modals */}
      {importModalTab && (
        <ImportCsvModal
          catalog={tracks}
          initialTab={importModalTab}
          currentTrackId={currentTrackId}
          isPlaying={isPlaying}
          previewFn={musicService.previewExportifyImport}
          onPreviewPlay={playTrack}
          onTogglePlay={handleTogglePlay}
          onConfirmImport={handleConfirmImport}
          onClose={() => setImportModalTab(null)}
        />
      )}

      {createPlaylistOpen && (
        <CreatePlaylistModal
          onCreate={handleCreatePlaylist}
          onClose={() => setCreatePlaylistOpen(false)}
        />
      )}

      {addLocalOpen && (
        <AddLocalFilesModal
          onAddTracks={handleAddLocalTracks}
          onClose={() => setAddLocalOpen(false)}
        />
      )}

      {spotifyTrack && (
        <SpotifyHandoffModal
          track={spotifyTrack}
          onSearchAlternatives={(q) => handleSearchChange(q)}
          onLinkTrack={setLinkTrackTarget}
          onClose={() => setSpotifyTrack(null)}
        />
      )}

      {linkTrackTarget && (
        <LinkUnmatchedModal
          track={linkTrackTarget}
          catalog={tracks}
          findAudiusCandidates={musicService.findAudiusCandidates}
          onLink={handleLinkUnmatchedTrack}
          onAddOnlineTracks={handleAddOnlineTracks}
          onOpenSpotify={setSpotifyTrack}
          onClose={() => setLinkTrackTarget(null)}
        />
      )}

      {deletePlaylistTarget && (
        <DeletePlaylistModal
          playlist={deletePlaylistTarget}
          onConfirm={handleDeletePlaylist}
          onClose={() => setDeletePlaylistTarget(null)}
        />
      )}

      {/* Subtle Action Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-[102px] left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border border-[#303038] bg-[#1b1b21] px-4 py-2 text-[12.5px] font-medium text-[#FCFCFC] shadow-xl ${
            toastAction ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          <span>{toast}</span>
          {toastAction && (
            <button
              type="button"
              onClick={() => {
                toastAction.onClick();
                if (toastTimerRef.current !== null) {
                  window.clearTimeout(toastTimerRef.current);
                }
                setToast(null);
                setToastAction(null);
              }}
              className="rounded-full bg-[#D01840]/20 px-2.5 py-0.5 text-[11.5px] font-semibold text-[#F06078] transition-colors hover:bg-[#D01840] hover:text-[#FCFCFC]"
            >
              {toastAction.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
