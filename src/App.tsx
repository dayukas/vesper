import { lazy, startTransition, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Ghost } from 'lucide-react';
import type {
  AppSettings,
  CacheStats,
  EQSettings,
  GlassAccentId,
  ImportPreview,
  LibrarySourceFilter,
  LyricLine,
  MiniPlayerCorner,
  MiniPlayerThemeId,
  NavRoute,
  Playlist,
  ProviderStatus,
  RepeatMode,
  RightPanelTab,
  ThemeMode,
  Track,
  UnmatchedLinkPayload,
  YouTubeMiniPlayerMode,
} from './types/music';
import { createMockMusicService, DEFAULT_EQ, DEFAULT_SETTINGS } from './services/musicService';
import { onlineStreamingService } from './services/onlineStreamingService';
import { catalogSearchService } from './services/catalogSearchService';
import { lyricsService } from './services/lyricsService';
import { youtubeService } from './services/youtubeService';
import { deezerService } from './services/deezerService';
import { internetArchiveService } from './services/internetArchiveService';
import { fetchProviderStatus } from './services/providerConfigService';
import { youtubePlayerController } from './services/youtubePlayerService';
import { autoMatchUnmatchedTracks } from './services/autoMatchService';
import {
  buildCleanResolverQuery,
  filterFullLengthFallbackCandidates,
  mergeResolvedFullTrack,
  needsFullTrackUpgrade,
  pickBestFullTrackMatch,
  resolveFullTrack,
} from './services/fullTrackResolverService';
import {
  clearRecentSearches,
  loadRecentSearches,
  removeRecentSearch,
  runUnifiedSearch,
  saveRecentSearch,
  type UnifiedSearchSnapshot,
} from './services/unifiedSearchService';
import { audioEngine } from './services/audioEngine';
import { dualDeckEngine } from './services/dualDeckEngine';
import { computeSmartShuffleOrder } from './utils/smartShuffle';
import { formatCacheSize } from './utils/cacheSharding';
import {
  getAmbientRgbFromArtwork,
  getCachedAmbientPalette,
  sampleAmbientRgbFromImage,
} from './utils/accentColor';
import { pickNextAutoplayTrack } from './utils/autoplay';
import { loadPlaybackSession, savePlaybackSession } from './utils/playbackSession';
import { normalizeText } from './utils/formatters';
import {
  buildBackupPayload,
  loadFollowedArtistsFromStorage,
  parseAndValidateBackup,
  saveFollowedArtistsToStorage,
} from './utils/backup';
import {
  clearOfficialCoverNegativeCache,
  fetchOfficialCoverForTrack,
  getCoreTrackKey,
  invalidateOfficialCoverCacheForTrack,
  pickPreferredArtwork,
  selectNextOfficialCoverBatch,
  trackNeedsOfficialCover,
} from './utils/officialArtwork';
import {
  getTrackFallbackArtworkUrl,
  preloadArtworkUrls,
  triggerGlobalCoverReload,
  VESPER_BROKEN_TRACK_ARTWORK_EVENT,
  type BrokenTrackArtworkDetail,
} from './utils/artworkCandidates';
import {
  clampLyricsOffset,
  clampPlaybackRate,
  createTrueShuffleOrder,
  filterHiddenTracks,
  formatCountdown,
  formatPlaybackRate,
  getNormalizedTrackBlockKey,
  getPrimaryArtistName,
  isArtistBlocked,
  isTrackHidden,
  loadBlockedArtists,
  loadBlockedTracks,
  loadLyricsOffsets,
  loadShuffleHistory,
  loadShuffleMode,
  loadStartScreen,
  loadVibeBoosts,
  normalizeArtistKey,
  prioritizeUnplayedShuffle,
  recordVibeBoost,
  removeDuplicateTrackIds,
  saveBlockedArtists,
  saveBlockedTracks,
  saveLyricsOffsets,
  saveShuffleHistory,
  saveShuffleMode,
  saveStartScreen,
  saveVibeBoosts,
  shouldLoopAb,
  unblockArtistEntries,
  unblockTrackEntries,
  type BlockedTrackEntry,
  type ShuffleHistoryMap,
  type ShuffleMode,
  type SleepTimerMode,
  type StartScreen,
  type VibeBoostEntry,
} from './utils/playbackTools';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { PlayerBar } from './components/PlayerBar';
import { RightPanel } from './components/RightPanel';
import { MobileNavBar } from './components/MobileNavBar';
import { HomeView } from './components/HomeView';
import {
  computeTrackProgressAfterHiddenGap,
  isYouTubeBackgroundPause,
} from './utils/backgroundAudio';
import { clampSeekDeltaSec } from './utils/mobileLayout';
import type { CuratedMixCard } from './utils/discoveryEngine';
import { expandMixToTarget, fetchRelatedArtistsPreview } from './services/mixExpanderService';
import {
  loadRecentCollections,
  makeRecentCollectionKey,
  recordRecentCollection,
  sanitizeRestoredActiveCollectionKey,
  saveRecentCollections,
  shouldClearActiveCollectionForQueuePick,
  type RecentCollectionEntry,
} from './utils/recentPlaylists';
import {
  buildContinuationQueries,
  buildEnhancedVibeQueries,
  buildForwardQueueIds,
  buildPlaylistTasteCentroid,
  computeQueueTopUpCount,
  createEmptySkipFeedback,
  pickDiverseAnchorSeeds,
  QUEUE_REFILL_THRESHOLD,
  recordEarlySkipFeedback,
  rerankWithMMRAndDiversity,
  TARGET_QUEUE_UP_NEXT,
  type SkipFeedbackState,
} from './utils/vibeQueue';
import { ExploreView } from './components/ExploreView';
import { LabsView } from './components/LabsView';
import { LibraryView } from './components/LibraryView';
import { ArtistView } from './components/ArtistView';
import { PlaylistView } from './components/PlaylistView';
import {
  PlaylistBuilderModal,
  type PlaylistBuilderSubmitPayload,
} from './components/PlaylistBuilderModal';
import { mergeUniqueTrackIds } from './utils/playlistBuilder';
import {
  loadWorkspaceState,
  resolveRestoredPlaylistRoute,
  saveWorkspaceState,
  toPersistableRoute,
  type PersistedWorkspaceRoute,
  type WorkspaceState,
} from './utils/workspaceState';
import { SearchView } from './components/SearchView';
import { SettingsView, type SettingsSectionId } from './components/SettingsView';
import {
  DEFAULT_LAB_STATE,
  labStateToEq,
  sanitizeLabState,
  type LabEffectState,
} from './utils/labsMixer';
import {
  AddAudioUrlModal,
  AddLocalFilesModal,
  ClearOfflineModal,
  type ClearOfflineConfirmTarget,
  DeletePlaylistModal,
  ImportCsvModal,
  LinkUnmatchedModal,
  SharePlaylistModal,
  ShareTrackModal,
  SharedPlaylistPreviewModal,
  SharedTrackPreviewModal,
  SpotifyHandoffModal,
} from './components/Modals';
import { GlobalDropOverlay } from './components/GlobalDropOverlay';
import { DragGhost } from './components/DragGhost';
import { FullscreenLyricsModal } from './components/FullscreenLyricsModal';
import { MiniPlayer } from './components/MiniPlayer';
import { YouTubeMiniDock } from './components/YouTubeMiniDock';
import { applyThemeToDocument, DEFAULT_GLASS_ACCENT, DEFAULT_MINI_PLAYER_THEME, DEFAULT_THEME_MODE } from './utils/theme';
import {
  applyCustomizationToDocument,
  DEFAULT_CUSTOMIZATION,
  loadCustomization,
  resolveEffectiveRightPanelSide,
  saveCustomization,
  type UiCustomization,
  type WorkspacePreset,
} from './utils/customization';
import { computeResponsiveWorkspaceLayout } from './utils/responsiveWorkspace';
import { OfflineIndicator } from './components/OfflineIndicator';
import type { FailedDownloadItem } from './components/OfflineLibrarySection';
import { DownloadSourcePickerModal } from './components/DownloadSourcePickerModal';
import { UpdatePrompt } from './components/UpdatePrompt';
import {
  checkForDesktopUpdate,
  getDesktopAppVersion,
  installDesktopUpdate,
} from './services/desktopUpdateService';
import {
  createInitialDesktopUpdateState,
  isTauriAndroidRuntime,
  isTauriDesktopRuntime,
  shouldAutoCheckForUpdates,
  UPDATE_CHECK_STORAGE_KEY,
  type DesktopUpdateState,
} from './utils/desktopUpdater';
import {
  resolveMobileBackAction,
  type MobileBackState,
} from './utils/mobileBack';
import {
  buildDiscordArtistUrl,
  buildDiscordListenAlongUrl,
  buildDiscordPartyUrl,
  buildDiscordPresenceKey,
  buildDiscordTrackUrl,
  computeDiscordDeepLinkSeekSec,
  formatSyncTimestamp,
  loadCloseToTrayPreference,
  loadDiscordDisplayModePreference,
  loadDiscordPauseBehaviorPreference,
  loadDiscordRpcPreference,
  parseDiscordDeepLink,
  sanitizeDiscordAlbumForPresence,
  sanitizeDiscordArtworkUrl,
  saveCloseToTrayPreference,
  saveDiscordDisplayModePreference,
  saveDiscordPauseBehaviorPreference,
  saveDiscordRpcPreference,
  shouldPushDiscordPresenceUpdate,
  VESPER_DISCORD_WEB_URL,
  type DiscordDeepLink,
  type DiscordDisplayMode,
  type DiscordPauseBehavior,
  type DiscordPresenceSnapshot,
} from './utils/desktopShell';
import {
  buildListenAlongInviteUrl,
  computeListenSessionPosition,
  extractListenSessionIdFromLocation,
  isListenSessionStale,
  listenSessionTrackToTrack,
  shouldSeekForListenSync,
  type ListenSessionDoc,
} from './utils/listenAlong';
import {
  endLiveListenSession,
  joinListenerPresence,
  leaveListenerPresence,
  startLiveListenSession,
  subscribeToListenSession,
  subscribeToListenSessionListeners,
  updateLiveListenSession,
} from './services/listenAlongService';
import { ListenAlongBanner, type AutoplayBlockedState } from './components/ListenAlongBanner';
import {
  subscribeToTrayActions,
  syncCloseToTraySetting,
  syncDiscordRpcEnabled,
  syncDiscordRpcPresence,
  syncTrayPlaybackState,
} from './services/desktopShellService';
import {
  closeDetachedMiniPlayerWindow,
  focusMainDesktopWindow,
  openDetachedMiniPlayerWindow,
  pushMiniPlayerState,
  pushMiniPlayerTime,
  setDetachedMiniPlayerClickThrough,
  subscribeToMiniPlayerActions,
  subscribeToMiniPlayerClickThrough,
  subscribeToMiniPlayerClosed,
  subscribeToMiniPlayerReady,
} from './services/desktopMiniPlayerService';
import type {
  DesktopMiniPlayerAction,
  DesktopMiniPlayerStatePayload,
} from './utils/desktopMiniPlayer';
import {
  PartyDrawer,
  type PartyCreateSourceOptions,
  type PartyLoadPlaylistOptions,
} from './components/PartyDrawer';
import { partyClient, type PartyConnectionStatus } from './services/partyClient';
import {
  checkSpotifyPlaylistUpdates,
  importFromSpotifyUrl,
  parseSpotifyUrl,
} from './services/spotifyImportService';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  clearAllOfflineMedia,
  downloadTrackFileToDevice,
  listOfflineTracks,
  removeOfflineTrack,
  removeOfflineTracks,
  saveLocalFileOffline,
  saveTrackOffline,
} from './services/offlineCacheService';
import {
  deleteCloudPlaylist,
  ensureUserRootDocuments,
  loadCloudSnapshot,
  loadUserProfile,
  saveCloudLibraryState,
  saveUserProfile,
  signInWithGoogle,
  signInWithGoogleCredential,
  signOutAccount,
  subscribeAuthState,
  syncCloudPlaylistsAndTracks,
} from './services/firebaseService';
import {
  addTrackToCollabPlaylist,
  createCollabPlaylist,
  deleteCollabPlaylistCompletely,
  fetchCollabInvitePreview,
  fetchCollabTracksSnapshot,
  joinCollabPlaylist,
  leaveCollabPlaylist,
  regenerateCollabInviteCode,
  removeCollaboratorFromCollab,
  removeTrackFromCollabPlaylist,
  reorderCollabTracks,
  subscribeCollabDetails,
  subscribeMyCollabPlaylists,
  syncMemberProfileAcrossCollabs,
  updateCollabInviteEnabled,
  updateCollabPlaylistDetails,
} from './services/collabPlaylistService';
import {
  buildCollabReorderUpdates,
  canMemberRemoveCollabTrack,
  collabPlaylistToPlaylist,
  collabTrackToTrack,
  extractCollabCodeFromLocation,
  extractCollabCodeFromSearch,
  isCollabOwner,
  isCollabShareableTrack,
  type CollabInviteDoc,
  type CollabMemberDoc,
  type CollabPlaylistDoc,
  type CollabTrackContributor,
  type CollabTrackDoc,
} from './utils/collabPlaylist';
import {
  clearLocalAvatarDataUrl,
  formatUserHandle,
  isValidLocalAvatarDataUrl,
  loadLocalAvatarDataUrl,
  loadLocalProfileOverride,
  saveLocalAvatarDataUrl,
  saveLocalProfileOverride,
} from './utils/userProfile';
import { ProfileEditModal } from './components/ProfileEditModal';
import {
  CollabInviteJoinModal,
  CollabJoinByCodeModal,
  CollabManageModal,
} from './components/CollabPlaylistModal';
import {
  fetchPublicPlaylists,
  fetchPublicPlaylistTracks,
  publishPublicPlaylist,
  unpublishPublicPlaylist,
} from './services/communityPlaylistService';
import {
  buildPublishedSyncFingerprint,
  filterPublishableTracks,
  isCommunityPlaylistOwner,
  publicPlaylistDocToPlaylist,
  shouldAutoSyncPublishedPlaylist,
  type PublicPlaylistDoc,
} from './utils/communityPlaylist';
import { CommunityPublishModal } from './components/CommunityPublishModal';
import {
  cancelDesktopGoogleAuthFlow,
  reopenDesktopGoogleAuthBrowser,
  runDesktopGoogleAuthFlow,
} from './services/desktopAuthService';
import {
  formatDesktopAuthError,
  type DesktopAuthSessionInfo,
} from './utils/desktopAuth';
import {
  buildLocalTrackFromFile,
  classifyImportFiles,
  readDroppedDataTransferFiles,
} from './utils/musicImport';
import { hasDraggedFiles, nextDragDepth } from './utils/dragLogic';
import {
  DesktopAuthModal,
  type DesktopAuthModalPhase,
} from './components/DesktopAuthModal';
import {
  formatGoogleSignInError,
  getApiBaseUrl,
  isJsonApiResponse,
  resolveApiUrl,
  shouldPreferDirectKeylessApi,
} from './utils/apiBase';
import {
  BLUEPRINT_LIMITS,
  buildCloudLibraryStatePayload,
  formatCloudSyncError,
  mergeCloudAndLocalIds,
  type CloudUserInfo,
} from './utils/cloudSync';
import {
  DEFAULT_GLOBAL_APP_CONFIG,
  isVerifiedAppOwner,
  type GlobalAppConfig,
} from './utils/ownerAccess';
import {
  createSafePlaylistId,
  dedupePlaylistTrackIds,
  duplicatePlaylistRecord,
  removeTrackAtIndex,
  restoreTrackAtIndex,
  sanitizeAndRepairPlaylist,
  sortPlaylistTrackIds,
  type PlaylistSortDirection,
  type PlaylistSortKey,
} from './utils/playlistLogic';
import { fetchGlobalAppConfig } from './services/ownerDashboardService';

const OwnerDashboardView = lazy(() => import('./components/OwnerDashboardView'));
import {
  isPlaylistDueForOpenRecheck,
  isPlaylistDueForSync,
  isSpotifyPlaylistSourceUrl,
  mergeSyncedPlaylistTracks,
  normalizePlaylistSyncInterval,
  shouldBackoffPlaylistSync,
} from './utils/playlistSync';
import {
  buildInlineSharedPlaylistUrl,
  buildInlineSharedTrackUrl,
  buildSharedPlaylistUrl,
  buildSharedTrackUrl,
  extractInlineSharedPlaylistFromInput,
  extractSharedPlaylistIdFromInput,
  extractSharedPlaylistIdFromLocation,
  extractSharedPlaylistIdFromSearch,
  extractSharedPlaylistPayloadFromHash,
  extractSharedTrackIdFromLocation,
  extractSharedTrackIdFromSearch,
  extractSharedTrackPayloadFromHash,
  formatShareErrorMessage,
  materializeSharedPlaylist,
  materializeSharedTrack,
  playlistToShareRequest,
  SHARED_PLAYLIST_HASH_PARAM,
  SHARED_PLAYLIST_QUERY_PARAM,
  SHARED_TRACK_HASH_PARAM,
  SHARED_TRACK_QUERY_PARAM,
  sharedTrackToTrack,
  stripShareParamsFromHash,
  trackToShareRequest,
  type SharedPlaylistPayload,
  type SharedTrackPayload,
} from './utils/playlistShare';
import {
  buildMergedOfflineTrack,
  formatBytes,
  isOfflinePlayableTrack,
  isPreviewOnlyTrack,
  isTrackAvailableOffline,
  pickAdjacentOfflinePlayableTrack,
  type PlaylistDownloadProgress,
  usesExternalYouTubePlayer,
} from './utils/offline';
import {
  removeIdsFromTracksAndPlaylists,
  removeTrackIdFromList,
  restoreRemovedTracksAndPlaylists,
} from './utils/libraryManage';
import {
  computeExpectedPartyPosition,
  extractPartyCodeFromLocation,
  extractPartyCodeFromSearch,
  loadPartyDisplayName,
  partyTrackToTrack,
  savePartyDisplayName,
  shouldResyncPosition,
  trackToPartyTrack,
  type PartyRoomState,
  type PartySyncSnapshot,
  type PartyTrack,
} from './utils/partySync';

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

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [likedTrackIds, setLikedTrackIds] = useState<Set<string>>(new Set());
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [followedArtists, setFollowedArtists] = useState<string[]>(() =>
    loadFollowedArtistsFromStorage()
  );

  // Restore saved workspace layout (right panel open/tab + last safe view)
  const initialWorkspaceRef = useRef<WorkspaceState | null>(null);
  if (initialWorkspaceRef.current === null) {
    initialWorkspaceRef.current = loadWorkspaceState();
  }
  const savedRightPanelOpenRef = useRef<boolean>(initialWorkspaceRef.current.rightPanelOpen);
  const rightPanelAutoClosedByResizeRef = useRef(false);
  const lastPersistableRouteRef = useRef<PersistedWorkspaceRoute | null>(
    initialWorkspaceRef.current.lastRoute
  );

  // Navigation history stack (restores last safe route, else respects user's chosen default start screen)
  const [startScreen, setStartScreen] = useState<StartScreen>(() => loadStartScreen());
  const [history, setHistory] = useState<NavRoute[]>(() => {
    const savedRoute = initialWorkspaceRef.current?.lastRoute;
    const hasInvite =
      typeof window !== 'undefined' &&
      Boolean(extractPartyCodeFromLocation(window.location));
    if (!hasInvite && savedRoute && savedRoute.view !== 'playlist') {
      return [savedRoute];
    }
    const initial = loadStartScreen();
    if (initial === 'explore') return [{ view: 'explore' }];
    if (initial === 'library') return [{ view: 'library', sourceFilter: 'recent' }];
    if (initial === 'favorites') return [{ view: 'library', sourceFilter: 'liked' }];
    return [{ view: 'home' }];
  });
  const [historyIndex, setHistoryIndex] = useState(0);
  const historyRef = useRef<NavRoute[]>(history);
  historyRef.current = history;
  const historyIndexRef = useRef(0);
  historyIndexRef.current = historyIndex;
  const currentRoute: NavRoute =
    history[Math.max(0, Math.min(historyIndex, history.length - 1))] ?? { view: 'home' };
  const [searchQuery, setSearchQuery] = useState('');

  // Live expansion state for curated Home mixes (Discover Weekly, Daily Mix, Radio, Top Mixes)
  const [activeCuratedMix, setActiveCuratedMix] = useState<CuratedMixCard | null>(null);
  const [activeCuratedMixTracks, setActiveCuratedMixTracks] = useState<Track[]>([]);
  const [mixExpanding, setMixExpanding] = useState(false);
  const [mixExpandNonce, setMixExpandNonce] = useState(0);
  const mixExpandAbortRef = useRef<AbortController | null>(null);
  useEffect(() => () => mixExpandAbortRef.current?.abort(), []);

  // Track live viewport width (RAF-coalesced) so layout smoothly adapts at every window size
  const [windowWidth, setWindowWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId: number | null = null;
    const onResize = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        setWindowWidth(window.innerWidth);
      });
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Right dock panel restores open/tab state on desktop & medium-desktop widths
  const [rightPanelOpen, setRightPanelOpen] = useState<boolean>(() => {
    if (!initialWorkspaceRef.current?.rightPanelOpen) return false;
    if (typeof window !== 'undefined' && window.innerWidth < 768) return false;
    return true;
  });
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>(
    () => initialWorkspaceRef.current?.rightPanelTab ?? 'now_playing'
  );
  const rightPanelOpenRef = useRef(rightPanelOpen);
  rightPanelOpenRef.current = rightPanelOpen;
  const rightPanelTabRef = useRef(rightPanelTab);
  rightPanelTabRef.current = rightPanelTab;
  const autoOpenedNowPlayingRef = useRef(false);
  const userClosedRightPanelRef = useRef(false);
  const [miniPlayerOpen, setMiniPlayerOpen] = useState(false);
  const [detachedMiniPlayerOpen, setDetachedMiniPlayerOpen] = useState(false);
  const [miniPlayerAlwaysOnTop, setMiniPlayerAlwaysOnTop] = useState(true);
  const [miniPlayerClickThrough, setMiniPlayerClickThrough] = useState(false);
  const detachedMiniPlayerOpeningRef = useRef(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Playback state
  const [queueIds, setQueueIds] = useState<string[]>([]);
  const [queueContextLabel, setQueueContextLabel] = useState<string>('Your Library');
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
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
  const [shuffleMode, setShuffleMode] = useState<ShuffleMode>(() => loadShuffleMode());
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [playbackRate, setPlaybackRate] = useState(1);
  const [sleepMode, setSleepMode] = useState<SleepTimerMode>('off');
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [blockedTracks, setBlockedTracks] = useState<BlockedTrackEntry[]>(() => loadBlockedTracks());
  const [blockedArtists, setBlockedArtists] = useState<string[]>(() => loadBlockedArtists());
  const [shuffleHistory, setShuffleHistory] = useState<ShuffleHistoryMap>(() => loadShuffleHistory());
  const [lyricsOffsets, setLyricsOffsets] = useState<Record<string, number>>(() => loadLyricsOffsets());
  const [vibeBoosts, setVibeBoosts] = useState<VibeBoostEntry[]>(() => loadVibeBoosts());
  const [recentCollections, setRecentCollections] = useState<RecentCollectionEntry[]>(() =>
    loadRecentCollections()
  );
  const [activeCollectionKey, setActiveCollectionKey] = useState<string | null>(null);
  const [continuationState, setContinuationState] = useState<{
    startTrackId: string | null;
    label: string | null;
  }>({ startTrackId: null, label: null });
  const [partyOpen, setPartyOpen] = useState(false);
  const [partyStatus, setPartyStatus] = useState<PartyConnectionStatus>('disconnected');
  const [partyRoom, setPartyRoom] = useState<PartyRoomState | null>(null);
  const [partySelfId, setPartySelfId] = useState<string | null>(null);
  const [partyDisplayName, setPartyDisplayName] = useState<string>(() => loadPartyDisplayName());
  const [partyInitialJoinCode, setPartyInitialJoinCode] = useState<string>('');
  const [partyError, setPartyError] = useState<string | null>(null);
  const [eq, setEq] = useState<EQSettings>(DEFAULT_EQ);
  const [labEffects, setLabEffects] = useState<LabEffectState>(() => {
    try {
      const raw = localStorage.getItem('vesper_labs_state_v1');
      if (!raw) return DEFAULT_LAB_STATE;
      return sanitizeLabState(JSON.parse(raw) as Partial<LabEffectState>);
    } catch {
      return DEFAULT_LAB_STATE;
    }
  });
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [customization, setCustomization] = useState<UiCustomization>(() => loadCustomization());

  useEffect(() => {
    saveCustomization(customization);
  }, [customization]);

  useEffect(() => {
    applyThemeToDocument(
      settings.theme ?? DEFAULT_THEME_MODE,
      settings.glassAccent ?? DEFAULT_GLASS_ACCENT
    );
  }, [settings.theme, settings.glassAccent]);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus>({
    youtube: false,
    jamendo: false,
    audius: true,
    deezer: true,
  });
  const [cacheStats, setCacheStats] = useState<CacheStats>({
    entries: 0,
    usedBytes: 0,
    usedMb: 0,
    activeBuckets: 0,
    totalBuckets: 256,
  });

  // Modals & toast feedback
  const [importModalTab, setImportModalTab] = useState<'link' | 'csv' | null>(null);
  const [pendingCsvFile, setPendingCsvFile] = useState<File | null>(null);
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [downloadPickerState, setDownloadPickerState] = useState<{
    open: boolean;
    track: Track | null;
    mode: 'offline' | 'file';
  }>({ open: false, track: null, mode: 'offline' });
  const [addLocalOpen, setAddLocalOpen] = useState(false);
  const [addLocalMode, setAddLocalMode] = useState<'files' | 'folder'>('files');
  const [addAudioUrlOpen, setAddAudioUrlOpen] = useState(false);
  const [globalDropState, setGlobalDropState] = useState<{
    visible: boolean;
    hint: 'audio' | 'csv' | 'mixed';
  }>({ visible: false, hint: 'audio' });
  const globalDragDepthRef = useRef(0);
  const anyImportModalOpenRef = useRef(false);
  anyImportModalOpenRef.current = addLocalOpen || importModalTab !== null || addAudioUrlOpen;
  const [spotifyTrack, setSpotifyTrack] = useState<Track | null>(null);
  const [linkTrackTarget, setLinkTrackTarget] = useState<Track | null>(null);
  const [exploreSeedQuery, setExploreSeedQuery] = useState('');
  const [searchSnapshot, setSearchSnapshot] = useState<UnifiedSearchSnapshot | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const [ambientRgb, setAmbientRgb] = useState<string>('208, 24, 64');

  useEffect(() => {
    applyCustomizationToDocument(
      customization,
      settings.theme ?? DEFAULT_THEME_MODE,
      settings.glassAccent ?? DEFAULT_GLASS_ACCENT,
      ambientRgb
    );
  }, [customization, settings.theme, settings.glassAccent, ambientRgb]);
  const [remoteLyrics, setRemoteLyrics] = useState<Record<string, LyricLine[]>>({});
  const [fullscreenLyricsOpen, setFullscreenLyricsOpen] = useState(false);
  const [playCounts, setPlayCounts] = useState<Record<string, number>>(() => loadPlayCounts());
  const [deletePlaylistTarget, setDeletePlaylistTarget] = useState<Playlist | null>(null);
  const [sharePlaylistTarget, setSharePlaylistTarget] = useState<{ playlist: Playlist; tracks: Track[] } | null>(null);
  const [sharePlaylistUrl, setSharePlaylistUrl] = useState<string | null>(null);
  const [sharePlaylistLoading, setSharePlaylistLoading] = useState(false);
  const [sharePlaylistError, setSharePlaylistError] = useState<string | null>(null);
  const [sharePlaylistAuthor, setSharePlaylistAuthor] = useState<string>(() => loadPartyDisplayName());
  const [incomingSharedState, setIncomingSharedState] = useState<{
    open: boolean;
    shared: SharedPlaylistPayload | null;
    loading: boolean;
    error: string | null;
  }>({
    open: false,
    shared: null,
    loading: false,
    error: null,
  });
  const [shareTrackTarget, setShareTrackTarget] = useState<Track | null>(null);
  const [shareTrackUrl, setShareTrackUrl] = useState<string | null>(null);
  const [shareTrackLoading, setShareTrackLoading] = useState(false);
  const [shareTrackError, setShareTrackError] = useState<string | null>(null);
  const [incomingSharedTrackState, setIncomingSharedTrackState] = useState<{
    open: boolean;
    shared: SharedTrackPayload | null;
    loading: boolean;
    error: string | null;
  }>({
    open: false,
    shared: null,
    loading: false,
    error: null,
  });
  const [syncingPlaylistId, setSyncingPlaylistId] = useState<string | null>(null);
  const syncingPlaylistIdsRef = useRef<Set<string>>(new Set());
  const playlistSyncBackoffRef = useRef<Map<string, number>>(new Map());
  const lastOpenSyncCheckRef = useRef<Map<string, number>>(new Map());
  const [clearOfflineConfirmTarget, setClearOfflineConfirmTarget] = useState<
    (ClearOfflineConfirmTarget & { trackIds?: string[]; playlistId?: string }) | null
  >(null);
  const isOnline = useOnlineStatus();
  const [activeDownloadIds, setActiveDownloadIds] = useState<Set<string>>(() => new Set());
  const activeDownloadIdsRef = useRef<Set<string>>(new Set());
  const downloadingTrackId = useMemo(
    () => (activeDownloadIds.size > 0 ? Array.from(activeDownloadIds)[0] : null),
    [activeDownloadIds]
  );
  const [failedDownloads, setFailedDownloads] = useState<Record<string, FailedDownloadItem>>({});
  const [upgradingPreviews, setUpgradingPreviews] = useState(false);
  const [playlistDownloadProgress, setPlaylistDownloadProgress] = useState<PlaylistDownloadProgress>({
    playlistId: null,
    running: false,
    done: 0,
    total: 0,
    savedCount: 0,
    previewCount: 0,
    failedCount: 0,
  });
  const playlistDownloadRunningRef = useRef(false);
  const playlistDownloadAbortRef = useRef<AbortController | null>(null);
  const [user, setUser] = useState<CloudUserInfo | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [globalAppConfig, setGlobalAppConfig] = useState<GlobalAppConfig>({
    ...DEFAULT_GLOBAL_APP_CONFIG,
  });
  const [bannerDismissedText, setBannerDismissedText] = useState<string | null>(null);
  const isAppOwnerUser = useMemo(() => isVerifiedAppOwner(user), [user]);
  const [authBusy, setAuthBusy] = useState(false);
  const [desktopAuthModalOpen, setDesktopAuthModalOpen] = useState(false);
  const [desktopAuthPhase, setDesktopAuthPhase] = useState<DesktopAuthModalPhase>('opening');
  const [desktopAuthSession, setDesktopAuthSession] = useState<DesktopAuthSessionInfo | null>(null);
  const [desktopAuthError, setDesktopAuthError] = useState('');
  const [desktopAuthConnectedName, setDesktopAuthConnectedName] = useState('');
  const desktopAuthCloseTimerRef = useRef<number | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [lastCloudSyncedAt, setLastCloudSyncedAt] = useState<string | null>(null);
  const cloudCreatedAtCacheRef = useRef<unknown>(null);
  const skipNextCloudPushRef = useRef(false);
  const deletedCloudPlaylistIdsRef = useRef<Set<string>>(new Set());
  const [toast, setToast] = useState<string | null>(null);
  const [toastAction, setToastAction] = useState<{ label: string; onClick: () => void } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const mainScrollRef = useRef<HTMLElement>(null);
  const isDesktopRuntime = useMemo(() => isTauriDesktopRuntime(), []);
  const isAndroidRuntime = useMemo(() => isTauriAndroidRuntime(), []);
  const [desktopUpdateState, setDesktopUpdateState] = useState<DesktopUpdateState>(
    createInitialDesktopUpdateState
  );
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState<string | null>(null);
  const updateAutoCheckDoneRef = useRef(false);
  const [closeToTray, setCloseToTray] = useState<boolean>(() =>
    isDesktopRuntime ? loadCloseToTrayPreference() : false
  );
  const [discordRpcEnabled, setDiscordRpcEnabled] = useState<boolean>(() =>
    isDesktopRuntime ? loadDiscordRpcPreference() : false
  );
  const [discordDisplayMode, setDiscordDisplayMode] = useState<DiscordDisplayMode>(() =>
    isDesktopRuntime ? loadDiscordDisplayModePreference() : 'track'
  );
  const [discordPauseBehavior, setDiscordPauseBehavior] = useState<DiscordPauseBehavior>(() =>
    isDesktopRuntime ? loadDiscordPauseBehaviorPreference() : 'clear'
  );
  const lastDiscordPresenceRef = useRef<DiscordPresenceSnapshot | null>(null);
  const pendingDiscordDeepLinkRef = useRef<DiscordDeepLink | null>(null);
  const [deepLinkResolvingQuery, setDeepLinkResolvingQuery] = useState<string | null>(null);
  const [autoplayBlockedState, setAutoplayBlockedState] = useState<AutoplayBlockedState | null>(null);
  const deepLinkAutoplayCheckRef = useRef<{
    track: Track;
    seekSec: number;
    listenAlong: boolean;
    startAtSec: number | null;
    label?: string;
    startedAtMs: number;
    baselineSec: number;
  } | null>(null);
  const deepLinkResolveCancelRef = useRef<(() => void) | null>(null);

  // Live Listen Along (Firestore real-time host/follower sync across Web, Cloudflare Workers, & Desktop)
  const [listenHostSessionId, setListenHostSessionId] = useState<string | null>(null);
  const [listenHostListenerCount, setListenHostListenerCount] = useState<number>(0);
  const [listenHostBusy, setListenHostBusy] = useState(false);
  const [listenHostStatusMessage, setListenHostStatusMessage] = useState<string | null>(null);
  const [listenFollowSessionId, setListenFollowSessionId] = useState<string | null>(null);
  const [listenFollowSession, setListenFollowSession] = useState<ListenSessionDoc | null>(null);
  const [listenFollowEnded, setListenFollowEnded] = useState(false);
  const listenHostSessionIdRef = useRef<string | null>(null);
  const listenFollowSessionRef = useRef<ListenSessionDoc | null>(null);
  const isRemoteListenApplyRef = useRef(false);
  const lastListenHostSyncKeyRef = useRef<string>('');
  useEffect(() => {
    listenHostSessionIdRef.current = listenHostSessionId;
  }, [listenHostSessionId]);
  useEffect(() => {
    listenFollowSessionRef.current = listenFollowSession;
  }, [listenFollowSession]);

  // Custom Profile & Collaborative Playlists state
  const googlePhotoUrlRef = useRef<string>('');
  const [localAvatarDataUrl, setLocalAvatarDataUrl] = useState<string | null>(null);
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [settingsSectionRequest, setSettingsSectionRequest] = useState<{
    section: SettingsSectionId;
    nonce: number;
  } | null>(null);
  const [collabPlaylists, setCollabPlaylists] = useState<CollabPlaylistDoc[]>([]);
  const [collabMembersById, setCollabMembersById] = useState<Record<string, CollabMemberDoc[]>>({});
  const [collabTracksById, setCollabTracksById] = useState<Record<string, CollabTrackDoc[]>>({});
  const fetchedCollabTrackIdsRef = useRef<Set<string>>(new Set());
  const [activeCollabManageId, setActiveCollabManageId] = useState<string | null>(null);
  const [communityPlaylists, setCommunityPlaylists] = useState<PublicPlaylistDoc[]>([]);
  const [communityLoading, setCommunityLoading] = useState(false);
  const [loadingCommunityId, setLoadingCommunityId] = useState<string | null>(null);
  const [communityModalState, setCommunityModalState] = useState<{
    open: boolean;
    initialPlaylistId: string | null;
  }>({ open: false, initialPlaylistId: null });
  const [joinCollabCodeOpen, setJoinCollabCodeOpen] = useState(false);
  const [joinCollabCodeLoading, setJoinCollabCodeLoading] = useState(false);
  const [joinCollabCodeError, setJoinCollabCodeError] = useState<string | null>(null);
  const [incomingCollabState, setIncomingCollabState] = useState<{
    open: boolean;
    loading: boolean;
    invite: CollabInviteDoc | null;
    error: string | null;
    joining: boolean;
  }>({
    open: false,
    loading: false,
    invite: null,
    error: null,
    joining: false,
  });

  const playCountsRef = useRef(playCounts);
  playCountsRef.current = playCounts;
  const playCountsTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (playCountsTimerRef.current !== null) {
      window.clearTimeout(playCountsTimerRef.current);
    }
    playCountsTimerRef.current = window.setTimeout(() => {
      playCountsTimerRef.current = null;
      try {
        localStorage.setItem(PLAY_COUNTS_KEY, JSON.stringify(playCountsRef.current));
      } catch {
        // Ignore storage quota issues
      }
    }, 450);
    return () => {
      if (playCountsTimerRef.current !== null) {
        window.clearTimeout(playCountsTimerRef.current);
        playCountsTimerRef.current = null;
      }
    };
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
    if (currentRoute.view === 'home' || currentRoute.view === 'explore') {
      const latest = loadFollowedArtistsFromStorage();
      setFollowedArtists((prev) =>
        prev.length === latest.length && prev.every((v, i) => v === latest[i]) ? prev : latest
      );
    }
  }, [currentRoute]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => {
      if (!e.matches) {
        rightPanelAutoClosedByResizeRef.current = true;
        setRightPanelOpen(false);
      } else if (savedRightPanelOpenRef.current) {
        setRightPanelOpen(true);
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Persist workspace UI state (right panel open/tab + safe route) across reloads
  useEffect(() => {
    if (!hydrated) return;
    if (rightPanelAutoClosedByResizeRef.current) {
      rightPanelAutoClosedByResizeRef.current = false;
    } else {
      savedRightPanelOpenRef.current = rightPanelOpen;
    }
    const persistable = toPersistableRoute(currentRoute);
    if (persistable) {
      lastPersistableRouteRef.current = persistable;
    }
    saveWorkspaceState({
      rightPanelOpen: savedRightPanelOpenRef.current,
      rightPanelTab,
      lastRoute: lastPersistableRouteRef.current,
    });
  }, [hydrated, rightPanelOpen, rightPanelTab, currentRoute]);

  // One-time global non-PII announcement/feature config fetch on boot/online
  useEffect(() => {
    if (!hydrated || !isOnline || settings.offlineMode) return;
    let cancelled = false;
    void fetchGlobalAppConfig().then((cfg) => {
      if (!cancelled) setGlobalAppConfig(cfg);
    });
    return () => {
      cancelled = true;
    };
  }, [hydrated, isOnline, settings.offlineMode]);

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

  const handleToggleCloseToTray = useCallback(
    (enabled: boolean) => {
      if (!isDesktopRuntime) return;
      setCloseToTray(enabled);
      saveCloseToTrayPreference(enabled);
      void syncCloseToTraySetting(enabled);
    },
    [isDesktopRuntime]
  );

  const handleToggleDiscordRpc = useCallback(
    (enabled: boolean) => {
      if (!isDesktopRuntime) return;
      setDiscordRpcEnabled(enabled);
      saveDiscordRpcPreference(enabled);
      if (enabled) {
        lastDiscordPresenceRef.current = null;
      }
      void syncDiscordRpcEnabled(enabled);
    },
    [isDesktopRuntime]
  );

  const handleChangeDiscordDisplayMode = useCallback(
    (mode: DiscordDisplayMode) => {
      if (!isDesktopRuntime) return;
      setDiscordDisplayMode(mode);
      saveDiscordDisplayModePreference(mode);
      lastDiscordPresenceRef.current = null;
    },
    [isDesktopRuntime]
  );

  const handleChangeDiscordPauseBehavior = useCallback(
    (behavior: DiscordPauseBehavior) => {
      if (!isDesktopRuntime) return;
      setDiscordPauseBehavior(behavior);
      saveDiscordPauseBehaviorPreference(behavior);
      lastDiscordPresenceRef.current = null;
    },
    [isDesktopRuntime]
  );

  const handleCheckDesktopUpdates = useCallback(
    async (options?: { manual?: boolean }) => {
      if (!isDesktopRuntime) return;
      const manual = Boolean(options?.manual);
      setDesktopUpdateState((prev) => ({
        ...prev,
        status: 'checking',
        errorMessage: null,
      }));
      const res = await checkForDesktopUpdate();
      const checkedAt = Date.now();
      try {
        localStorage.setItem(UPDATE_CHECK_STORAGE_KEY, String(checkedAt));
      } catch {
        // Ignore storage quota errors
      }
      if (res.update) {
        if (manual) setDismissedUpdateVersion(null);
        setDesktopUpdateState((prev) => ({
          ...prev,
          status: 'available',
          currentVersion: res.currentVersion ?? prev.currentVersion,
          availableUpdate: res.update,
          errorMessage: null,
          lastCheckedAt: checkedAt,
        }));
        return;
      }
      if (res.error) {
        setDesktopUpdateState((prev) => ({
          ...prev,
          status: manual ? 'error' : 'idle',
          currentVersion: res.currentVersion ?? prev.currentVersion,
          availableUpdate: null,
          errorMessage: manual ? res.error : null,
          lastCheckedAt: checkedAt,
        }));
        return;
      }
      setDesktopUpdateState((prev) => ({
        ...prev,
        status: 'up-to-date',
        currentVersion: res.currentVersion ?? prev.currentVersion,
        availableUpdate: null,
        errorMessage: null,
        lastCheckedAt: checkedAt,
      }));
    },
    [isDesktopRuntime]
  );

  const handleInstallDesktopUpdate = useCallback(async () => {
    if (!isDesktopRuntime) return;
    setDesktopUpdateState((prev) => ({
      ...prev,
      status: 'downloading',
      downloadedBytes: 0,
      totalBytes: null,
      progressPct: 0,
      errorMessage: null,
    }));
    const res = await installDesktopUpdate({
      onProgress: (downloadedBytes, totalBytes, progressPct) => {
        setDesktopUpdateState((prev) => ({
          ...prev,
          status: 'downloading',
          downloadedBytes,
          totalBytes,
          progressPct,
        }));
      },
      onInstalling: () => {
        setDesktopUpdateState((prev) => ({
          ...prev,
          status: 'installing',
          progressPct: 100,
        }));
      },
    });
    if (!res.ok) {
      setDesktopUpdateState((prev) => ({
        ...prev,
        status: 'error',
        errorMessage: res.error || 'Update failed to install.',
      }));
      showToast(res.error || 'Update failed to install.');
    }
  }, [isDesktopRuntime, showToast]);

  // Read installed version & run a quiet throttled update check strictly inside Tauri desktop
  useEffect(() => {
    if (!isDesktopRuntime) return;
    let cancelled = false;
    void getDesktopAppVersion().then((ver) => {
      if (!cancelled && ver) {
        setDesktopUpdateState((prev) => ({ ...prev, currentVersion: ver }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isDesktopRuntime]);

  useEffect(() => {
    if (!isDesktopRuntime || !hydrated || updateAutoCheckDoneRef.current) return;
    let lastCheckedAt: number | null = null;
    try {
      const raw = localStorage.getItem(UPDATE_CHECK_STORAGE_KEY);
      const parsed = raw ? Number(raw) : NaN;
      if (Number.isFinite(parsed) && parsed > 0) lastCheckedAt = parsed;
    } catch {
      lastCheckedAt = null;
    }
    if (
      !shouldAutoCheckForUpdates({
        isDesktop: isDesktopRuntime,
        isOnline,
        offlineMode: settings.offlineMode,
        lastCheckedAt,
      })
    ) {
      return;
    }
    updateAutoCheckDoneRef.current = true;
    const timer = window.setTimeout(() => {
      void handleCheckDesktopUpdates({ manual: false });
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [isDesktopRuntime, hydrated, isOnline, settings.offlineMode, handleCheckDesktopUpdates]);

  // Load initial state from MusicService and hydrate IndexedDB offline-cached tracks
  useEffect(() => {
    let active = true;
    (async () => {
      const initial = await musicService.loadInitialState();
      const cachedOffline = await listOfflineTracks().catch(() => ({ tracks: [] as Track[], totalBytes: 0 }));
      if (!active) return;

      const offlineById = new Map(cachedOffline.tracks.map((t) => [t.id, t]));
      const mergedTracks = initial.tracks.map((t) => {
        const cached = offlineById.get(t.id);
        if (!cached) return t;
        return buildMergedOfflineTrack(t, cached);
      });
      const existingIds = new Set(mergedTracks.map((t) => t.id));
      for (const cached of cachedOffline.tracks) {
        if (!existingIds.has(cached.id)) {
          mergedTracks.push(cached);
        }
      }

      const restoredSession = loadPlaybackSession();
      if (restoredSession && restoredSession.tracks.length > 0) {
        const mergedIdSet = new Set(mergedTracks.map((t) => t.id));
        for (const sTrack of restoredSession.tracks) {
          if (!mergedIdSet.has(sTrack.id)) {
            mergedTracks.push(sTrack);
            mergedIdSet.add(sTrack.id);
          }
        }
      }

      setTracks((prev) => {
        const activeDeepLinkTrack = deepLinkAutoplayCheckRef.current?.track;
        const incomingRicher = Boolean(
          activeDeepLinkTrack &&
            activeDeepLinkTrack.title !== 'YouTube Track' &&
            activeDeepLinkTrack.title !== 'Shared Track' &&
            activeDeepLinkTrack.artist !== 'Unknown Artist'
        );
        const nextMerged =
          activeDeepLinkTrack && incomingRicher
            ? mergedTracks.map((t) => {
                if (t.id !== activeDeepLinkTrack.id) return t;
                const isPlaceholder =
                  t.title === 'YouTube Track' ||
                  t.title === 'Shared Track' ||
                  t.artist === 'Unknown Artist';
                return isPlaceholder ? { ...t, ...activeDeepLinkTrack } : t;
              })
            : mergedTracks;
        const mergedIdSet = new Set(nextMerged.map((t) => t.id));
        const preserved: Track[] = [];
        for (const existing of prev) {
          if (mergedIdSet.has(existing.id)) continue;
          if (
            existing.id === currentTrackIdRef.current ||
            (activeDeepLinkTrack && existing.id === activeDeepLinkTrack.id)
          ) {
            preserved.push(existing);
            mergedIdSet.add(existing.id);
          }
        }
        if (activeDeepLinkTrack && !mergedIdSet.has(activeDeepLinkTrack.id)) {
          preserved.push(activeDeepLinkTrack);
        }
        return preserved.length > 0 ? [...preserved, ...nextMerged] : nextMerged;
      });
      setPlaylists(initial.playlists);
      const savedRoute = initialWorkspaceRef.current?.lastRoute;
      const hasInvite =
        typeof window !== 'undefined' &&
        Boolean(extractPartyCodeFromLocation(window.location));
      if (!hasInvite && savedRoute && savedRoute.view === 'playlist') {
        const validPlaylistRoute = resolveRestoredPlaylistRoute(savedRoute, initial.playlists);
        if (validPlaylistRoute) {
          setHistory([validPlaylistRoute]);
          setHistoryIndex(0);
        }
      }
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
      audioEngine.setBackgroundPlaybackEnabled(initial.settings.backgroundPlayback !== false);
      youtubePlayerController.setVolume(initial.volume);

      if (restoredSession) {
        const mergedById = new Map(mergedTracks.map((t) => [t.id, t]));
        const validQueueIds = restoredSession.queueIds.filter((id) => mergedById.has(id));
        const restoredTrack =
          restoredSession.currentTrackId && mergedById.has(restoredSession.currentTrackId)
            ? mergedById.get(restoredSession.currentTrackId) ?? null
            : null;
        const clampedResumeSec =
          restoredTrack && !restoredTrack.isLive
            ? Math.max(
                0,
                restoredTrack.durationSec > 0
                  ? Math.min(restoredSession.currentTimeSec, restoredTrack.durationSec)
                  : restoredSession.currentTimeSec
              )
            : 0;

        if (validQueueIds.length > 0) {
          setQueueIds(validQueueIds);
        }
        setQueueContextLabel(restoredSession.queueContextLabel);
        const sanitizedActiveKey = sanitizeRestoredActiveCollectionKey({
          activeCollectionKey: restoredSession.activeCollectionKey,
          currentTrackId: restoredTrack?.id ?? null,
          queueContextLabel: restoredSession.queueContextLabel,
          continuationStartTrackId: restoredSession.continuationState.startTrackId,
          continuationLabel: restoredSession.continuationState.label,
          playlists: initial.playlists,
        });
        setActiveCollectionKey(sanitizedActiveKey);
        if (restoredSession.continuationState.startTrackId || restoredSession.continuationState.label) {
          setContinuationState(restoredSession.continuationState);
        }
        const hasActiveDeepLinkTrack =
          Boolean(deepLinkAutoplayCheckRef.current) || Boolean(currentTrackIdRef.current);
        if (restoredTrack && !hasActiveDeepLinkTrack) {
          currentTrackIdRef.current = restoredTrack.id;
          currentTimeSecRef.current = clampedResumeSec;
          setCurrentTrackId(restoredTrack.id);
          setCurrentTimeSec(clampedResumeSec);
          setIsPlaying(false);
          const isOffline = !navigator.onLine || initial.settings.offlineMode;
          if (usesExternalYouTubePlayer(restoredTrack, isOffline) && restoredTrack.youtubeVideoId) {
            youtubePlayerController.cue(restoredTrack.youtubeVideoId, clampedResumeSec);
          }
        }
        queueIdsRef.current = validQueueIds.length > 0 ? validQueueIds : [];
        queueContextLabelRef.current = restoredSession.queueContextLabel;
        activeCollectionKeyRef.current = sanitizedActiveKey;
        if (sanitizedActiveKey && sanitizedActiveKey.startsWith('playlist:')) {
          const restoredPl = initial.playlists.find(
            (p) => p.id === sanitizedActiveKey.slice('playlist:'.length)
          );
          activeCollectionTitleRef.current = restoredPl ? normalizeText(restoredPl.name) : '';
        } else {
          activeCollectionTitleRef.current = '';
        }
        if (restoredSession.continuationState.startTrackId || restoredSession.continuationState.label) {
          continuationStateRef.current = restoredSession.continuationState;
        }
        trackByIdRef.current = mergedById;
      }

      setCacheStats(musicService.getCacheStats());
      setHydrated(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  const effectiveOffline = !isOnline || settings.offlineMode;
  const offlineTracks = useMemo(() => tracks.filter((t) => isTrackAvailableOffline(t)), [tracks]);
  const savedOfflineTracks = useMemo(() => tracks.filter((t) => Boolean(t.offlineCached)), [tracks]);
  const offlineTotalBytes = useMemo(
    () => savedOfflineTracks.reduce((acc, t) => acc + (t.offlineSizeBytes ?? 0), 0),
    [savedOfflineTracks]
  );

  // Firebase Authentication listener (preserves custom profile icon, display name & @username)
  useEffect(() => {
    const unsub = subscribeAuthState((nextUser) => {
      if (!nextUser) {
        googlePhotoUrlRef.current = '';
        setUser(null);
        setCollabPlaylists([]);
        setCollabMembersById({});
        setCollabTracksById({});
        fetchedCollabTrackIdsRef.current.clear();
        setLocalAvatarDataUrl(null);
        setAuthReady(true);
        return;
      }
      googlePhotoUrlRef.current = nextUser.photoUrl || '';
      setLocalAvatarDataUrl(loadLocalAvatarDataUrl(nextUser.uid));
      const localOverride = loadLocalProfileOverride(nextUser.uid);
      const mergedInitial = localOverride
        ? {
            ...nextUser,
            displayName: localOverride.displayName || nextUser.displayName,
            username: localOverride.username ?? nextUser.username,
            photoUrl:
              typeof localOverride.photoUrl === 'string' && localOverride.photoUrl !== ''
                ? localOverride.photoUrl
                : nextUser.photoUrl,
          }
        : nextUser;
      setUser(mergedInitial);
      setAuthReady(true);

      void loadUserProfile(nextUser.uid)
        .then((saved) => {
          if (!saved) return;
          setUser((prev) => {
            if (!prev || prev.uid !== nextUser.uid) return prev;
            const resolved = {
              ...prev,
              displayName: saved.displayName || prev.displayName,
              username: saved.username || prev.username || '',
              photoUrl: saved.photoUrl || prev.photoUrl,
            };
            saveLocalProfileOverride({
              uid: prev.uid,
              displayName: resolved.displayName,
              username: resolved.username,
              photoUrl: resolved.photoUrl,
            });
            return resolved;
          });
        })
        .catch(() => {
          // Keep local/auth profile cleanly if offline
        });
    });
    return unsub;
  }, []);

  // Subscribe to collaborative playlists the signed-in user belongs to
  useEffect(() => {
    if (!user || !user.uid || settings.offlineMode || !isOnline) return;
    const unsub = subscribeMyCollabPlaylists(
      user.uid,
      (items) => setCollabPlaylists(items),
      () => {}
    );
    return unsub;
  }, [user?.uid, settings.offlineMode, isOnline]);

  // Subscribe live to members & tracks for the currently viewed or managed collaborative playlist
  const focusedCollabId = useMemo(() => {
    if (activeCollabManageId) return activeCollabManageId;
    if (
      currentRoute.view === 'playlist' &&
      collabPlaylists.some((c) => c.collabId === currentRoute.playlistId)
    ) {
      return currentRoute.playlistId;
    }
    return null;
  }, [activeCollabManageId, currentRoute, collabPlaylists]);

  useEffect(() => {
    if (!focusedCollabId || !user || settings.offlineMode || !isOnline) return;
    const unsub = subscribeCollabDetails(
      focusedCollabId,
      (members) => {
        setCollabMembersById((prev) => ({ ...prev, [focusedCollabId]: members }));
      },
      (collabTracks) => {
        setCollabTracksById((prev) => ({ ...prev, [focusedCollabId]: collabTracks }));
        if (collabTracks.length > 0) {
          handleAddOnlineTracks(collabTracks.map((ct) => collabTrackToTrack(ct)));
        }
      },
      () => {}
    );
    return unsub;
  }, [focusedCollabId, user?.uid, settings.offlineMode, isOnline]);

  // Warm-fetch tracks for joined collaborative playlists so Sidebar counts stay accurate
  useEffect(() => {
    if (!user || settings.offlineMode || !isOnline || collabPlaylists.length === 0) return;
    const missing = collabPlaylists.filter(
      (c) => !collabTracksById[c.collabId] && !fetchedCollabTrackIdsRef.current.has(c.collabId)
    );
    if (missing.length === 0) return;

    let cancelled = false;
    for (const c of missing) {
      fetchedCollabTrackIdsRef.current.add(c.collabId);
      void fetchCollabTracksSnapshot(c.collabId)
        .then((collabTracks) => {
          if (cancelled) return;
          setCollabTracksById((prev) =>
            prev[c.collabId] ? prev : { ...prev, [c.collabId]: collabTracks }
          );
          if (collabTracks.length > 0) {
            handleAddOnlineTracks(collabTracks.map((ct) => collabTrackToTrack(ct)));
          }
        })
        .catch(() => {
          // Non-fatal; focused subscription will retry when opened
        });
    }
    return () => {
      cancelled = true;
    };
  }, [collabPlaylists, collabTracksById, user?.uid, settings.offlineMode, isOnline]);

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

  // Quietly upgrade YouTube 16:9 video stills, missing covers & broken URLs to official square studio artwork
  const attemptedOfficialCoverIdsRef = useRef<Set<string>>(new Set());
  const coverAttemptCountsRef = useRef<Map<string, number>>(new Map());
  const coverRetryTimersRef = useRef<Set<number>>(new Set());
  const brokenCoverIdsRef = useRef<Set<string>>(new Set());
  const brokenCoverAttemptsRef = useRef<Map<string, { count: number; lastAt: number }>>(new Map());
  const lastHiddenAtRef = useRef<number>(0);
  const coverHydrationRunningRef = useRef(false);
  const coverHydrationPendingRef = useRef(false);
  const coverHydrationMountedRef = useRef(true);
  const coverHydrationTimerRef = useRef<number | null>(null);
  const [coverHydrationNonce, setCoverHydrationNonce] = useState(0);

  const priorityCoverTrackIds = useMemo(() => {
    const ids = new Set<string>();
    if (currentTrackId) ids.add(currentTrackId);
    for (const qId of queueIds) ids.add(qId);
    if (currentRoute.view === 'playlist') {
      const openPlaylist = playlists.find((p) => p.id === currentRoute.playlistId);
      if (openPlaylist) {
        for (const tid of openPlaylist.trackIds) ids.add(tid);
      } else {
        const openCollabTracks = collabTracksById[currentRoute.playlistId];
        if (openCollabTracks) {
          for (const ct of openCollabTracks) ids.add(ct.trackId);
        }
      }
    }
    for (const rId of recentIds.slice(0, 12)) ids.add(rId);
    return ids;
  }, [currentTrackId, queueIds, currentRoute, playlists, collabTracksById, recentIds]);

  const priorityCoverTrackIdsRef = useRef(priorityCoverTrackIds);
  priorityCoverTrackIdsRef.current = priorityCoverTrackIds;
  const effectiveOfflineRef = useRef(effectiveOffline);
  effectiveOfflineRef.current = effectiveOffline;

  useEffect(() => {
    coverHydrationMountedRef.current = true;
    return () => {
      coverHydrationMountedRef.current = false;
      if (coverHydrationTimerRef.current !== null) {
        window.clearTimeout(coverHydrationTimerRef.current);
        coverHydrationTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const MAX_REPAIR_ATTEMPTS = 3;
    const REPAIR_COOLDOWN_MS = 30_000;
    const handleBrokenTrackArtwork = (ev: Event) => {
      const detail = (ev as CustomEvent<BrokenTrackArtworkDetail>).detail;
      const trackId = detail?.trackId;
      if (!trackId) return;
      const prev = brokenCoverAttemptsRef.current.get(trackId);
      const now = Date.now();
      if (prev && prev.count >= MAX_REPAIR_ATTEMPTS) return;
      if (prev && now - prev.lastAt < REPAIR_COOLDOWN_MS) return;
      if (brokenCoverIdsRef.current.has(trackId)) return;
      brokenCoverAttemptsRef.current.set(trackId, { count: (prev?.count ?? 0) + 1, lastAt: now });
      brokenCoverIdsRef.current.add(trackId);
      setCoverHydrationNonce((n) => n + 1);
    };
    const handleRecoverCovers = () => {
      if (effectiveOfflineRef.current) return;
      brokenCoverAttemptsRef.current.clear();
      coverAttemptCountsRef.current.clear();
      attemptedOfficialCoverIdsRef.current.clear();
      coverRetryTimersRef.current.forEach((id) => window.clearTimeout(id));
      coverRetryTimersRef.current.clear();
      clearOfficialCoverNegativeCache();
      triggerGlobalCoverReload();
      setCoverHydrationNonce((n) => n + 1);
    };
    const handleVisibilityRecovery = () => {
      if (document.visibilityState === 'hidden') {
        lastHiddenAtRef.current = Date.now();
        bgHiddenTrackLastTickRef.current = {
          atMs: Date.now(),
          timeSec: currentTimeSecRef.current,
        };
      } else if (document.visibilityState === 'visible') {
        const hiddenAt = lastHiddenAtRef.current;
        if (hiddenAt > 0 && Date.now() - hiddenAt > 20_000) {
          lastHiddenAtRef.current = 0;
          handleRecoverCovers();
        }
        if (
          hiddenAt > 0 &&
          isPlayingRef.current &&
          settingsRef.current.backgroundPlayback !== false &&
          !usesExternalYouTubePlayer(currentTrackRef.current, effectiveOfflineRef.current) &&
          !audioEngine.hasRealMedia() &&
          currentTrackRef.current &&
          !currentTrackRef.current.isLive
        ) {
          const gapMs = Date.now() - bgHiddenTrackLastTickRef.current.atMs;
          if (gapMs > 1200) {
            const prog = computeTrackProgressAfterHiddenGap(
              bgHiddenTrackLastTickRef.current.timeSec,
              gapMs,
              currentTrackRef.current.durationSec,
              playbackRateRef.current
            );
            if (prog.finishedInBackground) {
              handleTrackEndedRef.current();
            } else {
              currentTimeSecRef.current = prog.positionSec;
              setCurrentTimeSec(prog.positionSec);
            }
          }
        }
      }
    };
    window.addEventListener(VESPER_BROKEN_TRACK_ARTWORK_EVENT, handleBrokenTrackArtwork);
    window.addEventListener('online', handleRecoverCovers);
    document.addEventListener('visibilitychange', handleVisibilityRecovery);
    return () => {
      window.removeEventListener(VESPER_BROKEN_TRACK_ARTWORK_EVENT, handleBrokenTrackArtwork);
      window.removeEventListener('online', handleRecoverCovers);
      document.removeEventListener('visibilitychange', handleVisibilityRecovery);
    };
  }, []);

  useEffect(() => {
    if (!hydrated || effectiveOffline) return;
    if (coverHydrationRunningRef.current) {
      coverHydrationPendingRef.current = true;
      return;
    }

    const pump = async () => {
      if (!coverHydrationMountedRef.current || effectiveOfflineRef.current) return;
      const targets = selectNextOfficialCoverBatch(tracksRef.current, {
        attemptedIds: attemptedOfficialCoverIdsRef.current,
        brokenIds: brokenCoverIdsRef.current,
        priorityTrackIds: priorityCoverTrackIdsRef.current,
        batchSize: 4,
      });
      if (targets.length === 0) return;

      coverHydrationRunningRef.current = true;
      coverHydrationPendingRef.current = false;

      try {
        const brokenFlags = new Map<string, boolean>();
        targets.forEach((t) => {
          const wasBroken = brokenCoverIdsRef.current.has(t.id);
          brokenFlags.set(t.id, wasBroken);
          if (wasBroken) {
            brokenCoverIdsRef.current.delete(t.id);
            invalidateOfficialCoverCacheForTrack(t);
          }
        });

        const updates = new Map<string, string>();
        await Promise.all(
          targets.map(async (track) => {
            const wasBroken = Boolean(brokenFlags.get(track.id));
            const prevCount = coverAttemptCountsRef.current.get(track.id) ?? 0;
            coverAttemptCountsRef.current.set(track.id, prevCount + 1);
            const officialUrl = await fetchOfficialCoverForTrack(track, { force: wasBroken });
            attemptedOfficialCoverIdsRef.current.add(track.id);
            if (officialUrl && officialUrl !== track.artwork?.imageUrl) {
              updates.set(track.id, officialUrl);
              return;
            }
            if (!officialUrl && !wasBroken && prevCount < 1 && coverHydrationMountedRef.current) {
              const retryId = window.setTimeout(() => {
                coverRetryTimersRef.current.delete(retryId);
                if (!coverHydrationMountedRef.current || effectiveOfflineRef.current) return;
                attemptedOfficialCoverIdsRef.current.delete(track.id);
                setCoverHydrationNonce((n) => n + 1);
              }, 4500);
              coverRetryTimersRef.current.add(retryId);
            }
            if (wasBroken) {
              const ytFallback = getTrackFallbackArtworkUrl(track);
              if (ytFallback && ytFallback !== track.artwork?.imageUrl) {
                updates.set(track.id, ytFallback);
              }
            }
          })
        );

        if (!coverHydrationMountedRef.current) return;
        if (updates.size > 0) {
          setTracks((prev) =>
            prev.map((t) => {
              const nextUrl = updates.get(t.id);
              if (!nextUrl || t.artwork?.imageUrl === nextUrl) return t;
              return { ...t, artwork: { ...t.artwork, imageUrl: nextUrl } };
            })
          );
        }

        const hasMore =
          coverHydrationPendingRef.current ||
          selectNextOfficialCoverBatch(tracksRef.current, {
            attemptedIds: attemptedOfficialCoverIdsRef.current,
            brokenIds: brokenCoverIdsRef.current,
            priorityTrackIds: priorityCoverTrackIdsRef.current,
            batchSize: 1,
          }).length > 0;

        if (hasMore && coverHydrationMountedRef.current && !effectiveOfflineRef.current) {
          if (coverHydrationTimerRef.current !== null) {
            window.clearTimeout(coverHydrationTimerRef.current);
          }
          coverHydrationTimerRef.current = window.setTimeout(() => {
            coverHydrationTimerRef.current = null;
            if (coverHydrationMountedRef.current) {
              setCoverHydrationNonce((n) => n + 1);
            }
          }, 220);
        }
      } finally {
        coverHydrationRunningRef.current = false;
        if (coverHydrationPendingRef.current && coverHydrationMountedRef.current) {
          coverHydrationPendingRef.current = false;
          setCoverHydrationNonce((n) => n + 1);
        }
      }
    };

    void pump();
  }, [hydrated, effectiveOffline, tracks.length, priorityCoverTrackIds, coverHydrationNonce]);

  // Fetch real live music on startup: YouTube trending, Audius 320kbps, Jamendo proxy, Deezer charts, iTunes previews
  useEffect(() => {
    if (!hydrated) return;
    if (effectiveOffline) {
      setLiveStatus('offline');
      return;
    }
    const controller = new AbortController();
    setLiveStatus('loading');

    fetchProviderStatus(controller.signal).then((status) => {
      if (!controller.signal.aborted) setProviderStatus(status);
    });

    Promise.all([
      youtubeService.fetchTrendingMusic(16, controller.signal),
      deezerService.fetchCharts(16, controller.signal),
      catalogSearchService.fetchTopCharts(20, controller.signal),
    ])
      .then(async ([ytRes, dzrRes, chartsRes]) => {
        if (controller.signal.aborted) return;
        const incoming = [
          ...ytRes.tracks,
          ...dzrRes.tracks,
          ...chartsRes.tracks,
        ];
        let usedAudFallback = false;
        // Only fall back to vetted Audius trending if official charts & YouTube Music came up sparse
        if (incoming.length < 10) {
          const audRes = await onlineStreamingService.fetchAudiusTrending(8, controller.signal);
          if (controller.signal.aborted) return;
          if (audRes.online && audRes.tracks.length > 0) {
            incoming.push(...audRes.tracks.filter((t) => (t.plays ?? 0) >= 2000).slice(0, 6));
            usedAudFallback = true;
          }
        }
        if (incoming.length > 0) {
          handleAddOnlineTracks(incoming);
        }
        const anyOnline =
          (ytRes.online && ytRes.tracks.length > 0) ||
          (dzrRes.online && dzrRes.tracks.length > 0) ||
          (chartsRes.online && chartsRes.tracks.length > 0) ||
          usedAudFallback;
        setLiveStatus(anyOnline ? 'online' : 'offline');
        setCacheStats(musicService.getCacheStats());
      })
      .catch(() => {
        if (!controller.signal.aborted) setLiveStatus('offline');
      });

    return () => controller.abort();
  }, [hydrated, effectiveOffline, handleAddOnlineTracks]);

  // Persist changes back through MusicService (debounced so rapid volume/EQ/metadata changes never freeze the UI)
  const pendingSaveStateRef = useRef<Parameters<typeof musicService.saveState>[0] | null>(null);
  const saveStateTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!hydrated) return;
    const playlistTrackIds = new Set<string>();
    playlists.forEach((pl) => pl.trackIds.forEach((id) => playlistTrackIds.add(id)));
    const customTracks = tracks.filter((t) => {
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
    });
    pendingSaveStateRef.current = {
      customTracks,
      playlists,
      likedTrackIds: Array.from(likedTrackIds),
      recentlyPlayedIds: recentIds,
      eq,
      volume,
      smartShuffle,
      repeatMode,
      settings,
    };
    if (saveStateTimerRef.current !== null) {
      window.clearTimeout(saveStateTimerRef.current);
    }
    saveStateTimerRef.current = window.setTimeout(() => {
      saveStateTimerRef.current = null;
      const payload = pendingSaveStateRef.current;
      if (payload) {
        pendingSaveStateRef.current = null;
        musicService.saveState(payload);
      }
    }, 350);
  }, [hydrated, tracks, playlists, likedTrackIds, recentIds, eq, volume, smartShuffle, repeatMode, settings]);

  useEffect(() => {
    const flushLibrarySave = () => {
      if (saveStateTimerRef.current !== null) {
        window.clearTimeout(saveStateTimerRef.current);
        saveStateTimerRef.current = null;
      }
      const payload = pendingSaveStateRef.current;
      if (payload) {
        pendingSaveStateRef.current = null;
        musicService.saveState(payload);
      }
    };
    const onVis = () => {
      if (document.hidden) flushLibrarySave();
    };
    window.addEventListener('pagehide', flushLibrarySave);
    window.addEventListener('beforeunload', flushLibrarySave);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', flushLibrarySave);
      window.removeEventListener('beforeunload', flushLibrarySave);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const currentTrack = currentTrackId ? trackById.get(currentTrackId) ?? null : null;

  // Refs & persistence for resuming the exact track, timestamp, and queue after leaving/reloading
  const trackByIdRef = useRef(trackById);
  trackByIdRef.current = trackById;
  const queueIdsRef = useRef(queueIds);
  queueIdsRef.current = queueIds;
  const queueContextLabelRef = useRef(queueContextLabel);
  queueContextLabelRef.current = queueContextLabel;
  const continuationStateRef = useRef(continuationState);
  continuationStateRef.current = continuationState;
  const activeCollectionKeyRef = useRef(activeCollectionKey);
  activeCollectionKeyRef.current = activeCollectionKey;
  const activeCollectionTitleRef = useRef('');
  const lastSessionSaveTsRef = useRef(0);
  const playbackSessionTimerRef = useRef<number | null>(null);

  const persistPlaybackSessionNow = useCallback((overrideTimeSec?: number) => {
    if (!hydrated) return;
    if (playbackSessionTimerRef.current !== null) {
      window.clearTimeout(playbackSessionTimerRef.current);
      playbackSessionTimerRef.current = null;
    }
    lastSessionSaveTsRef.current = Date.now();
    savePlaybackSession({
      currentTrackId: currentTrackIdRef.current,
      currentTimeSec:
        typeof overrideTimeSec === 'number' ? overrideTimeSec : currentTimeSecRef.current,
      queueIds: queueIdsRef.current,
      queueContextLabel: queueContextLabelRef.current,
      continuationState: continuationStateRef.current,
      activeCollectionKey: activeCollectionKeyRef.current,
      trackById: trackByIdRef.current,
    });
  }, [hydrated]);

  // Debounce playback session persistence so rapid track skips never block the main thread
  useEffect(() => {
    if (!hydrated) return;
    currentTrackIdRef.current = currentTrackId;
    queueIdsRef.current = queueIds;
    queueContextLabelRef.current = queueContextLabel;
    continuationStateRef.current = continuationState;
    activeCollectionKeyRef.current = activeCollectionKey;
    trackByIdRef.current = trackById;
    if (playbackSessionTimerRef.current !== null) {
      window.clearTimeout(playbackSessionTimerRef.current);
    }
    playbackSessionTimerRef.current = window.setTimeout(() => {
      playbackSessionTimerRef.current = null;
      persistPlaybackSessionNow();
    }, 300);
    return () => {
      if (playbackSessionTimerRef.current !== null) {
        window.clearTimeout(playbackSessionTimerRef.current);
        playbackSessionTimerRef.current = null;
      }
    };
  }, [
    hydrated,
    currentTrackId,
    queueIds,
    queueContextLabel,
    continuationState,
    activeCollectionKey,
    isPlaying,
    persistPlaybackSessionNow,
  ]);

  // Save throttled every ~2s while playback time advances
  useEffect(() => {
    if (!hydrated || !currentTrackId) return;
    const now = Date.now();
    if (now - lastSessionSaveTsRef.current < 2000) return;
    persistPlaybackSessionNow(currentTimeSec);
  }, [hydrated, currentTrackId, currentTimeSec, persistPlaybackSessionNow]);

  // Flush immediately when leaving the tab, backgrounding, or closing the page
  useEffect(() => {
    if (!hydrated) return;
    const flush = () => {
      persistPlaybackSessionNow();
    };
    const onVisibilityChange = () => {
      if (document.hidden) flush();
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [hydrated, persistPlaybackSessionNow]);

  // Compute dynamic subtle ambient glow from current track cover art (deferred pixel sampling across rapid skips)
  useEffect(() => {
    const imgUrl = currentTrack?.artwork?.imageUrl;
    const cached = getCachedAmbientPalette(imgUrl);
    if (cached && !cached.isMonochrome) {
      setAmbientRgb(cached.primaryRgb);
      return;
    }

    const paletteRgb = getAmbientRgbFromArtwork(currentTrack?.artwork);
    setAmbientRgb(paletteRgb);

    if (!imgUrl) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      if (controller.signal.aborted) return;
      void sampleAmbientRgbFromImage(imgUrl, controller.signal).then((sampled) => {
        if (!controller.signal.aborted && sampled) {
          setAmbientRgb(sampled);
        }
      });
    }, 140);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [currentTrack?.id, currentTrack?.artwork?.imageUrl, currentTrack?.artwork]);

  // Look-ahead preload covers for the next 4 upcoming tracks in the queue (deferred across skips)
  useEffect(() => {
    if (effectiveOffline || queueIds.length === 0) return;
    const currentIdx = currentTrackId ? queueIds.indexOf(currentTrackId) : -1;
    const upcomingIds =
      currentIdx >= 0
        ? queueIds.slice(currentIdx + 1, currentIdx + 5)
        : queueIds.slice(0, 4);
    if (upcomingIds.length === 0) return;
    const timer = window.setTimeout(() => {
      const map = trackByIdRef.current;
      const upcomingUrls = upcomingIds
        .map((id) => map.get(id)?.artwork?.imageUrl)
        .filter((u): u is string => Boolean(u));
      if (upcomingUrls.length > 0) {
        preloadArtworkUrls(upcomingUrls, 500);
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [currentTrackId, queueIds, tracks, effectiveOffline]);

  // Fetch real synced lyrics from LRCLIB when playing a track without seeded lyrics (deferred across skips)
  useEffect(() => {
    if (!currentTrack || currentTrack.isLive || effectiveOffline) return;
    const localSeed = musicService.getLyrics(currentTrack.id, currentTrack.durationSec);
    if (localSeed.length > 0 || remoteLyrics[currentTrack.id] !== undefined) return;

    const controller = new AbortController();
    const trackSnapshot = currentTrack;
    const timer = window.setTimeout(() => {
      if (controller.signal.aborted) return;
      lyricsService.fetchSyncedLyrics(trackSnapshot, controller.signal).then((lines) => {
        if (controller.signal.aborted) return;
        setRemoteLyrics((prev) => ({ ...prev, [trackSnapshot.id]: lines }));
      });
    }, 160);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [currentTrack, remoteLyrics, effectiveOffline]);

  // Keep latest local tracks/playlists in refs so unified search never restarts mid-stream
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const playlistsRef = useRef(playlists);
  playlistsRef.current = playlists;
  const combinedPlaylistsRef = useRef(playlists);

  // Progressive parallel unified search across ALL legal music providers (or strictly offline saved library when offline)
  const activeSearchQuery = currentRoute.view === 'search' ? currentRoute.query : '';
  useEffect(() => {
    if (currentRoute.view !== 'search') return;
    const q = activeSearchQuery.trim();
    if (q.length < 2) {
      setSearchSnapshot(null);
      return;
    }

    if (effectiveOffline) {
      const needle = q.toLowerCase();
      const matchingTracks = tracksRef.current.filter((t) => {
        if (!isTrackAvailableOffline(t) && t.source !== 'local') return false;
        const hay = `${t.title} ${t.artist} ${t.album} ${t.genre}`.toLowerCase();
        return hay.includes(needle);
      });
      const matchingPlaylists = combinedPlaylistsRef.current.filter((pl) =>
        `${pl.name} ${pl.description}`.toLowerCase().includes(needle)
      );
      setSearchSnapshot({
        query: q,
        tracks: matchingTracks,
        artists: [],
        albums: [],
        playlists: matchingPlaylists,
        stations: [],
        topResult: matchingTracks[0] ? { kind: 'track', track: matchingTracks[0] } : null,
        fallbackHits: [],
        pendingSources: 0,
        totalSources: 0,
        offline: true,
      });
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      runUnifiedSearch({
        query: q,
        localTracks: tracksRef.current,
        playlists: combinedPlaylistsRef.current,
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
  }, [currentRoute.view, activeSearchQuery, effectiveOffline, handleAddOnlineTracks]);

  const activeLyrics = useMemo(() => {
    if (!currentTrackId) return [];
    const seeded = musicService.getLyrics(currentTrackId, currentTrack?.durationSec);
    if (seeded.length > 0) return seeded;
    return remoteLyrics[currentTrackId] ?? [];
  }, [currentTrackId, currentTrack?.durationSec, remoteLyrics]);

  const blockedTrackIdSet = useMemo(
    () => new Set(blockedTracks.map((entry) => entry.id)),
    [blockedTracks]
  );

  const blockedTrackKeySet = useMemo(
    () =>
      new Set(
        blockedTracks
          .map((entry) => getNormalizedTrackBlockKey(entry))
          .filter(Boolean)
      ),
    [blockedTracks]
  );

  const blockedArtistKeySet = useMemo(
    () => new Set(blockedArtists.map((name) => normalizeArtistKey(name)).filter(Boolean)),
    [blockedArtists]
  );

  const isHiddenTrack = useCallback(
    (track: Track | null | undefined) =>
      isTrackHidden(track, blockedTrackIdSet, blockedArtistKeySet, blockedTrackKeySet),
    [blockedTrackIdSet, blockedArtistKeySet, blockedTrackKeySet]
  );
  const isHiddenTrackRef = useRef(isHiddenTrack);
  isHiddenTrackRef.current = isHiddenTrack;

  const queueTracks = useMemo(
    () =>
      queueIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t) && !isHiddenTrack(t)),
    [queueIds, trackById, isHiddenTrack]
  );

  const recentTracks = useMemo(
    () =>
      recentIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t) && !isHiddenTrack(t)),
    [recentIds, trackById, isHiddenTrack]
  );

  const recordCollection = useCallback(
    (
      entry: Omit<RecentCollectionEntry, 'key' | 'playedAt'> & { playedAt?: number },
      options?: { setActive?: boolean }
    ) => {
      const nextKey = makeRecentCollectionKey(entry.kind, entry.id);
      if (options?.setActive !== false) {
        activeCollectionKeyRef.current = nextKey;
        activeCollectionTitleRef.current = normalizeText(entry.title);
        setActiveCollectionKey(nextKey);
      }
      setRecentCollections((prev) => recordRecentCollection(prev, entry));
    },
    []
  );

  const clearActiveCollection = useCallback(() => {
    activeCollectionKeyRef.current = null;
    activeCollectionTitleRef.current = '';
    setActiveCollectionKey(null);
  }, []);

  const handleClearRecentCollections = useCallback(() => {
    setRecentCollections([]);
    clearActiveCollection();
    saveRecentCollections([]);
  }, [clearActiveCollection]);

  const handleRecordRecentMix = useCallback(
    (mix: CuratedMixCard, resolvedCover?: string) => {
      const displayName =
        mix.kind === 'radio-station' ? `${mix.title} Radio` : mix.title;
      const cover = resolvedCover ?? mix.coverUrl ?? mix.artwork.imageUrl;
      recordCollection({
        id: mix.id,
        kind: 'mix',
        title: displayName,
        subtitle: mix.subtitle,
        coverUrl: cover,
        artwork: cover ? { ...mix.artwork, imageUrl: cover } : mix.artwork,
        trackCount: mix.tracks.length || mix.targetCount,
        mixKind: mix.kind,
        shortNumber: mix.shortNumber,
        accentColor: mix.accentColor,
        surfaceColor: mix.surfaceColor,
      });
    },
    [recordCollection]
  );

  // Index of the first continuation/vibe track inside RightPanel's `upNext` slice
  const continuationStartIndex = useMemo(() => {
    if (!continuationState.startTrackId) return null;
    const currentIdx = currentTrackId ? queueTracks.findIndex((t) => t.id === currentTrackId) : -1;
    const upNext = currentIdx >= 0 ? queueTracks.slice(currentIdx + 1) : queueTracks;
    const idx = upNext.findIndex((t) => t.id === continuationState.startTrackId);
    return idx >= 0 ? idx : null;
  }, [continuationState.startTrackId, queueTracks, currentTrackId]);

  // Navigation helpers
  const navigate = useCallback((nextRoute: NavRoute) => {
    setMobileSidebarOpen(false);
    const prev = historyRef.current;
    const safeIdx = Math.max(0, Math.min(historyIndexRef.current, prev.length - 1));
    const current = prev[safeIdx];
    let next: NavRoute[];
    let nextIdx: number;
    // Replace current search entry in place so rapid focus + type + submit never stacks/overflows history
    if (current?.view === 'search' && nextRoute.view === 'search') {
      next = [...prev];
      next[safeIdx] = nextRoute;
      nextIdx = safeIdx;
    } else {
      next = [...prev.slice(0, safeIdx + 1), nextRoute];
      nextIdx = next.length - 1;
    }
    historyRef.current = next;
    historyIndexRef.current = nextIdx;
    setHistory(next);
    setHistoryIndex(nextIdx);
    if (nextRoute.view === 'search') {
      setSearchQuery(nextRoute.query);
    }
    if (nextRoute.view === 'playlist') {
      const pl = combinedPlaylistsRef.current.find((p) => p.id === nextRoute.playlistId);
      if (pl) {
        recordCollection(
          {
            id: pl.id,
            kind: 'playlist',
            title: pl.name,
            coverUrl: pl.artwork?.imageUrl,
            artwork: pl.artwork,
            trackCount: pl.trackIds.length,
          },
          { setActive: false }
        );
      }
    }
  }, [recordCollection]);

  const openSettingsSection = useCallback(
    (section: SettingsSectionId) => {
      setSettingsSectionRequest((prev) => ({ section, nonce: (prev?.nonce ?? 0) + 1 }));
      navigate({ view: 'settings' });
    },
    [navigate]
  );

  const goBack = useCallback(() => {
    const nextIdx = Math.max(0, historyIndexRef.current - 1);
    if (nextIdx !== historyIndexRef.current) {
      historyIndexRef.current = nextIdx;
      setHistoryIndex(nextIdx);
    }
  }, []);

  const goForward = useCallback(() => {
    const nextIdx = Math.min(historyRef.current.length - 1, historyIndexRef.current + 1);
    if (nextIdx !== historyIndexRef.current) {
      historyIndexRef.current = nextIdx;
      setHistoryIndex(nextIdx);
    }
  }, []);

  const crossfadeTriggeredIdRef = useRef<string | null>(null);

  // Helper to route playback to either YouTube IFrame Player or internal VesperAudioEngine (preferring cached offline blobs)
  const startEngineForTrack = useCallback(
    (
      track: Track,
      startSec = 0,
      options?: { crossfade?: boolean; crossfadeDurationSec?: number }
    ) => {
      if (!options?.crossfade) {
        crossfadeTriggeredIdRef.current = null;
      }
      dualDeckEngine.pauseAll();
      if (effectiveOffline && !isTrackAvailableOffline(track)) {
        youtubePlayerController.pause();
        audioEngine.pause();
        setIsPlaying(false);
        showToast('You are offline — play saved offline or local tracks, or go online.');
        return;
      }
      if (usesExternalYouTubePlayer(track, effectiveOffline) && track.youtubeVideoId) {
        audioEngine.suspendForExternalPlayer();
        youtubePlayerController.loadAndPlay(track.youtubeVideoId, startSec);
      } else {
        youtubePlayerController.pause();
        audioEngine.play(track, startSec, options);
      }
    },
    [effectiveOffline, showToast]
  );

  const upgradeTokenRef = useRef(0);
  const currentTrackIdRef = useRef<string | null>(null);
  const currentTrackRef = useRef<Track | null>(null);
  const currentTimeSecRef = useRef(0);
  const isPlayingRef = useRef(false);
  const manualPauseAtRef = useRef<number>(0);
  const bgFallbackAttemptedTrackIdRef = useRef<string | null>(null);
  const ytErrorFallbackAttemptedIdsRef = useRef<Set<string>>(new Set());
  const previewPrefetchAttemptedIdsRef = useRef<Set<string>>(new Set());
  const bgHiddenTrackLastTickRef = useRef<{ atMs: number; timeSec: number }>({
    atMs: 0,
    timeSec: 0,
  });
  const settingsRef = useRef(settings);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    currentTrackIdRef.current = currentTrackId;
    bgFallbackAttemptedTrackIdRef.current = null;
  }, [currentTrackId]);

  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);

  useEffect(() => {
    currentTimeSecRef.current = currentTimeSec;
  }, [currentTimeSec]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  const autoAttemptedImportIdsRef = useRef<Set<string>>(new Set());

  // Quietly auto-resolve any unlinked "Metadata Only" imported tracks once per session
  useEffect(() => {
    if (!hydrated || autoMatchProgress.running || effectiveOffline) return;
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
  const playTrack = useCallback((track: Track, contextTracks?: Track[], contextLabel?: string, initialPositionSec?: number) => {
    if (!track.isLive && isHiddenTrackRef.current(track)) {
      showToast('This song or artist is hidden — restore it in Settings.', {
        label: 'Open Settings',
        onClick: () => openSettingsSection('privacy'),
      });
      return;
    }
    if (effectiveOffline && !isTrackAvailableOffline(track) && track.source !== 'local') {
      showToast('You are offline — save tracks offline first or disable Offline Mode.');
      return;
    }
    if (!track.playable) {
      if (track.source === 'imported') {
        if (effectiveOffline) {
          showToast('Offline Mode is on — go online to match imported tracks.');
          return;
        }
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
            if (
              !contextTracks ||
              contextTracks.length === 0 ||
              shouldClearActiveCollectionForQueuePick({
                trackId: linked.id,
                isContinuationTrack: continuationTrackIdsRef.current.has(linked.id),
                contextTrackIds: playlistContextTracksRef.current.map((t) => t.id),
              })
            ) {
              clearActiveCollection();
            }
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

    ++upgradeTokenRef.current;
    let trackToPlay = track;
    let upgradedFromPreview = false;

    // Instant 0ms upgrade when a full-length playable version already exists in memory
    if (needsFullTrackUpgrade(track)) {
      const localFull = pickBestFullTrackMatch(track, tracksRef.current);
      if (localFull) {
        trackToPlay = mergeResolvedFullTrack(track, localFull.track);
        upgradedFromPreview = true;
      }
    }

    const startSec =
      typeof initialPositionSec === 'number' &&
      Number.isFinite(initialPositionSec) &&
      initialPositionSec > 0 &&
      !trackToPlay.isLive
        ? Math.max(
            0,
            trackToPlay.durationSec > 0
              ? Math.min(Math.max(0, trackToPlay.durationSec - 1), initialPositionSec)
              : initialPositionSec
          )
        : 0;

    hasUserInteractedPlaybackRef.current = true;
    setTracks((prev) =>
      prev.some((t) => t.id === trackToPlay.id)
        ? upgradedFromPreview
          ? prev.map((t) => (t.id === trackToPlay.id ? trackToPlay : t))
          : prev
        : [trackToPlay, ...prev]
    );
    setCurrentTrackId(trackToPlay.id);
    setCurrentTimeSec(startSec);
    setIsPlaying(true);
    startEngineForTrack(trackToPlay, startSec);

    if (upgradedFromPreview) {
      showToast(`Playing full version of "${track.title}"`);
    }

    setRecentIds((prev) => [trackToPlay.id, ...prev.filter((id) => id !== trackToPlay.id)].slice(0, 24));
    recordTrackPlay(trackToPlay.id);

    if (!isRemotePartyApplyRef.current && partyRoomRef.current) {
      if (!partyRoomRef.current.hostOnly || partyRoomRef.current.hostId === partySelfIdRef.current) {
        const pt = trackToPartyTrack(trackToPlay);
        if (pt) {
          partyClient.sendSetTrack(pt, startSec, true);
        } else {
          showToast('Playing locally — only online tracks sync with your party.');
        }
      } else {
        showToast('Playing locally — host-only controls are active in the party.');
      }
    }

    if (contextTracks && contextTracks.length > 0) {
      const playableContext = contextTracks.filter(
        (t) => t.playable && (t.id === trackToPlay.id || !isHiddenTrackRef.current(t))
      );
      // Ensure any just-fetched tracks exist in global state so Queue never drops them
      setTracks((prev) => {
        const existing = new Set(prev.map((t) => t.id));
        const additions = [trackToPlay, ...playableContext].filter((t) => !existing.has(t.id));
        return additions.length > 0 ? [...prev, ...additions] : prev;
      });

      // Forward-only queue: do NOT wrap around earlier tracks to replay when a playlist finishes
      const orderedIds = buildForwardQueueIds(playableContext, track.id, trackToPlay.id);
      const isSingleTrackLaunch = playableContext.length === 1 && !contextLabel;
      const resolvedLabel = contextLabel || (isSingleTrackLaunch ? trackToPlay.title : trackToPlay.artist);

      setQueueIds(orderedIds);
      setQueueContextLabel(resolvedLabel);

      // Remember the full source playlist/mix/album (or single seed track for Track Radio)
      playlistContextTracksRef.current = playableContext;
      playlistContextLabelRef.current = contextLabel || '';
      continuationTrackIdsRef.current = new Set();
      manualQueueTrackIdsRef.current = new Set();
      prefetchedContextKeyRef.current = '';
      setContinuationState({ startTrackId: null, label: null });

      if (contextLabel) {
        const normalizedLabel = normalizeText(contextLabel);
        const matchedPl = combinedPlaylistsRef.current.find(
          (p) => normalizeText(p.name) === normalizedLabel
        );
        if (matchedPl) {
          recordCollection({
            id: matchedPl.id,
            kind: 'playlist',
            title: matchedPl.name,
            coverUrl: matchedPl.artwork?.imageUrl,
            artwork: matchedPl.artwork,
            trackCount: matchedPl.trackIds.length,
          });
        } else if (normalizedLabel !== activeCollectionTitleRef.current) {
          clearActiveCollection();
        }
      } else {
        clearActiveCollection();
      }
    } else {
      if (
        shouldClearActiveCollectionForQueuePick({
          trackId: trackToPlay.id,
          isContinuationTrack: continuationTrackIdsRef.current.has(trackToPlay.id),
          contextTrackIds: playlistContextTracksRef.current.map((t) => t.id),
        })
      ) {
        clearActiveCollection();
      }
      manualQueueTrackIdsRef.current.delete(trackToPlay.id);
      setTracks((prev) => (prev.some((t) => t.id === trackToPlay.id) ? prev : [...prev, trackToPlay]));
      const queueMatchId = upgradedFromPreview && queueIdsRef.current.includes(track.id)
        ? track.id
        : trackToPlay.id;
      const wasInCurrentQueue = queueIdsRef.current.includes(queueMatchId);
      setQueueIds((prev) => {
        const seen = new Set<string>();
        const replaced = prev
          .map((id) => (id === track.id ? trackToPlay.id : id))
          .filter((id) => (seen.has(id) ? false : (seen.add(id), true)));
        const idx = replaced.indexOf(trackToPlay.id);
        if (idx >= 0) {
          return replaced.slice(idx);
        }
        return [trackToPlay.id, ...replaced];
      });
      if (!wasInCurrentQueue) {
        // Playing a standalone song outside the current queue starts fresh Track Radio from that song
        playlistContextTracksRef.current = [trackToPlay];
        playlistContextLabelRef.current = '';
        continuationTrackIdsRef.current = new Set();
        prefetchedContextKeyRef.current = '';
        setContinuationState({ startTrackId: null, label: null });
        setQueueContextLabel(trackToPlay.title);
      }
    }
  }, [startEngineForTrack, showToast, recordTrackPlay, effectiveOffline, recordCollection, clearActiveCollection, openSettingsSection]);

  const swapPreviewTrackInState = useCallback((previewTrackId: string, fullTrack: Track) => {
    setTracks((prev) =>
      prev.some((t) => t.id === fullTrack.id)
        ? prev.map((t) => (t.id === fullTrack.id ? fullTrack : t))
        : [...prev, fullTrack]
    );
    setQueueIds((prev) => {
      if (!prev.includes(previewTrackId)) return prev;
      const seen = new Set<string>();
      return prev
        .map((id) => (id === previewTrackId ? fullTrack.id : id))
        .filter((id) => (seen.has(id) ? false : (seen.add(id), true)));
    });
    setRecentIds((prev) => {
      if (!prev.includes(previewTrackId)) return prev;
      const seen = new Set<string>();
      return prev
        .map((id) => (id === previewTrackId ? fullTrack.id : id))
        .filter((id) => (seen.has(id) ? false : (seen.add(id), true)));
    });
    if (playlistContextTracksRef.current.some((t) => t.id === previewTrackId)) {
      playlistContextTracksRef.current = playlistContextTracksRef.current.map((t) =>
        t.id === previewTrackId ? fullTrack : t
      );
    }
    if (continuationTrackIdsRef.current.has(previewTrackId)) {
      continuationTrackIdsRef.current.delete(previewTrackId);
      continuationTrackIdsRef.current.add(fullTrack.id);
    }
    setContinuationState((prev) =>
      prev.startTrackId === previewTrackId ? { ...prev, startTrackId: fullTrack.id } : prev
    );
  }, []);

  const resolveLocalFullTrackImmediate = useCallback(
    (track: Track): { track: Track; upgraded: boolean } => {
      if (!needsFullTrackUpgrade(track)) return { track, upgraded: false };
      const localFull = pickBestFullTrackMatch(track, tracksRef.current);
      if (!localFull) return { track, upgraded: false };
      const merged = mergeResolvedFullTrack(track, localFull.track);
      swapPreviewTrackInState(track.id, merged);
      return { track: merged, upgraded: true };
    },
    [swapPreviewTrackInState]
  );

  // Centralized Smart Full-Track Upgrade: ensures ANY 30s preview entering playback via
  // play, Next, Prev, Autoplay, Crossfade, Shuffle, or Session Restore upgrades cleanly to the full song.
  useEffect(() => {
    if (!currentTrack || effectiveOffline || !needsFullTrackUpgrade(currentTrack)) return;
    const previewTrack = currentTrack;
    const controller = new AbortController();

    const applyResolved = (matchedTrack: Track) => {
      if (controller.signal.aborted || currentTrackIdRef.current !== previewTrack.id) return;
      const fullTrack = mergeResolvedFullTrack(previewTrack, matchedTrack);
      const maxStart = Math.max(0, (fullTrack.durationSec || 180) - 2);
      const resumeSec = Math.max(0, Math.min(maxStart, currentTimeSecRef.current));

      swapPreviewTrackInState(previewTrack.id, fullTrack);
      currentTrackIdRef.current = fullTrack.id;
      setCurrentTrackId(fullTrack.id);

      if (isPlayingRef.current) {
        startEngineForTrack(fullTrack, resumeSec);
        if (!isRemotePartyApplyRef.current && partyRoomRef.current) {
          if (!partyRoomRef.current.hostOnly || partyRoomRef.current.hostId === partySelfIdRef.current) {
            const pt = trackToPartyTrack(fullTrack);
            if (pt) partyClient.sendSetTrack(pt, resumeSec, true);
          }
        }
        showToast(`Playing full version of "${fullTrack.title}"`);
      }
    };

    const localHit = pickBestFullTrackMatch(previewTrack, tracksRef.current);
    if (localHit) {
      applyResolved(localHit.track);
      return () => controller.abort();
    }

    resolveFullTrack(previewTrack, tracksRef.current, { signal: controller.signal })
      .then((hit) => {
        if (hit) applyResolved(hit.track);
      })
      .catch(() => {
        // Preview keeps playing cleanly if background resolution fails
      });

    return () => controller.abort();
  }, [currentTrack?.id, effectiveOffline, startEngineForTrack, swapPreviewTrackInState, showToast]);

  const handleTogglePlay = useCallback(() => {
    const activeTrack = currentTrackRef.current;
    if (!activeTrack) return;
    if (!isRemotePartyApplyRef.current && partyRoomRef.current) {
      if (partyRoomRef.current.hostOnly && partyRoomRef.current.hostId !== partySelfIdRef.current) {
        showToast('Only the host can control playback right now.');
        return;
      }
    }
    hasUserInteractedPlaybackRef.current = true;
    deepLinkAutoplayCheckRef.current = null;
    setAutoplayBlockedState(null);
    const liveTime = currentTimeSecRef.current;
    if (isPlayingRef.current) {
      manualPauseAtRef.current = Date.now();
      if (usesExternalYouTubePlayer(activeTrack, effectiveOffline)) {
        youtubePlayerController.pause();
      } else {
        audioEngine.pause();
      }
      setIsPlaying(false);
      if (!isRemotePartyApplyRef.current && partyRoomRef.current) {
        partyClient.sendPause(liveTime);
      }
      if (!isRemoteListenApplyRef.current && listenHostSessionIdRef.current) {
        void updateLiveListenSession({
          sessionId: listenHostSessionIdRef.current,
          track: activeTrack,
          isPlaying: false,
          positionSec: liveTime,
          playbackRate: playbackRateRef.current,
        });
      }
    } else {
      startEngineForTrack(activeTrack, liveTime);
      setIsPlaying(true);
      if (!isRemotePartyApplyRef.current && partyRoomRef.current) {
        partyClient.sendPlay(liveTime);
      }
      if (!isRemoteListenApplyRef.current && listenHostSessionIdRef.current) {
        void updateLiveListenSession({
          sessionId: listenHostSessionIdRef.current,
          track: activeTrack,
          isPlaying: true,
          positionSec: liveTime,
          playbackRate: playbackRateRef.current,
        });
      }
    }
  }, [effectiveOffline, startEngineForTrack, showToast]);

  const partyRoomRef = useRef<PartyRoomState | null>(null);
  const partySelfIdRef = useRef<string | null>(null);
  const isRemotePartyApplyRef = useRef(false);
  const playbackRateRef = useRef(playbackRate);
  useEffect(() => {
    partyRoomRef.current = partyRoom;
  }, [partyRoom]);
  useEffect(() => {
    partySelfIdRef.current = partySelfId;
  }, [partySelfId]);
  useEffect(() => {
    playbackRateRef.current = playbackRate;
  }, [playbackRate]);

  const autoplayBusyRef = useRef(false);
  const prefetchedSeedIdsRef = useRef<Set<string>>(new Set());
  const prefetchedContextKeyRef = useRef<string>('');
  const playlistContextTracksRef = useRef<Track[]>([]);
  const playlistContextLabelRef = useRef<string>('');
  const continuationTrackIdsRef = useRef<Set<string>>(new Set());
  const manualQueueTrackIdsRef = useRef<Set<string>>(new Set());
  const skipFeedbackRef = useRef<SkipFeedbackState>(createEmptySkipFeedback());
  const isAutoAdvanceRef = useRef(false);

  const activeLyricsOffsetSec = currentTrack ? lyricsOffsets[currentTrack.id] ?? 0 : 0;

  // Persist blocked tracks, blocked artists, start screen, lyrics offsets & shuffle memory
  useEffect(() => {
    saveBlockedTracks(blockedTracks);
  }, [blockedTracks]);

  useEffect(() => {
    saveBlockedArtists(blockedArtists);
  }, [blockedArtists]);

  useEffect(() => {
    saveStartScreen(startScreen);
  }, [startScreen]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveShuffleHistory(shuffleHistory);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [shuffleHistory]);

  useEffect(() => {
    saveLyricsOffsets(lyricsOffsets);
  }, [lyricsOffsets]);

  useEffect(() => {
    saveShuffleMode(shuffleMode);
  }, [shuffleMode]);

  useEffect(() => {
    saveVibeBoosts(vibeBoosts);
  }, [vibeBoosts]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveRecentCollections(recentCollections);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [recentCollections]);

  // Reset A-B loop points cleanly whenever the active track changes
  useEffect(() => {
    setLoopA(null);
    setLoopB(null);
  }, [currentTrackId]);

  // Sleep Timer countdown (pauses playback cleanly when timer reaches 0)
  useEffect(() => {
    if (sleepMode !== 'timer') return;
    const id = window.setInterval(() => {
      setSleepRemainingSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          manualPauseAtRef.current = Date.now();
          youtubePlayerController.pause();
          audioEngine.pause();
          setIsPlaying(false);
          setSleepMode('off');
          showToast('Sleep timer paused playback.');
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [sleepMode, showToast]);

  const fetchSimilarForAutoplay = useCallback(
    async (
      seedTrack: Track | null,
      existingIds: Set<string>,
      maxCount = 8,
      options?: {
        contextTracks?: Track[];
        contextLabel?: string;
        mode?: 'continuation' | 'vibe';
      }
    ): Promise<Track[]> => {
      const mode = options?.mode ?? 'continuation';
      const isSingleVibe = mode === 'vibe' && Boolean(seedTrack);
      const sourceList = isSingleVibe && seedTrack
        ? [seedTrack]
        : options?.contextTracks && options.contextTracks.length > 0
        ? options.contextTracks
        : seedTrack
        ? [seedTrack]
        : [];
      const centroid = buildPlaylistTasteCentroid(
        sourceList,
        options?.contextLabel || seedTrack?.title || 'Your vibe',
        {
          likedTrackIds,
          anchorTrack: seedTrack,
          skipFeedback: skipFeedbackRef.current,
        }
      );

      // Pull real related-artist peers + related tracks from Deezer (cached) alongside
      // multi-anchor YouTube Music listener-overlap Up Next to prevent Markov drift.
      const anchorSeeds =
        mode === 'continuation' && sourceList.length >= 2
          ? pickDiverseAnchorSeeds(sourceList, seedTrack, centroid, 2)
          : seedTrack && !seedTrack.isLive
          ? [seedTrack]
          : [];

      const seedArtistCredits = seedTrack
        ? seedTrack.artist
            .split(/[,&]|feat\.?|ft\.?/i)
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
      const relatedSeeds = Array.from(
        new Set(
          isSingleVibe
            ? seedArtistCredits
            : [...seedArtistCredits.slice(0, 1), ...centroid.topArtists.slice(0, 3)]
        )
      )
        .filter(Boolean)
        .slice(0, isSingleVibe ? 2 : 3);

      const [relatedResults, upNextResults] = await Promise.allSettled([
        Promise.allSettled(
          relatedSeeds.map((artist, idx) =>
            fetchRelatedArtistsPreview(
              artist,
              undefined,
              idx === 0 && seedTrack?.title ? { trackTitle: seedTrack.title } : undefined
            )
          )
        ),
        Promise.allSettled(
          anchorSeeds.map((anchor) =>
            youtubeService.fetchSimilarTracks({
              videoId: anchor.youtubeVideoId,
              artist: anchor.artist,
              title: anchor.title,
              limit: 30,
            })
          )
        ),
      ]);

      const relatedArtists: string[] = [];
      const seenRelated = new Set<string>();
      const automixRankMap = new Map<string, number>();
      const automixConsensusMap = new Map<string, number>();
      const candidatePool: Track[] = [];

      const bumpConsensus = (trackId: string) => {
        automixConsensusMap.set(trackId, (automixConsensusMap.get(trackId) ?? 0) + 1);
      };

      if (relatedResults.status === 'fulfilled') {
        for (const r of relatedResults.value) {
          if (r.status !== 'fulfilled') continue;
          for (const name of r.value.relatedArtists) {
            const k = normalizeText(name);
            if (!k || seenRelated.has(k)) continue;
            seenRelated.add(k);
            relatedArtists.push(name);
          }
          // Feed cached Deezer related-artist tracks into candidatePool for richer peer discovery
          if (Array.isArray(r.value.relatedTracks) && r.value.relatedTracks.length > 0) {
            const seenLocalRelated = new Set<string>();
            for (const rt of r.value.relatedTracks) {
              if (!rt || !rt.playable || seenLocalRelated.has(rt.id)) continue;
              seenLocalRelated.add(rt.id);
              bumpConsensus(rt.id);
              candidatePool.push(rt);
            }
          }
        }
      }

      if (upNextResults.status === 'fulfilled') {
        for (const res of upNextResults.value) {
          if (res.status !== 'fulfilled' || !res.value.tracks.length) continue;
          const seenInSeed = new Set<string>();
          res.value.tracks.forEach((t, idx) => {
            if (!seenInSeed.has(t.id)) {
              seenInSeed.add(t.id);
              bumpConsensus(t.id);
            }
            const prevRank = automixRankMap.get(t.id);
            if (prevRank === undefined || idx < prevRank) {
              automixRankMap.set(t.id, idx);
            }
            candidatePool.push(t);
          });
        }
      }

      // Complement listener-overlap with multi-angle vibe/centroid queries so playlist
      // continuation matches the WHOLE playlist's taste instead of only the final song.
      const queries =
        mode === 'vibe' && seedTrack
          ? buildEnhancedVibeQueries(seedTrack, relatedArtists, 3)
          : buildContinuationQueries(centroid, seedTrack, relatedArtists, 4);

      const fullUpNextCount = candidatePool.filter((t) => t.playable && !t.isPreview).length;
      const needMore =
        isSingleVibe
          ? fullUpNextCount < Math.max(16, maxCount) && candidatePool.length < Math.max(24, maxCount * 1.5)
          : candidatePool.length < Math.max(14, maxCount * 2) ||
            (mode === 'continuation' && sourceList.length >= 2);

      if (needMore && queries.length > 0) {
        const searchLimit = maxCount >= 14 ? 15 : 10;
        const searchResults = await Promise.allSettled(
          queries.map((q) => youtubeService.searchTracks(q, searchLimit))
        );
        let ytAddedCount = 0;
        for (const r of searchResults) {
          if (r.status === 'fulfilled' && r.value.tracks.length > 0) {
            const seenInSearch = new Set<string>();
            for (const st of r.value.tracks) {
              if (!seenInSearch.has(st.id)) {
                seenInSearch.add(st.id);
                bumpConsensus(st.id);
              }
              candidatePool.push(st);
              ytAddedCount += 1;
            }
          }
        }
        // Only fall back to Audius if YouTube Music returned fewer than 6 tracks (never pollute studio vibes)
        if (ytAddedCount < 6 && candidatePool.length < 10) {
          const audRes = await onlineStreamingService
            .searchAudiusTracks(queries[0], 8)
            .catch(() => ({ tracks: [] as Track[] }));
          const seenInAud = new Set<string>();
          for (const st of audRes.tracks) {
            if ((st.plays ?? 0) < 500) continue;
            if (!seenInAud.has(st.id)) {
              seenInAud.add(st.id);
              bumpConsensus(st.id);
            }
            candidatePool.push(st);
          }
        }
      }

      const mergedExclude = new Set([
        ...existingIds,
        ...blockedTrackIdSet,
        ...skipFeedbackRef.current.skippedTrackIds,
      ]);

      const filteredCandidates = filterHiddenTracks(
        candidatePool,
        blockedTrackIdSet,
        blockedArtistKeySet,
        blockedTrackKeySet
      );

      const ranked = rerankWithMMRAndDiversity(filteredCandidates, centroid, {
        excludeIds: mergedExclude,
        blockedArtistKeys: blockedArtistKeySet,
        anchorTrack: seedTrack,
        relatedArtists,
        skipFeedback: skipFeedbackRef.current,
        automixRankMap,
        automixConsensusMap,
        maxCount,
        lambda: mode === 'vibe' ? 0.78 : 0.72,
        artistCooldown: 2,
        maxPerArtist: maxCount >= 14 ? 3 : 2,
        strictVibe: isSingleVibe,
      });

      if (ranked.length > 0) {
        // Pre-upgrade any preview survivors in top autoplay slots so Autoplay never starts on a 30s preview
        const previewIndices = ranked
          .map((t, idx) => (needsFullTrackUpgrade(t) ? idx : -1))
          .filter((idx) => idx >= 0)
          .slice(0, 3);
        if (previewIndices.length > 0) {
          const upgradedList = [...ranked];
          await Promise.allSettled(
            previewIndices.map(async (idx) => {
              const hit = await resolveFullTrack(upgradedList[idx], tracksRef.current);
              if (hit) {
                upgradedList[idx] = mergeResolvedFullTrack(upgradedList[idx], hit.track);
              }
            })
          );
          return upgradedList;
        }
        return ranked;
      }

      // Graceful local fallback: require vibe match first so generic trending tracks
      // only play when zero related songs exist anywhere in memory or online.
      const localPool = filterHiddenTracks(
        tracks,
        blockedTrackIdSet,
        blockedArtistKeySet,
        blockedTrackKeySet
      ).filter((t) => !mergedExclude.has(t.id));

      const strictLocal = rerankWithMMRAndDiversity(localPool, centroid, {
        excludeIds: mergedExclude,
        blockedArtistKeys: blockedArtistKeySet,
        anchorTrack: seedTrack,
        relatedArtists,
        skipFeedback: skipFeedbackRef.current,
        maxCount,
        lambda: isSingleVibe ? 0.8 : 0.72,
        artistCooldown: 2,
        maxPerArtist: maxCount >= 14 ? 3 : 2,
        strictVibe: true,
      });
      if (strictLocal.length > 0) return strictLocal;

      return rerankWithMMRAndDiversity(localPool, centroid, {
        excludeIds: mergedExclude,
        blockedArtistKeys: blockedArtistKeySet,
        anchorTrack: seedTrack,
        relatedArtists,
        skipFeedback: skipFeedbackRef.current,
        maxCount,
        lambda: isSingleVibe ? 0.8 : 0.72,
        artistCooldown: 2,
        maxPerArtist: maxCount >= 14 ? 3 : 2,
        strictVibe: false,
      });
    },
    [blockedTrackIdSet, blockedTrackKeySet, blockedArtistKeySet, likedTrackIds, tracks]
  );

  // Seamless playlist-aware prefetch: keep random/single queues stocked at 20 upcoming tracks,
  // and for playlists keep every remaining playlist track FIRST then append matching continuation
  // tracks right below it so the full 20-track horizon is visible right away.
  useEffect(() => {
    if (!settings.autoplay || !currentTrack || currentTrack.isLive || effectiveOffline) return;
    if (repeatMode === 'one' || repeatMode === 'all') return;
    const idx = currentTrackId ? queueIds.indexOf(currentTrackId) : -1;
    const topUpCount = computeQueueTopUpCount(queueIds.length, idx, {
      targetUpNext: TARGET_QUEUE_UP_NEXT,
      refillThreshold: QUEUE_REFILL_THRESHOLD,
      hasContinuation: Boolean(continuationState.startTrackId),
    });
    if (topUpCount <= 0) return;
    if (autoplayBusyRef.current) return;

    const tailId = queueIds[queueIds.length - 1] ?? currentTrack.id;
    const prefetchKey = `${tailId}|${playlistContextLabelRef.current}`;
    if (prefetchedContextKeyRef.current === prefetchKey || prefetchedSeedIdsRef.current.has(prefetchKey)) {
      return;
    }

    prefetchedContextKeyRef.current = prefetchKey;
    prefetchedSeedIdsRef.current.add(prefetchKey);
    if (prefetchedSeedIdsRef.current.size > 40) {
      const oldest = prefetchedSeedIdsRef.current.values().next().value;
      if (oldest) prefetchedSeedIdsRef.current.delete(oldest);
    }

    const tailTrack = trackById.get(tailId) ?? currentTrack;
    const sourceTracks = playlistContextTracksRef.current;
    const sourceLabel = playlistContextLabelRef.current;
    const existingIds = new Set([
      ...recentIds,
      ...queueIds,
      ...sourceTracks.map((t) => t.id),
      tailTrack.id,
    ]);
    fetchSimilarForAutoplay(tailTrack, existingIds, topUpCount, {
      contextTracks: sourceTracks,
      contextLabel: sourceLabel,
      mode: sourceTracks.length >= 2 ? 'continuation' : 'vibe',
    })
      .then((picks) => {
        // Ignore stale results if user switched playlists, cleared queue, or replaced the tail
        const liveQueue = queueIdsRef.current;
        if (playlistContextLabelRef.current !== sourceLabel) return;
        if (liveQueue.length > 0 && liveQueue[liveQueue.length - 1] !== tailId) return;
        if (picks.length === 0) return;
        handleAddOnlineTracks(picks);
        picks.forEach((p) => continuationTrackIdsRef.current.add(p.id));
        setQueueIds((prev) => {
          const additions = picks.map((t) => t.id).filter((id) => !prev.includes(id));
          return additions.length > 0 ? [...prev, ...additions] : prev;
        });
        const anchorTitle = sourceTracks.length === 1 ? sourceTracks[0].title : currentTrack.title;
        setContinuationState((prev) =>
          prev.startTrackId
            ? prev
            : {
                startTrackId: picks[0].id,
                label: sourceLabel
                  ? `Continuing from ${sourceLabel}`
                  : anchorTitle
                  ? `Similar to ${anchorTitle}`
                  : 'Continuing with the same vibe',
              }
        );
      })
      .catch(() => {
        if (prefetchedContextKeyRef.current === prefetchKey) {
          prefetchedContextKeyRef.current = '';
        }
        prefetchedSeedIdsRef.current.delete(prefetchKey);
      });
  }, [
    settings.autoplay,
    repeatMode,
    currentTrack,
    currentTrackId,
    queueIds,
    continuationState.startTrackId,
    recentIds,
    trackById,
    fetchSimilarForAutoplay,
    handleAddOnlineTracks,
    effectiveOffline,
  ]);

  const handleNext = useCallback(() => {
    const isAutoAdvance = isAutoAdvanceRef.current;
    isAutoAdvanceRef.current = false;

    // Real-time negative feedback: skipping an autoplay/continuation track within 25s steers future picks away
    if (
      !isAutoAdvance &&
      currentTrack &&
      continuationTrackIdsRef.current.has(currentTrack.id) &&
      currentTimeSecRef.current < 25
    ) {
      skipFeedbackRef.current = recordEarlySkipFeedback(skipFeedbackRef.current, currentTrack);
    }

    if (queueTracks.length === 0 && !settings.autoplay) return;
    if (repeatMode === 'one' && currentTrack) {
      if (!isOfflinePlayableTrack(currentTrack, effectiveOffline)) {
        youtubePlayerController.pause();
        audioEngine.pause();
        setIsPlaying(false);
        return;
      }
      setCurrentTimeSec(0);
      startEngineForTrack(currentTrack, 0);
      setIsPlaying(true);
      return;
    }
    const rawNextTrack = pickAdjacentOfflinePlayableTrack(
      queueTracks,
      currentTrackId,
      'next',
      repeatMode === 'all',
      effectiveOffline
    );
    if (rawNextTrack) {
      const { track: nextTrack, upgraded } = resolveLocalFullTrackImmediate(rawNextTrack);
      if (upgraded) {
        setTracks((prev) => (prev.some((t) => t.id === nextTrack.id) ? prev : [...prev, nextTrack]));
      }
      manualQueueTrackIdsRef.current.delete(nextTrack.id);
      manualQueueTrackIdsRef.current.delete(rawNextTrack.id);
      if (
        continuationTrackIdsRef.current.has(nextTrack.id) ||
        shouldClearActiveCollectionForQueuePick({
          trackId: nextTrack.id,
          isContinuationTrack: continuationTrackIdsRef.current.has(nextTrack.id),
          contextTrackIds: playlistContextTracksRef.current.map((t) => t.id),
        })
      ) {
        clearActiveCollection();
      }
      setCurrentTrackId(nextTrack.id);
      setCurrentTimeSec(0);
      setIsPlaying(true);
      startEngineForTrack(nextTrack, 0);
      startTransition(() => {
        setRecentIds((prev) => [nextTrack.id, ...prev.filter((id) => id !== nextTrack.id)].slice(0, 24));
        if (smartShuffle) {
          const historyKey = queueContextLabel || 'global';
          setShuffleHistory((prev) => ({
            ...prev,
            [historyKey]: [...(prev[historyKey] ?? []).filter((id) => id !== nextTrack.id), nextTrack.id].slice(-500),
          }));
        }
        recordTrackPlay(nextTrack.id);
      });
      if (!isRemotePartyApplyRef.current && partyRoomRef.current) {
        if (!partyRoomRef.current.hostOnly || partyRoomRef.current.hostId === partySelfIdRef.current) {
          const pt = trackToPartyTrack(nextTrack);
          if (pt) partyClient.sendSetTrack(pt, 0, true);
        }
      }
      return;
    }

    // Infinite Playlist Continuation: continue with same-taste tracks derived from the entire playlist centroid
    if (settings.autoplay) {
      const sourceTracks = playlistContextTracksRef.current;
      const sourceLabel = playlistContextLabelRef.current;

      if (effectiveOffline) {
        const offlinePool = tracks.filter(
          (t) => !isHiddenTrack(t) && isOfflinePlayableTrack(t, true)
        );
        const centroid = buildPlaylistTasteCentroid(
          sourceTracks.length > 0 ? sourceTracks : currentTrack ? [currentTrack] : [],
          sourceLabel || currentTrack?.title || 'Offline Autoplay',
          { likedTrackIds, anchorTrack: currentTrack, skipFeedback: skipFeedbackRef.current }
        );
        const rawOfflinePick =
          rerankWithMMRAndDiversity(offlinePool, centroid, {
            excludeIds: new Set([...recentIds, ...queueIds, ...skipFeedbackRef.current.skippedTrackIds]),
            blockedArtistKeys: blockedArtistKeySet,
            anchorTrack: currentTrack,
            skipFeedback: skipFeedbackRef.current,
            maxCount: 1,
          })[0] ?? pickNextAutoplayTrack(currentTrack, offlinePool, recentIds, queueIds);

        if (rawOfflinePick) {
          const { track: offlinePick } = resolveLocalFullTrackImmediate(rawOfflinePick);
          clearActiveCollection();
          continuationTrackIdsRef.current.add(offlinePick.id);
          setQueueIds((prev) => (prev.includes(offlinePick.id) ? prev : [...prev, offlinePick.id]));
          setContinuationState((prev) =>
            prev.startTrackId
              ? prev
              : {
                  startTrackId: offlinePick.id,
                  label: sourceLabel ? `Continuing from ${sourceLabel}` : 'Offline Autoplay',
                }
          );
          setCurrentTrackId(offlinePick.id);
          setCurrentTimeSec(0);
          setIsPlaying(true);
          startEngineForTrack(offlinePick, 0);
          setRecentIds((prev) => [offlinePick.id, ...prev.filter((id) => id !== offlinePick.id)].slice(0, 24));
          return;
        }
        youtubePlayerController.pause();
        audioEngine.pause();
        setIsPlaying(false);
        setCurrentTimeSec(0);
        return;
      }

      if (!autoplayBusyRef.current) {
        autoplayBusyRef.current = true;
        const seedTrack = currentTrack;
        const existingIds = new Set([
          ...recentIds,
          ...queueIds,
          ...sourceTracks.map((t) => t.id),
          ...(seedTrack ? [seedTrack.id] : []),
        ]);

        fetchSimilarForAutoplay(seedTrack, existingIds, TARGET_QUEUE_UP_NEXT, {
          contextTracks: sourceTracks,
          contextLabel: sourceLabel,
          mode: sourceTracks.length >= 2 ? 'continuation' : 'vibe',
        })
          .then((picks) => {
            if (picks.length > 0) {
              const { track: first } = resolveLocalFullTrackImmediate(picks[0]);
              const resolvedPicks = [first, ...picks.slice(1)];
              clearActiveCollection();
              handleAddOnlineTracks(resolvedPicks);
              resolvedPicks.forEach((p) => continuationTrackIdsRef.current.add(p.id));
              setQueueIds((prev) => [...prev, ...resolvedPicks.map((t) => t.id).filter((id) => !prev.includes(id))]);
              setContinuationState((prev) =>
                prev.startTrackId
                  ? prev
                  : {
                      startTrackId: first.id,
                      label: sourceLabel
                        ? `Continuing from ${sourceLabel}`
                        : seedTrack
                        ? `Similar to ${seedTrack.title}`
                        : 'Continuing with the same vibe',
                    }
              );
              setCurrentTrackId(first.id);
              setCurrentTimeSec(0);
              setIsPlaying(true);
              startEngineForTrack(first, 0);
              setRecentIds((prev) => [first.id, ...prev.filter((id) => id !== first.id)].slice(0, 24));
              showToast(
                sourceLabel
                  ? `Continuing the "${sourceLabel}" vibe`
                  : seedTrack
                  ? `Playing similar to ${seedTrack.title}`
                  : 'Autoplay added similar tracks'
              );
              return;
            }

            // Empty fallback: pick closest playable track still in local library
            const rawFallbackPick = pickNextAutoplayTrack(
              seedTrack,
              tracks.filter((t) => !isHiddenTrack(t) && isOfflinePlayableTrack(t, effectiveOffline)),
              recentIds,
              queueIds
            );
            if (!rawFallbackPick) {
              youtubePlayerController.pause();
              audioEngine.pause();
              setIsPlaying(false);
              setCurrentTimeSec(0);
              return;
            }
            const { track: fallbackPick } = resolveLocalFullTrackImmediate(rawFallbackPick);
            clearActiveCollection();
            continuationTrackIdsRef.current.add(fallbackPick.id);
            setQueueIds((prev) => (prev.includes(fallbackPick.id) ? prev : [...prev, fallbackPick.id]));
            setContinuationState((prev) =>
              prev.startTrackId ? prev : { startTrackId: fallbackPick.id, label: 'Autoplay' }
            );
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
    queueContextLabel,
    smartShuffle,
    repeatMode,
    currentTrack,
    currentTrackId,
    tracks,
    likedTrackIds,
    isHiddenTrack,
    blockedArtistKeySet,
    recentIds,
    settings.autoplay,
    effectiveOffline,
    startEngineForTrack,
    fetchSimilarForAutoplay,
    handleAddOnlineTracks,
    resolveLocalFullTrackImmediate,
    showToast,
    recordTrackPlay,
    clearActiveCollection,
  ]);

  const handlePrev = useCallback(() => {
    if (!isRemotePartyApplyRef.current && partyRoomRef.current) {
      if (partyRoomRef.current.hostOnly && partyRoomRef.current.hostId !== partySelfIdRef.current) {
        showToast('Only the host can control playback right now.');
        return;
      }
    }
    const activeTrack = currentTrackRef.current;
    if (currentTimeSecRef.current > 4 && activeTrack && isOfflinePlayableTrack(activeTrack, effectiveOffline)) {
      setCurrentTimeSec(0);
      if (usesExternalYouTubePlayer(activeTrack, effectiveOffline)) youtubePlayerController.seek(0);
      else audioEngine.seek(0);
      if (!isRemotePartyApplyRef.current && partyRoomRef.current) {
        partyClient.sendSeek(0);
      }
      return;
    }
    if (queueTracks.length === 0) return;
    const rawPrevTrack = pickAdjacentOfflinePlayableTrack(
      queueTracks,
      currentTrackIdRef.current,
      'prev',
      true,
      effectiveOffline
    );
    if (rawPrevTrack) {
      const { track: prevTrack } = resolveLocalFullTrackImmediate(rawPrevTrack);
      if (
        shouldClearActiveCollectionForQueuePick({
          trackId: prevTrack.id,
          isContinuationTrack: continuationTrackIdsRef.current.has(prevTrack.id),
          contextTrackIds: playlistContextTracksRef.current.map((t) => t.id),
        })
      ) {
        clearActiveCollection();
      }
      setCurrentTrackId(prevTrack.id);
      setCurrentTimeSec(0);
      setIsPlaying(true);
      startEngineForTrack(prevTrack, 0);
      startTransition(() => {
        setRecentIds((prev) => [prevTrack.id, ...prev.filter((id) => id !== prevTrack.id)].slice(0, 24));
        recordTrackPlay(prevTrack.id);
      });
      if (!isRemotePartyApplyRef.current && partyRoomRef.current) {
        const pt = trackToPartyTrack(prevTrack);
        if (pt) partyClient.sendSetTrack(pt, 0, true);
      }
    } else if (effectiveOffline) {
      showToast('No saved offline tracks in this queue.');
    }
  }, [effectiveOffline, queueTracks, startEngineForTrack, resolveLocalFullTrackImmediate, showToast, recordTrackPlay, clearActiveCollection]);

  const handleNextRef = useRef<() => void>(() => {});
  useEffect(() => {
    handleNextRef.current = handleNext;
  }, [handleNext]);

  const handleTogglePlayRef = useRef<() => void>(() => {});
  useEffect(() => {
    handleTogglePlayRef.current = handleTogglePlay;
  }, [handleTogglePlay]);

  // Sync Windows system tray state & listen to tray menu actions strictly inside Tauri desktop
  useEffect(() => {
    if (!isDesktopRuntime) return;
    void syncCloseToTraySetting(closeToTray);
  }, [isDesktopRuntime, closeToTray]);

  // Sync Discord Rich Presence preference & live listening status strictly on Tauri desktop
  useEffect(() => {
    if (!isDesktopRuntime) return;
    void syncDiscordRpcEnabled(discordRpcEnabled);
  }, [isDesktopRuntime, discordRpcEnabled]);

  useEffect(() => {
    if (!isDesktopRuntime || !discordRpcEnabled) return;
    const artworkUrl = sanitizeDiscordArtworkUrl(
      currentTrack?.artwork?.imageUrl || null
    );
    const trackUrl = currentTrack
      ? buildDiscordTrackUrl({
          trackId: currentTrack.id,
          trackTitle: currentTrack.title,
          trackArtist: currentTrack.artist,
          source: currentTrack.source,
          youtubeVideoId: currentTrack.youtubeVideoId ?? null,
          streamUrl: currentTrack.streamUrl ?? null,
          durationSec: currentTrack.durationSec ?? null,
          artworkUrl,
          isPreview: currentTrack.isPreview,
        })
      : null;
    const artistUrl = currentTrack ? buildDiscordArtistUrl(currentTrack.artist) : null;
    const durationSec = currentTrack?.durationSec ?? null;
    const positionSec = Number.isFinite(currentTimeSec) ? currentTimeSec : 0;
    const liveListenUrl = listenHostSessionId
      ? buildDiscordListenAlongUrl({
          listenSessionId: listenHostSessionId,
          trackTitle: currentTrack?.title ?? null,
          trackArtist: currentTrack?.artist ?? null,
          source: currentTrack?.source ?? null,
          youtubeVideoId: currentTrack?.youtubeVideoId ?? null,
          streamUrl: currentTrack?.streamUrl ?? null,
          durationSec,
          isPlaying,
          positionSec,
        })
      : null;
    const partyUrl = liveListenUrl ?? buildDiscordPartyUrl(partyRoom?.code ?? null);
    const partyId = listenHostSessionId ?? partyRoom?.code ?? null;
    const partySize = listenHostSessionId
      ? Math.max(1, 1 + listenHostListenerCount)
      : partyRoom
      ? Math.max(1, partyRoom.members.length)
      : null;
    const partyMax = partyId ? Math.max(partySize ?? 1, 25) : null;
    const listenerName = user
      ? formatUserHandle({ username: user.username, displayName: user.displayName })
      : null;
    const cleanAlbum = sanitizeDiscordAlbumForPresence(
      currentTrack?.album ?? null,
      currentTrack?.title ?? null,
      currentTrack?.artist ?? null
    );
    const key = buildDiscordPresenceKey({
      isPlaying,
      trackId: currentTrack?.id ?? null,
      trackTitle: currentTrack?.title ?? null,
      trackArtist: currentTrack?.artist ?? null,
      trackAlbum: cleanAlbum,
      artworkUrl,
      trackUrl,
      artistUrl,
      partyUrl,
      partyId,
      partySize,
      partyMax,
      listenerName,
      displayMode: discordDisplayMode,
      pauseBehavior: discordPauseBehavior,
      durationSec,
    });
    const nowMs = Date.now();
    if (
      !shouldPushDiscordPresenceUpdate(lastDiscordPresenceRef.current, {
        key,
        isPlaying,
        positionSec,
        nowMs,
      })
    ) {
      return;
    }
    lastDiscordPresenceRef.current = { key, isPlaying, positionSec, sentAtMs: nowMs };
    void syncDiscordRpcPresence({
      isPlaying,
      trackTitle: currentTrack?.title ?? null,
      trackArtist: currentTrack?.artist ?? null,
      trackAlbum: cleanAlbum,
      artworkUrl,
      trackUrl,
      artistUrl,
      partyUrl,
      partyId,
      partySize,
      partyMax,
      listenerName,
      displayMode: discordDisplayMode,
      clearOnPause: discordPauseBehavior === 'clear',
      positionSec,
      durationSec,
    });
  }, [
    isDesktopRuntime,
    discordRpcEnabled,
    discordDisplayMode,
    discordPauseBehavior,
    isPlaying,
    currentTrack?.id,
    currentTrack?.title,
    currentTrack?.artist,
    currentTrack?.album,
    currentTrack?.source,
    currentTrack?.youtubeVideoId,
    currentTrack?.streamUrl,
    currentTrack?.isPreview,
    currentTrack?.artwork?.imageUrl,
    currentTrack?.durationSec,
    partyRoom?.code,
    partyRoom?.members.length,
    listenHostSessionId,
    listenHostListenerCount,
    user?.username,
    user?.displayName,
    currentTimeSec,
  ]);

  useEffect(() => {
    if (!isDesktopRuntime) return;
    void syncTrayPlaybackState({
      isPlaying,
      trackTitle: currentTrack?.title ?? null,
      trackArtist: currentTrack?.artist ?? null,
    });
  }, [isDesktopRuntime, isPlaying, currentTrack?.title, currentTrack?.artist]);

  useEffect(() => {
    if (!isDesktopRuntime) return;
    let active = true;
    let cleanup: (() => void) | null = null;
    void subscribeToTrayActions((action) => {
      if (!active) return;
      if (action === 'toggle_play') handleTogglePlayRef.current();
      else if (action === 'next') handleNextRef.current();
      else if (action === 'toggle_mini_click_through') {
        setMiniPlayerClickThrough(false);
      }
    }).then((unlisten) => {
      if (active) cleanup = unlisten;
      else unlisten();
    });
    return () => {
      active = false;
      cleanup?.();
    };
  }, [isDesktopRuntime]);

  // Android Tauri hardware back button / edge-back handler (no-op on web & desktop)
  const mobileBackState: MobileBackState = {
    fullscreenLyricsOpen,
    mobileSidebarOpen,
    partyOpen,
    createPlaylistOpen,
    importModalOpen: Boolean(importModalTab),
    addLocalOpen,
    addAudioUrlOpen,
    spotifyModalOpen: Boolean(spotifyTrack),
    linkTrackOpen: Boolean(linkTrackTarget),
    deletePlaylistOpen: Boolean(deletePlaylistTarget),
    sharePlaylistOpen: Boolean(sharePlaylistTarget),
    sharedPlaylistPreviewOpen: incomingSharedState.open,
    shareTrackOpen: Boolean(shareTrackTarget),
    sharedTrackPreviewOpen: incomingSharedTrackState.open,
    clearOfflineOpen: Boolean(clearOfflineConfirmTarget),
    miniPlayerOpen,
    historyIndex,
  };
  const canInterceptAndroidBack = resolveMobileBackAction(mobileBackState) !== 'allow-exit';
  const mobileBackStateRef = useRef<MobileBackState>(mobileBackState);
  mobileBackStateRef.current = mobileBackState;
  const androidBackGuardActiveRef = useRef(false);
  const [androidBackGuardTick, setAndroidBackGuardTick] = useState(0);

  useEffect(() => {
    if (!isAndroidRuntime || typeof window === 'undefined') return;
    if (canInterceptAndroidBack && !androidBackGuardActiveRef.current) {
      try {
        window.history.pushState({ vesperBackGuard: true }, '');
        androidBackGuardActiveRef.current = true;
      } catch {
        // Ignore History API restrictions
      }
    }
  }, [isAndroidRuntime, canInterceptAndroidBack, androidBackGuardTick]);

  useEffect(() => {
    if (!isAndroidRuntime || typeof window === 'undefined') return;
    const handleAndroidPopState = () => {
      const action = resolveMobileBackAction(mobileBackStateRef.current);
      androidBackGuardActiveRef.current = false;
      if (action === 'allow-exit') {
        return;
      }
      switch (action) {
        case 'close-fullscreen-lyrics':
          setFullscreenLyricsOpen(false);
          break;
        case 'close-mobile-sidebar':
          setMobileSidebarOpen(false);
          break;
        case 'close-party':
          setPartyOpen(false);
          break;
        case 'close-create-playlist':
          setCreatePlaylistOpen(false);
          break;
        case 'close-import-modal':
          setImportModalTab(null);
          setPendingCsvFile(null);
          break;
        case 'close-add-local':
          setAddLocalOpen(false);
          break;
        case 'close-add-audio-url':
          setAddAudioUrlOpen(false);
          break;
        case 'close-spotify-modal':
          setSpotifyTrack(null);
          break;
        case 'close-link-track':
          setLinkTrackTarget(null);
          break;
        case 'close-delete-playlist':
          setDeletePlaylistTarget(null);
          break;
        case 'close-share-playlist':
          setSharePlaylistTarget(null);
          break;
        case 'close-shared-playlist-preview':
          setIncomingSharedState({ open: false, shared: null, loading: false, error: null });
          clearSharedPlaylistQueryParam();
          break;
        case 'close-share-track':
          setShareTrackTarget(null);
          break;
        case 'close-shared-track-preview':
          setIncomingSharedTrackState({ open: false, shared: null, loading: false, error: null });
          clearSharedTrackQueryParam();
          break;
        case 'close-clear-offline':
          setClearOfflineConfirmTarget(null);
          break;
        case 'close-mini-player':
          setMiniPlayerOpen(false);
          break;
        case 'navigate-back': {
          const nextIdx = Math.max(0, historyIndexRef.current - 1);
          if (nextIdx !== historyIndexRef.current) {
            historyIndexRef.current = nextIdx;
            setHistoryIndex(nextIdx);
          }
          break;
        }
      }
      setAndroidBackGuardTick((n) => n + 1);
    };
    window.addEventListener('popstate', handleAndroidPopState);
    return () => {
      window.removeEventListener('popstate', handleAndroidPopState);
    };
  }, [isAndroidRuntime]);

  const handleTrackEndedRef = useRef<() => void>(() => {});
  useEffect(() => {
    handleTrackEndedRef.current = () => {
      if (sleepMode === 'end_of_track') {
        manualPauseAtRef.current = Date.now();
        youtubePlayerController.pause();
        audioEngine.pause();
        setIsPlaying(false);
        setSleepMode('off');
        setSleepRemainingSec(null);
        showToast('Sleep timer paused playback.');
        return;
      }
      isAutoAdvanceRef.current = true;
      handleNextRef.current();
    };
  }, [sleepMode, showToast]);

  // Wire real HTMLAudioElement error notifications, autoplay-block unlock banner, and ended auto-advance
  useEffect(() => {
    audioEngine.setCallbacks({
      onError: (msg, options) => {
        if (!/blocked autoplay|click play again/i.test(msg)) {
          showToast(msg);
        }
        if (options?.fatal) {
          setIsPlaying(false);
        }
      },
      onAutoplayBlocked: (blockedTrack) => {
        const check = deepLinkAutoplayCheckRef.current;
        setAutoplayBlockedState({
          track: blockedTrack,
          seekSec: check?.seekSec ?? currentTimeSecRef.current,
          listenAlong: check?.listenAlong ?? Boolean(listenFollowSessionRef.current),
          startAtSec: check?.startAtSec ?? null,
          label: check?.label,
        });
      },
      onEnded: () => handleTrackEndedRef.current(),
    });
    return () => {
      audioEngine.setCallbacks({});
    };
  }, [showToast]);

  // Sync playback clock at 100ms resolution to YouTube IFrame / HTMLAudioElement so lyrics & progress glide in lockstep
  useEffect(() => {
    if (!isPlaying || !currentTrack || currentTrack.isLive) return;
    let lastWallMs = performance.now();
    const interval = window.setInterval(() => {
      const nowWallMs = performance.now();
      const dtSec = Math.min(30, Math.max(0.02, (nowWallMs - lastWallMs) / 1000));
      lastWallMs = nowWallMs;

      if (usesExternalYouTubePlayer(currentTrack, effectiveOffline)) {
        const ytTime = youtubePlayerController.getCurrentTime();
        if (ytTime !== null) {
          if (shouldLoopAb(ytTime, loopA, loopB) && loopA !== null) {
            youtubePlayerController.seek(loopA);
            setCurrentTimeSec(loopA);
            return;
          }
          const clamped = Math.min(currentTrack.durationSec, ytTime);
          setCurrentTimeSec((prev) => (Math.abs(prev - clamped) >= 0.03 ? clamped : prev));
        }
        return;
      }
      if (audioEngine.hasRealMedia()) {
        const realTime = audioEngine.getCurrentTime();
        if (realTime !== null) {
          if (shouldLoopAb(realTime, loopA, loopB) && loopA !== null) {
            audioEngine.seek(loopA);
            setCurrentTimeSec(loopA);
            return;
          }
          const clamped = Math.min(currentTrack.durationSec, realTime);
          setCurrentTimeSec((prev) => (Math.abs(prev - clamped) >= 0.03 ? clamped : prev));

          const crossfadeSec = settings.crossfadeSec;
          if (
            crossfadeSec > 0 &&
            audioEngine.canSeamlessCrossfade() &&
            repeatMode !== 'one' &&
            sleepMode !== 'end_of_track' &&
            loopA === null &&
            loopB === null &&
            currentTrack.durationSec > crossfadeSec + 2 &&
            crossfadeTriggeredIdRef.current !== currentTrack.id
          ) {
            const remaining = currentTrack.durationSec - realTime;
            if (remaining > 0.25 && remaining <= crossfadeSec) {
              const rawNextTrack = pickAdjacentOfflinePlayableTrack(
                queueTracks,
                currentTrack.id,
                'next',
                repeatMode === 'all',
                effectiveOffline
              );
              const nextTrack = rawNextTrack
                ? resolveLocalFullTrackImmediate(rawNextTrack).track
                : null;
              if (
                nextTrack &&
                nextTrack.id !== currentTrack.id &&
                !needsFullTrackUpgrade(nextTrack) &&
                !usesExternalYouTubePlayer(nextTrack, effectiveOffline)
              ) {
                crossfadeTriggeredIdRef.current = currentTrack.id;
                if (
                  shouldClearActiveCollectionForQueuePick({
                    trackId: nextTrack.id,
                    isContinuationTrack: continuationTrackIdsRef.current.has(nextTrack.id),
                    contextTrackIds: playlistContextTracksRef.current.map((t) => t.id),
                  })
                ) {
                  clearActiveCollection();
                }
                setCurrentTrackId(nextTrack.id);
                setCurrentTimeSec(0);
                setIsPlaying(true);
                startEngineForTrack(nextTrack, 0, {
                  crossfade: true,
                  crossfadeDurationSec: crossfadeSec,
                });
                setRecentIds((prev) =>
                  [nextTrack.id, ...prev.filter((id) => id !== nextTrack.id)].slice(0, 24)
                );
                if (smartShuffle) {
                  const historyKey = queueContextLabel || 'global';
                  setShuffleHistory((prev) => ({
                    ...prev,
                    [historyKey]: [
                      ...(prev[historyKey] ?? []).filter((id) => id !== nextTrack.id),
                      nextTrack.id,
                    ].slice(-500),
                  }));
                }
                recordTrackPlay(nextTrack.id);
                if (!isRemotePartyApplyRef.current && partyRoomRef.current) {
                  if (
                    !partyRoomRef.current.hostOnly ||
                    partyRoomRef.current.hostId === partySelfIdRef.current
                  ) {
                    const pt = trackToPartyTrack(nextTrack);
                    if (pt) partyClient.sendSetTrack(pt, 0, true);
                  }
                }
              }
            }
          }
        }
        return;
      }
      setCurrentTimeSec((prev) => {
        const next = prev + dtSec * playbackRate;
        bgHiddenTrackLastTickRef.current = { atMs: Date.now(), timeSec: next };
        if (shouldLoopAb(next, loopA, loopB) && loopA !== null) {
          return loopA;
        }
        if (next >= currentTrack.durationSec) {
          handleTrackEndedRef.current();
          return 0;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(interval);
  }, [
    isPlaying,
    currentTrack,
    effectiveOffline,
    loopA,
    loopB,
    playbackRate,
    settings.crossfadeSec,
    repeatMode,
    sleepMode,
    queueTracks,
    startEngineForTrack,
    smartShuffle,
    queueContextLabel,
    recordTrackPlay,
  ]);

  // Prefetch & pre-upgrade next queued track ~20s before current track ends so previews become full songs BEFORE playing
  useEffect(() => {
    if (!isPlaying || !currentTrack || currentTrack.isLive || currentTrack.durationSec <= 0) return;
    if (currentTrack.durationSec - currentTimeSec > 20) return;
    const idx = queueTracks.findIndex((t) => t.id === currentTrack.id);
    const nextTrack =
      queueTracks[idx + 1] ?? (repeatMode === 'all' ? queueTracks[0] : null);
    if (!nextTrack || nextTrack.id === currentTrack.id) return;

    if (needsFullTrackUpgrade(nextTrack) && !effectiveOffline) {
      const localHit = pickBestFullTrackMatch(nextTrack, tracksRef.current);
      if (localHit) {
        const fullTrack = mergeResolvedFullTrack(nextTrack, localHit.track);
        swapPreviewTrackInState(nextTrack.id, fullTrack);
        audioEngine.prefetch(fullTrack);
        return;
      }
      if (!previewPrefetchAttemptedIdsRef.current.has(nextTrack.id)) {
        previewPrefetchAttemptedIdsRef.current.add(nextTrack.id);
        resolveFullTrack(nextTrack, tracksRef.current)
          .then((hit) => {
            if (!hit) return;
            const fullTrack = mergeResolvedFullTrack(nextTrack, hit.track);
            swapPreviewTrackInState(nextTrack.id, fullTrack);
            audioEngine.prefetch(fullTrack);
          })
          .catch(() => {
            // Keep clean prefetch fallback
          });
      }
      return;
    }

    audioEngine.prefetch(nextTrack);
  }, [isPlaying, currentTrack, currentTimeSec, queueTracks, repeatMode, effectiveOffline, swapPreviewTrackInState]);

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
        if (usesExternalYouTubePlayer(currentTrack, effectiveOffline)) youtubePlayerController.seek(clamped);
        else audioEngine.seek(clamped);
      } else if (e.key === 'ArrowLeft' && !e.metaKey && !e.ctrlKey && currentTrack && !currentTrack.isLive) {
        e.preventDefault();
        const clamped = Math.max(0, Math.min(currentTrack.durationSec, currentTimeSec - 5));
        setCurrentTimeSec(clamped);
        if (usesExternalYouTubePlayer(currentTrack, effectiveOffline)) youtubePlayerController.seek(clamped);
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
  }, [handleTogglePlay, handleNext, handlePrev, currentTrack, effectiveOffline, currentTimeSec, rightPanelTab]);

  // Lock-screen & OS media key controls (Media Session API)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !currentTrack) {
      return;
    }
    const ms = navigator.mediaSession;
    try {
      const coverUrl = currentTrack.artwork.imageUrl;
      const artwork: MediaImage[] = coverUrl
        ? [
            { src: coverUrl, sizes: '96x96', type: 'image/jpeg' },
            { src: coverUrl, sizes: '192x192', type: 'image/jpeg' },
            { src: coverUrl, sizes: '512x512', type: 'image/jpeg' },
          ]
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
        if (isPlaying) {
          manualPauseAtRef.current = Date.now();
          handleTogglePlay();
        }
      });
      ms.setActionHandler('stop', () => {
        manualPauseAtRef.current = Date.now();
        youtubePlayerController.pause();
        audioEngine.pause();
        setIsPlaying(false);
      });
      ms.setActionHandler('previoustrack', () => handlePrev());
      ms.setActionHandler('nexttrack', () => handleNext());
      ms.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number' && !currentTrack.isLive) {
          const clamped = clampSeekDeltaSec(details.seekTime, currentTrack.durationSec, 0);
          setCurrentTimeSec(clamped);
          if (usesExternalYouTubePlayer(currentTrack, effectiveOffline)) youtubePlayerController.seek(clamped);
          else audioEngine.seek(clamped);
        }
      });
      ms.setActionHandler('seekbackward', (details) => {
        if (currentTrack.isLive) return;
        const offset = typeof details.seekOffset === 'number' && details.seekOffset > 0 ? details.seekOffset : 10;
        const clamped = clampSeekDeltaSec(currentTimeSecRef.current, currentTrack.durationSec, -offset);
        setCurrentTimeSec(clamped);
        if (usesExternalYouTubePlayer(currentTrack, effectiveOffline)) youtubePlayerController.seek(clamped);
        else audioEngine.seek(clamped);
      });
      ms.setActionHandler('seekforward', (details) => {
        if (currentTrack.isLive) return;
        const offset = typeof details.seekOffset === 'number' && details.seekOffset > 0 ? details.seekOffset : 10;
        const clamped = clampSeekDeltaSec(currentTimeSecRef.current, currentTrack.durationSec, offset);
        setCurrentTimeSec(clamped);
        if (usesExternalYouTubePlayer(currentTrack, effectiveOffline)) youtubePlayerController.seek(clamped);
        else audioEngine.seek(clamped);
      });
    } catch {
      // Ignore browsers with partial Media Session support
    }
  }, [currentTrack, effectiveOffline, isPlaying, handleTogglePlay, handlePrev, handleNext]);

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
        playbackRate: isPlaying ? playbackRate : 0,
        position: Math.max(0, Math.min(currentTrack.durationSec, currentTimeSec)),
      });
    } catch {
      // Ignore browsers rejecting position state updates
    }
  }, [currentTrack, isPlaying, playbackRate, Math.floor(currentTimeSec)]);

  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const handleSeek = useCallback((sec: number) => {
    const activeTrack = currentTrackRef.current;
    if (!activeTrack || activeTrack.isLive) return;
    if (!isRemotePartyApplyRef.current && partyRoomRef.current) {
      if (partyRoomRef.current.hostOnly && partyRoomRef.current.hostId !== partySelfIdRef.current) {
        showToast('Only the host can seek right now.');
        return;
      }
    }
    const clamped = Math.max(0, Math.min(activeTrack.durationSec, sec));
    setCurrentTimeSec(clamped);
    currentTimeSecRef.current = clamped;
    persistPlaybackSessionNow(clamped);
    if (usesExternalYouTubePlayer(activeTrack, effectiveOffline)) {
      youtubePlayerController.seek(clamped);
    } else {
      audioEngine.seek(clamped);
    }
    if (!isRemotePartyApplyRef.current && partyRoomRef.current) {
      partyClient.sendSeek(clamped);
    }
    if (!isRemoteListenApplyRef.current && listenHostSessionIdRef.current) {
      void updateLiveListenSession({
        sessionId: listenHostSessionIdRef.current,
        track: activeTrack,
        isPlaying: isPlayingRef.current,
        positionSec: clamped,
        playbackRate: playbackRateRef.current,
      });
    }
  }, [effectiveOffline, persistPlaybackSessionNow, showToast]);

  const handleVolumeChange = useCallback((vol: number) => {
    setVolume(vol);
    setMuted(vol === 0);
    audioEngine.setVolume(vol);
    audioEngine.setMuted(vol === 0);
    youtubePlayerController.setVolume(vol);
    youtubePlayerController.setMuted(vol === 0);
  }, []);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !mutedRef.current;
    setMuted(nextMuted);
    audioEngine.setMuted(nextMuted);
    youtubePlayerController.setMuted(nextMuted);
  }, []);

  const handleEqChange = useCallback((nextEq: EQSettings) => {
    setEq(nextEq);
    audioEngine.setEq(nextEq);
  }, []);

  useEffect(() => {
    audioEngine.setLabEffects({
      reverbMix: labEffects.reverbMix,
      filterCutoffHz: labEffects.filterCutoffHz,
      filterSweep: labEffects.filterSweep,
      delayMix: labEffects.delayMix,
      delayTimeMs: labEffects.delayTimeMs,
      delayFeedback: labEffects.delayFeedback,
      warmth: labEffects.warmth,
      stereoWidth: labEffects.stereoWidth,
      preservesPitch: labEffects.preservesPitch,
    });
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem('vesper_labs_state_v1', JSON.stringify(labEffects));
      } catch {
        // Ignore storage quota errors
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [labEffects]);

  const handleChangeLabEffects = useCallback((nextRaw: LabEffectState) => {
    const next = sanitizeLabState(nextRaw);
    setLabEffects(next);
    const clampedRate = clampPlaybackRate(next.speed);
    setPlaybackRate(clampedRate);
    audioEngine.setPlaybackRate(clampedRate);
    youtubePlayerController.setPlaybackRate(clampedRate);
    audioEngine.setLabEffects({
      reverbMix: next.reverbMix,
      filterCutoffHz: next.filterCutoffHz,
      filterSweep: next.filterSweep,
      delayMix: next.delayMix,
      delayTimeMs: next.delayTimeMs,
      delayFeedback: next.delayFeedback,
      warmth: next.warmth,
      stereoWidth: next.stereoWidth,
      preservesPitch: next.preservesPitch,
    });
    const nextEq = labStateToEq(next);
    setEq(nextEq);
    audioEngine.setEq(nextEq);
  }, []);

  const handleSetSleepMinutes = useCallback(
    (minutes: number | null) => {
      if (minutes === null) {
        setSleepMode('off');
        setSleepRemainingSec(null);
        showToast('Sleep timer turned off.');
        return;
      }
      const sec = Math.max(60, Math.round(minutes * 60));
      setSleepMode('timer');
      setSleepRemainingSec(sec);
      showToast(`Sleep timer set for ${formatCountdown(sec)}.`);
    },
    [showToast]
  );

  const handleSetSleepEndOfTrack = useCallback(() => {
    setSleepMode('end_of_track');
    setSleepRemainingSec(null);
    showToast('Playback will pause at the end of this track.');
  }, [showToast]);

  const handleSetPlaybackRate = useCallback(
    (rate: number) => {
      const clamped = clampPlaybackRate(rate);
      setPlaybackRate(clamped);
      audioEngine.setPlaybackRate(clamped);
      youtubePlayerController.setPlaybackRate(clamped);
      if (!isRemotePartyApplyRef.current && partyRoomRef.current) {
        if (!partyRoomRef.current.hostOnly || partyRoomRef.current.hostId === partySelfIdRef.current) {
          partyClient.sendSetRate(clamped);
        }
      }
      showToast(`Music speed set to ${formatPlaybackRate(clamped)}.`);
    },
    [showToast]
  );

  // Sync helpers & WebSocket listener for Listening Party
  const applyPartyRoomState = useCallback(
    (room: PartyRoomState, forceSeek = false) => {
      const incomingTracks: Track[] = [];
      if (room.currentTrack) incomingTracks.push(partyTrackToTrack(room.currentTrack));
      for (const qt of room.queue) incomingTracks.push(partyTrackToTrack(qt));
      for (const ht of room.history ?? []) incomingTracks.push(partyTrackToTrack(ht));
      if (incomingTracks.length > 0) {
        handleAddOnlineTracks(incomingTracks);
      }

      if (!room.currentTrack) return;
      const targetTrack = partyTrackToTrack(room.currentTrack);
      const expectedPos = computeExpectedPartyPosition(
        {
          isPlaying: room.isPlaying,
          positionSec: room.positionSec,
          stateUpdatedAt: room.stateUpdatedAt,
          playbackRate: room.playbackRate,
          durationSec: targetTrack.durationSec,
        },
        partyClient.getEstimatedServerNow()
      );

      isRemotePartyApplyRef.current = true;
      try {
        if (Math.abs(playbackRateRef.current - room.playbackRate) > 0.01) {
          setPlaybackRate(room.playbackRate);
          audioEngine.setPlaybackRate(room.playbackRate);
          youtubePlayerController.setPlaybackRate(room.playbackRate);
        }

        const trackChanged = currentTrackIdRef.current !== targetTrack.id;
        if (trackChanged) {
          hasUserInteractedPlaybackRef.current = true;
          clearActiveCollection();
          setCurrentTrackId(targetTrack.id);
          setCurrentTimeSec(expectedPos);
          setIsPlaying(room.isPlaying);
          setQueueContextLabel(`${room.name || 'Party'} · ${room.code}`);
          const nextQueueIds = [
            targetTrack.id,
            ...room.queue.filter((q) => q.id !== targetTrack.id).map((q) => q.id),
          ];
          setQueueIds(nextQueueIds);
          if (room.isPlaying) {
            startEngineForTrack(targetTrack, expectedPos);
          } else {
            youtubePlayerController.pause();
            audioEngine.pause();
          }
          return;
        }

        if (forceSeek || shouldResyncPosition(currentTimeSecRef.current, expectedPos, 1.6)) {
          setCurrentTimeSec(expectedPos);
          if (usesExternalYouTubePlayer(targetTrack, effectiveOffline)) {
            youtubePlayerController.seek(expectedPos);
          } else {
            audioEngine.seek(expectedPos);
          }
        }

        if (room.isPlaying !== isPlayingRef.current) {
          setIsPlaying(room.isPlaying);
          if (room.isPlaying) {
            startEngineForTrack(targetTrack, expectedPos);
          } else {
            if (usesExternalYouTubePlayer(targetTrack, effectiveOffline)) youtubePlayerController.pause();
            else audioEngine.pause();
          }
        }
      } finally {
        window.setTimeout(() => {
          isRemotePartyApplyRef.current = false;
        }, 50);
      }
    },
    [handleAddOnlineTracks, startEngineForTrack, effectiveOffline]
  );

  const applyPartySync = useCallback(
    (sync: PartySyncSnapshot) => {
      const room = partyRoomRef.current;
      if (!room || !room.currentTrack || room.currentTrack.id !== sync.trackId) return;
      if (currentTrackIdRef.current !== sync.trackId) return;
      const expectedPos = computeExpectedPartyPosition(
        {
          isPlaying: sync.isPlaying,
          positionSec: sync.positionSec,
          stateUpdatedAt: sync.stateUpdatedAt,
          playbackRate: sync.playbackRate,
          durationSec: room.currentTrack.durationSec,
        },
        partyClient.getEstimatedServerNow()
      );

      if (!shouldResyncPosition(currentTimeSecRef.current, expectedPos, 1.8) && sync.isPlaying === isPlayingRef.current) {
        return;
      }

      isRemotePartyApplyRef.current = true;
      try {
        if (shouldResyncPosition(currentTimeSecRef.current, expectedPos, 1.8)) {
          setCurrentTimeSec(expectedPos);
          if (usesExternalYouTubePlayer(room.currentTrack, effectiveOffline)) {
            youtubePlayerController.seek(expectedPos);
          } else {
            audioEngine.seek(expectedPos);
          }
        }
        if (sync.isPlaying !== isPlayingRef.current) {
          setIsPlaying(sync.isPlaying);
          if (sync.isPlaying) {
            startEngineForTrack(partyTrackToTrack(room.currentTrack), expectedPos);
          } else {
            if (usesExternalYouTubePlayer(room.currentTrack, effectiveOffline)) youtubePlayerController.pause();
            else audioEngine.pause();
          }
        }
      } finally {
        window.setTimeout(() => {
          isRemotePartyApplyRef.current = false;
        }, 50);
      }
    },
    [startEngineForTrack, effectiveOffline]
  );

  const clearSharedPlaylistQueryParam = useCallback(() => {
    try {
      const url = new URL(window.location.href);
      const nextHash = stripShareParamsFromHash(url.hash, [SHARED_PLAYLIST_HASH_PARAM]);
      const queryChanged =
        url.searchParams.has(SHARED_PLAYLIST_QUERY_PARAM) || url.searchParams.has('playlistShare');
      const pathChanged = /^\/(?:p|shared-playlist)\/[a-zA-Z0-9_-]{6,32}\/?$/.test(url.pathname);
      if (queryChanged || pathChanged || nextHash !== url.hash) {
        url.searchParams.delete(SHARED_PLAYLIST_QUERY_PARAM);
        url.searchParams.delete('playlistShare');
        const nextPath = pathChanged ? '/' : url.pathname;
        window.history.replaceState({}, '', `${nextPath}${url.search}${nextHash}`);
      }
    } catch {
      // Ignore history errors
    }
  }, []);

  const clearSharedTrackQueryParam = useCallback(() => {
    try {
      const url = new URL(window.location.href);
      const nextHash = stripShareParamsFromHash(url.hash, [SHARED_TRACK_HASH_PARAM]);
      const queryChanged = url.searchParams.has(SHARED_TRACK_QUERY_PARAM);
      const pathChanged = /^\/t\/[a-zA-Z0-9_-]{6,32}\/?$/.test(url.pathname);
      if (queryChanged || pathChanged || nextHash !== url.hash) {
        url.searchParams.delete(SHARED_TRACK_QUERY_PARAM);
        const nextPath = pathChanged ? '/' : url.pathname;
        window.history.replaceState({}, '', `${nextPath}${url.search}${nextHash}`);
      }
    } catch {
      // Ignore history errors
    }
  }, []);

  useEffect(() => {
    const inviteCode = extractPartyCodeFromLocation(window.location);
    if (inviteCode) {
      setPartyInitialJoinCode(inviteCode);
      setPartyOpen(true);
      try {
        const nextUrl = new URL(window.location.href);
        if (/^\/(?:j|party)\/[A-Za-z0-9-]+\/?$/.test(nextUrl.pathname)) {
          nextUrl.pathname = '/';
          window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
        }
      } catch {
        // Ignore history errors
      }
    }

    const collabInviteCode = extractCollabCodeFromLocation(window.location);
    if (collabInviteCode) {
      setIncomingCollabState({ open: true, loading: true, invite: null, error: null, joining: false });
      try {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.delete('collab');
        if (/^\/(?:c|collab)\/[A-Za-z0-9-]+\/?$/.test(nextUrl.pathname)) {
          nextUrl.pathname = '/';
        }
        window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
      } catch {
        // Ignore history errors
      }
      fetchCollabInvitePreview(collabInviteCode)
        .then((invite) => {
          if (!invite) {
            setIncomingCollabState({
              open: true,
              loading: false,
              invite: null,
              error: 'This collaborative playlist invite link was not found or has been revoked.',
              joining: false,
            });
            return;
          }
          setIncomingCollabState({
            open: true,
            loading: false,
            invite,
            error: null,
            joining: false,
          });
        })
        .catch(() => {
          setIncomingCollabState({
            open: true,
            loading: false,
            invite: null,
            error: 'Could not load this collaborative playlist invite.',
            joining: false,
          });
        });
    }

    // Clean short Listen Along link (`/l/<code>`) — connects straight to live Firestore session.
    const shortListenSessionId = extractListenSessionIdFromLocation(window.location);
    if (shortListenSessionId && /^\/(?:l|listen)\/[A-Za-z0-9-]+\/?$/.test(window.location.pathname)) {
      try {
        const nextUrl = new URL(window.location.href);
        nextUrl.pathname = '/';
        window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
      } catch {
        // Ignore history errors
      }
      setListenFollowEnded(false);
      setListenFollowSessionId(shortListenSessionId);
    }

    // Support direct Discord Rich Presence links (`?v=<ytId>&ti=...&ar=...&du=...`,
    // `?s=<code>&su=<https>&...`, `?la=<sessionId>`, and legacy `?q=<song>`).
    // NEVER redirect to Search — play directly or resolve silently in the background.
    try {
      const deepLink = parseDiscordDeepLink(window.location.search);
      if (
        deepLink &&
        !inviteCode &&
        !collabInviteCode &&
        !shortListenSessionId &&
        !extractSharedPlaylistIdFromLocation(window.location) &&
        !extractSharedTrackIdFromLocation(window.location)
      ) {
        const nextUrl = new URL(window.location.href);
        ['q', 'v', 's', 'su', 'ti', 'ar', 'du', 'im', 'pv', 'la', 'at', 't', 'listen', 'autoplay'].forEach(
          (param) => nextUrl.searchParams.delete(param)
        );
        window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);

        if (deepLink.listenSessionId) {
          setListenFollowEnded(false);
          setListenFollowSessionId(deepLink.listenSessionId);
        }

        if (deepLink.directTrack) {
          const dt = deepLink.directTrack;
          const seekSec = deepLink.listenAlong
            ? computeDiscordDeepLinkSeekSec(deepLink, dt.durationSec, Date.now() / 1000)
            : 0;
          setTracks((prev) => {
            const idx = prev.findIndex((t) => t.id === dt.id);
            if (idx === -1) return [dt, ...prev];
            const existing = prev[idx];
            const existingPlaceholder =
              existing.title === 'YouTube Track' ||
              existing.title === 'Shared Track' ||
              existing.artist === 'Unknown Artist';
            const incomingRicher =
              dt.title !== 'YouTube Track' &&
              dt.title !== 'Shared Track' &&
              dt.artist !== 'Unknown Artist';
            if (existingPlaceholder && incomingRicher) {
              const next = prev.slice();
              next[idx] = { ...existing, ...dt };
              return next;
            }
            return prev;
          });
          deepLinkAutoplayCheckRef.current = {
            track: dt,
            seekSec,
            listenAlong: deepLink.listenAlong,
            startAtSec: deepLink.startAtSec,
            label: deepLink.listenAlong ? 'Listen Along' : 'Discord',
            startedAtMs: Date.now(),
            baselineSec: seekSec,
          };
          // Wait one tick so initial state hydration completes cleanly before triggering playback
          window.setTimeout(() => {
            playTrack(dt, [dt], deepLink.listenAlong ? 'Listen Along' : 'Discord', seekSec);
            hasUserInteractedPlaybackRef.current = false;
          }, 80);
          showToast(
            deepLink.listenAlong && seekSec > 0
              ? `Listening along to "${dt.title}" (${formatSyncTimestamp(seekSec)})`
              : `Playing "${dt.title}"`
          );
        } else if (deepLink.query && (deepLink.listenAlong || deepLink.autoplay)) {
          // Silent background resolve (no Search view jump!)
          pendingDiscordDeepLinkRef.current = deepLink;
          setDeepLinkResolvingQuery(deepLink.query);
          let resolvedCancelled = false;
          deepLinkResolveCancelRef.current = () => {
            resolvedCancelled = true;
            setDeepLinkResolvingQuery(null);
            pendingDiscordDeepLinkRef.current = null;
          };
          void (async () => {
            try {
              const [ytRes, streamRes] = await Promise.all([
                youtubeService.searchTracks(deepLink.query, 6).catch(() => ({ tracks: [] as Track[] })),
                onlineStreamingService
                  .searchWithFallback(deepLink.query, 6)
                  .catch(() => ({ tracks: [] as Track[] })),
              ]);
              if (resolvedCancelled) return;
              const candidates = [...ytRes.tracks, ...streamRes.tracks].filter(
                (t) => t.playable && !t.isLive && !isHiddenTrackRef.current(t)
              );
              const best =
                candidates.find((t) => !t.isPreview && t.source !== 'preview') ?? candidates[0] ?? null;
              setDeepLinkResolvingQuery(null);
              pendingDiscordDeepLinkRef.current = null;
              if (!best) {
                showToast(`Could not find "${deepLink.query}".`);
                return;
              }
              const seekSec = deepLink.listenAlong
                ? computeDiscordDeepLinkSeekSec(deepLink, best.durationSec, Date.now() / 1000)
                : 0;
              setTracks((prev) => (prev.some((t) => t.id === best.id) ? prev : [best, ...prev]));
              deepLinkAutoplayCheckRef.current = {
                track: best,
                seekSec,
                listenAlong: deepLink.listenAlong,
                startAtSec: deepLink.startAtSec,
                label: deepLink.listenAlong ? 'Listen Along' : 'Discord',
                startedAtMs: Date.now(),
                baselineSec: seekSec,
              };
              playTrack(best, candidates.slice(0, 12), deepLink.listenAlong ? 'Listen Along' : 'Discord', seekSec);
              hasUserInteractedPlaybackRef.current = false;
              showToast(
                deepLink.listenAlong && seekSec > 0
                  ? `Listening along to "${best.title}" (${formatSyncTimestamp(seekSec)})`
                  : `Playing "${best.title}"`
              );
            } catch {
              if (!resolvedCancelled) {
                setDeepLinkResolvingQuery(null);
                pendingDiscordDeepLinkRef.current = null;
              }
            }
          })();
        } else if (deepLink.query) {
          setSearchQuery(deepLink.query);
          navigate({ view: 'search', query: deepLink.query });
        }
      }
    } catch {
      // Ignore malformed URLs
    }

    let cancelled = false;
    const inlinePlaylist = extractSharedPlaylistPayloadFromHash(window.location.hash);
    if (inlinePlaylist) {
      setIncomingSharedState({
        open: true,
        shared: inlinePlaylist,
        loading: false,
        error: null,
      });
    } else {
      const shareId = extractSharedPlaylistIdFromLocation(window.location);
      if (shareId) {
        setIncomingSharedState({ open: true, shared: null, loading: true, error: null });
        fetch(resolveApiUrl(`/api/playlists/share/${encodeURIComponent(shareId)}`), {
          headers: { Accept: 'application/json' },
        })
          .then(async (resp) => {
            if (!isJsonApiResponse(resp)) {
              throw new Error('Shared playlist link could not be loaded on this host.');
            }
            const body = (await resp.json().catch(() => null)) as
              | { playlist?: SharedPlaylistPayload; error?: string }
              | null;
            if (!body?.playlist) {
              throw new Error(body?.error || 'Shared playlist link not found or expired.');
            }
            if (!cancelled) {
              setIncomingSharedState({
                open: true,
                shared: body.playlist,
                loading: false,
                error: null,
              });
            }
          })
          .catch((err) => {
            if (!cancelled) {
              setIncomingSharedState({
                open: true,
                shared: null,
                loading: false,
                error: formatShareErrorMessage(err, 'playlist'),
              });
            }
          });
      }
    }

    const inlineTrack = extractSharedTrackPayloadFromHash(window.location.hash);
    if (inlineTrack) {
      setIncomingSharedTrackState({
        open: true,
        shared: inlineTrack,
        loading: false,
        error: null,
      });
    } else {
      const sharedTrackId = extractSharedTrackIdFromLocation(window.location);
      if (sharedTrackId) {
        setIncomingSharedTrackState({ open: true, shared: null, loading: true, error: null });
        fetch(resolveApiUrl(`/api/tracks/share/${encodeURIComponent(sharedTrackId)}`), {
          headers: { Accept: 'application/json' },
        })
          .then(async (resp) => {
            if (!isJsonApiResponse(resp)) {
              throw new Error('Shared song link could not be loaded on this host.');
            }
            const body = (await resp.json().catch(() => null)) as
              | { sharedTrack?: SharedTrackPayload; error?: string }
              | null;
            if (!body?.sharedTrack) {
              throw new Error(body?.error || 'Shared song link not found or expired.');
            }
            if (!cancelled) {
              setIncomingSharedTrackState({
                open: true,
                shared: body.sharedTrack,
                loading: false,
                error: null,
              });
            }
          })
          .catch((err) => {
            if (!cancelled) {
              setIncomingSharedTrackState({
                open: true,
                shared: null,
                loading: false,
                error: formatShareErrorMessage(err, 'track'),
              });
            }
          });
      }
    }

    return () => {
      cancelled = true;
    };
  }, []);

  // Detect browser autoplay block for YouTube IFrame deep-link launches (no NotAllowedError event from iframe).
  useEffect(() => {
    const check = deepLinkAutoplayCheckRef.current;
    if (!check) return;
    const timer = window.setTimeout(() => {
      const activeCheck = deepLinkAutoplayCheckRef.current;
      if (!activeCheck || hasUserInteractedPlaybackRef.current) return;
      const ytState = usesExternalYouTubePlayer(activeCheck.track, effectiveOffline)
        ? youtubePlayerController.getPlayerState()
        : null;
      const currentPos = currentTimeSecRef.current;
      const actuallyAdvancing =
        (ytState === 1) || // YT.PlayerState.PLAYING
        (!usesExternalYouTubePlayer(activeCheck.track, effectiveOffline) &&
          audioEngine.hasRealMedia() &&
          currentPos > activeCheck.baselineSec + 0.2);
      if (actuallyAdvancing) {
        deepLinkAutoplayCheckRef.current = null;
        return;
      }
      setAutoplayBlockedState({
        track: activeCheck.track,
        seekSec: activeCheck.seekSec,
        listenAlong: activeCheck.listenAlong,
        startAtSec: activeCheck.startAtSec,
        label: activeCheck.label,
      });
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [currentTrackId, isPlaying, effectiveOffline]);

  // Live Listen Along: publish host track changes automatically (debounced via key dedup, zero tick spam).
  useEffect(() => {
    if (!listenHostSessionId || !currentTrack || isRemoteListenApplyRef.current) return;
    const key = `${listenHostSessionId}|${currentTrack.id}|${isPlaying ? 1 : 0}|${playbackRate}`;
    if (lastListenHostSyncKeyRef.current === key) return;
    lastListenHostSyncKeyRef.current = key;
    void updateLiveListenSession({
      sessionId: listenHostSessionId,
      track: currentTrack,
      isPlaying,
      positionSec: currentTimeSecRef.current,
      playbackRate,
    });
  }, [listenHostSessionId, currentTrack?.id, isPlaying, playbackRate, currentTrack]);

  // Live Listen Along: track live listener count while hosting.
  useEffect(() => {
    if (!listenHostSessionId) {
      setListenHostListenerCount(0);
      return;
    }
    return subscribeToListenSessionListeners(listenHostSessionId, (count) => {
      setListenHostListenerCount(count);
    });
  }, [listenHostSessionId]);

  // Live Listen Along: subscribe to host session doc and sync track, play/pause, seek, & drift.
  useEffect(() => {
    if (!listenFollowSessionId) {
      setListenFollowSession(null);
      setListenFollowEnded(false);
      return;
    }
    const currentUser = user;
    if (currentUser) {
      void joinListenerPresence(listenFollowSessionId, currentUser);
    }
    const unsub = subscribeToListenSession(listenFollowSessionId, {
      onUpdate: (session) => {
        if (!session || isListenSessionStale(session, Date.now())) {
          setListenFollowEnded(true);
          setListenFollowSession((prev) => prev ?? session);
          return;
        }
        setListenFollowEnded(false);
        setListenFollowSession(session);
        const targetTrack = listenSessionTrackToTrack(session.track);
        const targetPos = computeListenSessionPosition(session, Date.now());
        const sameTrack = currentTrackIdRef.current === targetTrack.id;

        isRemoteListenApplyRef.current = true;
        try {
          if (!sameTrack) {
            setTracks((prev) => (prev.some((t) => t.id === targetTrack.id) ? prev : [targetTrack, ...prev]));
            setCurrentTrackId(targetTrack.id);
            setCurrentTimeSec(targetPos);
            setIsPlaying(session.isPlaying);
            setQueueContextLabel(`With ${session.hostName}`);
            if (session.isPlaying) {
              startEngineForTrack(targetTrack, targetPos);
            } else {
              youtubePlayerController.pause();
              audioEngine.pause();
            }
          } else {
            if (shouldSeekForListenSync(currentTimeSecRef.current, targetPos)) {
              setCurrentTimeSec(targetPos);
              if (usesExternalYouTubePlayer(targetTrack, effectiveOffline)) {
                youtubePlayerController.seek(targetPos);
              } else {
                audioEngine.seek(targetPos);
              }
            }
            if (session.isPlaying !== isPlayingRef.current) {
              setIsPlaying(session.isPlaying);
              if (session.isPlaying) {
                startEngineForTrack(targetTrack, targetPos);
              } else {
                if (usesExternalYouTubePlayer(targetTrack, effectiveOffline)) {
                  youtubePlayerController.pause();
                } else {
                  audioEngine.pause();
                }
              }
            }
          }
        } finally {
          window.setTimeout(() => {
            isRemoteListenApplyRef.current = false;
          }, 80);
        }
      },
      onPermissionDenied: () => {
        showToast('Live Listen Along sync is not enabled on this host yet — playing from direct link.');
        setListenFollowSessionId(null);
      },
      onError: () => {
        showToast('Could not connect to live Listen Along session.');
      },
    });
    return () => {
      unsub();
      if (currentUser?.uid) {
        void leaveListenerPresence(listenFollowSessionId, currentUser.uid);
      }
    };
  }, [listenFollowSessionId, user, effectiveOffline, startEngineForTrack, showToast]);

  const handleStartLiveListenHost = useCallback(async () => {
    setListenHostStatusMessage(null);
    if (!currentTrack) {
      showToast('Play a song first to start a live Listen Along session.');
      setListenHostStatusMessage('Play a streamable song first to go live.');
      return;
    }
    setListenHostBusy(true);
    try {
      const result = await startLiveListenSession({
        user,
        track: currentTrack,
        isPlaying,
        positionSec: currentTimeSecRef.current,
        playbackRate,
      });
      if (!result.ok) {
        setListenHostStatusMessage(result.message);
        showToast(result.message);
        return;
      }
      setListenFollowSessionId(null);
      setListenHostSessionId(result.sessionId);
      lastListenHostSyncKeyRef.current = `${result.sessionId}|${currentTrack.id}|${isPlaying ? 1 : 0}|${playbackRate}`;
      const inviteUrl = buildListenAlongInviteUrl(result.sessionId, currentTrack, {
        baseUrl: VESPER_DISCORD_WEB_URL,
        isPlaying,
        positionSec: currentTimeSecRef.current,
      });
      if (inviteUrl) {
        try {
          await navigator.clipboard.writeText(inviteUrl);
          showToast(`Live (${result.sessionId}) — link copied & synced with Discord.`);
        } catch {
          showToast(`Live Listen Along started (${result.sessionId}).`);
        }
      } else {
        showToast(`Live Listen Along started (${result.sessionId}).`);
      }
    } finally {
      setListenHostBusy(false);
    }
  }, [currentTrack, user, isPlaying, playbackRate, showToast]);

  const handleStopLiveListenHost = useCallback(async () => {
    const activeId = listenHostSessionIdRef.current;
    setListenHostSessionId(null);
    setListenHostListenerCount(0);
    setListenHostStatusMessage(null);
    lastListenHostSyncKeyRef.current = '';
    if (activeId) {
      await endLiveListenSession(activeId);
    }
    showToast('Stopped live Listen Along session.');
  }, [showToast]);

  const listenHostInviteUrl = useMemo(() => {
    if (!listenHostSessionId) return '';
    return (
      buildListenAlongInviteUrl(listenHostSessionId, currentTrack, {
        baseUrl: VESPER_DISCORD_WEB_URL,
        isPlaying,
        positionSec: currentTimeSec,
      }) || `${VESPER_DISCORD_WEB_URL}/l/${listenHostSessionId}`
    );
  }, [listenHostSessionId, currentTrack, isPlaying, currentTimeSec]);

  const handleCopyLiveListenLink = useCallback(async () => {
    if (!listenHostInviteUrl) return;
    try {
      await navigator.clipboard.writeText(listenHostInviteUrl);
      showToast('Copied Listen Along link.');
    } catch {
      showToast('Could not copy link to clipboard.');
    }
  }, [listenHostInviteUrl, showToast]);

  const handleUnlockAutoplay = useCallback(() => {
    const blocked = autoplayBlockedState;
    deepLinkAutoplayCheckRef.current = null;
    setAutoplayBlockedState(null);
    hasUserInteractedPlaybackRef.current = true;
    if (!blocked) return;
    let targetSec = blocked.seekSec;
    if (listenFollowSessionRef.current && !isListenSessionStale(listenFollowSessionRef.current, Date.now())) {
      targetSec = computeListenSessionPosition(listenFollowSessionRef.current, Date.now());
    } else if (blocked.listenAlong && blocked.startAtSec !== null) {
      targetSec = computeDiscordDeepLinkSeekSec(
        { startAtSec: blocked.startAtSec, targetPositionSec: blocked.seekSec },
        blocked.track.durationSec,
        Date.now() / 1000
      );
    }
    playTrack(blocked.track, [blocked.track], blocked.label || 'Discord', targetSec);
  }, [autoplayBlockedState, playTrack]);

  const handleResyncFollowingSession = useCallback(() => {
    const session = listenFollowSessionRef.current;
    if (!session || isListenSessionStale(session, Date.now())) return;
    const targetTrack = listenSessionTrackToTrack(session.track);
    const targetPos = computeListenSessionPosition(session, Date.now());
    isRemoteListenApplyRef.current = true;
    try {
      setCurrentTimeSec(targetPos);
      if (usesExternalYouTubePlayer(targetTrack, effectiveOffline)) {
        youtubePlayerController.seek(targetPos);
        if (session.isPlaying) youtubePlayerController.resume();
      } else {
        audioEngine.seek(targetPos);
        if (session.isPlaying) audioEngine.play(targetTrack, targetPos);
      }
      setIsPlaying(session.isPlaying);
      showToast(`Synced to ${formatSyncTimestamp(targetPos)}`);
    } finally {
      window.setTimeout(() => {
        isRemoteListenApplyRef.current = false;
      }, 80);
    }
  }, [effectiveOffline, showToast]);

  useEffect(() => {
    partyClient.setCallbacks({
      onStatus: (next) => setPartyStatus(next),
      onJoined: (room, selfId) => {
        setPartyError(null);
        setPartySelfId(selfId);
        partySelfIdRef.current = selfId;
        setPartyRoom(room);
        partyRoomRef.current = room;
        applyPartyRoomState(room, true);
        showToast(`Joined party ${room.code}`);
      },
      onState: (room) => {
        setPartyRoom(room);
        partyRoomRef.current = room;
        applyPartyRoomState(room, false);
      },
      onSync: (sync) => applyPartySync(sync),
      onError: (msg) => {
        setPartyError(msg);
        showToast(msg);
      },
      onKicked: () => {
        setPartyRoom(null);
        partyRoomRef.current = null;
        setPartySelfId(null);
        partySelfIdRef.current = null;
        showToast('You were removed from the listening party.');
      },
    });
    return () => {
      partyClient.leaveRoom();
    };
  }, [applyPartyRoomState, applyPartySync, showToast]);

  const handlePartyDisplayNameChange = (name: string) => {
    setPartyDisplayName(name);
    savePartyDisplayName(name);
  };

  const resolvePlaylistToPartyTracks = useCallback(
    async (opts: {
      source: 'playlist' | 'link';
      playlistId?: string;
      playlistUrl?: string;
    }): Promise<{
      ok: boolean;
      playlistName: string;
      partyTracks: PartyTrack[];
      message: string;
    }> => {
      const convertTracksForParty = async (
        sourceTracks: Track[],
        label: string
      ): Promise<{ ok: boolean; playlistName: string; partyTracks: PartyTrack[]; message: string }> => {
        let working = sourceTracks;
        const unmatched = working.filter((t) => !t.playable && t.source === 'imported');
        if (unmatched.length > 0 && !effectiveOffline) {
          try {
            const summary = await autoMatchUnmatchedTracks(unmatched.slice(0, 20), tracksRef.current);
            if (summary.matches.length > 0) {
              const matchMap = new Map(summary.matches.map((m) => [m.unmatchedId, m.matchedTrack]));
              working = working.map((t) => {
                const hit = matchMap.get(t.id);
                return hit ? musicService.linkUnmatchedTrack(t, { mode: 'audius', matchedTrack: hit }) : t;
              });
              const resolvedList = working.filter((t) => matchMap.has(t.id));
              if (resolvedList.length > 0) {
                setTracks((prev) => {
                  const byId = new Map(resolvedList.map((r) => [r.id, r]));
                  return prev.map((t) => byId.get(t.id) ?? t);
                });
              }
            }
          } catch {
            // Continue with already-playable tracks
          }
        }

        const localOnlyCount = working.filter((t) => t.source === 'local').length;
        const converted: PartyTrack[] = [];
        const seen = new Set<string>();
        for (const t of working) {
          const pt = trackToPartyTrack(t);
          if (!pt || seen.has(pt.id)) continue;
          seen.add(pt.id);
          converted.push(pt);
          if (converted.length >= 50) break;
        }

        if (converted.length === 0) {
          return {
            ok: false,
            playlistName: label,
            partyTracks: [],
            message:
              localOnlyCount > 0
                ? 'Local-only audio files cannot play for remote party guests.'
                : 'No playable online tracks were found in that playlist.',
          };
        }

        const skippedNote =
          localOnlyCount > 0 ? ` (${localOnlyCount} local file${localOnlyCount === 1 ? '' : 's'} skipped)` : '';
        return {
          ok: true,
          playlistName: label,
          partyTracks: converted,
          message: `Ready: ${converted.length} tracks from "${label}"${skippedNote}.`,
        };
      };

      if (opts.source === 'playlist') {
        const pl = combinedPlaylistsRef.current.find((p) => p.id === opts.playlistId);
        if (!pl) {
          return { ok: false, playlistName: 'Playlist', partyTracks: [], message: 'Choose a playlist first.' };
        }
        const byId = new Map(tracksRef.current.map((t) => [t.id, t]));
        const plTracks = pl.trackIds.map((id) => byId.get(id)).filter((t): t is Track => Boolean(t));
        return convertTracksForParty(plTracks, pl.name);
      }

      const rawUrl = (opts.playlistUrl || '').trim();
      if (!rawUrl) {
        return { ok: false, playlistName: 'Playlist Link', partyTracks: [], message: 'Paste a playlist link first.' };
      }

      const inlineSharedPlaylist = extractInlineSharedPlaylistFromInput(rawUrl);
      if (inlineSharedPlaylist) {
        const resolvedTracks = inlineSharedPlaylist.tracks.map(sharedTrackToTrack);
        handleAddOnlineTracks(resolvedTracks.filter((t) => t.playable));
        return convertTracksForParty(resolvedTracks, inlineSharedPlaylist.name);
      }

      const shareId = extractSharedPlaylistIdFromInput(rawUrl);
      if (shareId) {
        try {
          const resp = await fetch(
            resolveApiUrl(`/api/playlists/share/${encodeURIComponent(shareId)}`),
            {
              headers: { Accept: 'application/json' },
            }
          );
          const body = (await resp.json().catch(() => null)) as
            | { playlist?: SharedPlaylistPayload; error?: string }
            | null;
          if (!resp.ok || !body?.playlist) {
            return {
              ok: false,
              playlistName: 'Shared Playlist',
              partyTracks: [],
              message: body?.error || 'Shared playlist link not found or expired.',
            };
          }
          const resolvedTracks = body.playlist.tracks.map(sharedTrackToTrack);
          handleAddOnlineTracks(resolvedTracks.filter((t) => t.playable));
          return convertTracksForParty(resolvedTracks, body.playlist.name);
        } catch {
          return {
            ok: false,
            playlistName: 'Shared Playlist',
            partyTracks: [],
            message: 'Could not reach the shared playlist service.',
          };
        }
      }

      if (effectiveOffline) {
        return {
          ok: false,
          playlistName: 'Spotify Link',
          partyTracks: [],
          message: 'Turn off Offline Mode to load an online playlist link.',
        };
      }

      const result = await importFromSpotifyUrl(rawUrl, tracksRef.current);
      if (result.error || !result.preview) {
        return {
          ok: false,
          playlistName: 'Spotify Playlist',
          partyTracks: [],
          message: result.error || 'Could not resolve tracks from that playlist link.',
        };
      }

      if (result.matchedNewTracks.length > 0) {
        handleAddOnlineTracks(result.matchedNewTracks);
      }
      const matchedTracks = result.preview.results
        .map((r) => r.matchedTrack)
        .filter((t): t is Track => Boolean(t && t.playable));
      return convertTracksForParty(matchedTracks, result.metadata?.name || 'Spotify Playlist');
    },
    [effectiveOffline, handleAddOnlineTracks]
  );

  const handleCreateParty = async (
    hostOnly: boolean,
    roomName?: string,
    source?: PartyCreateSourceOptions
  ) => {
    const safeName =
      partyDisplayName.trim() ||
      user?.displayName?.trim() ||
      (user?.username ? `@${user.username}` : '') ||
      'Host';
    savePartyDisplayName(safeName);
    setPartyDisplayName(safeName);
    setPartyError(null);

    if (source && (source.mode === 'playlist' || source.mode === 'link')) {
      const resolved = await resolvePlaylistToPartyTracks({
        source: source.mode,
        playlistId: source.playlistId,
        playlistUrl: source.playlistUrl,
      });
      if (!resolved.ok || resolved.partyTracks.length === 0) {
        setPartyError(resolved.message);
        showToast(resolved.message);
        return;
      }
      const [firstTrack, ...restTracks] = resolved.partyTracks;
      partyClient.createRoom({
        displayName: safeName,
        roomName: roomName || resolved.playlistName || `${safeName}'s Party`,
        hostOnly,
        initialTrack: firstTrack,
        initialQueue: restTracks.slice(0, 50),
        positionSec: 0,
        isPlaying: true,
        playbackRate,
      });
      showToast(`Started party with "${resolved.playlistName}".`);
      return;
    }

    const initialTrack = trackToPartyTrack(currentTrack);
    const initialQueue = queueTracks
      .filter((t) => !initialTrack || t.id !== initialTrack.id)
      .map((t) => trackToPartyTrack(t))
      .filter((t): t is NonNullable<typeof t> => Boolean(t))
      .slice(0, 25);
    partyClient.createRoom({
      displayName: safeName,
      roomName: roomName || `${safeName}'s Party`,
      hostOnly,
      initialTrack,
      initialQueue,
      positionSec: currentTimeSec,
      isPlaying: Boolean(initialTrack && isPlaying),
      playbackRate,
    });
  };

  const handleLoadPlaylistToParty = useCallback(
    async (opts: PartyLoadPlaylistOptions): Promise<{ ok: boolean; message: string }> => {
      if (!partyRoomRef.current) {
        return { ok: false, message: 'Join or start a listening party first.' };
      }
      const resolved = await resolvePlaylistToPartyTracks({
        source: opts.source,
        playlistId: opts.playlistId,
        playlistUrl: opts.playlistUrl,
      });
      if (!resolved.ok || resolved.partyTracks.length === 0) {
        return { ok: false, message: resolved.message };
      }
      const sent = partyClient.sendQueueBatch(resolved.partyTracks, opts.mode, resolved.playlistName);
      if (!sent) {
        return { ok: false, message: 'Party connection is reconnecting. Try again in a moment.' };
      }
      const actionMsg =
        opts.mode === 'play_now'
          ? `Started "${resolved.playlistName}" (${resolved.partyTracks.length} tracks).`
          : `Sent ${resolved.partyTracks.length} tracks from "${resolved.playlistName}" to queue.`;
      showToast(actionMsg);
      return { ok: true, message: actionMsg };
    },
    [resolvePlaylistToPartyTracks, showToast]
  );

  const handleJoinParty = (code: string) => {
    const safeName =
      partyDisplayName.trim() ||
      user?.displayName?.trim() ||
      (user?.username ? `@${user.username}` : '') ||
      'Guest';
    savePartyDisplayName(safeName);
    setPartyDisplayName(safeName);
    setPartyError(null);
    partyClient.joinRoom(code, safeName);
  };

  const handleLeaveParty = () => {
    partyClient.leaveRoom();
    setPartyRoom(null);
    partyRoomRef.current = null;
    setPartySelfId(null);
    partySelfIdRef.current = null;
    setPartyError(null);
    showToast('Left the listening party.');
  };

  const handleShareCurrentTrackToParty = () => {
    const pt = trackToPartyTrack(currentTrack);
    if (!pt) {
      showToast('Local files cannot be shared in a party yet.');
      return;
    }
    partyClient.sendQueueAdd(pt);
    showToast(`Added "${pt.title}" to the party.`);
  };

  const handlePlayPartyTrackById = (trackId: string) => {
    const room = partyRoomRef.current;
    if (!room) return;
    const found = room.queue.find((q) => q.id === trackId);
    if (found) partyClient.sendSetTrack(found, 0, true);
  };

  const handlePartySearchTracks = useCallback(
    async (rawQuery: string): Promise<Track[]> => {
      const needle = rawQuery.trim().toLowerCase();
      if (needle.length < 2) return [];
      const localMatches = tracksRef.current.filter(
        (t) =>
          Boolean(trackToPartyTrack(t)) &&
          `${t.title} ${t.artist} ${t.album}`.toLowerCase().includes(needle)
      );
      if (effectiveOffline) return localMatches.slice(0, 8);
      const [ytRes, streamRes] = await Promise.all([
        youtubeService.searchTracks(rawQuery, 6).catch(() => ({ tracks: [] as Track[] })),
        onlineStreamingService.searchWithFallback(rawQuery, 6).catch(() => ({ tracks: [] as Track[] })),
      ]);
      const combined = [...ytRes.tracks, ...streamRes.tracks, ...localMatches].filter((t) =>
        Boolean(trackToPartyTrack(t))
      );
      const unique: Track[] = [];
      const seen = new Set<string>();
      for (const t of combined) {
        if (seen.has(t.id)) continue;
        seen.add(t.id);
        unique.push(t);
        if (unique.length >= 10) break;
      }
      if (unique.length > 0) handleAddOnlineTracks(unique);
      return unique;
    },
    [effectiveOffline, handleAddOnlineTracks]
  );

  const handleQueueTrackToParty = useCallback(
    (track: Track) => {
      const pt = trackToPartyTrack(track);
      if (!pt) {
        showToast('Only playable online tracks can be added to a listening party.');
        return;
      }
      partyClient.sendQueueAdd(pt);
      showToast(`Queued "${pt.title}" in the party.`);
    },
    [showToast]
  );

  const handleSavePartyQueueAsPlaylist = useCallback(() => {
    const room = partyRoomRef.current;
    if (!room) return;
    const partyTracks = [
      ...(room.currentTrack ? [room.currentTrack] : []),
      ...room.queue,
    ];
    if (partyTracks.length === 0) return;
    const converted = partyTracks.map((pt) => partyTrackToTrack(pt));
    handleAddOnlineTracks(converted);
    const ids = Array.from(new Set(converted.map((t) => t.id)));
    const created: Playlist = {
      id: `pl-party-${Date.now().toString(36)}`,
      name: room.name || `Party ${room.code}`,
      description: `Saved from Listening Party ${room.code} (${ids.length} tracks).`,
      origin: 'user',
      artwork: converted[0]?.artwork ?? {
        palette: ['#180b12', '#4a1023', '#f06078'],
        motif: 'waves',
      },
      trackIds: ids,
      createdAt: new Date().toISOString().slice(0, 10),
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    setPlaylists((prev) => [created, ...prev]);
    showToast(`Saved "${created.name}" (${ids.length} tracks).`, {
      label: 'Open',
      onClick: () => navigate({ view: 'playlist', playlistId: created.id }),
    });
  }, [handleAddOnlineTracks, navigate, showToast]);

  const handleSetLoopA = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, currentTrack ? Math.min(currentTrack.durationSec, sec) : sec);
      setLoopA(clamped);
      setLoopB((prevB) => (prevB !== null && prevB <= clamped + 1 ? null : prevB));
    },
    [currentTrack]
  );

  const handleSetLoopB = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, currentTrack ? Math.min(currentTrack.durationSec, sec) : sec);
      if (loopA !== null && clamped <= loopA + 1) {
        showToast('Point B must be at least 1 second after point A.');
        return;
      }
      if (loopA === null) {
        setLoopA(0);
      }
      setLoopB(clamped);
    },
    [currentTrack, loopA, showToast]
  );

  const handleClearLoop = useCallback(() => {
    setLoopA(null);
    setLoopB(null);
  }, []);

  const handleSetShuffleMode = useCallback(
    (mode: ShuffleMode) => {
      setShuffleMode(mode);
      showToast(
        mode === 'true'
          ? 'True Random Shuffle enabled (unbiased Fisher-Yates).'
          : 'Smart Shuffle enabled (balanced artist spacing).'
      );
    },
    [showToast]
  );

  const handleUnblockTrack = useCallback(
    (trackId: string) => {
      setBlockedTracks((prev) => {
        const next = unblockTrackEntries(prev, trackId);
        saveBlockedTracks(next);
        return next;
      });
      showToast('Track restored.');
    },
    [showToast]
  );

  const handleClearBlockedTracks = useCallback(() => {
    saveBlockedTracks([]);
    setBlockedTracks([]);
    showToast('All hidden tracks restored.');
  }, [showToast]);

  const handleBlockCurrentTrack = useCallback(() => {
    if (!currentTrack || currentTrack.isLive) return;
    const blocked: BlockedTrackEntry = {
      id: currentTrack.id,
      title: currentTrack.title,
      artist: currentTrack.artist,
      blockedAt: new Date().toISOString().slice(0, 10),
    };
    const nextBlockedIds = new Set(blockedTrackIdSet);
    nextBlockedIds.add(blocked.id);
    const nextBlockedKeys = new Set(blockedTrackKeySet);
    const songKey = getNormalizedTrackBlockKey(blocked);
    if (songKey) nextBlockedKeys.add(songKey);

    const isNowHidden = (t: Track | null | undefined) =>
      isTrackHidden(t, nextBlockedIds, blockedArtistKeySet, nextBlockedKeys);

    setBlockedTracks((prev) =>
      prev.some(
        (entry) =>
          entry.id === blocked.id ||
          (songKey && getNormalizedTrackBlockKey(entry) === songKey)
      )
        ? prev
        : [blocked, ...prev]
    );

    const idx = queueIds.indexOf(blocked.id);
    const remainingIds = queueIds.filter((id) => {
      if (id === blocked.id) return false;
      const t = trackById.get(id);
      return t ? !isNowHidden(t) : true;
    });
    setQueueIds(remainingIds);
    setRecentIds((prev) =>
      prev.filter((id) => {
        if (id === blocked.id) return false;
        const t = trackById.get(id);
        return t ? !isNowHidden(t) : true;
      })
    );
    playlistContextTracksRef.current = playlistContextTracksRef.current.filter(
      (t) => !isNowHidden(t)
    );
    prefetchedContextKeyRef.current = '';

    // Advance strictly to the next unblocked playable track from the current position
    const nextCandidates =
      idx >= 0 ? [...remainingIds.slice(idx), ...remainingIds.slice(0, idx)] : remainingIds;
    const rawNextTrack =
      nextCandidates
        .map((id) => trackById.get(id))
        .find((t): t is Track => Boolean(t && t.playable && !isNowHidden(t) && isOfflinePlayableTrack(t, effectiveOffline))) ??
      null;

    if (rawNextTrack) {
      const { track: nextTrack } = resolveLocalFullTrackImmediate(rawNextTrack);
      if (
        shouldClearActiveCollectionForQueuePick({
          trackId: nextTrack.id,
          isContinuationTrack: continuationTrackIdsRef.current.has(nextTrack.id),
          contextTrackIds: playlistContextTracksRef.current.map((t) => t.id),
        })
      ) {
        clearActiveCollection();
      }
      setCurrentTrackId(nextTrack.id);
      setCurrentTimeSec(0);
      setIsPlaying(true);
      startEngineForTrack(nextTrack, 0);
    } else if (settings.autoplay) {
      handleNextRef.current();
    } else {
      youtubePlayerController.pause();
      audioEngine.pause();
      setIsPlaying(false);
    }
    showToast(`Hidden "${blocked.title}" — won't play again`, {
      label: 'Undo',
      onClick: () => handleUnblockTrack(blocked.id),
    });
  }, [
    currentTrack,
    blockedTrackIdSet,
    blockedTrackKeySet,
    blockedArtistKeySet,
    queueIds,
    trackById,
    effectiveOffline,
    settings.autoplay,
    startEngineForTrack,
    resolveLocalFullTrackImmediate,
    showToast,
    handleUnblockTrack,
    clearActiveCollection,
  ]);

  const handleUnblockArtist = useCallback(
    (artist: string) => {
      setBlockedArtists((prev) => {
        const next = unblockArtistEntries(prev, artist);
        saveBlockedArtists(next);
        return next;
      });
      showToast(`Restored artist "${artist}".`);
    },
    [showToast]
  );

  const handleClearBlockedArtists = useCallback(() => {
    saveBlockedArtists([]);
    setBlockedArtists([]);
    showToast('All hidden artists restored.');
  }, [showToast]);

  const handleBlockCurrentArtist = useCallback(
    (artistOverride?: string) => {
      if (!currentTrack || currentTrack.isLive) return;
      const targetArtist =
        artistOverride?.trim() || getPrimaryArtistName(currentTrack.artist) || currentTrack.artist;
      const key = normalizeArtistKey(targetArtist);
      if (!key) return;

      const nextArtistKeys = new Set(blockedArtistKeySet);
      nextArtistKeys.add(key);

      const isNowHidden = (t: Track | null | undefined) =>
        isTrackHidden(t, blockedTrackIdSet, nextArtistKeys, blockedTrackKeySet);

      setBlockedArtists((prev) =>
        prev.some((name) => normalizeArtistKey(name) === key) ? prev : [targetArtist, ...prev]
      );
      setFollowedArtists((prev) =>
        prev.filter((name) => normalizeArtistKey(name) !== key)
      );

      const idx = queueIds.indexOf(currentTrack.id);
      const remainingIds = queueIds.filter((id) => {
        if (id === currentTrack.id) return false;
        const t = trackById.get(id);
        return t ? !isNowHidden(t) : true;
      });
      setQueueIds(remainingIds);
      setRecentIds((prev) =>
        prev.filter((id) => {
          if (id === currentTrack.id) return false;
          const t = trackById.get(id);
          return t ? !isNowHidden(t) : true;
        })
      );
      playlistContextTracksRef.current = playlistContextTracksRef.current.filter(
        (t) => !isNowHidden(t)
      );
      prefetchedContextKeyRef.current = '';

      const orderedAfter =
        idx >= 0 ? [...queueIds.slice(idx + 1), ...queueIds.slice(0, idx)] : queueIds;
      const rawNextTrack =
        orderedAfter
          .map((id) => trackById.get(id))
          .find(
            (t): t is Track =>
              Boolean(t && t.id !== currentTrack.id && t.playable && !isNowHidden(t) && isOfflinePlayableTrack(t, effectiveOffline))
          ) ?? null;

      if (rawNextTrack) {
        const { track: nextTrack } = resolveLocalFullTrackImmediate(rawNextTrack);
        if (
          shouldClearActiveCollectionForQueuePick({
            trackId: nextTrack.id,
            isContinuationTrack: continuationTrackIdsRef.current.has(nextTrack.id),
            contextTrackIds: playlistContextTracksRef.current.map((t) => t.id),
          })
        ) {
          clearActiveCollection();
        }
        setCurrentTrackId(nextTrack.id);
        setCurrentTimeSec(0);
        setIsPlaying(true);
        startEngineForTrack(nextTrack, 0);
      } else if (settings.autoplay) {
        handleNextRef.current();
      } else {
        youtubePlayerController.pause();
        audioEngine.pause();
        setIsPlaying(false);
      }
      showToast(`Hidden artist "${targetArtist}" — won't play again`, {
        label: 'Undo',
        onClick: () => handleUnblockArtist(targetArtist),
      });
    },
    [
      currentTrack,
      blockedTrackIdSet,
      blockedTrackKeySet,
      blockedArtistKeySet,
      queueIds,
      trackById,
      effectiveOffline,
      settings.autoplay,
      startEngineForTrack,
      resolveLocalFullTrackImmediate,
      showToast,
      handleUnblockArtist,
      clearActiveCollection,
    ]
  );

  const handleSetStartScreen = useCallback(
    (screen: StartScreen) => {
      setStartScreen(screen);
      const label =
        screen === 'explore'
          ? 'Explore'
          : screen === 'library'
          ? 'Library'
          : screen === 'favorites'
          ? 'Favorites'
          : 'Home';
      showToast(`Default start screen set to ${label}.`);
    },
    [showToast]
  );

  const handleAdjustLyricsOffset = useCallback(
    (deltaSec: number) => {
      if (!currentTrack) return;
      setLyricsOffsets((prev) => {
        const nextVal = clampLyricsOffset((prev[currentTrack.id] ?? 0) + deltaSec);
        if (Math.abs(nextVal) < 0.05) {
          const copy = { ...prev };
          delete copy[currentTrack.id];
          return copy;
        }
        return { ...prev, [currentTrack.id]: nextVal };
      });
    },
    [currentTrack]
  );

  const handleResetLyricsOffset = useCallback(() => {
    if (!currentTrack) return;
    setLyricsOffsets((prev) => {
      if (!(currentTrack.id in prev)) return prev;
      const copy = { ...prev };
      delete copy[currentTrack.id];
      return copy;
    });
    showToast('Lyrics timing reset to 0.0s.');
  }, [currentTrack, showToast]);

  const handleSaveQueueAsPlaylist = useCallback(() => {
    const ids = Array.from(new Set(queueIds.filter((id) => trackById.has(id))));
    if (ids.length === 0) return;
    const label = queueContextLabel ? `${queueContextLabel} Mix` : 'Saved Queue';
    const created: Playlist = {
      id: `pl-queue-${Date.now()}`,
      name: label,
      description: `Saved from play queue (${ids.length} tracks).`,
      origin: 'user',
      artwork: trackById.get(ids[0])?.artwork ?? {
        palette: ['#180b12', '#4a1023', '#f06078'],
        motif: 'waves',
      },
      trackIds: ids,
      createdAt: new Date().toISOString().slice(0, 10),
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    setPlaylists((prev) => [created, ...prev]);
    showToast(`Saved "${created.name}" (${ids.length} tracks).`, {
      label: 'Open',
      onClick: () => navigate({ view: 'playlist', playlistId: created.id }),
    });
  }, [queueIds, trackById, queueContextLabel, showToast]);

  const queueTracksRef = useRef(queueTracks);
  queueTracksRef.current = queueTracks;
  const recentIdsRefForCb = useRef(recentIds);
  recentIdsRefForCb.current = recentIds;
  const likedTrackIdsRef = useRef(likedTrackIds);
  likedTrackIdsRef.current = likedTrackIds;

  const handleToggleSmartShuffle = useCallback(() => {
    setSmartShuffle((prev) => {
      const next = !prev;
      const liveQueueTracks = queueTracksRef.current;
      const liveCurrentId = currentTrackIdRef.current;
      if (next && liveQueueTracks.length > 2) {
        if (shuffleMode === 'true') {
          const ordered = createTrueShuffleOrder(liveQueueTracks, liveCurrentId);
          setQueueIds(ordered.map((t) => t.id));
          showToast('True Random Shuffle enabled.');
        } else {
          const shuffled = computeSmartShuffleOrder(liveQueueTracks, {
            currentTrackId: liveCurrentId ?? undefined,
            fewerRepeats: settingsRef.current.fewerRepeats,
            recentlyPlayedIds: recentIdsRefForCb.current,
          });
          setQueueIds(shuffled.orderedTrackIds);
          showToast(
            settingsRef.current.fewerRepeats
              ? 'Smart Shuffle enabled — Fewer Repeats active.'
              : 'Smart Shuffle enabled — balanced artist spacing.'
          );
        }
      } else {
        showToast(next ? `${shuffleMode === 'true' ? 'True Random' : 'Smart'} Shuffle enabled.` : 'Shuffle off.');
      }
      return next;
    });
  }, [shuffleMode, showToast]);

  const handleSmartShufflePlay = (contextTracks: Track[], contextLabel?: string) => {
    const playable = contextTracks.filter(
      (t) => isOfflinePlayableTrack(t, effectiveOffline) && !isHiddenTrack(t)
    );
    if (playable.length === 0) {
      if (effectiveOffline) {
        showToast('No saved offline tracks in this view yet.');
      }
      return;
    }

    const historyKey = contextLabel || (currentRoute.view === 'playlist' ? `pl:${currentRoute.playlistId}` : 'global');
    const seenIds = shuffleHistory[historyKey] ?? [];
    const { ordered: prioritized, reset } = prioritizeUnplayedShuffle(playable, seenIds);

    const orderedIds =
      shuffleMode === 'true'
        ? prioritized.map((t) => t.id)
        : computeSmartShuffleOrder(prioritized, {
            fewerRepeats: settings.fewerRepeats,
            recentlyPlayedIds: seenIds,
          }).orderedTrackIds;

    setSmartShuffle(true);
    setQueueIds(orderedIds);
    if (contextLabel) setQueueContextLabel(contextLabel);

    playlistContextTracksRef.current = playable;
    playlistContextLabelRef.current = contextLabel || '';
    continuationTrackIdsRef.current = new Set();
    prefetchedContextKeyRef.current = '';
    setContinuationState({ startTrackId: null, label: null });

    if (contextLabel) {
      const matchedPl = combinedPlaylistsRef.current.find(
        (p) => normalizeText(p.name) === normalizeText(contextLabel)
      );
      if (matchedPl) {
        recordCollection({
          id: matchedPl.id,
          kind: 'playlist',
          title: matchedPl.name,
          coverUrl: matchedPl.artwork?.imageUrl,
          artwork: matchedPl.artwork,
          trackCount: matchedPl.trackIds.length,
        });
      } else {
        clearActiveCollection();
      }
    } else {
      clearActiveCollection();
    }

    const firstId = orderedIds[0];
    setShuffleHistory((prev) => ({
      ...prev,
      [historyKey]: reset ? [firstId] : [...(prev[historyKey] ?? []).filter((id) => id !== firstId), firstId].slice(-500),
    }));

    const rawFirst = trackById.get(firstId) ?? playable.find((t) => t.id === firstId);
    if (rawFirst) {
      const { track: first } = resolveLocalFullTrackImmediate(rawFirst);
      hasUserInteractedPlaybackRef.current = true;
      setCurrentTrackId(first.id);
      setCurrentTimeSec(0);
      setIsPlaying(true);
      startEngineForTrack(first, 0);
      setRecentIds((prev) => [first.id, ...prev.filter((id) => id !== first.id)].slice(0, 24));
    }
    showToast(
      reset
        ? `All tracks heard — starting a fresh shuffle of ${orderedIds.length} tracks.`
        : shuffleMode === 'true'
        ? `True Random shuffling ${orderedIds.length} tracks (no repeats).`
        : `Smart Shuffling ${orderedIds.length} tracks.`
    );
  };

  const handleCycleRepeat = useCallback(() => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  }, []);

  const handleMoreLikeThis = useCallback(
    async (targetTrack?: Track | null) => {
      const track = targetTrack ?? currentTrack;
      if (!track) return;

      setVibeBoosts((prev) => recordVibeBoost(prev, track));

      const isSwitchingTrack = Boolean(targetTrack && targetTrack.id !== currentTrackId && targetTrack.playable);
      if (isSwitchingTrack && targetTrack) {
        const { track: resolvedTarget } = resolveLocalFullTrackImmediate(targetTrack);
        hasUserInteractedPlaybackRef.current = true;
        clearActiveCollection();
        playlistContextTracksRef.current = [resolvedTarget];
        playlistContextLabelRef.current = `More like ${resolvedTarget.title}`;
        continuationTrackIdsRef.current = new Set();
        prefetchedContextKeyRef.current = '';
        setContinuationState({ startTrackId: null, label: null });
        setCurrentTrackId(resolvedTarget.id);
        setCurrentTimeSec(0);
        setIsPlaying(true);
        startEngineForTrack(resolvedTarget, 0);
        setQueueIds((prev) => [resolvedTarget.id, ...prev.filter((id) => id !== resolvedTarget.id)]);
        setQueueContextLabel(`More like ${resolvedTarget.title}`);
        setRecentIds((prev) => [resolvedTarget.id, ...prev.filter((id) => id !== resolvedTarget.id)].slice(0, 24));
        recordTrackPlay(resolvedTarget.id);
      }

      const existingIds = new Set([...recentIds, ...queueIds, track.id]);
      try {
        const picks = await fetchSimilarForAutoplay(track, existingIds, TARGET_QUEUE_UP_NEXT, {
          contextTracks: [track],
          contextLabel: track.title,
          mode: 'vibe',
        });
        if (picks.length > 0) {
          clearActiveCollection();
          handleAddOnlineTracks(picks);
          const pickIds = picks.map((p) => p.id);
          // Keep the original seed track pure so future refills stay locked to the chosen vibe
          playlistContextTracksRef.current = [track];
          playlistContextLabelRef.current = `More like ${track.title}`;
          continuationTrackIdsRef.current = new Set(pickIds);
          prefetchedContextKeyRef.current = '';

          setQueueIds((prev) => {
            const anchorId = isSwitchingTrack ? track.id : currentTrackId;
            const filtered = prev.filter((id) => !pickIds.includes(id));
            const anchorIdx = anchorId ? filtered.indexOf(anchorId) : -1;
            if (anchorIdx >= 0) {
              return [...filtered.slice(0, anchorIdx + 1), ...pickIds, ...filtered.slice(anchorIdx + 1)];
            }
            return anchorId ? [anchorId, ...pickIds, ...filtered.filter((id) => id !== anchorId)] : [...pickIds, ...filtered];
          });
          setContinuationState({
            startTrackId: picks[0].id,
            label: `More like ${track.title}`,
          });
          setQueueContextLabel(`More like ${track.title}`);
          showToast(`Tuned to "${track.title}" vibe · queued ${picks.length} matching tracks.`);
          return;
        }
      } catch {
        // Offline / lookup failed — boost is still recorded for taste ranking
      }
      showToast(`Tuned your feed toward "${track.title}".`);
    },
    [
      currentTrack,
      currentTrackId,
      recentIds,
      queueIds,
      fetchSimilarForAutoplay,
      handleAddOnlineTracks,
      startEngineForTrack,
      recordTrackPlay,
      showToast,
      clearActiveCollection,
    ]
  );

  const handleToggleLike = useCallback(
    (trackId: string) => {
      const wasLiked = likedTrackIdsRef.current.has(trackId);
      setLikedTrackIds((prev) => {
        const next = new Set(prev);
        if (next.has(trackId)) {
          next.delete(trackId);
        } else {
          next.add(trackId);
        }
        return next;
      });

      if (!wasLiked) {
        const liked = trackByIdRef.current.get(trackId);
        if (liked) {
          setVibeBoosts((prev) => recordVibeBoost(prev, liked));
          if (!effectiveOffline) {
            const existingIds = new Set([...recentIdsRefForCb.current, ...queueIdsRef.current, liked.id]);
            void fetchSimilarForAutoplay(liked, existingIds, 6)
              .then((picks) => {
                if (picks.length > 0) handleAddOnlineTracks(picks);
              })
              .catch(() => {});
          }
          showToast(`Liked — tuning your feed toward ${liked.artist}.`);
        }
      }
    },
    [effectiveOffline, fetchSimilarForAutoplay, handleAddOnlineTracks, showToast]
  );

  const handleToggleCurrentLike = useCallback(() => {
    const id = currentTrackIdRef.current;
    if (id) handleToggleLike(id);
  }, [handleToggleLike]);

  const handlePlayNext = useCallback((trackId: string) => {
    const track = trackByIdRef.current.get(trackId);
    if (!track || !track.playable) return;
    manualQueueTrackIdsRef.current.add(trackId);
    continuationTrackIdsRef.current.delete(trackId);
    setQueueIds((prev) => {
      const filtered = prev.filter((id) => id !== trackId);
      const curId = currentTrackIdRef.current;
      if (curId && filtered[0] === curId) {
        return [filtered[0], trackId, ...filtered.slice(1)];
      }
      return [trackId, ...filtered];
    });
    showToast(`Added "${track.title}" to play next.`);
  }, [showToast]);

  const handleMoveQueueItem = useCallback((index: number, direction: 'up' | 'down') => {
    const target = direction === 'up' ? index - 1 : index + 1;
    setQueueIds((prev) => musicService.reorderQueue(prev, index, target));
  }, []);

  const handleReorderQueueItem = useCallback((fromIndex: number, toIndex: number) => {
    setQueueIds((prev) => musicService.reorderQueue(prev, fromIndex, toIndex));
  }, []);

  const handleRemoveQueueItem = useCallback((index: number) => {
    setQueueIds((prev) => {
      const removedId = prev[index];
      if (removedId) manualQueueTrackIdsRef.current.delete(removedId);
      return prev.filter((_, i) => i !== index);
    });
  }, []);

  const handleClearQueue = useCallback(() => {
    const curId = currentTrackIdRef.current;
    if (curId) {
      prefetchedContextKeyRef.current = `${curId}|${playlistContextLabelRef.current}`;
    }
    continuationTrackIdsRef.current = new Set();
    manualQueueTrackIdsRef.current = new Set();
    setContinuationState({ startTrackId: null, label: null });
    setQueueIds(curId ? [curId] : []);
  }, []);

  const handleToggleRightPanel = useCallback((tab: RightPanelTab) => {
    if (rightPanelOpenRef.current && rightPanelTabRef.current === tab) {
      userClosedRightPanelRef.current = true;
      setRightPanelOpen(false);
    } else {
      userClosedRightPanelRef.current = false;
      setRightPanelTab(tab);
      setRightPanelOpen(true);
    }
  }, []);

  // Gently auto-open the Now Playing clip panel once on full desktop when playback starts
  // so users immediately see clips without auto-popping overlays on compact windows.
  useEffect(() => {
    if (!currentTrackId || autoOpenedNowPlayingRef.current) return;
    if (typeof window === 'undefined' || window.innerWidth < 1180) return;
    if (rightPanelOpen || userClosedRightPanelRef.current) {
      autoOpenedNowPlayingRef.current = true;
      return;
    }
    autoOpenedNowPlayingRef.current = true;
    setRightPanelTab('now_playing');
    setRightPanelOpen(true);
  }, [currentTrackId, rightPanelOpen]);

  // Playlist operations
  const handleCreatePlaylist = (payload: PlaylistBuilderSubmitPayload) => {
    if (payload.newTracks.length > 0) {
      handleAddOnlineTracks(payload.newTracks);
    }
    const now = new Date().toISOString().slice(0, 10);
    const trackLookup = new Map(tracksRef.current.map((t) => [t.id, t]));
    for (const nt of payload.newTracks) {
      if (!trackLookup.has(nt.id)) trackLookup.set(nt.id, nt);
    }
    const existingIds = new Set(playlistsRef.current.map((p) => p.id));
    const cleanedTrackIds = dedupePlaylistTrackIds(
      payload.trackIds,
      trackLookup,
      BLUEPRINT_LIMITS.playlistTrackIdsMax
    ).trackIds;
    const pl: Playlist = {
      id: createSafePlaylistId('pl', existingIds),
      name: payload.name.trim().slice(0, BLUEPRINT_LIMITS.playlistNameMax) || 'Untitled Playlist',
      description: payload.description.trim().slice(0, BLUEPRINT_LIMITS.playlistDescriptionMax),
      trackIds: cleanedTrackIds,
      createdAt: now,
      updatedAt: now,
      origin: 'user',
      artwork: payload.artwork,
      useAutoCollage: payload.useAutoCollage,
    };

    if (payload.makeCollaborative && user && isOnline && !settings.offlineMode) {
      const trackLookup = new Map(tracksRef.current.map((t) => [t.id, t]));
      for (const nt of payload.newTracks) {
        if (!trackLookup.has(nt.id)) trackLookup.set(nt.id, nt);
      }
      const seedTracks = payload.trackIds
        .map((id) => trackLookup.get(id))
        .filter((t): t is Track => Boolean(t));
      setCreatePlaylistOpen(false);
      showToast('Creating collaborative playlist…');
      void createCollabPlaylist({ user, playlist: pl, seedTracks })
        .then((created) => {
          setCollabPlaylists((prev) =>
            prev.some((c) => c.collabId === created.collabId) ? prev : [...prev, created]
          );
          navigate({ view: 'playlist', playlistId: created.collabId });
          setActiveCollabManageId(created.collabId);
          showToast('Collaborative playlist ready — copy the invite link!');
        })
        .catch(() => {
          setPlaylists((prev) => [pl, ...prev]);
          navigate({ view: 'playlist', playlistId: pl.id });
          showToast(`Saved "${pl.name}" locally (could not create shared playlist online).`);
        });
      return;
    }

    setPlaylists((prev) => [pl, ...prev]);
    setCreatePlaylistOpen(false);
    navigate({ view: 'playlist', playlistId: pl.id });
    showToast(
      payload.trackIds.length > 0
        ? `Created "${payload.name}" with ${payload.trackIds.length} ${payload.trackIds.length === 1 ? 'song' : 'songs'}.`
        : `Created playlist "${payload.name}".`
    );
  };

  const handleSaveLabMixPlaylist = useCallback(
    (name: string, mixTracks: Track[]) => {
      if (mixTracks.length === 0) return;
      const now = new Date().toISOString().slice(0, 10);
      const firstCover = mixTracks.find((t) => t.artwork?.imageUrl)?.artwork?.imageUrl;
      const cleanName = name.trim().slice(0, 48) || 'Labs Mix';
      const pl: Playlist = {
        id: `pl-lab-${Date.now().toString(36)}`,
        name: cleanName,
        description: `Mixed in Vesper Labs (${mixTracks.length} tracks)`,
        trackIds: mixTracks.map((t) => t.id),
        createdAt: now,
        updatedAt: now,
        origin: 'user',
        artwork: {
          palette: ['#18080e', '#381321', '#f06078'],
          motif: 'prism',
          monogram: cleanName.slice(0, 2).toUpperCase(),
          ...(firstCover ? { imageUrl: firstCover } : {}),
        },
      };
      setPlaylists((prev) => [pl, ...prev]);
      showToast(`Saved "${cleanName}" (${mixTracks.length} tracks) to your Library.`);
    },
    [showToast]
  );

  const handleAddToPlaylist = useCallback((trackId: string, playlistId: string) => {
    const collabTarget = collabPlaylists.find((c) => c.collabId === playlistId);
    if (collabTarget) {
      if (!user) {
        showToast('Sign in with Google to add songs to a shared playlist.');
        return;
      }
      if (!user.emailVerified) {
        showToast('Verify your Google email address to edit shared playlists.');
        return;
      }
      const incoming = trackByIdRef.current.get(trackId);
      if (!incoming) return;
      if (!isCollabShareableTrack(incoming)) {
        showToast('Only playable online songs can be added to a shared playlist.');
        return;
      }
      const existingTracks = collabTracksById[playlistId] ?? [];
      const incomingCore = getCoreTrackKey(incoming);
      const alreadyInCollab = existingTracks.some(
        (t) =>
          t.trackId === incoming.id ||
          (incomingCore &&
            incomingCore !== '::' &&
            getCoreTrackKey({ title: t.title, artist: t.artist }) === incomingCore)
      );
      if (alreadyInCollab) {
        showToast(`Already in ${collabTarget.name}.`);
        return;
      }
      void addTrackToCollabPlaylist({
        user,
        collabId: playlistId,
        track: incoming,
        order: Date.now(),
      })
        .then(() => showToast(`Added to ${collabTarget.name}.`))
        .catch(() => showToast('Could not add song to shared playlist.'));
      return;
    }

    const incoming = trackByIdRef.current.get(trackId);
    const incomingCore = incoming ? getCoreTrackKey(incoming) : '';
    const targetPl = playlistsRef.current.find((p) => p.id === playlistId);
    const plName =
      targetPl?.name ??
      combinedPlaylistsRef.current.find((p) => p.id === playlistId)?.name ??
      'playlist';

    if (!targetPl) {
      showToast(`Could not find ${plName}.`);
      return;
    }

    const isDuplicate =
      targetPl.trackIds.includes(trackId) ||
      Boolean(
        incomingCore &&
          incomingCore !== '::' &&
          targetPl.trackIds.some((id) => {
            const existing = trackByIdRef.current.get(id);
            return existing ? getCoreTrackKey(existing) === incomingCore : false;
          })
      );

    if (isDuplicate) {
      showToast(`Already in ${plName}.`);
      return;
    }

    if (targetPl.trackIds.length >= BLUEPRINT_LIMITS.playlistTrackIdsMax) {
      showToast(`${plName} has reached the maximum of ${BLUEPRINT_LIMITS.playlistTrackIdsMax} songs.`);
      return;
    }

    const updatedAt = new Date().toISOString().slice(0, 10);
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId || pl.trackIds.includes(trackId)) return pl;
        return {
          ...pl,
          trackIds: [...pl.trackIds, trackId].slice(0, BLUEPRINT_LIMITS.playlistTrackIdsMax),
          updatedAt,
        };
      })
    );
    showToast(`Added to ${plName}.`);
  }, [collabPlaylists, collabTracksById, user, showToast]);

  const handleSaveMixToLibrary = useCallback(
    (mixPlaylist: Playlist, mixTracks: Track[]) => {
      if (mixTracks.length > 0) {
        handleAddOnlineTracks(mixTracks);
      }
      const now = new Date().toISOString().slice(0, 10);
      const savedId = `pl-mix-${Date.now().toString(36)}`;
      const savedPlaylist: Playlist = {
        ...mixPlaylist,
        id: savedId,
        origin: 'user',
        createdAt: now,
        updatedAt: now,
      };
      setPlaylists((prev) => [savedPlaylist, ...prev]);
      navigate({ view: 'playlist', playlistId: savedId });
      showToast(`Saved "${savedPlaylist.name}" to your Playlists.`);
    },
    [handleAddOnlineTracks, navigate, showToast]
  );

  const runCuratedMixExpansion = useCallback(
    async (mix: CuratedMixCard, forceRefresh: boolean) => {
      mixExpandAbortRef.current?.abort();
      const controller = new AbortController();
      mixExpandAbortRef.current = controller;
      setMixExpanding(true);
      const expectedCollectionKey = makeRecentCollectionKey('mix', mix.id);
      const expectedLabelKey = normalizeText(
        mix.kind === 'radio-station' ? `${mix.title} Radio` : mix.title
      );

      const syncIncomingTracks = (incoming: Track[]) => {
        if (incoming.length > 0) {
          handleAddOnlineTracks(incoming);
        }
        setActiveCuratedMixTracks(incoming);

        // If the user is actively listening to this exact mix, smoothly append newly discovered
        // tracks to the tail of queueIds without altering or reordering already-queued tracks.
        const isPlayingThisMix =
          activeCollectionKeyRef.current === expectedCollectionKey ||
          (playlistContextLabelRef.current &&
            normalizeText(playlistContextLabelRef.current) === expectedLabelKey);
        if (!isPlayingThisMix || incoming.length === 0) return;

        const playableAdditions = incoming.filter(
          (t) =>
            t.playable &&
            !isHiddenTrackRef.current(t) &&
            !continuationTrackIdsRef.current.has(t.id)
        );
        if (playableAdditions.length === 0) return;

        const existingCtxIds = new Set(playlistContextTracksRef.current.map((t) => t.id));
        const newCtxTracks = playableAdditions.filter((t) => !existingCtxIds.has(t.id));
        if (newCtxTracks.length > 0) {
          playlistContextTracksRef.current = [...playlistContextTracksRef.current, ...newCtxTracks];
        }

        setQueueIds((prev) => {
          const existingIds = new Set(prev);
          const toAppend = playableAdditions
            .map((t) => t.id)
            .filter((id) => !existingIds.has(id));
          if (toAppend.length === 0) return prev;
          return [...prev, ...toAppend];
        });
      };

      try {
        const excludeIds = mix.excludePlayed
          ? new Set<string>([...likedTrackIds, ...recentIds.slice(0, 20)])
          : undefined;
        const result = await expandMixToTarget(mix, tracks, {
          targetCount: mix.targetCount,
          forceRefresh,
          excludeIds,
          blockedTrackIds: blockedTrackIdSet,
          blockedArtistKeys: blockedArtistKeySet,
          signal: controller.signal,
          onProgress: (incoming) => {
            if (controller.signal.aborted) return;
            syncIncomingTracks(incoming);
          },
        });
        if (controller.signal.aborted) return;
        syncIncomingTracks(result.tracks);
        if (forceRefresh) {
          showToast(
            `Refreshed "${mix.kind === 'radio-station' ? `${mix.title} Radio` : mix.title}" (${result.tracks.length} tracks).`
          );
        }
      } catch {
        if (!controller.signal.aborted) {
          showToast('Could not finish loading this mix. Showing available tracks.');
        }
      } finally {
        if (mixExpandAbortRef.current === controller) {
          setMixExpanding(false);
        }
      }
    },
    [
      tracks,
      likedTrackIds,
      recentIds,
      blockedTrackIdSet,
      blockedArtistKeySet,
      handleAddOnlineTracks,
      showToast,
    ]
  );

  const handleOpenCuratedMix = useCallback(
    (mix: CuratedMixCard, initialTracks: Track[]) => {
      const displayName = mix.kind === 'radio-station' ? `${mix.title} Radio` : mix.title;
      const cover =
        mix.coverUrl ??
        initialTracks.find((t) => t.artwork?.imageUrl)?.artwork.imageUrl ??
        mix.artwork.imageUrl;
      const mixPlaylist: Playlist = {
        id: mix.id,
        name: displayName,
        description: mix.description,
        trackIds: initialTracks.map((t) => t.id),
        createdAt: new Date().toISOString().slice(0, 10),
        updatedAt: mix.updatedLabel,
        origin: 'curated',
        artwork: cover ? { ...mix.artwork, imageUrl: cover } : mix.artwork,
      };
      setActiveCuratedMix(mix);
      setActiveCuratedMixTracks(initialTracks);
      recordCollection(
        {
          id: mix.id,
          kind: 'mix',
          title: displayName,
          subtitle: mix.subtitle,
          coverUrl: cover,
          artwork: cover ? { ...mix.artwork, imageUrl: cover } : mix.artwork,
          trackCount: initialTracks.length || mix.targetCount,
          mixKind: mix.kind,
          shortNumber: mix.shortNumber,
          accentColor: mix.accentColor,
          surfaceColor: mix.surfaceColor,
        },
        { setActive: false }
      );
      navigate({ view: 'mix', playlist: mixPlaylist, tracks: initialTracks });
      if (effectiveOffline) return;
      void runCuratedMixExpansion(mix, false);
    },
    [navigate, effectiveOffline, runCuratedMixExpansion, recordCollection]
  );

  const handleOpenRecentCollection = useCallback(
    (entry: RecentCollectionEntry, resolvedMix?: CuratedMixCard) => {
      recordCollection(
        {
          id: entry.id,
          kind: entry.kind,
          title: entry.title,
          subtitle: entry.subtitle,
          coverUrl: entry.coverUrl,
          artwork: entry.artwork,
          trackCount: entry.trackCount,
          mixKind: entry.mixKind,
          shortNumber: entry.shortNumber,
          accentColor: entry.accentColor,
          surfaceColor: entry.surfaceColor,
        },
        { setActive: false }
      );
      if (entry.kind === 'playlist') {
        navigate({ view: 'playlist', playlistId: entry.id });
        return;
      }
      if (entry.kind === 'mix' && resolvedMix) {
        handleOpenCuratedMix(resolvedMix, resolvedMix.tracks);
      }
    },
    [recordCollection, navigate, handleOpenCuratedMix]
  );

  const handlePlayRecentCollection = useCallback(
    (entry: RecentCollectionEntry, resolvedMix?: CuratedMixCard) => {
      const entryKey = makeRecentCollectionKey(entry.kind, entry.id);
      if (activeCollectionKeyRef.current === entryKey && isPlayingRef.current) {
        handleTogglePlay();
        return;
      }
      const entryPayload = {
        id: entry.id,
        kind: entry.kind,
        title: entry.title,
        subtitle: entry.subtitle,
        coverUrl: entry.coverUrl,
        artwork: entry.artwork,
        trackCount: entry.trackCount,
        mixKind: entry.mixKind,
        shortNumber: entry.shortNumber,
        accentColor: entry.accentColor,
        surfaceColor: entry.surfaceColor,
      };
      if (entry.kind === 'playlist') {
        const pl = combinedPlaylistsRef.current.find((p) => p.id === entry.id);
        if (!pl) return;
        const plTracks = pl.trackIds
          .map((id) => trackById.get(id))
          .filter((t): t is Track => Boolean(t && t.playable && !isHiddenTrackRef.current(t)));
        if (plTracks.length > 0) {
          recordCollection(entryPayload);
          playTrack(plTracks[0], plTracks, pl.name);
        } else {
          recordCollection(entryPayload, { setActive: false });
          navigate({ view: 'playlist', playlistId: pl.id });
        }
        return;
      }
      if (entry.kind === 'mix' && resolvedMix) {
        const displayName =
          resolvedMix.kind === 'radio-station' ? `${resolvedMix.title} Radio` : resolvedMix.title;
        const visibleMixTracks = resolvedMix.tracks.filter((t) => !isHiddenTrackRef.current(t));
        if (visibleMixTracks.length > 0) {
          recordCollection(entryPayload);
          playTrack(visibleMixTracks[0], visibleMixTracks, displayName);
        } else {
          recordCollection(entryPayload, { setActive: false });
          handleOpenCuratedMix(resolvedMix, resolvedMix.tracks);
        }
      }
    },
    [recordCollection, trackById, playTrack, navigate, handleOpenCuratedMix, handleTogglePlay]
  );

  const handleRefreshCuratedMix = useCallback(() => {
    if (!activeCuratedMix) return;
    if (effectiveOffline) {
      showToast('Connect to the internet to refresh this mix.');
      return;
    }
    const nextNonce = mixExpandNonce + 1;
    setMixExpandNonce(nextNonce);
    const refreshedCard: CuratedMixCard = {
      ...activeCuratedMix,
      refreshKey: `${activeCuratedMix.refreshKey.replace(/-r\d+$/, '')}-r${nextNonce}`,
    };
    setActiveCuratedMix(refreshedCard);
    void runCuratedMixExpansion(refreshedCard, true);
  }, [activeCuratedMix, effectiveOffline, mixExpandNonce, runCuratedMixExpansion, showToast]);

  const handleMovePlaylistTrack = useCallback((playlistId: string, index: number, direction: 'up' | 'down') => {
    const collabTarget = collabPlaylists.find((c) => c.collabId === playlistId);
    if (collabTarget) {
      const currentDocs = collabTracksById[playlistId] ?? [];
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      const { nextDocs, updates } = buildCollabReorderUpdates(currentDocs, index, targetIndex);
      if (updates.length === 0) return;
      setCollabTracksById((prev) => ({ ...prev, [playlistId]: nextDocs }));
      void reorderCollabTracks({ collabId: playlistId, updates }).catch(() => {
        setCollabTracksById((prev) => ({ ...prev, [playlistId]: currentDocs }));
        showToast('Could not save track order.');
      });
      return;
    }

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
  }, [collabPlaylists, collabTracksById, showToast]);

  const handleReorderPlaylistTrack = useCallback((playlistId: string, fromIndex: number, toIndex: number) => {
    const collabTarget = collabPlaylists.find((c) => c.collabId === playlistId);
    if (collabTarget) {
      const currentDocs = collabTracksById[playlistId] ?? [];
      const { nextDocs, updates } = buildCollabReorderUpdates(currentDocs, fromIndex, toIndex);
      if (updates.length === 0) return;
      setCollabTracksById((prev) => ({ ...prev, [playlistId]: nextDocs }));
      void reorderCollabTracks({ collabId: playlistId, updates }).catch(() => {
        setCollabTracksById((prev) => ({ ...prev, [playlistId]: currentDocs }));
        showToast('Could not save track order.');
      });
      return;
    }

    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const reordered = musicService.reorderQueue(pl.trackIds, fromIndex, toIndex);
        return { ...pl, trackIds: reordered, updatedAt: new Date().toISOString().slice(0, 10) };
      })
    );
  }, [collabPlaylists, collabTracksById, showToast]);

  const handleUpdatePlaylist = useCallback((
    playlistId: string,
    patch: {
      name: string;
      description: string;
      artwork?: Playlist['artwork'];
      useAutoCollage?: boolean;
    }
  ) => {
    const collabTarget = collabPlaylists.find((c) => c.collabId === playlistId);
    if (collabTarget) {
      if (!user || !isCollabOwner(collabTarget, user.uid)) {
        showToast('Only the playlist owner can edit shared playlist details.');
        return;
      }
      void updateCollabPlaylistDetails({
        collab: collabTarget,
        name: patch.name,
        description: patch.description,
        artwork: patch.artwork,
        useAutoCollage: patch.useAutoCollage,
      })
        .then((updated) => {
          setCollabPlaylists((prev) =>
            prev.map((c) => (c.collabId === playlistId ? updated : c))
          );
          showToast(`Saved changes to "${updated.name}".`);
        })
        .catch(() => {
          showToast('Could not update shared playlist details.');
        });
      return;
    }

    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId
          ? {
              ...pl,
              name: patch.name,
              description: patch.description,
              ...(patch.artwork ? { artwork: patch.artwork } : {}),
              ...(typeof patch.useAutoCollage === 'boolean'
                ? { useAutoCollage: patch.useAutoCollage }
                : {}),
              updatedAt: new Date().toISOString().slice(0, 10),
            }
          : pl
      )
    );
    showToast(`Saved changes to "${patch.name}".`);
  }, [collabPlaylists, user, showToast]);

  const handleAddTracksToPlaylist = useCallback(
    (playlistId: string, incomingTracks: Track[]) => {
      if (incomingTracks.length === 0) return;
      handleAddOnlineTracks(incomingTracks);

      const collabTarget = collabPlaylists.find((c) => c.collabId === playlistId);
      if (collabTarget) {
        if (!user) {
          showToast('Sign in with Google to add songs to a shared playlist.');
          return;
        }
        if (!user.emailVerified) {
          showToast('Verify your Google email address to edit shared playlists.');
          return;
        }
        const baseOrder = Date.now();
        const existingDocs = collabTracksById[playlistId] ?? [];
        const existingIds = new Set(existingDocs.map((t) => t.trackId));
        const existingCores = new Set(
          existingDocs
            .map((t) => getCoreTrackKey({ title: t.title, artist: t.artist }))
            .filter((k) => k && k !== '::')
        );
        const toAdd: Track[] = [];
        let skippedCount = 0;
        let skippedLocalCount = 0;
        for (const t of incomingTracks) {
          if (!isCollabShareableTrack(t)) {
            skippedLocalCount += 1;
            continue;
          }
          const core = getCoreTrackKey(t);
          if (existingIds.has(t.id) || (core && core !== '::' && existingCores.has(core))) {
            skippedCount += 1;
            continue;
          }
          existingIds.add(t.id);
          if (core && core !== '::') existingCores.add(core);
          toAdd.push(t);
        }
        if (toAdd.length === 0) {
          showToast(
            skippedLocalCount > 0 && skippedCount === 0
              ? 'Only playable online songs can be added to a shared playlist.'
              : `All selected songs are already in ${collabTarget.name}.`
          );
          return;
        }
        Promise.all(
          toAdd.map((t, idx) =>
            addTrackToCollabPlaylist({
              user,
              collabId: playlistId,
              track: t,
              order: baseOrder + idx,
            })
          )
        )
          .then(() => {
            const notes: string[] = [];
            if (skippedCount > 0) notes.push(`${skippedCount} duplicate${skippedCount === 1 ? '' : 's'} skipped`);
            if (skippedLocalCount > 0) notes.push(`${skippedLocalCount} local/unplayable skipped`);
            showToast(
              notes.length > 0
                ? `Added ${toAdd.length} ${toAdd.length === 1 ? 'song' : 'songs'} to ${collabTarget.name} (${notes.join(', ')}).`
                : `Added ${toAdd.length} ${toAdd.length === 1 ? 'song' : 'songs'} to ${collabTarget.name}.`
            );
          })
          .catch(() => showToast('Could not add songs to shared playlist.'));
        return;
      }

      const lookup = new Map<string, Track>(trackById);
      for (const t of incomingTracks) {
        if (!lookup.has(t.id)) lookup.set(t.id, t);
      }

      const targetPl = playlistsRef.current.find((p) => p.id === playlistId);
      if (!targetPl) {
        showToast('Playlist no longer exists.');
        return;
      }

      const merged = mergeUniqueTrackIds(
        targetPl.trackIds,
        incomingTracks.map((t) => t.id),
        lookup
      );
      const cappedIds = merged.mergedIds.slice(0, BLUEPRINT_LIMITS.playlistTrackIdsMax);
      const addedCount = Math.max(0, cappedIds.length - targetPl.trackIds.length);
      const skippedCount = merged.skippedCount;
      const targetName = targetPl.name;

      if (addedCount > 0) {
        const updatedAt = new Date().toISOString().slice(0, 10);
        setPlaylists((prev) =>
          prev.map((pl) => {
            if (pl.id !== playlistId) return pl;
            return {
              ...pl,
              trackIds: cappedIds,
              updatedAt,
            };
          })
        );
      }

      if (addedCount === 0) {
        showToast(`All selected songs are already in ${targetName}.`);
      } else if (skippedCount > 0) {
        showToast(
          `Added ${addedCount} ${addedCount === 1 ? 'song' : 'songs'} to ${targetName} (${skippedCount} skipped as duplicates).`
        );
      } else {
        showToast(
          `Added ${addedCount} ${addedCount === 1 ? 'song' : 'songs'} to ${targetName}.`
        );
      }
    },
    [collabPlaylists, collabTracksById, handleAddOnlineTracks, trackById, showToast, user]
  );

  const handleRemovePlaylistTrack = useCallback((playlistId: string, trackId: string) => {
    const collabTarget = collabPlaylists.find((c) => c.collabId === playlistId);
    if (collabTarget) {
      void removeTrackFromCollabPlaylist({ collabId: playlistId, trackId })
        .then(() => showToast('Removed from shared playlist.'))
        .catch(() => showToast('Only the sender or owner can remove this song.'));
      return;
    }
    const targetPl = playlistsRef.current.find((p) => p.id === playlistId);
    if (!targetPl) return;
    const { nextTrackIds, removedIndex } = removeTrackAtIndex(targetPl.trackIds, trackId);
    if (removedIndex === -1) return;

    const removedTitle = trackByIdRef.current.get(trackId)?.title ?? 'Track';
    const updatedAt = new Date().toISOString().slice(0, 10);
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId
          ? { ...pl, trackIds: nextTrackIds, updatedAt }
          : pl
      )
    );
    showToast(`Removed "${removedTitle}".`, {
      label: 'Undo',
      onClick: () => {
        setPlaylists((prev) =>
          prev.map((pl) =>
            pl.id === playlistId
              ? {
                  ...pl,
                  trackIds: restoreTrackAtIndex(pl.trackIds, trackId, removedIndex),
                  updatedAt: new Date().toISOString().slice(0, 10),
                }
              : pl
          )
        );
      },
    });
  }, [collabPlaylists, showToast]);

  const handleDuplicatePlaylist = useCallback(
    (playlistId: string) => {
      const source = playlistsRef.current.find((p) => p.id === playlistId);
      if (!source) return;
      const copy = duplicatePlaylistRecord(
        source,
        playlistsRef.current,
        trackByIdRef.current,
        new Date().toISOString().slice(0, 10)
      );
      setPlaylists((prev) => [copy, ...prev]);
      navigate({ view: 'playlist', playlistId: copy.id });
      showToast(`Duplicated as "${copy.name}".`);
    },
    [navigate, showToast]
  );

  const handleSortPlaylist = useCallback(
    (playlistId: string, sortBy: PlaylistSortKey, direction: PlaylistSortDirection = 'asc') => {
      const target = playlistsRef.current.find((p) => p.id === playlistId);
      if (!target) return;
      const sortedIds = sortPlaylistTrackIds(
        target.trackIds,
        trackByIdRef.current,
        sortBy,
        direction
      );
      const updatedAt = new Date().toISOString().slice(0, 10);
      setPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === playlistId ? { ...pl, trackIds: sortedIds, updatedAt } : pl
        )
      );
      const label =
        sortBy === 'duration'
          ? direction === 'desc'
            ? 'longest first'
            : 'shortest first'
          : sortBy === 'year'
            ? 'newest first'
            : sortBy === 'plays'
              ? 'most played'
              : sortBy;
      showToast(`Sorted "${target.name}" by ${label}.`);
    },
    [showToast]
  );

  const handleRepairPlaylist = useCallback(
    (playlistId: string) => {
      const target = playlistsRef.current.find((p) => p.id === playlistId);
      if (!target) return;
      const result = sanitizeAndRepairPlaylist(
        target,
        trackByIdRef.current,
        new Date().toISOString().slice(0, 10)
      );
      if (!result.changed) {
        showToast(`"${target.name}" is already clean.`);
        return;
      }
      setPlaylists((prev) =>
        prev.map((pl) => (pl.id === playlistId ? result.playlist : pl))
      );
      const parts: string[] = [];
      if (result.removedDuplicates > 0) parts.push(`${result.removedDuplicates} duplicate${result.removedDuplicates === 1 ? '' : 's'}`);
      if (result.removedDangling > 0) parts.push(`${result.removedDangling} missing ref${result.removedDangling === 1 ? '' : 's'}`);
      if (result.trimmedOverflow > 0) parts.push(`${result.trimmedOverflow} overflow`);
      showToast(
        parts.length > 0
          ? `Cleaned "${target.name}" (removed ${parts.join(', ')}).`
          : `Cleaned "${target.name}".`
      );
    },
    [showToast]
  );

  const handleRepairAllPlaylists = useCallback(() => {
    const today = new Date().toISOString().slice(0, 10);
    let repairedCount = 0;
    let totalRemoved = 0;
    const next = playlistsRef.current.map((pl) => {
      const res = sanitizeAndRepairPlaylist(pl, trackByIdRef.current, today);
      if (!res.changed) return pl;
      repairedCount += 1;
      totalRemoved += res.removedDuplicates + res.removedDangling + res.trimmedOverflow;
      return res.playlist;
    });
    if (repairedCount === 0) {
      showToast('All playlists are already clean.');
      return;
    }
    setPlaylists(next);
    showToast(
      `Repaired ${repairedCount} playlist${repairedCount === 1 ? '' : 's'} (${totalRemoved} issues removed).`
    );
  }, [showToast]);

  const handleRemovePlaylistDuplicates = useCallback(
    (playlistId: string) => {
      const collabTarget = collabPlaylists.find((c) => c.collabId === playlistId);
      if (collabTarget) {
        const docs = collabTracksById[playlistId] ?? [];
        const docIds = docs.map((d) => d.trackId);
        const { cleanedIds, removedCount } = removeDuplicateTrackIds(docIds, trackById);
        if (removedCount === 0) {
          showToast('No duplicate tracks found.');
          return;
        }
        const keptSet = new Set(cleanedIds);
        const dupDocs = docs.filter((d) => !keptSet.has(d.trackId));
        const removable = dupDocs.filter((d) =>
          canMemberRemoveCollabTrack({
            ownerId: collabTarget.ownerId,
            addedByUid: d.addedByUid,
            userUid: user?.uid,
          })
        );
        if (removable.length === 0) {
          showToast('Only the playlist owner or contributor can remove these duplicates.');
          return;
        }
        void Promise.all(
          removable.map((d) =>
            removeTrackFromCollabPlaylist({ collabId: playlistId, trackId: d.trackId })
          )
        )
          .then(() =>
            showToast(`Removed ${removable.length} duplicate${removable.length === 1 ? '' : 's'}.`)
          )
          .catch(() => showToast('Could not remove duplicates from shared playlist.'));
        return;
      }

      const target = playlists.find((pl) => pl.id === playlistId);
      if (!target) return;
      const originalIds = target.trackIds;
      const { cleanedIds, removedCount } = removeDuplicateTrackIds(originalIds, trackById);
      if (removedCount === 0) {
        showToast('No duplicate tracks found.');
        return;
      }
      setPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === playlistId
            ? { ...pl, trackIds: cleanedIds, updatedAt: new Date().toISOString().slice(0, 10) }
            : pl
        )
      );
      showToast(`Removed ${removedCount} duplicate${removedCount === 1 ? '' : 's'}.`, {
        label: 'Undo',
        onClick: () => {
          setPlaylists((prev) =>
            prev.map((pl) => (pl.id === playlistId ? { ...pl, trackIds: originalIds } : pl))
          );
        },
      });
    },
    [collabPlaylists, collabTracksById, playlists, trackById, showToast, user?.uid]
  );

  const requestDeletePlaylist = useCallback(
    (playlistId: string) => {
      const target = combinedPlaylistsRef.current.find((p) => p.id === playlistId);
      if (target) setDeletePlaylistTarget(target);
    },
    []
  );

  const handleDeletePlaylist = useCallback(
    (playlistId: string) => {
      const collabTarget = collabPlaylists.find((c) => c.collabId === playlistId);
      if (collabTarget) {
        if (!user) return;
        const owner = isCollabOwner(collabTarget, user.uid);
        if (owner) {
          const tIds = (collabTracksById[collabTarget.collabId] ?? []).map((t) => t.trackId);
          void deleteCollabPlaylistCompletely({ collab: collabTarget, trackIds: tIds })
            .then(() => {
              setCollabPlaylists((prev) => prev.filter((c) => c.collabId !== collabTarget.collabId));
              if (currentRoute.view === 'playlist' && currentRoute.playlistId === collabTarget.collabId) {
                navigate({ view: 'home' });
              }
              showToast(`Deleted "${collabTarget.name}".`);
            })
            .catch(() => showToast('Could not delete shared playlist.'));
        } else {
          void leaveCollabPlaylist({ uid: user.uid, collabId: collabTarget.collabId })
            .then(() => {
              setCollabPlaylists((prev) => prev.filter((c) => c.collabId !== collabTarget.collabId));
              if (currentRoute.view === 'playlist' && currentRoute.playlistId === collabTarget.collabId) {
                navigate({ view: 'home' });
              }
              showToast(`Left "${collabTarget.name}".`);
            })
            .catch(() => showToast('Could not leave shared playlist.'));
        }
        return;
      }

      const targetIndex = playlists.findIndex((p) => p.id === playlistId);
      if (targetIndex < 0) return;
      const target = playlists[targetIndex];
      setPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
      deletedCloudPlaylistIdsRef.current.add(playlistId);
      if (user && user.emailVerified && !effectiveOffline) {
        void deleteCloudPlaylist(user.uid, playlistId).catch(() => {});
      }
      if (currentRoute.view === 'playlist' && currentRoute.playlistId === playlistId) {
        navigate({ view: 'home' });
      }
      showToast(`Removed "${target.name}"`, {
        label: 'Undo',
        onClick: () => {
          deletedCloudPlaylistIdsRef.current.delete(playlistId);
          setPlaylists((prev) => {
            if (prev.some((p) => p.id === target.id)) return prev;
            const copy = [...prev];
            copy.splice(Math.min(targetIndex, copy.length), 0, target);
            return copy;
          });
        },
      });
    },
    [collabPlaylists, collabTracksById, playlists, currentRoute, navigate, showToast, user, effectiveOffline]
  );

  const handleExportCsv = useCallback((playlist: Playlist) => {
    const csv = musicService.exportPlaylistCsv(playlist, tracksRef.current);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${playlist.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported "${playlist.name}.csv".`);
  }, [showToast]);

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

  const createShareLinkForPlaylist = useCallback(
    async (playlist: Playlist, orderedTracks: Track[], authorName?: string) => {
      if (orderedTracks.length === 0) {
        setSharePlaylistError('Add at least one track before sharing.');
        return;
      }
      setSharePlaylistLoading(true);
      setSharePlaylistError(null);
      const shareOrigin = getApiBaseUrl() || window.location.origin;
      const requestBody = playlistToShareRequest(playlist, orderedTracks, authorName);
      try {
        if (!shouldPreferDirectKeylessApi()) {
          try {
            const resp = await fetch(resolveApiUrl('/api/playlists/share'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(requestBody),
            });
            if (isJsonApiResponse(resp)) {
              const body = (await resp.json().catch(() => null)) as
                | { shareId?: string; error?: string }
                | null;
              if (body?.shareId) {
                setSharePlaylistUrl(buildSharedPlaylistUrl(shareOrigin, body.shareId));
                return;
              }
            }
          } catch {
            // Fall through to self-contained share link when API backend is unavailable
          }
        }
        const inline = buildInlineSharedPlaylistUrl(shareOrigin, requestBody);
        if (inline.url) {
          setSharePlaylistUrl(inline.url);
          return;
        }
        if (inline.tooLarge) {
          throw new Error(
            'This playlist is too large for a direct link right now. Publish it to Mini Community or share fewer tracks.'
          );
        }
        throw new Error('Could not generate a share link for this playlist.');
      } catch (err) {
        setSharePlaylistError(formatShareErrorMessage(err, 'playlist'));
      } finally {
        setSharePlaylistLoading(false);
      }
    },
    []
  );

  const handleOpenSharePlaylist = useCallback(
    (playlist: Playlist, orderedTracks: Track[]) => {
      const defaultAuthor = sharePlaylistAuthor || partyDisplayName || user?.displayName || '';
      if (defaultAuthor && !sharePlaylistAuthor) setSharePlaylistAuthor(defaultAuthor);
      setSharePlaylistTarget({ playlist, tracks: orderedTracks });
      setSharePlaylistUrl(null);
      setSharePlaylistError(null);
      void createShareLinkForPlaylist(playlist, orderedTracks, defaultAuthor);
    },
    [createShareLinkForPlaylist, partyDisplayName, sharePlaylistAuthor, user?.displayName]
  );

  const handleSaveSharedPlaylist = useCallback(
    (shared: SharedPlaylistPayload, autoPlay = false) => {
      const { playlist, newTracks } = materializeSharedPlaylist(shared, tracksRef.current);
      if (newTracks.length > 0) {
        setTracks((prev) => {
          const seen = new Set(prev.map((t) => t.id));
          const toAdd = newTracks.filter((t) => !seen.has(t.id));
          return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
        });
      }
      setPlaylists((prev) => [playlist, ...prev]);
      setIncomingSharedState({ open: false, shared: null, loading: false, error: null });
      clearSharedPlaylistQueryParam();
      navigate({ view: 'playlist', playlistId: playlist.id });

      if (autoPlay) {
        const mergedMap = new Map(tracksRef.current.map((t) => [t.id, t]));
        for (const t of newTracks) mergedMap.set(t.id, t);
        const playable = playlist.trackIds
          .map((id) => mergedMap.get(id))
          .filter((t): t is Track => Boolean(t && t.playable));
        if (playable[0]) {
          playTrack(playable[0], playable, playlist.name);
        } else {
          showToast(`Saved "${playlist.name}". Click Auto-Match to find online streams.`);
        }
        return;
      }

      showToast(`Saved shared playlist "${playlist.name}" (${playlist.trackIds.length} tracks).`);
    },
    [clearSharedPlaylistQueryParam, navigate, playTrack, showToast]
  );

  const createShareLinkForTrack = useCallback(
    async (track: Track, authorName?: string) => {
      const requestBody = trackToShareRequest(track, authorName);
      if (!requestBody) {
        setShareTrackError('This track cannot be shared.');
        return;
      }
      setShareTrackLoading(true);
      setShareTrackError(null);
      const shareOrigin = getApiBaseUrl() || window.location.origin;
      try {
        if (!shouldPreferDirectKeylessApi()) {
          try {
            const resp = await fetch(resolveApiUrl('/api/tracks/share'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(requestBody),
            });
            if (isJsonApiResponse(resp)) {
              const body = (await resp.json().catch(() => null)) as
                | { shareId?: string; error?: string }
                | null;
              if (body?.shareId) {
                setShareTrackUrl(buildSharedTrackUrl(shareOrigin, body.shareId));
                return;
              }
            }
          } catch {
            // Fall through to self-contained share link when API backend is unavailable
          }
        }
        const inlineUrl = buildInlineSharedTrackUrl(shareOrigin, requestBody);
        if (inlineUrl) {
          setShareTrackUrl(inlineUrl);
          return;
        }
        throw new Error('Could not generate a share link for this track.');
      } catch (err) {
        setShareTrackError(formatShareErrorMessage(err, 'track'));
      } finally {
        setShareTrackLoading(false);
      }
    },
    []
  );

  const handleOpenShareTrack = useCallback(
    (track: Track) => {
      const defaultAuthor = sharePlaylistAuthor || partyDisplayName || user?.displayName || '';
      if (defaultAuthor && !sharePlaylistAuthor) setSharePlaylistAuthor(defaultAuthor);
      setShareTrackTarget(track);
      setShareTrackUrl(null);
      setShareTrackError(null);
      void createShareLinkForTrack(track, defaultAuthor);
    },
    [createShareLinkForTrack, partyDisplayName, sharePlaylistAuthor, user?.displayName]
  );

  const ensureSharedTrackInCatalog = useCallback((shared: SharedTrackPayload): Track => {
    const { track, isNew } = materializeSharedTrack(shared, tracksRef.current);
    if (isNew) {
      setTracks((prev) => (prev.some((t) => t.id === track.id) ? prev : [...prev, track]));
    }
    return track;
  }, []);

  const handlePlaySharedTrack = useCallback(
    (shared: SharedTrackPayload) => {
      const track = ensureSharedTrackInCatalog(shared);
      setIncomingSharedTrackState({ open: false, shared: null, loading: false, error: null });
      clearSharedTrackQueryParam();
      playTrack(track, [track], 'Shared Song');
    },
    [clearSharedTrackQueryParam, ensureSharedTrackInCatalog, playTrack]
  );

  const handleQueueSharedTrack = useCallback(
    (shared: SharedTrackPayload) => {
      const track = ensureSharedTrackInCatalog(shared);
      if (!track.playable) {
        showToast(`Saved "${track.title}" metadata — link a playable source in Library.`);
        return;
      }
      if (!currentTrackIdRef.current) {
        playTrack(track, [track], 'Shared Song');
        return;
      }
      setQueueIds((prev) => {
        const filtered = prev.filter((id) => id !== track.id);
        const curId = currentTrackIdRef.current;
        const curIdx = curId ? filtered.indexOf(curId) : -1;
        if (curIdx >= 0) {
          return [...filtered.slice(0, curIdx + 1), track.id, ...filtered.slice(curIdx + 1)];
        }
        return [track.id, ...filtered];
      });
      showToast(`Queued "${track.title}" to play next.`);
    },
    [ensureSharedTrackInCatalog, playTrack, showToast]
  );

  const handleToggleLikeSharedTrack = useCallback(
    (shared: SharedTrackPayload) => {
      const track = ensureSharedTrackInCatalog(shared);
      setLikedTrackIds((prev) => {
        const next = new Set(prev);
        if (next.has(track.id)) {
          next.delete(track.id);
          showToast(`Removed "${track.title}" from Liked Songs.`);
        } else {
          next.add(track.id);
          showToast(`Saved "${track.title}" to Liked Songs.`);
        }
        return next;
      });
    },
    [ensureSharedTrackInCatalog, showToast]
  );

  const handleAddSharedTrackToPlaylist = useCallback(
    (shared: SharedTrackPayload, playlistId: string) => {
      const track = ensureSharedTrackInCatalog(shared);
      const collabTarget = collabPlaylists.find((c) => c.collabId === playlistId);
      if (collabTarget && user) {
        const existingTracks = collabTracksById[playlistId] ?? [];
        const incomingCore = getCoreTrackKey(track);
        const alreadyInCollab = existingTracks.some(
          (t) =>
            t.trackId === track.id ||
            (incomingCore &&
              incomingCore !== '::' &&
              getCoreTrackKey({ title: t.title, artist: t.artist }) === incomingCore)
        );
        if (alreadyInCollab) {
          showToast(`Already in ${collabTarget.name}.`);
          return;
        }
        void addTrackToCollabPlaylist({
          user,
          collabId: playlistId,
          track,
          order: Date.now(),
        })
          .then(() => showToast(`Added "${track.title}" to "${collabTarget.name}".`))
          .catch(() => showToast('Could not add song to shared playlist.'));
        return;
      }

      const targetName = combinedPlaylistsRef.current.find((p) => p.id === playlistId)?.name ?? 'playlist';
      setPlaylists((prev) =>
        prev.map((pl) => {
          if (pl.id !== playlistId) return pl;
          if (pl.trackIds.includes(track.id)) return pl;
          return {
            ...pl,
            trackIds: [...pl.trackIds, track.id],
            updatedAt: new Date().toISOString().slice(0, 10),
          };
        })
      );
      showToast(`Added "${track.title}" to "${targetName}".`);
    },
    [collabPlaylists, collabTracksById, ensureSharedTrackInCatalog, showToast, user]
  );

  const handleStartPartyWithPlaylistTarget = useCallback(
    async (playlist: Playlist, orderedTracks: Track[], label?: string) => {
      let working = orderedTracks;
      const unmatched = working.filter((t) => !t.playable && t.source === 'imported');
      if (unmatched.length > 0 && !effectiveOffline) {
        try {
          const summary = await autoMatchUnmatchedTracks(unmatched.slice(0, 20), tracksRef.current);
          if (summary.matches.length > 0) {
            const matchMap = new Map(summary.matches.map((m) => [m.unmatchedId, m.matchedTrack]));
            working = working.map((t) => {
              const hit = matchMap.get(t.id);
              return hit ? musicService.linkUnmatchedTrack(t, { mode: 'audius', matchedTrack: hit }) : t;
            });
          }
        } catch {
          // Continue with already-playable tracks
        }
      }
      handleAddOnlineTracks(working.filter((t) => t.playable));
      const ptList = working
        .map((t) => trackToPartyTrack(t))
        .filter((pt): pt is PartyTrack => Boolean(pt))
        .slice(0, 50);

      if (ptList.length === 0) {
        showToast('No playable online tracks in that playlist yet.');
        return;
      }

      setSharePlaylistTarget(null);
      setIncomingSharedState({ open: false, shared: null, loading: false, error: null });
      clearSharedPlaylistQueryParam();

      if (partyRoomRef.current) {
        partyClient.sendQueueBatch(ptList, 'play_now', label || playlist.name);
        setPartyOpen(true);
        showToast(`Loaded "${label || playlist.name}" into your listening party.`);
        return;
      }

      const safeName = partyDisplayName.trim() || user?.displayName || 'Host';
      savePartyDisplayName(safeName);
      setPartyDisplayName(safeName);
      const [first, ...rest] = ptList;
      partyClient.createRoom({
        displayName: safeName,
        roomName: label || playlist.name,
        hostOnly: false,
        initialTrack: first,
        initialQueue: rest,
        positionSec: 0,
        isPlaying: true,
        playbackRate,
      });
      setPartyOpen(true);
    },
    [clearSharedPlaylistQueryParam, effectiveOffline, handleAddOnlineTracks, partyDisplayName, playbackRate, showToast, user?.displayName]
  );

  const handleCheckPlaylistUpdates = useCallback(
    async (playlistId: string, silent = false) => {
      if (syncingPlaylistIdsRef.current.has(playlistId) || effectiveOffline) return;
      const target = playlistsRef.current.find((p) => p.id === playlistId);
      if (!target || !isSpotifyPlaylistSourceUrl(target.sourceUrl)) {
        if (!silent) showToast('This playlist has no Spotify source link to sync.');
        return;
      }

      syncingPlaylistIdsRef.current.add(playlistId);
      setSyncingPlaylistId(playlistId);
      try {
        const byId = new Map(tracksRef.current.map((t) => [t.id, t]));
        const existingTracks = target.trackIds
          .map((id) => byId.get(id))
          .filter((t): t is Track => Boolean(t));
        const res = await checkSpotifyPlaylistUpdates(target.sourceUrl!, existingTracks, tracksRef.current);
        if (res.error) {
          playlistSyncBackoffRef.current.set(playlistId, Date.now());
          if (!silent) showToast(res.error);
          return;
        }
        playlistSyncBackoffRef.current.delete(playlistId);

        let addedTrackIds: string[] = [];
        const spotifyMetaEnrich = new Map<string, { spotifyUri?: string; isrc?: string }>();
        if (res.preview && res.addedRows.length > 0) {
          for (const item of res.preview.results) {
            if (item.matchedTrack && (item.row.trackUri || item.row.isrc)) {
              spotifyMetaEnrich.set(item.matchedTrack.id, {
                spotifyUri: item.row.trackUri || undefined,
                isrc: item.row.isrc || undefined,
              });
            }
          }
          const existingIds = new Set(tracksRef.current.map((t) => t.id));
          const additions = res.matchedNewTracks.filter((t) => !existingIds.has(t.id));
          const baseTracks = additions.length > 0 ? [...tracksRef.current, ...additions] : tracksRef.current;
          const materialized = musicService.materializeImport(res.preview, baseTracks);
          const allNewTracks = [...additions, ...materialized.newTracks];
          if (allNewTracks.length > 0 || spotifyMetaEnrich.size > 0) {
            setTracks((prev) => {
              const seen = new Set(prev.map((t) => t.id));
              let changed = false;
              const enriched = prev.map((t) => {
                const meta = spotifyMetaEnrich.get(t.id);
                if (!meta) return t;
                const nextUri = t.spotifyUri || meta.spotifyUri;
                const nextIsrc = t.isrc || meta.isrc;
                if (nextUri === t.spotifyUri && nextIsrc === t.isrc) return t;
                changed = true;
                return { ...t, spotifyUri: nextUri, isrc: nextIsrc };
              });
              const append = allNewTracks
                .filter((t) => !seen.has(t.id))
                .map((t) => {
                  const meta = spotifyMetaEnrich.get(t.id);
                  if (!meta) return t;
                  return {
                    ...t,
                    spotifyUri: t.spotifyUri || meta.spotifyUri,
                    isrc: t.isrc || meta.isrc,
                  };
                });
              if (append.length > 0) {
                return [...enriched, ...append];
              }
              return changed ? enriched : prev;
            });
          }
          addedTrackIds = materialized.playlist.trackIds;
        }

        const existingTrackIdSet = new Set(target.trackIds);
        const trulyAddedCount = addedTrackIds.filter((id) => !existingTrackIdSet.has(id)).length;

        // Guard against the playlist being deleted while sync was in flight
        if (!playlistsRef.current.some((p) => p.id === playlistId)) return;

        setPlaylists((prev) =>
          prev.map((pl) => {
            if (pl.id !== playlistId) return pl;
            const nextTrackIds =
              addedTrackIds.length > 0
                ? mergeSyncedPlaylistTracks(pl.trackIds, addedTrackIds)
                : pl.trackIds;
            const shouldBackfillCover =
              !pl.artwork.imageUrl && pl.useAutoCollage !== false && Boolean(res.coverUrl);
            return {
              ...pl,
              trackIds: nextTrackIds,
              lastSyncedAt: res.checkedAt,
              updatedAt:
                trulyAddedCount > 0 ? new Date().toISOString().slice(0, 10) : pl.updatedAt,
              artwork: shouldBackfillCover
                ? { ...pl.artwork, imageUrl: res.coverUrl }
                : pl.artwork,
            };
          })
        );

        const preservedNote =
          res.preservedLocalCount > 0
            ? ` · kept ${res.preservedLocalCount} of your added ${res.preservedLocalCount === 1 ? 'song' : 'songs'}`
            : '';
        if (trulyAddedCount > 0) {
          showToast(
            `Synced "${target.name}" — added ${trulyAddedCount} new ${trulyAddedCount === 1 ? 'track' : 'tracks'}${preservedNote}.`
          );
        } else if (!silent) {
          showToast(`"${target.name}" is up to date${preservedNote}.`);
        }
      } finally {
        syncingPlaylistIdsRef.current.delete(playlistId);
        setSyncingPlaylistId((prev) => {
          if (prev !== playlistId) return prev;
          const nextIter = syncingPlaylistIdsRef.current.values().next();
          return nextIter.done ? null : nextIter.value;
        });
      }
    },
    [effectiveOffline, showToast]
  );

  const handleLinkPlaylistSourceUrl = useCallback(
    (playlistId: string, rawUrl: string): boolean => {
      const parsed = parseSpotifyUrl(rawUrl);
      if (!parsed || parsed.kind !== 'playlist') {
        showToast('Paste a valid Spotify playlist link (https://open.spotify.com/playlist/...).');
        return false;
      }
      setPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === playlistId
            ? {
                ...pl,
                sourceUrl: parsed.canonicalUrl,
                autoSync: true,
                lastSyncedAt: undefined,
              }
            : pl
        )
      );
      playlistsRef.current = playlistsRef.current.map((pl) =>
        pl.id === playlistId
          ? { ...pl, sourceUrl: parsed.canonicalUrl, autoSync: true, lastSyncedAt: undefined }
          : pl
      );
      void handleCheckPlaylistUpdates(playlistId, false);
      return true;
    },
    [handleCheckPlaylistUpdates, showToast]
  );

  const handleTogglePlaylistAutoSync = useCallback(
    (playlistId: string, enabled: boolean) => {
      setPlaylists((prev) =>
        prev.map((pl) => (pl.id === playlistId ? { ...pl, autoSync: enabled } : pl))
      );
      showToast(enabled ? 'Spotify playlist auto-sync enabled.' : 'Spotify playlist auto-sync paused.');
    },
    [showToast]
  );

  useEffect(() => {
    if (!hydrated || effectiveOffline || settings.playlistSyncIntervalMin <= 0) return;
    const runDueCheck = () => {
      if (syncingPlaylistIdsRef.current.size > 0) return;
      const nowMs = Date.now();
      const due = playlistsRef.current.find(
        (pl) =>
          pl.origin === 'spotify_link' &&
          !shouldBackoffPlaylistSync(playlistSyncBackoffRef.current.get(pl.id), nowMs) &&
          isPlaylistDueForSync(pl, nowMs, settings.playlistSyncIntervalMin)
      );
      if (due) {
        void handleCheckPlaylistUpdates(due.id, true);
      }
    };
    const initialTimer = window.setTimeout(runDueCheck, 6000);
    const interval = window.setInterval(runDueCheck, 60_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [hydrated, effectiveOffline, settings.playlistSyncIntervalMin, handleCheckPlaylistUpdates]);

  // Automatically recheck a Spotify-imported playlist shortly after opening it
  // if its last check is older than the open-recheck cooldown (2 min).
  useEffect(() => {
    if (!hydrated || effectiveOffline || currentRoute.view !== 'playlist') return;
    const target = playlistsRef.current.find((p) => p.id === currentRoute.playlistId);
    if (!target) return;
    const nowMs = Date.now();
    if (shouldBackoffPlaylistSync(playlistSyncBackoffRef.current.get(target.id), nowMs)) return;
    if (!isPlaylistDueForOpenRecheck(target, nowMs)) return;
    const lastAttempt = lastOpenSyncCheckRef.current.get(target.id) ?? 0;
    if (nowMs - lastAttempt < 120_000) return;
    lastOpenSyncCheckRef.current.set(target.id, nowMs);
    const timer = window.setTimeout(() => {
      void handleCheckPlaylistUpdates(target.id, true);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [hydrated, effectiveOffline, currentRoute, handleCheckPlaylistUpdates]);

  const handleImportLocalFiles = useCallback(
    async (
      files: Array<File & { relativeFolder?: string }>,
      options?: {
        targetPlaylistId?: string;
        like?: boolean;
        navigateTo?: 'offline' | 'local' | 'none';
      }
    ) => {
      const classified = classifyImportFiles(files, tracks);
      if (classified.csvFiles.length > 0 && classified.accepted.length === 0) {
        setPendingCsvFile(classified.csvFiles[0]);
        setImportModalTab('csv');
        return;
      }

      const fresh = classified.accepted.filter((s) => !s.isDuplicate);
      if (fresh.length === 0) {
        if (classified.duplicateCount > 0) {
          showToast(
            `${classified.duplicateCount === 1 ? 'That song is' : `All ${classified.duplicateCount} songs are`} already in your library.`
          );
        } else if (classified.oversizedCount > 0) {
          showToast('Selected audio files exceed the 200 MB per-file limit.');
        } else {
          showToast('No supported audio files found (MP3, FLAC, WAV, M4A, OGG, Opus).');
        }
        return;
      }

      const importedTracks: Track[] = [];
      let offlineSavedCount = 0;
      for (let i = 0; i < fresh.length; i += 1) {
        const item = fresh[i];
        const baseTrack = buildLocalTrackFromFile(item, i);
        try {
          const saved = await saveLocalFileOffline(baseTrack, item.file);
          importedTracks.push(saved);
          offlineSavedCount += 1;
        } catch {
          const blobUrl = URL.createObjectURL(item.file);
          importedTracks.push({
            ...baseTrack,
            blobUrl,
            offlineCached: false,
          });
        }
      }

      setTracks((prev) => [...importedTracks, ...prev]);

      const importedIds = importedTracks.map((t) => t.id);
      if (options?.targetPlaylistId) {
        const targetId = options.targetPlaylistId;
        setPlaylists((prev) =>
          prev.map((pl) => {
            if (pl.id !== targetId) return pl;
            const existingSet = new Set(pl.trackIds);
            const additions = importedIds.filter((id) => !existingSet.has(id));
            if (additions.length === 0) return pl;
            return {
              ...pl,
              trackIds: [...pl.trackIds, ...additions],
              updatedAt: new Date().toISOString().slice(0, 10),
            };
          })
        );
      }

      if (options?.like) {
        setLikedTrackIds((prev) => {
          const next = new Set(prev);
          for (const id of importedIds) next.add(id);
          return next;
        });
      }

      const navTarget = options?.navigateTo ?? 'offline';
      if (navTarget === 'offline') {
        navigate({ view: 'library', sourceFilter: 'offline' });
      } else if (navTarget === 'local') {
        navigate({ view: 'library', sourceFilter: 'local' });
      }

      const playlistName = options?.targetPlaylistId
        ? playlists.find((p) => p.id === options.targetPlaylistId)?.name
        : undefined;
      const parts: string[] = [];
      if (playlistName) {
        parts.push(
          `Added ${importedTracks.length} ${importedTracks.length === 1 ? 'song' : 'songs'} to "${playlistName}"`
        );
      } else if (options?.like) {
        parts.push(
          `Added & liked ${importedTracks.length} ${importedTracks.length === 1 ? 'song' : 'songs'}`
        );
      } else if (offlineSavedCount === importedTracks.length) {
        parts.push(
          `Saved ${importedTracks.length} ${importedTracks.length === 1 ? 'song' : 'songs'} offline`
        );
      } else {
        parts.push(
          `Added ${importedTracks.length} local ${importedTracks.length === 1 ? 'song' : 'songs'}`
        );
      }
      if (classified.duplicateCount > 0) {
        parts.push(
          `${classified.duplicateCount} duplicate${classified.duplicateCount === 1 ? '' : 's'} skipped`
        );
      }
      if (classified.truncatedCount > 0) {
        parts.push(`${classified.truncatedCount} over batch cap`);
      }
      if (classified.csvFiles.length > 0) {
        setPendingCsvFile(classified.csvFiles[0]);
        setImportModalTab('csv');
        parts.push('opened CSV importer');
      }
      showToast(`${parts.join(' · ')}.`);
    },
    [tracks, playlists, navigate, showToast]
  );

  const handleImportLocalFilesRef = useRef(handleImportLocalFiles);
  handleImportLocalFilesRef.current = handleImportLocalFiles;

  useEffect(() => {
    const inferHint = (dt: DataTransfer | null): 'audio' | 'csv' | 'mixed' => {
      if (!dt?.items || dt.items.length === 0) return 'audio';
      let hasCsv = false;
      let hasOther = false;
      for (let i = 0; i < dt.items.length; i += 1) {
        const item = dt.items[i];
        if (item.kind !== 'file') continue;
        const mime = (item.type || '').toLowerCase();
        if (mime === 'text/csv' || mime === 'application/vnd.ms-excel') {
          hasCsv = true;
        } else {
          hasOther = true;
        }
      }
      if (hasCsv && !hasOther) return 'csv';
      if (hasCsv && hasOther) return 'mixed';
      return 'audio';
    };

    const resetOverlay = () => {
      globalDragDepthRef.current = 0;
      setGlobalDropState((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    };

    const onDragEnter = (e: DragEvent) => {
      if (!hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      globalDragDepthRef.current = nextDragDepth(globalDragDepthRef.current, 1);
      if (anyImportModalOpenRef.current) return;
      const hint = inferHint(e.dataTransfer);
      setGlobalDropState({ visible: true, hint });
    };

    const onDragOver = (e: DragEvent) => {
      if (!hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };

    const onDragLeave = (e: DragEvent) => {
      if (!hasDraggedFiles(e.dataTransfer)) return;
      globalDragDepthRef.current = nextDragDepth(globalDragDepthRef.current, -1);
      if (globalDragDepthRef.current === 0) {
        setGlobalDropState((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      }
    };

    const onDropCapture = () => {
      resetOverlay();
    };

    const onDrop = (e: DragEvent) => {
      if (!hasDraggedFiles(e.dataTransfer)) return;
      e.preventDefault();
      resetOverlay();
      if (anyImportModalOpenRef.current || !e.dataTransfer) return;
      void readDroppedDataTransferFiles(e.dataTransfer).then((droppedFiles) => {
        if (droppedFiles.length > 0) {
          void handleImportLocalFilesRef.current(droppedFiles, { navigateTo: 'offline' });
        }
      });
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDropCapture, true);
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragend', resetOverlay);
    window.addEventListener('blur', resetOverlay);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDropCapture, true);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('dragend', resetOverlay);
      window.removeEventListener('blur', resetOverlay);
    };
  }, []);

  const handleAddAudioUrlTrack = useCallback(
    (track: Track, targetPlaylistId?: string) => {
      setTracks((prev) => [track, ...prev]);
      if (targetPlaylistId) {
        setPlaylists((prev) =>
          prev.map((pl) =>
            pl.id === targetPlaylistId && !pl.trackIds.includes(track.id)
              ? {
                  ...pl,
                  trackIds: [...pl.trackIds, track.id],
                  updatedAt: new Date().toISOString().slice(0, 10),
                }
              : pl
          )
        );
        const plName = playlists.find((p) => p.id === targetPlaylistId)?.name ?? 'playlist';
        showToast(`Added "${track.title}" to ${plName}.`);
      } else {
        navigate({ view: 'library', sourceFilter: 'local' });
        showToast(`Added audio stream "${track.title}".`);
      }
    },
    [playlists, navigate, showToast]
  );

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

  const autoMatchRunningRef = useRef(false);
  autoMatchRunningRef.current = autoMatchProgress.running;

  const handleAutoMatchAll = useCallback(async (subset?: Track[]) => {
    if (autoMatchRunningRef.current) return;
    const allCurrentTracks = tracksRef.current;
    const unmatched = (subset ?? allCurrentTracks).filter((t) => !t.playable && t.source === 'imported');
    if (unmatched.length === 0) {
      showToast('All imported tracks are already matched.');
      return;
    }

    setAutoMatchProgress({ running: true, done: 0, total: unmatched.length });
    try {
      const summary = await autoMatchUnmatchedTracks(unmatched, allCurrentTracks, {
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
  }, [showToast]);

  const handleRemoveRecentTrack = useCallback(
    (trackId: string) => {
      const prevIds = recentIdsRef.current;
      const targetIndex = prevIds.indexOf(trackId);
      if (targetIndex < 0) return;
      const label = trackById.get(trackId)?.title ?? 'track';
      setRecentIds((prev) => removeTrackIdFromList(prev, trackId));
      showToast(`Removed "${label}" from Recent`, {
        label: 'Undo',
        onClick: () => {
          setRecentIds((prev) => {
            if (prev.includes(trackId)) return prev;
            const copy = [...prev];
            copy.splice(Math.min(targetIndex, copy.length), 0, trackId);
            return copy;
          });
        },
      });
    },
    [trackById, showToast]
  );

  const handleClearRecentTracks = useCallback(() => {
    const snapshot = [...recentIdsRef.current];
    if (snapshot.length === 0) return;
    setRecentIds([]);
    showToast(`Cleared ${snapshot.length} recent ${snapshot.length === 1 ? 'track' : 'tracks'}`, {
      label: 'Undo',
      onClick: () => setRecentIds(snapshot),
    });
  }, [showToast]);

  const handleClearFavorites = useCallback(() => {
    const snapshot = Array.from(likedIdsRef.current);
    if (snapshot.length === 0) return;
    setLikedTrackIds(new Set());
    showToast(`Removed ${snapshot.length} ${snapshot.length === 1 ? 'favorite' : 'favorites'}`, {
      label: 'Undo',
      onClick: () => setLikedTrackIds(new Set(snapshot)),
    });
  }, [showToast]);

  const handleRemoveUnmatchedTrack = useCallback(
    (trackId: string) => {
      const idsToRemove = new Set([trackId]);
      const result = removeIdsFromTracksAndPlaylists(tracksRef.current, playlistsRef.current, idsToRemove);
      if (result.removedTracks.length === 0) return;
      const label = result.removedTracks[0]?.title ?? 'track';
      setTracks(result.tracks);
      setPlaylists(result.playlists);
      showToast(`Removed "${label}"`, {
        label: 'Undo',
        onClick: () => {
          const restored = restoreRemovedTracksAndPlaylists(
            tracksRef.current,
            playlistsRef.current,
            result.removedTracks,
            result.removedFromPlaylists
          );
          setTracks(restored.tracks);
          setPlaylists(restored.playlists);
        },
      });
    },
    [showToast]
  );

  const handleClearUnmatchedTracks = useCallback(() => {
    const unmatchedIds = new Set(
      tracksRef.current.filter((t) => !t.playable && t.source === 'imported').map((t) => t.id)
    );
    if (unmatchedIds.size === 0) return;
    const result = removeIdsFromTracksAndPlaylists(tracksRef.current, playlistsRef.current, unmatchedIds);
    if (result.removedTracks.length === 0) return;
    setTracks(result.tracks);
    setPlaylists(result.playlists);
    showToast(
      `Removed ${result.removedTracks.length} unmatched ${result.removedTracks.length === 1 ? 'track' : 'tracks'}`,
      {
        label: 'Undo',
        onClick: () => {
          const restored = restoreRemovedTracksAndPlaylists(
            tracksRef.current,
            playlistsRef.current,
            result.removedTracks,
            result.removedFromPlaylists
          );
          setTracks(restored.tracks);
          setPlaylists(restored.playlists);
        },
      }
    );
  }, [showToast]);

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
      if (typeof patch.backgroundPlayback === 'boolean') {
        audioEngine.setBackgroundPlaybackEnabled(patch.backgroundPlayback);
      }
      return next;
    });
  };

  const handleUpdateCustomization = useCallback((patch: Partial<UiCustomization>) => {
    setCustomization((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUpdateMiniPlayerStyle = useCallback(
    (patch: Partial<UiCustomization['miniPlayer']>) => {
      setCustomization((prev) => ({
        ...prev,
        miniPlayer: { ...prev.miniPlayer, ...patch },
      }));
    },
    []
  );

  const handleApplyWorkspacePreset = useCallback(
    (preset: WorkspacePreset) => {
      setCustomization((prev) => ({
        ...prev,
        ...preset.patch,
        miniPlayer: preset.patch.miniPlayer
          ? { ...prev.miniPlayer, ...preset.patch.miniPlayer }
          : prev.miniPlayer,
        homeShelves: preset.patch.homeShelves
          ? preset.patch.homeShelves.map((s) => ({ ...s }))
          : prev.homeShelves,
      }));
      if (preset.theme || preset.glassAccent || preset.miniPlayerTheme) {
        setSettings((prev) => ({
          ...prev,
          ...(preset.theme ? { theme: preset.theme } : {}),
          ...(preset.glassAccent ? { glassAccent: preset.glassAccent } : {}),
          ...(preset.miniPlayerTheme ? { miniPlayerTheme: preset.miniPlayerTheme } : {}),
        }));
      }
      showToast(`Applied "${preset.label}" workspace preset.`);
    },
    [showToast]
  );

  const handleImportWorkspacePreset = useCallback(
    (payload: {
      theme?: ThemeMode;
      glassAccent?: GlassAccentId;
      miniPlayerTheme?: MiniPlayerThemeId;
      customization: UiCustomization;
      label?: string;
    }) => {
      setCustomization(payload.customization);
      if (payload.theme || payload.glassAccent || payload.miniPlayerTheme) {
        setSettings((prev) => ({
          ...prev,
          ...(payload.theme ? { theme: payload.theme } : {}),
          ...(payload.glassAccent ? { glassAccent: payload.glassAccent } : {}),
          ...(payload.miniPlayerTheme ? { miniPlayerTheme: payload.miniPlayerTheme } : {}),
        }));
      }
      showToast(
        payload.label
          ? `Applied “${payload.label}” version.`
          : 'Imported workspace preset.'
      );
    },
    [showToast]
  );

  const handleResetAppearance = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      theme: DEFAULT_THEME_MODE,
      glassAccent: DEFAULT_GLASS_ACCENT,
      miniPlayerTheme: DEFAULT_MINI_PLAYER_THEME,
    }));
    setCustomization((prev) => ({
      ...prev,
      accentMode: DEFAULT_CUSTOMIZATION.accentMode,
      customAccentHex: DEFAULT_CUSTOMIZATION.customAccentHex,
      fontPreset: DEFAULT_CUSTOMIZATION.fontPreset,
      fontScale: DEFAULT_CUSTOMIZATION.fontScale,
      cornerRadius: DEFAULT_CUSTOMIZATION.cornerRadius,
      surfaceDepth: DEFAULT_CUSTOMIZATION.surfaceDepth,
      artworkStyle: DEFAULT_CUSTOMIZATION.artworkStyle,
      ambientGlowIntensity: DEFAULT_CUSTOMIZATION.ambientGlowIntensity,
      glassBlurIntensity: DEFAULT_CUSTOMIZATION.glassBlurIntensity,
      reduceMotion: DEFAULT_CUSTOMIZATION.reduceMotion,
      showAmbientEdgeLine: DEFAULT_CUSTOMIZATION.showAmbientEdgeLine,
      miniPlayer: { ...DEFAULT_CUSTOMIZATION.miniPlayer },
    }));
    showToast('Appearance reset to default Obsidian look.');
  }, [showToast]);

  const handleResetAllCustomization = useCallback(() => {
    setSettings((prev) => ({
      ...prev,
      theme: DEFAULT_THEME_MODE,
      glassAccent: DEFAULT_GLASS_ACCENT,
      miniPlayerTheme: DEFAULT_MINI_PLAYER_THEME,
    }));
    setCustomization({
      ...DEFAULT_CUSTOMIZATION,
      miniPlayer: { ...DEFAULT_CUSTOMIZATION.miniPlayer },
      homeShelves: DEFAULT_CUSTOMIZATION.homeShelves.map((s) => ({ ...s })),
    });
    showToast('All appearance & layout settings reset to defaults.');
  }, [showToast]);

  const handleSetMiniPlayerClickThrough = useCallback(
    (enabled: boolean) => {
      setMiniPlayerClickThrough(enabled);
      if (enabled) {
        setMiniPlayerAlwaysOnTop(true);
      } else {
        showToast('Mini player unlocked.');
      }
      if (isDesktopRuntime && detachedMiniPlayerOpen) {
        void setDetachedMiniPlayerClickThrough(enabled);
      }
    },
    [detachedMiniPlayerOpen, isDesktopRuntime, showToast]
  );

  // Global in-app shortcut: Ctrl+Shift+L / Cmd+Shift+L toggles click-through lyrics overlay
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.key.toLowerCase() !== 'l') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      if (miniPlayerOpen || detachedMiniPlayerOpen) {
        handleSetMiniPlayerClickThrough(!miniPlayerClickThrough);
      } else if (isDesktopRuntime) {
        if (detachedMiniPlayerOpeningRef.current) return;
        detachedMiniPlayerOpeningRef.current = true;
        void (async () => {
          try {
            const opened = await openDetachedMiniPlayerWindow();
            if (opened) {
              setMiniPlayerOpen(false);
              setDetachedMiniPlayerOpen(true);
              setMiniPlayerClickThrough(true);
              setMiniPlayerAlwaysOnTop(true);
              const payload = {
                ...miniPlayerStatePayloadRef.current,
                alwaysOnTop: true,
                clickThrough: true,
              };
              void pushMiniPlayerState(payload);
              window.setTimeout(() => void pushMiniPlayerState(payload), 400);
              void setDetachedMiniPlayerClickThrough(true);
            } else {
              setMiniPlayerOpen(true);
              handleSetMiniPlayerClickThrough(true);
            }
          } finally {
            detachedMiniPlayerOpeningRef.current = false;
          }
        })();
      } else {
        setMiniPlayerOpen(true);
        handleSetMiniPlayerClickThrough(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    detachedMiniPlayerOpen,
    handleSetMiniPlayerClickThrough,
    isDesktopRuntime,
    miniPlayerClickThrough,
    miniPlayerOpen,
  ]);

  const handleToggleMiniPlayer = useCallback(async () => {
    if (isDesktopRuntime) {
      if (detachedMiniPlayerOpen) {
        setMiniPlayerClickThrough(false);
        setDetachedMiniPlayerOpen(false);
        await closeDetachedMiniPlayerWindow();
        return;
      }
      setMiniPlayerClickThrough(false);
      const opened = await openDetachedMiniPlayerWindow();
      if (opened) {
        setMiniPlayerOpen(false);
        setDetachedMiniPlayerOpen(true);
        void pushMiniPlayerState(miniPlayerStatePayloadRef.current);
        window.setTimeout(() => {
          void pushMiniPlayerState(miniPlayerStatePayloadRef.current);
        }, 400);
        window.setTimeout(() => {
          void pushMiniPlayerState(miniPlayerStatePayloadRef.current);
        }, 1100);
        return;
      }
    }
    setMiniPlayerOpen((open) => {
      if (open) setMiniPlayerClickThrough(false);
      return !open;
    });
  }, [detachedMiniPlayerOpen, isDesktopRuntime]);

  const miniPlayerStatePayload = useMemo<DesktopMiniPlayerStatePayload>(
    () => ({
      currentTrack,
      isPlaying,
      currentTimeSec,
      durationSec: currentTrack?.durationSec ?? 0,
      lyrics: activeLyrics,
      queueTracks,
      smartShuffle,
      repeatMode,
      continuationStartIndex,
      continuationLabel: continuationState.label,
      lyricsOffsetSec: activeLyricsOffsetSec,
      miniPlayerTheme: settings.miniPlayerTheme ?? DEFAULT_MINI_PLAYER_THEME,
      miniPlayerStyle: customization.miniPlayer,
      alwaysOnTop: miniPlayerAlwaysOnTop,
      clickThrough: miniPlayerClickThrough,
      isLiked: currentTrack ? likedTrackIds.has(currentTrack.id) : false,
      volume,
      muted,
    }),
    [
      currentTrack,
      isPlaying,
      currentTimeSec,
      activeLyrics,
      queueTracks,
      smartShuffle,
      repeatMode,
      continuationStartIndex,
      continuationState.label,
      activeLyricsOffsetSec,
      settings.miniPlayerTheme,
      customization.miniPlayer,
      miniPlayerAlwaysOnTop,
      miniPlayerClickThrough,
      likedTrackIds,
      volume,
      muted,
    ]
  );

  const miniPlayerStatePayloadRef = useRef<DesktopMiniPlayerStatePayload>(miniPlayerStatePayload);
  miniPlayerStatePayloadRef.current = miniPlayerStatePayload;

  const miniPlayerActionHandlerRef = useRef<(action: DesktopMiniPlayerAction) => void>(() => {});
  miniPlayerActionHandlerRef.current = (action) => {
    switch (action.type) {
      case 'toggle_play':
        handleTogglePlay();
        break;
      case 'prev':
        handlePrev();
        break;
      case 'next':
        handleNext();
        break;
      case 'seek':
        handleSeek(action.sec);
        break;
      case 'toggle_smart_shuffle':
        handleToggleSmartShuffle();
        break;
      case 'cycle_repeat':
        handleCycleRepeat();
        break;
      case 'toggle_like':
        if (currentTrack) handleToggleLike(currentTrack.id);
        break;
      case 'set_volume':
        handleVolumeChange(action.volume);
        break;
      case 'toggle_mute':
        handleToggleMute();
        break;
      case 'play_from_queue': {
        const target = queueTracks.find((t) => t.id === action.trackId);
        if (target) void playTrack(target);
        break;
      }
      case 'remove_queue_item':
        handleRemoveQueueItem(action.index);
        break;
      case 'clear_queue':
        handleClearQueue();
        break;
      case 'adjust_lyrics_offset':
        handleAdjustLyricsOffset(action.deltaSec);
        break;
      case 'reset_lyrics_offset':
        handleResetLyricsOffset();
        break;
      case 'set_theme':
        handleUpdateSettings({ miniPlayerTheme: action.theme });
        break;
      case 'toggle_always_on_top':
        setMiniPlayerAlwaysOnTop((prev) => !prev);
        break;
      case 'set_click_through':
        setMiniPlayerClickThrough(action.enabled);
        if (action.enabled) {
          setMiniPlayerAlwaysOnTop(true);
        }
        break;
      case 'close':
        setMiniPlayerClickThrough(false);
        setDetachedMiniPlayerOpen(false);
        break;
      case 'focus_main':
        void focusMainDesktopWindow();
        break;
    }
  };

  useEffect(() => {
    if (!isDesktopRuntime) return;
    let active = true;
    const cleanups: Array<() => void> = [];
    void subscribeToMiniPlayerReady(() => {
      if (!active) return;
      setDetachedMiniPlayerOpen(true);
      void pushMiniPlayerState(miniPlayerStatePayloadRef.current);
    }).then((fn) => (active ? cleanups.push(fn) : fn()));
    void subscribeToMiniPlayerClosed(() => {
      if (!active) return;
      setMiniPlayerClickThrough(false);
      setDetachedMiniPlayerOpen(false);
    }).then((fn) => (active ? cleanups.push(fn) : fn()));
    void subscribeToMiniPlayerClickThrough((enabled) => {
      if (!active) return;
      setMiniPlayerClickThrough(enabled);
      if (enabled) setMiniPlayerAlwaysOnTop(true);
    }).then((fn) => (active ? cleanups.push(fn) : fn()));
    void subscribeToMiniPlayerActions((action) => {
      if (!active) return;
      miniPlayerActionHandlerRef.current(action);
    }).then((fn) => (active ? cleanups.push(fn) : fn()));
    return () => {
      active = false;
      cleanups.forEach((fn) => fn());
    };
  }, [isDesktopRuntime]);

  // Push structural updates (track, lyrics, queue, theme, modes, like, volume) to detached native Mini Player
  useEffect(() => {
    if (!isDesktopRuntime || !detachedMiniPlayerOpen) return;
    void pushMiniPlayerState(miniPlayerStatePayloadRef.current);
  }, [
    isDesktopRuntime,
    detachedMiniPlayerOpen,
    currentTrack,
    activeLyrics,
    queueTracks,
    smartShuffle,
    repeatMode,
    continuationStartIndex,
    continuationState.label,
    activeLyricsOffsetSec,
    settings.miniPlayerTheme,
    customization.miniPlayer,
    miniPlayerAlwaysOnTop,
    miniPlayerClickThrough,
    likedTrackIds,
    volume,
    muted,
  ]);

  // Push lightweight playback clock ticks for buttery synced lyrics in the detached native Mini Player
  useEffect(() => {
    if (!isDesktopRuntime || !detachedMiniPlayerOpen) return;
    void pushMiniPlayerTime({
      isPlaying,
      currentTimeSec,
      durationSec: currentTrack?.durationSec ?? 0,
    });
  }, [isDesktopRuntime, detachedMiniPlayerOpen, isPlaying, currentTimeSec, currentTrack?.durationSec]);

  const toggleBackgroundPlayback = useCallback(() => {
    setSettings((prev) => {
      const nextVal = !(prev.backgroundPlayback !== false);
      audioEngine.setBackgroundPlaybackEnabled(nextVal);
      showToast(
        nextVal
          ? 'Background playback enabled — audio keeps playing when locked or switched.'
          : 'Background playback turned off.'
      );
      return { ...prev, backgroundPlayback: nextVal };
    });
  }, [showToast]);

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
      customTracks: tracks,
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

  // ── Offline Downloads & In-App IndexedDB Storage ─────────────────────────────
  const markTrackDownloading = useCallback((trackId: string, busy: boolean) => {
    const next = new Set(activeDownloadIdsRef.current);
    if (busy) next.add(trackId);
    else next.delete(trackId);
    activeDownloadIdsRef.current = next;
    setActiveDownloadIds(next);
  }, []);

  const clearFailedDownload = useCallback((trackId: string) => {
    setFailedDownloads((prev) => {
      if (!(trackId in prev)) return prev;
      const next = { ...prev };
      delete next[trackId];
      return next;
    });
  }, []);

  const effectiveOfflineOptions = useMemo(
    () => ({
      allowPreviewFallback: settings.offlineAllowPreviewFallback !== false,
      quality: (settings.offlineQuality === 'standard' ? 'standard' : 'best') as 'best' | 'standard',
      disabledProviders: settings.offlineDisabledProviders ?? [],
      strictMatch: settings.offlineStrictMatch !== false,
    }),
    [
      settings.offlineAllowPreviewFallback,
      settings.offlineQuality,
      settings.offlineDisabledProviders,
      settings.offlineStrictMatch,
    ]
  );

  const handleOpenDownloadSourcePicker = useCallback(
    (track: Track, mode: 'offline' | 'file' = 'offline') => {
      if (effectiveOffline && !isTrackAvailableOffline(track)) {
        showToast(
          !isOnline
            ? 'You are offline — connect to the internet to choose a download source.'
            : 'Turn off Offline Mode to search download sources.'
        );
        return;
      }
      setDownloadPickerState({ open: true, track, mode });
    },
    [effectiveOffline, isOnline, showToast]
  );

  const handleSaveTrackOffline = useCallback(
    async (
      track: Track,
      options?: { forceUpgrade?: boolean; overrideCandidate?: Track; skipManualPicker?: boolean }
    ) => {
      if (activeDownloadIdsRef.current.has(track.id)) return;
      if (effectiveOffline && (!isTrackAvailableOffline(track) || options?.forceUpgrade)) {
        showToast(
          !isOnline
            ? 'You are offline — connect to the internet to download new tracks.'
            : 'Turn off Offline Mode to download new tracks.'
        );
        return;
      }
      if (
        settings.offlineSourceMode === 'manual' &&
        !options?.overrideCandidate &&
        !options?.skipManualPicker &&
        !options?.forceUpgrade
      ) {
        setDownloadPickerState({ open: true, track, mode: 'offline' });
        return;
      }
      markTrackDownloading(track.id, true);
      clearFailedDownload(track.id);
      try {
        let targetTrack = track;
        if (
          !options?.overrideCandidate &&
          !track.playable &&
          track.source === 'imported' &&
          !effectiveOffline
        ) {
          const summary = await autoMatchUnmatchedTracks([track], tracksRef.current).catch(() => null);
          const matched = summary?.matches[0]?.matchedTrack;
          if (matched) {
            targetTrack = musicService.linkUnmatchedTrack(track, { mode: 'audius', matchedTrack: matched });
            setTracks((prev) => prev.map((t) => (t.id === track.id ? targetTrack : t)));
          }
        }
        const previousBlobUrl = track.blobUrl;
        const saved = await saveTrackOffline(targetTrack, {
          ...effectiveOfflineOptions,
          forceUpgrade: options?.forceUpgrade,
          overrideCandidate: options?.overrideCandidate,
        });
        if (
          (options?.forceUpgrade || options?.overrideCandidate) &&
          previousBlobUrl &&
          previousBlobUrl !== saved.blobUrl &&
          track.source !== 'local' &&
          currentTrackIdRef.current !== track.id
        ) {
          try {
            URL.revokeObjectURL(previousBlobUrl);
          } catch {
            // Ignore revoke error
          }
        }
        setTracks((prev) => {
          let found = false;
          const next = prev.map((t) => {
            if (t.id !== saved.id) return t;
            found = true;
            return buildMergedOfflineTrack(t, saved);
          });
          return found ? next : [saved, ...next];
        });
        showToast(
          options?.overrideCandidate
            ? `Replaced "${saved.title}" with selected version${
                saved.offlineSizeBytes ? ` (${formatBytes(saved.offlineSizeBytes)})` : ''
              }.`
            : options?.forceUpgrade
            ? `Upgraded "${saved.title}" to full offline audio${
                saved.offlineSizeBytes ? ` (${formatBytes(saved.offlineSizeBytes)})` : ''
              }.`
            : `Saved "${saved.title}" offline${
                saved.offlineSizeBytes ? ` (${formatBytes(saved.offlineSizeBytes)})` : ''
              }.`
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not save track offline.';
        if (!options?.forceUpgrade && !options?.overrideCandidate) {
          setFailedDownloads((prev) => ({
            ...prev,
            [track.id]: { track, error: message, mode: 'offline', timestamp: Date.now() },
          }));
        }
        showToast(message);
        if (options?.overrideCandidate) {
          throw err;
        }
      } finally {
        markTrackDownloading(track.id, false);
      }
    },
    [
      effectiveOffline,
      isOnline,
      settings.offlineSourceMode,
      effectiveOfflineOptions,
      showToast,
      markTrackDownloading,
      clearFailedDownload,
    ]
  );

  const handleRemoveOfflineTrack = useCallback(
    async (trackId: string) => {
      try {
        await removeOfflineTrack(trackId);
        setTracks((prev) =>
          prev.map((t) => {
            if (t.id !== trackId) return t;
            if (t.blobUrl && t.source !== 'local' && currentTrackIdRef.current !== t.id) {
              try {
                URL.revokeObjectURL(t.blobUrl);
              } catch {
                // Ignore revoke errors
              }
            }
            return {
              ...t,
              blobUrl: t.source === 'local' || currentTrackIdRef.current === t.id ? t.blobUrl : undefined,
              offlineCached: false,
              offlineSizeBytes: undefined,
              offlineIsPreview: undefined,
            };
          })
        );
        showToast('Removed track from offline storage.');
      } catch {
        showToast('Could not remove offline track.');
      }
    },
    [showToast]
  );

  const executeClearAllOfflineTracks = useCallback(async () => {
    try {
      await clearAllOfflineMedia();
      setTracks((prev) =>
        prev.map((t) => {
          if (t.blobUrl && t.source !== 'local' && currentTrackIdRef.current !== t.id) {
            try {
              URL.revokeObjectURL(t.blobUrl);
            } catch {
              // Ignore revoke errors
            }
          }
          return {
            ...t,
            blobUrl: t.source === 'local' || currentTrackIdRef.current === t.id ? t.blobUrl : undefined,
            offlineCached: false,
            offlineSizeBytes: undefined,
            offlineIsPreview: undefined,
          };
        })
      );
      showToast('Removed all saved offline music.');
    } catch {
      showToast('Could not clear offline storage.');
    }
  }, [showToast]);

  const requestClearAllOfflineTracks = useCallback(() => {
    if (savedOfflineTracks.length === 0) {
      showToast('No saved offline music to remove.');
      return;
    }
    setClearOfflineConfirmTarget({
      mode: 'all',
      count: savedOfflineTracks.length,
      totalBytes: offlineTotalBytes,
    });
  }, [savedOfflineTracks.length, offlineTotalBytes, showToast]);

  const executeRemovePlaylistOffline = useCallback(
    async (trackIds: string[], playlistName: string) => {
      if (trackIds.length === 0) return;
      const removeSet = new Set(trackIds);
      try {
        await removeOfflineTracks(trackIds);
        setTracks((prev) =>
          prev.map((t) => {
            if (!removeSet.has(t.id)) return t;
            if (t.blobUrl && t.source !== 'local' && currentTrackIdRef.current !== t.id) {
              try {
                URL.revokeObjectURL(t.blobUrl);
              } catch {
                // Ignore revoke errors
              }
            }
            return {
              ...t,
              blobUrl: t.source === 'local' || currentTrackIdRef.current === t.id ? t.blobUrl : undefined,
              offlineCached: false,
              offlineSizeBytes: undefined,
              offlineIsPreview: undefined,
            };
          })
        );
        showToast(
          `Removed ${trackIds.length} offline ${trackIds.length === 1 ? 'track' : 'tracks'} from "${playlistName}".`
        );
      } catch {
        showToast('Could not remove playlist offline downloads.');
      }
    },
    [showToast]
  );

  const requestRemovePlaylistOffline = useCallback(
    (playlist: Playlist) => {
      const cachedInPlaylist = playlist.trackIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t && t.offlineCached));
      if (cachedInPlaylist.length === 0) {
        showToast('No saved offline tracks found in this playlist.');
        return;
      }
      const totalBytes = cachedInPlaylist.reduce((sum, t) => sum + (t.offlineSizeBytes ?? 0), 0);
      setClearOfflineConfirmTarget({
        mode: 'playlist',
        playlistName: playlist.name,
        count: cachedInPlaylist.length,
        totalBytes,
        trackIds: cachedInPlaylist.map((t) => t.id),
        playlistId: playlist.id,
      });
    },
    [trackById, showToast]
  );

  const handleDownloadTrackFile = useCallback(
    async (
      track: Track,
      options?: { overrideCandidate?: Track; skipManualPicker?: boolean }
    ) => {
      if (activeDownloadIdsRef.current.has(track.id)) return;
      if (effectiveOffline && !isTrackAvailableOffline(track)) {
        showToast(
          !isOnline
            ? 'You are offline — only already-saved tracks can be exported offline.'
            : 'Turn off Offline Mode to download uncached tracks.'
        );
        return;
      }
      if (
        settings.offlineSourceMode === 'manual' &&
        !options?.overrideCandidate &&
        !options?.skipManualPicker &&
        !isTrackAvailableOffline(track)
      ) {
        setDownloadPickerState({ open: true, track, mode: 'file' });
        return;
      }
      markTrackDownloading(track.id, true);
      clearFailedDownload(track.id);
      try {
        const { filename } = await downloadTrackFileToDevice(track, {
          ...effectiveOfflineOptions,
          overrideCandidate: options?.overrideCandidate,
        });
        showToast(`Downloading "${filename}" to your device.`);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Download failed for this track.';
        if (!options?.overrideCandidate) {
          setFailedDownloads((prev) => ({
            ...prev,
            [track.id]: { track, error: message, mode: 'file', timestamp: Date.now() },
          }));
        }
        showToast(message);
        if (options?.overrideCandidate) {
          throw err;
        }
      } finally {
        markTrackDownloading(track.id, false);
      }
    },
    [
      effectiveOffline,
      isOnline,
      settings.offlineSourceMode,
      effectiveOfflineOptions,
      showToast,
      markTrackDownloading,
      clearFailedDownload,
    ]
  );

  const handleRetryFailedDownload = useCallback(
    (item: FailedDownloadItem) => {
      if (item.mode === 'file') {
        void handleDownloadTrackFile(item.track, { skipManualPicker: true });
      } else {
        void handleSaveTrackOffline(item.track, { skipManualPicker: true });
      }
    },
    [handleDownloadTrackFile, handleSaveTrackOffline]
  );

  const handleRetryAllFailedDownloads = useCallback(() => {
    const items = Object.values(failedDownloads);
    if (items.length === 0) return;
    showToast(`Retrying ${items.length} failed download${items.length === 1 ? '' : 's'}…`);
    for (const item of items) {
      if (item.mode === 'file') {
        void handleDownloadTrackFile(item.track, { skipManualPicker: true });
      } else {
        void handleSaveTrackOffline(item.track, { skipManualPicker: true });
      }
    }
  }, [failedDownloads, handleDownloadTrackFile, handleSaveTrackOffline, showToast]);

  const handleClearFailedDownloads = useCallback(() => {
    setFailedDownloads({});
  }, []);

  const handleUpgradeAllPreviews = useCallback(async () => {
    if (upgradingPreviews) return;
    const targets = tracksRef.current.filter((t) => t.offlineCached && isPreviewOnlyTrack(t));
    if (targets.length === 0) {
      showToast('No preview-only offline tracks to upgrade.');
      return;
    }
    setUpgradingPreviews(true);
    let upgradedCount = 0;
    try {
      for (const track of targets) {
        markTrackDownloading(track.id, true);
        try {
          const prevBlob = track.blobUrl;
          const saved = await saveTrackOffline(track, {
            ...effectiveOfflineOptions,
            forceUpgrade: true,
          });
          if (prevBlob && prevBlob !== saved.blobUrl && track.source !== 'local') {
            try {
              URL.revokeObjectURL(prevBlob);
            } catch {
              // Ignore revoke error
            }
          }
          setTracks((prev) =>
            prev.map((t) => (t.id === saved.id ? buildMergedOfflineTrack(t, saved) : t))
          );
          upgradedCount += 1;
        } catch {
          // Keep existing 30s preview copy untouched if no full version exists
        } finally {
          markTrackDownloading(track.id, false);
        }
      }
      if (upgradedCount > 0) {
        showToast(`Upgraded ${upgradedCount} of ${targets.length} preview${targets.length === 1 ? '' : 's'} to full offline audio.`);
      } else {
        showToast('No full-length open versions found for those previews yet.');
      }
    } finally {
      setUpgradingPreviews(false);
    }
  }, [upgradingPreviews, effectiveOfflineOptions, showToast, markTrackDownloading]);

  const handleCancelPlaylistDownload = useCallback(() => {
    const controller = playlistDownloadAbortRef.current;
    if (controller) {
      controller.abort();
      playlistDownloadAbortRef.current = null;
    }
    playlistDownloadRunningRef.current = false;
    setPlaylistDownloadProgress({
      playlistId: null,
      running: false,
      done: 0,
      total: 0,
      savedCount: 0,
      previewCount: 0,
      failedCount: 0,
    });
    showToast('Stopped playlist offline download.');
  }, [showToast]);

  const handleSavePlaylistOffline = useCallback(
    async (playlistTracks: Track[], playlist: Playlist) => {
      if (playlistDownloadRunningRef.current) {
        const activePlId = playlistDownloadProgress.playlistId;
        if (activePlId === playlist.id) {
          showToast('Already saving this playlist offline — click Stop to cancel.');
        } else {
          showToast('Another playlist is saving offline right now — wait or cancel it first.');
        }
        return;
      }
      if (effectiveOffline && !isOnline) {
        showToast('You are offline — connect to the internet to download this playlist.');
        return;
      }
      const seenIds = new Set<string>();
      const orderedUnique = playlistTracks.filter((t) => {
        if (seenIds.has(t.id)) return false;
        seenIds.add(t.id);
        return true;
      });
      const pending = orderedUnique.filter((t) => !isTrackAvailableOffline(t));
      if (pending.length === 0) {
        showToast(`"${playlist.name}" is already saved offline.`);
        return;
      }

      const controller = new AbortController();
      playlistDownloadRunningRef.current = true;
      playlistDownloadAbortRef.current = controller;

      setPlaylistDownloadProgress({
        playlistId: playlist.id,
        running: true,
        done: 0,
        total: pending.length,
        savedCount: 0,
        previewCount: 0,
        failedCount: 0,
        currentTitle: pending[0]?.title,
      });
      showToast(`Saving ${pending.length} track${pending.length === 1 ? '' : 's'} in "${playlist.name}" offline…`);

      let savedCount = 0;
      let previewCount = 0;
      let failedCount = 0;
      let cancelled = false;

      try {
        // First resolve any unmatched imported metadata rows so every song in the playlist is included
        const resolvedTrackMap = new Map<string, Track>();
        const unmatched = pending.filter((t) => !t.playable && t.source === 'imported');
        if (unmatched.length > 0 && !effectiveOffline && !controller.signal.aborted) {
          try {
            const matchSummary = await autoMatchUnmatchedTracks(unmatched, tracksRef.current);
            if (!controller.signal.aborted && matchSummary.matches.length > 0) {
              const matchById = new Map(matchSummary.matches.map((m) => [m.unmatchedId, m.matchedTrack]));
              for (const orig of unmatched) {
                const found = matchById.get(orig.id);
                if (found) {
                  resolvedTrackMap.set(
                    orig.id,
                    musicService.linkUnmatchedTrack(orig, { mode: 'audius', matchedTrack: found })
                  );
                }
              }
              setTracks((prev) => prev.map((t) => resolvedTrackMap.get(t.id) ?? t));
            }
          } catch {
            // Proceed directly to multi-provider offline search below
          }
        }

        let cursor = 0;
        let done = 0;
        const concurrency = Math.min(2, pending.length);

        const worker = async () => {
          while (cursor < pending.length && !controller.signal.aborted) {
            const idx = cursor++;
            const baseTrack = pending[idx];
            if (!baseTrack) break;
            const targetTrack = resolvedTrackMap.get(baseTrack.id) ?? baseTrack;
            markTrackDownloading(targetTrack.id, true);
            try {
              const saved = await saveTrackOffline(targetTrack, {
                ...effectiveOfflineOptions,
                signal: controller.signal,
              });
              savedCount += 1;
              if (saved.offlineIsPreview || isPreviewOnlyTrack(saved)) {
                previewCount += 1;
              }
              clearFailedDownload(saved.id);
              setTracks((prev) =>
                prev.map((t) =>
                  t.id === saved.id ? buildMergedOfflineTrack(t, saved) : t
                )
              );
            } catch (err) {
              if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
                cancelled = true;
                break;
              }
              failedCount += 1;
              setFailedDownloads((prev) => ({
                ...prev,
                [targetTrack.id]: {
                  track: targetTrack,
                  error: err instanceof Error ? err.message : 'Unavailable for offline download.',
                  mode: 'offline',
                  timestamp: Date.now(),
                },
              }));
            } finally {
              markTrackDownloading(targetTrack.id, false);
              if (!controller.signal.aborted) {
                done += 1;
                setPlaylistDownloadProgress({
                  playlistId: playlist.id,
                  running: true,
                  done,
                  total: pending.length,
                  savedCount,
                  previewCount,
                  failedCount,
                  currentTitle: pending[cursor]?.title,
                });
              }
            }
          }
        };

        await Promise.all(Array.from({ length: concurrency }, () => worker()));
        if (controller.signal.aborted) cancelled = true;
      } finally {
        if (playlistDownloadAbortRef.current === controller) {
          playlistDownloadAbortRef.current = null;
        }
        playlistDownloadRunningRef.current = false;
        setPlaylistDownloadProgress({
          playlistId: null,
          running: false,
          done: 0,
          total: 0,
          savedCount: 0,
          previewCount: 0,
          failedCount: 0,
        });
      }

      if (cancelled) {
        if (savedCount > 0) {
          showToast(
            `Stopped — kept ${savedCount} track${savedCount === 1 ? '' : 's'} already saved in "${playlist.name}".`
          );
        }
        return;
      }

      const alreadyOfflineCount = orderedUnique.length - pending.length;
      const totalNowOffline = alreadyOfflineCount + savedCount;
      const fullSaved = Math.max(0, savedCount - previewCount);
      const breakdown =
        previewCount > 0 && fullSaved > 0
          ? ` (${fullSaved} full, ${previewCount} preview${previewCount === 1 ? '' : 's'})`
          : previewCount > 0
          ? ` (${previewCount} 30s preview${previewCount === 1 ? '' : 's'})`
          : '';
      if (savedCount > 0 && failedCount === 0) {
        showToast(
          `"${playlist.name}" is now offline — ${totalNowOffline}/${orderedUnique.length} tracks${breakdown}.`
        );
      } else if (savedCount > 0) {
        showToast(
          `Saved ${savedCount} of ${pending.length} tracks in "${playlist.name}"${breakdown} · ${failedCount} unavailable.`
        );
      } else {
        showToast(
          `No downloadable audio matched "${playlist.name}". Check Offline → Download Options or pick sources manually.`
        );
      }
    },
    [
      playlistDownloadProgress.playlistId,
      effectiveOffline,
      isOnline,
      effectiveOfflineOptions,
      showToast,
      markTrackDownloading,
      clearFailedDownload,
    ]
  );

  // ── Firebase Auth + Cloud Library Sync ───────────────────────────────────────
  const cloudPullUidRef = useRef<string | null>(null);
  const likedIdsRef = useRef(likedTrackIds);
  likedIdsRef.current = likedTrackIds;
  const recentIdsRef = useRef(recentIds);
  recentIdsRef.current = recentIds;
  const blockedTracksRef = useRef(blockedTracks);
  blockedTracksRef.current = blockedTracks;
  const blockedArtistsRef = useRef(blockedArtists);
  blockedArtistsRef.current = blockedArtists;

  useEffect(() => {
    if (!hydrated || !authReady || !user || !user.emailVerified || effectiveOffline) {
      if (!user) cloudPullUidRef.current = null;
      return;
    }
    if (cloudPullUidRef.current === user.uid) return;
    cloudPullUidRef.current = user.uid;

    let cancelled = false;
    setCloudSyncing(true);
    loadCloudSnapshot(user.uid)
      .then((snap) => {
        if (cancelled) return;
        skipNextCloudPushRef.current = true;

        if (snap.tracks.length > 0) {
          setTracks((prev) => {
            const byId = new Map(prev.map((t) => [t.id, t]));
            for (const ct of snap.tracks) {
              const existing = byId.get(ct.id);
              if (existing) {
                byId.set(ct.id, {
                  ...ct,
                  blobUrl: existing.blobUrl,
                  offlineCached: existing.offlineCached,
                  offlineSizeBytes: existing.offlineSizeBytes,
                  artwork: existing.artwork?.imageUrl ? existing.artwork : ct.artwork,
                });
              } else {
                byId.set(ct.id, ct);
              }
            }
            return Array.from(byId.values());
          });
        }

        if (snap.playlists.length > 0) {
          setPlaylists((prev) => {
            const byId = new Map(prev.map((p) => [p.id, p]));
            for (const cp of snap.playlists) {
              if (!deletedCloudPlaylistIdsRef.current.has(cp.id)) {
                byId.set(cp.id, cp);
              }
            }
            return Array.from(byId.values());
          });
        }

        if (snap.libraryState) {
          const lib = snap.libraryState;
          setLikedTrackIds(
            new Set(mergeCloudAndLocalIds(lib.likedTrackIds ?? [], Array.from(likedIdsRef.current), 500))
          );
          setRecentIds(mergeCloudAndLocalIds(lib.recentlyPlayedIds ?? [], recentIdsRef.current, 24));

          if (Array.isArray(lib.followedArtists) && lib.followedArtists.length > 0) {
            const mergedFollowed = mergeCloudAndLocalIds(
              lib.followedArtists,
              loadFollowedArtistsFromStorage(),
              200
            );
            saveFollowedArtistsToStorage(mergedFollowed);
          }
          if (Array.isArray(lib.blockedArtistNames) && lib.blockedArtistNames.length > 0) {
            setBlockedArtists(mergeCloudAndLocalIds(lib.blockedArtistNames, blockedArtistsRef.current, 100));
          }
          if (Array.isArray(lib.blockedTrackIds) && lib.blockedTrackIds.length > 0) {
            const mergedIds = mergeCloudAndLocalIds(
              lib.blockedTrackIds,
              blockedTracksRef.current.map((b) => b.id),
              200
            );
            const lookupTracks = [...tracksRef.current, ...snap.tracks];
            const existingMap = new Map(blockedTracksRef.current.map((b) => [b.id, b]));
            setBlockedTracks(
              mergedIds.map((id) => {
                const existing = existingMap.get(id);
                if (existing) return existing;
                const found = lookupTracks.find((t) => t.id === id);
                return {
                  id,
                  title: found?.title || id,
                  artist: found?.artist || 'Artist',
                  blockedAt: new Date().toISOString().slice(0, 10),
                };
              })
            );
          }
          if (lib.eq) {
            const validPresets = new Set<EQSettings['preset']>([
              'Flat',
              'Warm',
              'Bass Boost',
              'Vocal',
              'Late Night',
              'Custom',
            ]);
            const syncedEq: EQSettings = {
              enabled: lib.eq.preamp > -12,
              preset: validPresets.has(lib.eq.preset as EQSettings['preset'])
                ? (lib.eq.preset as EQSettings['preset'])
                : 'Flat',
              bassDb: lib.eq.low ?? 0,
              midDb: lib.eq.mid ?? 0,
              trebleDb: lib.eq.high ?? 0,
            };
            setEq(syncedEq);
            audioEngine.setEq(syncedEq);
          }
          if (lib.settings) {
            setVolume(lib.settings.volume ?? 0.72);
            audioEngine.setVolume(lib.settings.volume ?? 0.72);
            setSmartShuffle(Boolean(lib.settings.shuffle));
            setRepeatMode(lib.settings.repeat ?? 'off');
            setPlaybackRate(clampPlaybackRate(lib.settings.playbackRate ?? 1));
            setStartScreen(lib.settings.startScreen ?? 'home');
            setSettings((prev) => ({
              ...prev,
              crossfadeSec: lib.settings.crossfadeSec ?? prev.crossfadeSec,
              autoplay: lib.settings.autoPlayNext ?? prev.autoplay,
              playlistSyncIntervalMin:
                lib.settings.playlistSyncIntervalMin !== undefined
                  ? normalizePlaylistSyncInterval(lib.settings.playlistSyncIntervalMin)
                  : prev.playlistSyncIntervalMin,
            }));
          }
        }
        setLastCloudSyncedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      })
      .catch(() => {
        // Non-blocking fallback — local state still works
      })
      .finally(() => {
        if (!cancelled) setCloudSyncing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [hydrated, authReady, user, effectiveOffline]);

  // Debounced auto-sync of user library, playlists & saved tracks to Firestore
  useEffect(() => {
    if (!hydrated || !authReady || !user || !user.emailVerified || effectiveOffline) return;
    if (skipNextCloudPushRef.current) {
      skipNextCloudPushRef.current = false;
      return;
    }

    const timer = window.setTimeout(async () => {
      setCloudSyncing(true);
      try {
        const statePayload = buildCloudLibraryStatePayload({
          uid: user.uid,
          likedTrackIds: Array.from(likedTrackIds),
          recentlyPlayedIds: recentIds,
          followedArtists: loadFollowedArtistsFromStorage(),
          blockedArtistNames: blockedArtists,
          blockedTrackIds: blockedTracks.map((b) => b.id),
          eq,
          volume,
          smartShuffle,
          repeatMode,
          crossfadeSec: settings.crossfadeSec,
          normalizeVolume: false,
          autoplay: settings.autoplay,
          playbackRate,
          youtubeMiniPlayer: settings.youtubeMiniPlayerMode !== 'audio',
          offlineMode: settings.offlineMode,
          startScreen,
          lyricsOffsetSec: activeLyricsOffsetSec,
          playlistSyncIntervalMin: settings.playlistSyncIntervalMin,
        });
        cloudCreatedAtCacheRef.current = await saveCloudLibraryState(
          statePayload,
          cloudCreatedAtCacheRef.current
        );
        await syncCloudPlaylistsAndTracks({
          uid: user.uid,
          playlists,
          tracks,
          deletedPlaylistIds: Array.from(deletedCloudPlaylistIdsRef.current),
        });
        deletedCloudPlaylistIdsRef.current.clear();
        setLastCloudSyncedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      } catch (err) {
        cloudCreatedAtCacheRef.current = null;
        console.warn('Auto cloud sync skipped:', err);
      } finally {
        setCloudSyncing(false);
      }
    }, 1800);

    return () => window.clearTimeout(timer);
  }, [
    hydrated,
    authReady,
    user,
    effectiveOffline,
    likedTrackIds,
    recentIds,
    blockedArtists,
    blockedTracks,
    eq,
    volume,
    smartShuffle,
    repeatMode,
    settings,
    playbackRate,
    startScreen,
    activeLyricsOffsetSec,
    playlists,
    tracks,
  ]);

  const handleCancelDesktopSignIn = useCallback(async () => {
    if (desktopAuthCloseTimerRef.current !== null) {
      window.clearTimeout(desktopAuthCloseTimerRef.current);
      desktopAuthCloseTimerRef.current = null;
    }
    await cancelDesktopGoogleAuthFlow();
    setDesktopAuthModalOpen(false);
    setDesktopAuthSession(null);
    setDesktopAuthError('');
    setAuthBusy(false);
    showToast('Google sign-in cancelled.');
  }, [showToast]);

  const handleReopenDesktopAuthBrowser = useCallback(async () => {
    const ok = await reopenDesktopGoogleAuthBrowser();
    if (!ok) {
      showToast('Could not re-open your browser. Use Copy link instead.');
    }
  }, [showToast]);

  const handleCopyDesktopAuthLink = useCallback(async (): Promise<boolean> => {
    if (!desktopAuthSession?.bridgeUrl) return false;
    try {
      await navigator.clipboard.writeText(desktopAuthSession.bridgeUrl);
      showToast('Sign-in link copied — paste it into your browser.');
      return true;
    } catch {
      showToast('Could not copy sign-in link.');
      return false;
    }
  }, [desktopAuthSession, showToast]);

  const handleDismissDesktopAuthModal = useCallback(() => {
    if (desktopAuthCloseTimerRef.current !== null) {
      window.clearTimeout(desktopAuthCloseTimerRef.current);
      desktopAuthCloseTimerRef.current = null;
    }
    setDesktopAuthModalOpen(false);
    setDesktopAuthError('');
  }, []);

  const handleSignInWithGoogle = useCallback(async () => {
    if (authBusy) {
      if (isDesktopRuntime && desktopAuthSession) {
        setDesktopAuthModalOpen(true);
      }
      return;
    }
    if (desktopAuthCloseTimerRef.current !== null) {
      window.clearTimeout(desktopAuthCloseTimerRef.current);
      desktopAuthCloseTimerRef.current = null;
    }
    setAuthBusy(true);
    try {
      if (isDesktopRuntime) {
        setDesktopAuthError('');
        setDesktopAuthConnectedName('');
        setDesktopAuthSession(null);
        setDesktopAuthPhase('opening');
        setDesktopAuthModalOpen(true);

        const result = await runDesktopGoogleAuthFlow({
          onSessionReady: (session) => {
            setDesktopAuthSession(session);
            setDesktopAuthPhase('waiting');
          },
        });
        if (result.status === 'cancelled') {
          if (result.reason === 'cancelled') {
            setDesktopAuthModalOpen(false);
            setDesktopAuthSession(null);
            return;
          }
          const msg = formatDesktopAuthError(result.reason);
          setDesktopAuthSession(null);
          setDesktopAuthError(msg);
          setDesktopAuthPhase('error');
          return;
        }
        setDesktopAuthPhase('connecting');
        const signedIn = await signInWithGoogleCredential(
          result.credential.idToken,
          result.credential.accessToken
        );
        setDesktopAuthConnectedName(signedIn.displayName);
        setDesktopAuthSession(null);
        setDesktopAuthPhase('success');
        showToast(`Signed in as ${signedIn.displayName} — syncing cloud library.`);
        desktopAuthCloseTimerRef.current = window.setTimeout(() => {
          setDesktopAuthModalOpen(false);
          desktopAuthCloseTimerRef.current = null;
        }, 1200);
        return;
      }

      const signedIn = await signInWithGoogle();
      if (!signedIn) {
        showToast('Popup blocked — redirecting to Google Sign-In...');
        return;
      }
      showToast(`Signed in as ${signedIn.displayName} — syncing cloud library.`);
    } catch (error: unknown) {
      const errorCode =
        typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
          ? error.code
          : error instanceof Error
          ? error.message
          : 'unknown';
      console.error('Google sign-in handler error:', errorCode, error);
      const formatted = isDesktopRuntime
        ? formatDesktopAuthError(errorCode)
        : formatGoogleSignInError(errorCode);
      if (isDesktopRuntime) {
        setDesktopAuthSession(null);
        setDesktopAuthError(formatted);
        setDesktopAuthPhase('error');
      } else {
        showToast(formatted);
      }
    } finally {
      setAuthBusy(false);
    }
  }, [authBusy, desktopAuthSession, isDesktopRuntime, showToast]);

  const handleSignOutAccount = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOutAccount();
      cloudCreatedAtCacheRef.current = null;
      cloudPullUidRef.current = null;
      setLocalAvatarDataUrl(null);
      setLastCloudSyncedAt(null);
      showToast('Signed out — local library remains saved.');
    } catch {
      showToast('Could not sign out cleanly.');
    } finally {
      setAuthBusy(false);
    }
  }, [showToast]);

  const handleSyncNow = useCallback(async () => {
    if (!user || !user.emailVerified) {
      showToast('Sign in with Google first to sync to the cloud.');
      return;
    }
    if (effectiveOffline) {
      showToast('Turn off Offline Mode to sync with the cloud.');
      return;
    }
    setCloudSyncing(true);
    try {
      const statePayload = buildCloudLibraryStatePayload({
        uid: user.uid,
        likedTrackIds: Array.from(likedTrackIds),
        recentlyPlayedIds: recentIds,
        followedArtists: loadFollowedArtistsFromStorage(),
        blockedArtistNames: blockedArtists,
        blockedTrackIds: blockedTracks.map((b) => b.id),
        eq,
        volume,
        smartShuffle,
        repeatMode,
        crossfadeSec: settings.crossfadeSec,
        normalizeVolume: false,
        autoplay: settings.autoplay,
        playbackRate,
        youtubeMiniPlayer: settings.youtubeMiniPlayerMode !== 'audio',
        offlineMode: settings.offlineMode,
        startScreen,
        lyricsOffsetSec: activeLyricsOffsetSec,
        playlistSyncIntervalMin: settings.playlistSyncIntervalMin,
      });
      const runPush = async () => {
        cloudCreatedAtCacheRef.current = await saveCloudLibraryState(
          statePayload,
          cloudCreatedAtCacheRef.current
        );
        await syncCloudPlaylistsAndTracks({
          uid: user.uid,
          playlists,
          tracks,
          deletedPlaylistIds: Array.from(deletedCloudPlaylistIdsRef.current),
        });
      };

      try {
        await runPush();
      } catch (firstErr) {
        cloudCreatedAtCacheRef.current = null;
        const firstMsg = firstErr instanceof Error ? firstErr.message.toLowerCase() : '';
        if (firstMsg.includes('permission-denied') || firstMsg.includes('insufficient permissions')) {
          await ensureUserRootDocuments(user);
          await runPush();
        } else {
          throw firstErr;
        }
      }
      deletedCloudPlaylistIdsRef.current.clear();
      setLastCloudSyncedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      showToast('Cloud library synced.');
    } catch (err) {
      cloudCreatedAtCacheRef.current = null;
      showToast(formatCloudSyncError(err));
    } finally {
      setCloudSyncing(false);
    }
  }, [
    user,
    effectiveOffline,
    likedTrackIds,
    recentIds,
    blockedArtists,
    blockedTracks,
    eq,
    volume,
    smartShuffle,
    repeatMode,
    settings,
    playbackRate,
    startScreen,
    activeLyricsOffsetSec,
    playlists,
    tracks,
    showToast,
  ]);

  const handleSearchChange = useCallback((q: string) => {
    setSearchQuery(q);
    if (currentRoute.view === 'search') {
      setHistory((prev) =>
        prev.map((r, i) => (i === historyIndex ? { view: 'search', query: q } : r))
      );
    } else if (q.trim()) {
      navigate({ view: 'search', query: q });
    }
  }, [currentRoute.view, historyIndex, navigate]);

  const handleSearchSubmit = useCallback((q: string) => {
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
  }, [currentRoute.view, historyIndex, navigate]);

  const handleSearchFocus = useCallback(() => {
    if (currentRoute.view !== 'search') {
      navigate({ view: 'search', query: searchQuery });
    }
  }, [currentRoute.view, navigate, searchQuery]);

  const collabPlaylistViews = useMemo(
    () =>
      collabPlaylists.map((doc) => {
        const docs = collabTracksById[doc.collabId] ?? [];
        return collabPlaylistToPlaylist(
          doc,
          docs.map((t) => t.trackId)
        );
      }),
    [collabPlaylists, collabTracksById]
  );

  const combinedPlaylists = useMemo(
    () => [...playlists, ...collabPlaylistViews],
    [playlists, collabPlaylistViews]
  );
  combinedPlaylistsRef.current = combinedPlaylists;

  const collabMemberCounts = useMemo(() => {
    const out: Record<string, number> = {};
    for (const c of collabPlaylists) {
      out[c.collabId] = Math.max(1, c.memberIds.length);
    }
    return out;
  }, [collabPlaylists]);

  const collabRoleById = useMemo(() => {
    const out: Record<string, 'owner' | 'collaborator'> = {};
    if (!user) return out;
    for (const c of collabPlaylists) {
      out[c.collabId] = isCollabOwner(c, user.uid) ? 'owner' : 'collaborator';
    }
    return out;
  }, [collabPlaylists, user]);

  // Device-local photo strictly for local UI rendering (never written to Firestore)
  const displayUser = useMemo(
    () =>
      user
        ? {
            ...user,
            photoUrl: localAvatarDataUrl || user.photoUrl,
          }
        : null,
    [localAvatarDataUrl, user]
  );

  const handleSaveUserProfile = useCallback(
    async (updates: {
      displayName: string;
      username: string;
      photoUrl: string;
      localPhotoDataUrl?: string | null;
    }) => {
      if (!user) return;
      const saved = await saveUserProfile(user, {
        displayName: updates.displayName,
        username: updates.username,
        photoUrl: updates.photoUrl,
      });
      if ('localPhotoDataUrl' in updates) {
        if (updates.localPhotoDataUrl && isValidLocalAvatarDataUrl(updates.localPhotoDataUrl)) {
          const stored = saveLocalAvatarDataUrl(user.uid, updates.localPhotoDataUrl);
          if (!stored) {
            throw new Error('Could not save the local photo on this device (storage full).');
          }
          setLocalAvatarDataUrl(updates.localPhotoDataUrl);
        } else {
          clearLocalAvatarDataUrl(user.uid);
          setLocalAvatarDataUrl(null);
        }
      }
      const nextUser = {
        ...user,
        displayName: saved.displayName,
        username: saved.username,
        photoUrl: saved.photoUrl,
      };
      saveLocalProfileOverride({
        uid: user.uid,
        displayName: saved.displayName,
        username: saved.username,
        photoUrl: saved.photoUrl,
      });
      setUser(nextUser);
      lastDiscordPresenceRef.current = null;
      if (collabPlaylists.length > 0) {
        void syncMemberProfileAcrossCollabs({
          user: nextUser,
          collabIds: collabPlaylists.map((c) => c.collabId),
        });
      }
      showToast('Profile updated.');
    },
    [collabPlaylists, showToast, user]
  );

  const handleOpenCollaborate = useCallback(
    async (pl: Playlist, orderedTracks: Track[]) => {
      const existing = collabPlaylists.find((c) => c.collabId === pl.id);
      if (existing) {
        setActiveCollabManageId(existing.collabId);
        return;
      }
      if (!user) {
        showToast('Sign in with Google to start a collaborative playlist.');
        void handleSignInWithGoogle();
        return;
      }
      if (!isOnline || settings.offlineMode) {
        showToast('Go online to create a collaborative playlist.');
        return;
      }
      try {
        showToast('Creating shared playlist…');
        const created = await createCollabPlaylist({
          user,
          playlist: pl,
          seedTracks: orderedTracks,
        });
        // Remove the old local copy so only the single live collaborative playlist remains
        setPlaylists((prev) => prev.filter((item) => item.id !== pl.id));
        deletedCloudPlaylistIdsRef.current.add(pl.id);
        if (user.emailVerified) {
          void deleteCloudPlaylist(user.uid, pl.id).catch(() => {});
        }
        setCollabPlaylists((prev) =>
          prev.some((c) => c.collabId === created.collabId) ? prev : [...prev, created]
        );
        navigate({ view: 'playlist', playlistId: created.collabId });
        setActiveCollabManageId(created.collabId);
        showToast('Collaborative playlist ready — copy the invite link!');
      } catch (err) {
        showToast(
          err instanceof Error && err.message
            ? 'Could not create collaborative playlist.'
            : 'Please try again when online.'
        );
      }
    },
    [collabPlaylists, handleSignInWithGoogle, isOnline, navigate, settings.offlineMode, showToast, user]
  );

  // Mini Community (public listener playlists)
  const refreshCommunityPlaylists = useCallback(
    async (forceRefresh = false) => {
      if (!isOnline || settings.offlineMode) return;
      setCommunityLoading(true);
      try {
        const res = await fetchPublicPlaylists({ forceRefresh });
        setCommunityPlaylists(res.items);
      } catch {
        // Non-fatal: Mini Community degrades quietly when unavailable
      } finally {
        setCommunityLoading(false);
      }
    },
    [isOnline, settings.offlineMode]
  );

  useEffect(() => {
    if (!isOnline || settings.offlineMode) return;
    void refreshCommunityPlaylists(false);
  }, [isOnline, settings.offlineMode, refreshCommunityPlaylists]);

  const communityBySourceId = useMemo(() => {
    const map: Record<string, PublicPlaylistDoc> = {};
    if (!user?.uid) return map;
    for (const item of communityPlaylists) {
      if (item.ownerId === user.uid) {
        map[item.sourcePlaylistId] = item;
      }
    }
    return map;
  }, [communityPlaylists, user?.uid]);

  const communityByPublicId = useMemo(() => {
    const map = new Map<string, PublicPlaylistDoc>();
    for (const item of communityPlaylists) {
      map.set(item.publicId, item);
    }
    return map;
  }, [communityPlaylists]);

  const handleOpenPublishCommunity = useCallback(
    (playlistId?: string | null) => {
      if (!isOnline || settings.offlineMode) {
        showToast('Go online to publish a playlist to Darbe.');
        return;
      }
      setCommunityModalState({
        open: true,
        initialPlaylistId: playlistId ?? null,
      });
    },
    [isOnline, settings.offlineMode, showToast]
  );

  const handleOpenCommunityPlaylist = useCallback(
    async (doc: PublicPlaylistDoc) => {
      if (!isOnline || settings.offlineMode) {
        showToast('Go online to open this community playlist.');
        return;
      }
      setLoadingCommunityId(doc.publicId);
      try {
        const { tracks: fetchedTracks } = await fetchPublicPlaylistTracks(doc.publicId);
        if (fetchedTracks.length === 0) {
          showToast('This community playlist has no playable tracks right now.');
          return;
        }
        handleAddOnlineTracks(fetchedTracks);
        const playlistObj = publicPlaylistDocToPlaylist(
          doc,
          fetchedTracks.map((t) => t.id)
        );
        navigate({ view: 'mix', playlist: playlistObj, tracks: fetchedTracks });
      } catch {
        showToast('Could not load this community playlist right now.');
      } finally {
        setLoadingCommunityId((prev) => (prev === doc.publicId ? null : prev));
      }
    },
    [handleAddOnlineTracks, isOnline, navigate, settings.offlineMode, showToast]
  );

  const handlePlayCommunityPlaylist = useCallback(
    async (doc: PublicPlaylistDoc) => {
      if (activeCollectionKey === `mix:${doc.publicId}` && isPlaying) {
        handleTogglePlay();
        return;
      }
      if (!isOnline || settings.offlineMode) {
        showToast('Go online to play this community playlist.');
        return;
      }
      setLoadingCommunityId(doc.publicId);
      try {
        const { tracks: fetchedTracks } = await fetchPublicPlaylistTracks(doc.publicId);
        const playable = fetchedTracks.filter((t) => t.playable);
        if (playable.length === 0) {
          showToast('This community playlist has no playable tracks right now.');
          return;
        }
        handleAddOnlineTracks(playable);
        recordCollection({
          id: doc.publicId,
          kind: 'mix',
          title: doc.name,
          coverUrl: doc.artworkImageUrl || doc.coverUrls[0],
          artwork: publicPlaylistDocToPlaylist(doc).artwork,
          trackCount: playable.length,
        });
        playTrack(playable[0], playable, doc.name);
      } catch {
        showToast('Could not start this community playlist.');
      } finally {
        setLoadingCommunityId((prev) => (prev === doc.publicId ? null : prev));
      }
    },
    [
      activeCollectionKey,
      handleAddOnlineTracks,
      handleTogglePlay,
      isOnline,
      isPlaying,
      playTrack,
      recordCollection,
      settings.offlineMode,
      showToast,
    ]
  );

  const handlePublishCommunityPlaylist = useCallback(
    async (params: {
      playlist: Playlist;
      tracks: Track[];
      name: string;
      description: string;
      genre: string;
      existingPublicId?: string;
    }) => {
      if (!user) throw new Error('Sign in with Google first.');
      const res = await publishPublicPlaylist({
        user,
        playlist: params.playlist,
        tracks: params.tracks,
        overrideName: params.name,
        overrideDescription: params.description,
        overrideGenre: params.genre,
        existingPublicId: params.existingPublicId,
      });
      publishedSyncFingerprintsRef.current.set(
        params.playlist.id,
        buildPublishedSyncFingerprint(params.playlist, params.tracks)
      );
      publishedMetaBaselineRef.current.set(params.playlist.id, {
        name: params.playlist.name,
        description: params.playlist.description,
      });
      setCommunityPlaylists((prev) => [
        res.doc,
        ...prev.filter((item) => item.publicId !== res.doc.publicId),
      ]);
      const skipped = res.skippedLocal + res.skippedUnplayable;
      showToast(
        params.existingPublicId
          ? `Updated "${res.doc.name}" on Darbe.`
          : skipped > 0
          ? `Published "${res.doc.name}" (${res.tracks.length} tracks · ${skipped} skipped).`
          : `Published "${res.doc.name}" to Darbe!`
      );
    },
    [showToast, user]
  );

  const handleUnpublishCommunityPlaylist = useCallback(
    async (publicId: string, playlistName: string) => {
      await unpublishPublicPlaylist(publicId);
      setCommunityPlaylists((prev) => prev.filter((item) => item.publicId !== publicId));
      if (currentRoute.view === 'mix' && currentRoute.playlist.id === publicId) {
        navigate({ view: 'home' });
      }
      showToast(`Removed "${playlistName}" from Darbe.`);
    },
    [currentRoute, navigate, showToast]
  );

  // Automatically sync edits (add/remove/reorder/details/artwork/Spotify sync) to published Darbe playlists
  const publishedSyncFingerprintsRef = useRef<Map<string, string>>(new Map());
  const publishedMetaBaselineRef = useRef<Map<string, { name: string; description: string }>>(new Map());
  const publishedSyncTimersRef = useRef<Map<string, number>>(new Map());
  const publishedEmptyWarnedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const timers = publishedSyncTimersRef.current;
    return () => {
      for (const timerId of timers.values()) {
        window.clearTimeout(timerId);
      }
      timers.clear();
    };
  }, []);

  useEffect(() => {
    if (!user?.uid || !user.emailVerified || !isOnline || settings.offlineMode) return;
    const activeSourceIds = new Set(Object.keys(communityBySourceId));
    if (activeSourceIds.size === 0) return;

    // Drop stale baseline records for unpublished playlists
    for (const knownId of Array.from(publishedSyncFingerprintsRef.current.keys())) {
      if (!activeSourceIds.has(knownId)) {
        publishedSyncFingerprintsRef.current.delete(knownId);
        publishedMetaBaselineRef.current.delete(knownId);
        publishedEmptyWarnedRef.current.delete(knownId);
        const timer = publishedSyncTimersRef.current.get(knownId);
        if (timer !== undefined) {
          window.clearTimeout(timer);
          publishedSyncTimersRef.current.delete(knownId);
        }
      }
    }

    for (const [sourcePlaylistId, pubDoc] of Object.entries(communityBySourceId)) {
      const sourcePlaylist = combinedPlaylists.find((p) => p.id === sourcePlaylistId);
      if (!sourcePlaylist) continue;
      // Only auto-sync collab playlists if the current user owns them
      const collabEntry = collabPlaylists.find((c) => c.collabId === sourcePlaylistId);
      if (collabEntry && !isCollabOwner(collabEntry, user.uid)) continue;

      const orderedTracks = sourcePlaylist.trackIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t));
      const nextFingerprint = buildPublishedSyncFingerprint(sourcePlaylist, orderedTracks);
      const lastFingerprint = publishedSyncFingerprintsRef.current.get(sourcePlaylistId);
      const publishableCount = filterPublishableTracks(orderedTracks).tracks.length;

      const decision = shouldAutoSyncPublishedPlaylist({
        lastSyncedFingerprint: lastFingerprint,
        nextFingerprint,
        publishableTrackCount: publishableCount,
      });

      if (decision.reason === 'baseline') {
        const pendingTimer = publishedSyncTimersRef.current.get(sourcePlaylistId);
        if (pendingTimer !== undefined) {
          window.clearTimeout(pendingTimer);
          publishedSyncTimersRef.current.delete(sourcePlaylistId);
        }
        publishedSyncFingerprintsRef.current.set(sourcePlaylistId, nextFingerprint);
        publishedMetaBaselineRef.current.set(sourcePlaylistId, {
          name: sourcePlaylist.name,
          description: sourcePlaylist.description,
        });
        continue;
      }
      if (decision.reason === 'unchanged') {
        const pendingTimer = publishedSyncTimersRef.current.get(sourcePlaylistId);
        if (pendingTimer !== undefined) {
          window.clearTimeout(pendingTimer);
          publishedSyncTimersRef.current.delete(sourcePlaylistId);
        }
        publishedEmptyWarnedRef.current.delete(sourcePlaylistId);
        continue;
      }
      if (decision.reason === 'no_tracks') {
        const pendingTimer = publishedSyncTimersRef.current.get(sourcePlaylistId);
        if (pendingTimer !== undefined) {
          window.clearTimeout(pendingTimer);
          publishedSyncTimersRef.current.delete(sourcePlaylistId);
        }
        publishedSyncFingerprintsRef.current.set(sourcePlaylistId, nextFingerprint);
        if (!publishedEmptyWarnedRef.current.has(sourcePlaylistId)) {
          publishedEmptyWarnedRef.current.add(sourcePlaylistId);
          showToast(`No playable online songs left in "${sourcePlaylist.name}" to sync to Darbe.`);
        }
        continue;
      }

      const prevTimer = publishedSyncTimersRef.current.get(sourcePlaylistId);
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
      }

      const prevMeta = publishedMetaBaselineRef.current.get(sourcePlaylistId);
      const nameChanged = !prevMeta || prevMeta.name !== sourcePlaylist.name;
      const descChanged = !prevMeta || prevMeta.description !== sourcePlaylist.description;

      const timerId = window.setTimeout(() => {
        publishedSyncTimersRef.current.delete(sourcePlaylistId);
        void publishPublicPlaylist({
          user,
          playlist: sourcePlaylist,
          tracks: orderedTracks,
          overrideName: nameChanged ? sourcePlaylist.name : pubDoc.name,
          overrideDescription: descChanged ? sourcePlaylist.description : pubDoc.description,
          existingPublicId: pubDoc.publicId,
        })
          .then((res) => {
            publishedSyncFingerprintsRef.current.set(sourcePlaylistId, nextFingerprint);
            publishedMetaBaselineRef.current.set(sourcePlaylistId, {
              name: sourcePlaylist.name,
              description: sourcePlaylist.description,
            });
            publishedEmptyWarnedRef.current.delete(sourcePlaylistId);
            setCommunityPlaylists((prev) => [
              res.doc,
              ...prev.filter((item) => item.publicId !== res.doc.publicId),
            ]);
            showToast(`Synced "${res.doc.name}" to Darbe.`);
          })
          .catch(() => {
            showToast(`Could not auto-sync "${sourcePlaylist.name}" to Darbe.`);
          });
      }, 1500);

      publishedSyncTimersRef.current.set(sourcePlaylistId, timerId);
    }
  }, [
    user,
    isOnline,
    settings.offlineMode,
    communityBySourceId,
    combinedPlaylists,
    collabPlaylists,
    trackById,
    showToast,
  ]);

  const activePlaylist =
    currentRoute.view === 'playlist'
      ? combinedPlaylists.find((p) => p.id === currentRoute.playlistId) ?? null
      : null;

  const homeUserName = useMemo(
    () =>
      user?.displayName?.trim().split(/\s+/)[0] ||
      (user?.username ? `@${user.username}` : undefined),
    [user?.displayName, user?.username]
  );
  const handleHomeMoreLikeThis = useCallback(
    (t: Track) => void handleMoreLikeThis(t),
    [handleMoreLikeThis]
  );
  const handleHomeCreatePlaylist = useCallback(() => setCreatePlaylistOpen(true), []);
  const handleHomeOpenImportLink = useCallback(() => {
    setPendingCsvFile(null);
    setImportModalTab('link');
  }, []);
  const handleHomeOpenImportCsv = useCallback(() => {
    setPendingCsvFile(null);
    setImportModalTab('csv');
  }, []);
  const handleHomeNotifyOffline = useCallback(
    () => showToast('You are offline — save tracks offline first or disable Offline Mode.'),
    [showToast]
  );
  const handleCloseMobileSidebar = useCallback(() => setMobileSidebarOpen(false), []);
  const handleOpenMobileSidebar = useCallback(() => setMobileSidebarOpen(true), []);
  const handleSidebarOpenImportCsv = useCallback(() => {
    setMobileSidebarOpen(false);
    setPendingCsvFile(null);
    setImportModalTab('csv');
  }, []);
  const handleSidebarOpenImportLink = useCallback(() => {
    setMobileSidebarOpen(false);
    setPendingCsvFile(null);
    setImportModalTab('link');
  }, []);
  const handleSidebarOpenCreatePlaylist = useCallback(() => {
    setMobileSidebarOpen(false);
    setCreatePlaylistOpen(true);
  }, []);
  const handleSidebarDeletePlaylist = useCallback(
    (playlistId: string) => {
      setMobileSidebarOpen(false);
      requestDeletePlaylist(playlistId);
    },
    [requestDeletePlaylist]
  );
  const handleGoHome = useCallback(() => navigate({ view: 'home' }), [navigate]);
  const handleOpenAddLocal = useCallback(() => {
    setAddLocalMode('files');
    setAddLocalOpen(true);
  }, []);
  const handleOpenAddFolder = useCallback(() => {
    setAddLocalMode('folder');
    setAddLocalOpen(true);
  }, []);
  const handleOpenAddAudioUrl = useCallback(() => setAddAudioUrlOpen(true), []);
  const handleDropTrackToLiked = useCallback(
    (trackId: string) => {
      if (likedTrackIds.has(trackId)) {
        showToast('Already in Liked Songs.');
        return;
      }
      handleToggleLike(trackId);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [likedTrackIds, showToast]
  );
  const handleDropTrackToOffline = useCallback(
    (trackId: string) => {
      const target = trackById.get(trackId);
      if (target) void handleSaveTrackOffline(target);
    },
    [trackById, handleSaveTrackOffline]
  );
  const handleDropFilesToTarget = useCallback(
    (
      files: Array<File & { relativeFolder?: string }>,
      target: { kind: 'playlist'; playlistId: string } | { kind: 'liked' } | { kind: 'offline' }
    ) => {
      if (target.kind === 'playlist') {
        void handleImportLocalFiles(files, { targetPlaylistId: target.playlistId, navigateTo: 'none' });
      } else if (target.kind === 'liked') {
        void handleImportLocalFiles(files, { like: true, navigateTo: 'none' });
      } else {
        void handleImportLocalFiles(files, { navigateTo: 'offline' });
      }
    },
    [handleImportLocalFiles]
  );
  const handleToggleParty = useCallback(() => setPartyOpen((prev) => !prev), []);
  const handleToggleOfflineMode = useCallback(
    () => handleUpdateSettings({ offlineMode: !settings.offlineMode }),
    [handleUpdateSettings, settings.offlineMode]
  );
  const handleTopBarSignIn = useCallback(
    () => void handleSignInWithGoogle(),
    [handleSignInWithGoogle]
  );
  const handleTopBarOpenAccount = useCallback(() => navigate({ view: 'settings' }), [navigate]);
  const handleSaveTrackOfflineCb = useCallback(
    (t: Track, opts?: { forceUpgrade?: boolean }) => void handleSaveTrackOffline(t, opts),
    [handleSaveTrackOffline]
  );
  const handleRemoveOfflineTrackCb = useCallback(
    (id: string) => void handleRemoveOfflineTrack(id),
    [handleRemoveOfflineTrack]
  );
  const handleDownloadTrackFileCb = useCallback(
    (t: Track) => void handleDownloadTrackFile(t),
    [handleDownloadTrackFile]
  );
  const handleUpgradeAllPreviewsCb = useCallback(
    () => void handleUpgradeAllPreviews(),
    [handleUpgradeAllPreviews]
  );
  const handleLibrarySourceFilterChange = useCallback(
    (filter: LibrarySourceFilter) => navigate({ view: 'library', sourceFilter: filter }),
    [navigate]
  );
  const handleOpenPlaylistCb = useCallback(
    (playlistId: string) => navigate({ view: 'playlist', playlistId }),
    [navigate]
  );
  const handleOpenArtistCb = useCallback(
    (artistName: string) => navigate({ view: 'artist', artistName }),
    [navigate]
  );
  const failedDownloadsList = useMemo(
    () => Object.values(failedDownloads).sort((a, b) => b.timestamp - a.timestamp),
    [failedDownloads]
  );

  const handleRestoreSidebar = useCallback(
    () => handleUpdateCustomization({ showSidebar: true }),
    [handleUpdateCustomization]
  );
  const handleShowTopBar = useCallback(
    () => handleUpdateCustomization({ topBarPosition: 'above' }),
    [handleUpdateCustomization]
  );
  const handleGoExplore = useCallback(() => navigate({ view: 'explore' }), [navigate]);
  const handleOpenLabs = useCallback(() => navigate({ view: 'labs' }), [navigate]);
  const handleOpenOwnerDashboard = useCallback(() => {
    if (!isAppOwnerUser) return;
    navigate({ view: 'owner' });
  }, [isAppOwnerUser, navigate]);

  // Strict route guard: never leave an unauthorized user on the private owner route
  useEffect(() => {
    if (currentRoute.view === 'owner' && !isAppOwnerUser) {
      navigate({ view: 'home' });
    }
  }, [currentRoute.view, isAppOwnerUser, navigate]);
  const handleOpenProfileEdit = useCallback(() => setProfileEditOpen(true), []);
  const handleSignOutCb = useCallback(() => void handleSignOutAccount(), [handleSignOutAccount]);
  const handleSidebarCompactChange = useCallback(
    (compact: boolean) => handleUpdateCustomization({ sidebarStyle: compact ? 'compact' : 'full' }),
    [handleUpdateCustomization]
  );
  const handleSidebarWidthChange = useCallback(
    (width: number) => handleUpdateCustomization({ sidebarWidth: width }),
    [handleUpdateCustomization]
  );
  const handleRightPanelWidthChange = useCallback(
    (width: number) => handleUpdateCustomization({ rightPanelWidth: width }),
    [handleUpdateCustomization]
  );
  const handleSidebarOpenJoinCollab = useCallback(() => {
    setMobileSidebarOpen(false);
    setJoinCollabCodeError(null);
    setJoinCollabCodeOpen(true);
  }, []);
  const handleCloseRightPanel = useCallback(() => {
    userClosedRightPanelRef.current = true;
    setRightPanelOpen(false);
  }, []);
  const handleOpenRightEdgeNowPlaying = useCallback(() => {
    userClosedRightPanelRef.current = false;
    setRightPanelTab('now_playing');
    setRightPanelOpen(true);
  }, []);
  const handleMoreLikeCurrent = useCallback(() => {
    const t = currentTrackRef.current;
    if (t) void handleMoreLikeThis(t);
  }, [handleMoreLikeThis]);
  const handlePlayFromQueue = useCallback((t: Track) => playTrack(t), [playTrack]);
  const handlePlayRecentTrack = useCallback(
    (t: Track) => playTrack(t, recentTracks, 'Recently played'),
    [playTrack, recentTracks]
  );
  const handleOpenFullscreenLyricsCb = useCallback(() => setFullscreenLyricsOpen(true), []);
  const handleToggleCanvasClipsCb = useCallback(
    (canvasClipsEnabled: boolean) => handleUpdateSettings({ canvasClipsEnabled }),
    [handleUpdateSettings]
  );
  const handleToggleMiniPlayerCb = useCallback(
    () => void handleToggleMiniPlayer(),
    [handleToggleMiniPlayer]
  );
  const handleUnlockMiniPlayerClickThroughCb = useCallback(
    () => handleSetMiniPlayerClickThrough(false),
    [handleSetMiniPlayerClickThrough]
  );
  const handleAutoMatchTracksCb = useCallback(
    (targets?: Track[]) => void handleAutoMatchAll(targets),
    [handleAutoMatchAll]
  );
  const handleCheckPlaylistUpdatesCb = useCallback(
    (id: string) => void handleCheckPlaylistUpdates(id),
    [handleCheckPlaylistUpdates]
  );
  const handlePauseMainPlaybackCb = useCallback(() => {
    if (isPlayingRef.current) {
      setIsPlaying(false);
      audioEngine.pause();
      youtubePlayerController.pause();
    }
  }, []);
  const handleSavePlaylistOfflineCb = useCallback(
    (list: Track[], pl: Playlist) => {
      if (currentRoute.view === 'mix') {
        const live = activeCuratedMix?.id === currentRoute.playlist.id ? activeCuratedMixTracks : currentRoute.tracks;
        if (live && live.length > 0) {
          handleAddOnlineTracks(live);
        }
      }
      void handleSavePlaylistOffline(list, pl);
    },
    [currentRoute, activeCuratedMix, activeCuratedMixTracks, handleAddOnlineTracks, handleSavePlaylistOffline]
  );
  const handlePlaylistOpenPublishCommunity = useCallback(
    (pl: Playlist) => handleOpenPublishCommunity(pl.id),
    [handleOpenPublishCommunity]
  );
  const handlePlaylistPlayTrack = useCallback(
    (track: Track, ctx: Track[], label?: string) => {
      const playlistTitle = label ?? activePlaylist?.name ?? (currentRoute.view === 'mix' ? currentRoute.playlist.name : '');
      if (currentRoute.view === 'mix') {
        const isLiveCuratedMix = activeCuratedMix?.id === currentRoute.playlist.id;
        const liveMixTracks = isLiveCuratedMix ? activeCuratedMixTracks : currentRoute.tracks;
        if (isLiveCuratedMix && activeCuratedMix) {
          handleRecordRecentMix(activeCuratedMix, activeCuratedMix.coverUrl);
        } else {
          recordCollection({
            id: currentRoute.playlist.id,
            kind: 'mix',
            title: currentRoute.playlist.name,
            coverUrl: currentRoute.playlist.artwork?.imageUrl,
            artwork: currentRoute.playlist.artwork,
            trackCount: liveMixTracks?.length ?? currentRoute.playlist.trackIds.length,
          });
        }
      }
      playTrack(track, ctx, playlistTitle);
    },
    [activePlaylist?.name, currentRoute, activeCuratedMix, activeCuratedMixTracks, handleRecordRecentMix, recordCollection, playTrack]
  );
  const handleHomeOpenCommunityPlaylist = useCallback(
    (doc: PublicPlaylistDoc) => void handleOpenCommunityPlaylist(doc),
    [handleOpenCommunityPlaylist]
  );
  const handleHomePlayCommunityPlaylist = useCallback(
    (doc: PublicPlaylistDoc) => void handlePlayCommunityPlaylist(doc),
    [handlePlayCommunityPlaylist]
  );
  const handleHomeOpenPublishCommunity = useCallback(
    () => handleOpenPublishCommunity(null),
    [handleOpenPublishCommunity]
  );
  const handleHomeRefreshCommunity = useCallback(
    () => void refreshCommunityPlaylists(true),
    [refreshCommunityPlaylists]
  );
  const handleDisableOfflineMode = useCallback(
    () => handleUpdateSettings({ offlineMode: false }),
    [handleUpdateSettings]
  );

  const isLiveCuratedMix =
    currentRoute.view === 'mix' && activeCuratedMix?.id === currentRoute.playlist.id;
  const liveMixTracks = isLiveCuratedMix
    ? activeCuratedMixTracks
    : currentRoute.view === 'mix'
    ? currentRoute.tracks
    : undefined;
  const resolvedPlaylistView = useMemo(() => {
    if (currentRoute.view === 'mix') {
      return isLiveCuratedMix
        ? {
            ...currentRoute.playlist,
            trackIds: activeCuratedMixTracks.map((t) => t.id),
          }
        : currentRoute.playlist;
    }
    return activePlaylist;
  }, [currentRoute, isLiveCuratedMix, activeCuratedMixTracks, activePlaylist]);

  const activeCollabDoc =
    currentRoute.view === 'playlist' && resolvedPlaylistView
      ? collabPlaylists.find((c) => c.collabId === resolvedPlaylistView.id) ?? null
      : null;
  const isResolvedCollab = Boolean(activeCollabDoc);
  const isResolvedCollabOwner = isResolvedCollab
    ? isCollabOwner(activeCollabDoc, user?.uid)
    : true;
  const activeCollabDocs =
    isResolvedCollab && resolvedPlaylistView ? collabTracksById[resolvedPlaylistView.id] : undefined;
  const activeCollabAddedByUidMap = useMemo(() => {
    if (!activeCollabDocs || activeCollabDocs.length === 0) return null;
    return new Map(activeCollabDocs.map((ct) => [ct.trackId, ct.addedByUid]));
  }, [activeCollabDocs]);
  const activePlaylistCanRemoveTrack = useMemo(() => {
    if (!isResolvedCollab) return undefined;
    return (tid: string) =>
      canMemberRemoveCollabTrack({
        ownerId: activeCollabDoc?.ownerId,
        addedByUid: activeCollabAddedByUidMap?.get(tid),
        userUid: user?.uid,
      });
  }, [isResolvedCollab, activeCollabDoc?.ownerId, activeCollabAddedByUidMap, user?.uid]);
  const activeCollabTrackContributors = useMemo(() => {
    if (!resolvedPlaylistView) return undefined;
    const cTracks = collabTracksById[resolvedPlaylistView.id];
    if (!cTracks || cTracks.length === 0) return undefined;
    const map: Record<string, CollabTrackContributor> = {};
    for (const ct of cTracks) {
      map[ct.trackId] = {
        uid: ct.addedByUid,
        displayName: ct.addedByName,
        username: ct.addedByUsername,
        photoUrl: ct.addedByPhotoUrl,
      };
    }
    return map;
  }, [resolvedPlaylistView, collabTracksById]);
  const emptyCollabMembersRef = useRef<CollabMemberDoc[]>([]);
  const activeCollabMembers = resolvedPlaylistView
    ? collabMembersById[resolvedPlaylistView.id] ?? emptyCollabMembersRef.current
    : emptyCollabMembersRef.current;

  const activeCommunityDoc =
    currentRoute.view === 'mix' && resolvedPlaylistView
      ? communityByPublicId.get(resolvedPlaylistView.id) ?? null
      : null;
  const handlePlaylistUnpublishCommunity = useMemo(() => {
    if (!activeCommunityDoc) return undefined;
    return () => {
      void handleUnpublishCommunityPlaylist(activeCommunityDoc.publicId, activeCommunityDoc.name).catch(() => {
        showToast('Could not unpublish this playlist right now.');
      });
    };
  }, [activeCommunityDoc, handleUnpublishCommunityPlaylist, showToast]);

  const effectiveRightPanelSide = resolveEffectiveRightPanelSide(
    customization.sidebarSide,
    customization.rightPanelSide
  );

  const workspaceLayout = useMemo(
    () =>
      computeResponsiveWorkspaceLayout({
        windowWidth,
        showSidebar: customization.showSidebar,
        preferredSidebarCompact: customization.sidebarStyle === 'compact',
        preferredSidebarWidth: customization.sidebarWidth,
        rightPanelOpen,
        preferredRightPanelWidth: customization.rightPanelWidth,
      }),
    [
      windowWidth,
      customization.showSidebar,
      customization.sidebarStyle,
      customization.sidebarWidth,
      rightPanelOpen,
      customization.rightPanelWidth,
    ]
  );

  const sidebarNode = customization.showSidebar ? (
    <Sidebar
      route={currentRoute}
      tracks={tracks}
      playlists={combinedPlaylists}
      collabMemberCounts={collabMemberCounts}
      collabRoleById={collabRoleById}
      likedCount={likedTrackIds.size}
      mobileOpen={mobileSidebarOpen}
      playlistDownloadProgress={playlistDownloadProgress}
      side={customization.sidebarSide}
      showPlaylists={customization.showSidebarPlaylists}
      compactRail={workspaceLayout.effectiveSidebarCompact}
      preferredWidth={customization.sidebarWidth}
      maxExpandedWidth={workspaceLayout.effectiveSidebarWidth}
      onCompactRailChange={handleSidebarCompactChange}
      onWidthChange={handleSidebarWidthChange}
      onCloseMobile={handleCloseMobileSidebar}
      onNavigate={navigate}
      onOpenCreatePlaylist={handleSidebarOpenCreatePlaylist}
      onOpenImportLink={handleSidebarOpenImportLink}
      onOpenJoinCollab={handleSidebarOpenJoinCollab}
      onDeletePlaylist={handleSidebarDeletePlaylist}
      onDropTrackToPlaylist={handleAddToPlaylist}
      onDropTrackToLiked={handleDropTrackToLiked}
      onDropTrackToOffline={handleDropTrackToOffline}
      onDropFilesToTarget={handleDropFilesToTarget}
    />
  ) : null;

  const isOverlayRightPanel = workspaceLayout.rightPanelMode === 'overlay';

  const rightPanelNode = (
    <>
      {!rightPanelOpen && (
        <button
          type="button"
          onClick={handleOpenRightEdgeNowPlaying}
          aria-label="Show Now Playing panel"
          className={`vesper-right-edge-toggle group relative hidden w-[40px] shrink-0 cursor-pointer items-center justify-center ${
            effectiveRightPanelSide === 'left' ? 'border-r' : 'border-l'
          } border-white/[0.08] bg-[#0a0a0e] transition-colors duration-150 hover:bg-[#111116] focus-visible:bg-[#111116] focus-visible:outline-none md:flex`}
        >
          <span
            className={`vesper-right-edge-handle flex h-[104px] w-[28px] flex-col items-center justify-center gap-2.5 rounded-xl border border-white/[0.14] bg-[#14141a] text-[#e4e4ec] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_10px_28px_-6px_rgba(0,0,0,0.65)] transition-all duration-150 ease-out ${
              effectiveRightPanelSide === 'left'
                ? 'group-hover:translate-x-[1px]'
                : 'group-hover:-translate-x-[1px]'
            } group-hover:text-white group-active:scale-[0.97] group-focus-visible:ring-2 group-focus-visible:ring-[#F06078]/65`}
          >
            <span
              aria-hidden="true"
              className="vesper-right-edge-grip h-2.5 w-[2px] rounded-full bg-white/[0.22] transition-colors duration-150"
            />
            {effectiveRightPanelSide === 'left' ? (
              <ChevronRight
                className="h-[19px] w-[19px] shrink-0 stroke-[2.25] transition-transform duration-150 ease-out group-hover:translate-x-[1.5px]"
                aria-hidden="true"
              />
            ) : (
              <ChevronLeft
                className="h-[19px] w-[19px] shrink-0 stroke-[2.25] transition-transform duration-150 ease-out group-hover:-translate-x-[1.5px]"
                aria-hidden="true"
              />
            )}
            <span
              aria-hidden="true"
              className="vesper-right-edge-grip h-2.5 w-[2px] rounded-full bg-white/[0.22] transition-colors duration-150"
            />
          </span>
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute ${
              effectiveRightPanelSide === 'left'
                ? 'left-[calc(100%+10px)] -translate-x-1'
                : 'right-[calc(100%+10px)] translate-x-1'
            } top-1/2 z-30 -translate-y-1/2 whitespace-nowrap rounded-lg border border-white/[0.14] bg-[#121218]/95 px-2.5 py-1.5 text-[12px] font-medium tracking-[0.01em] text-[#f4f4f8] opacity-0 shadow-[0_12px_28px_rgba(0,0,0,0.65)] backdrop-blur-md transition-all duration-150 ease-out group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100`}
          >
            Now Playing
          </span>
        </button>
      )}

      {rightPanelOpen && (
        <>
          <div
            className={isOverlayRightPanel ? 'fixed inset-0 z-40 bg-black/55' : 'hidden'}
            aria-hidden="true"
            onClick={handleCloseRightPanel}
          />
          <RightPanel
            tab={rightPanelTab}
            side={effectiveRightPanelSide}
            preferredWidth={customization.rightPanelWidth}
            overlayMode={isOverlayRightPanel}
            maxPanelWidth={workspaceLayout.effectiveRightPanelWidth}
            onWidthChange={handleRightPanelWidthChange}
            currentTrack={currentTrack}
            currentTimeSec={currentTimeSec}
            lyrics={activeLyrics}
            queueTracks={queueTracks}
            recentTracks={recentTracks}
            queueContextLabel={queueContextLabel}
            smartShuffle={smartShuffle}
            isLiked={currentTrack ? likedTrackIds.has(currentTrack.id) : false}
            onToggleLike={handleToggleCurrentLike}
            onMoreLikeThis={currentTrack ? handleMoreLikeCurrent : undefined}
            continuationStartIndex={continuationStartIndex}
            continuationLabel={continuationState.label}
            onOpenArtist={handleOpenArtistCb}
            onShareTrack={handleOpenShareTrack}
            onTabChange={setRightPanelTab}
            onClose={handleCloseRightPanel}
            onSeek={handleSeek}
            onPlayFromQueue={handlePlayFromQueue}
            onPlayRecent={handlePlayRecentTrack}
            onMoveQueueItem={handleMoveQueueItem}
            onReorderQueueItem={handleReorderQueueItem}
            onRemoveQueueItem={handleRemoveQueueItem}
            onClearQueue={handleClearQueue}
            onSaveQueueAsPlaylist={handleSaveQueueAsPlaylist}
            lyricsOffsetSec={activeLyricsOffsetSec}
            onAdjustLyricsOffset={handleAdjustLyricsOffset}
            onResetLyricsOffset={handleResetLyricsOffset}
            onToggleSmartShuffle={handleToggleSmartShuffle}
            onOpenFullscreenLyrics={handleOpenFullscreenLyricsCb}
            isPlaying={isPlaying}
            canvasClipsEnabled={settings.canvasClipsEnabled !== false}
            onToggleCanvasClips={handleToggleCanvasClipsCb}
          />
        </>
      )}
    </>
  );

  const playerBarNode = (
    <PlayerBar
      currentTrack={currentTrack}
      isPlaying={isPlaying}
      currentTimeSec={currentTimeSec}
      durationSec={currentTrack?.durationSec ?? 0}
      volume={volume}
      muted={muted}
      smartShuffle={smartShuffle}
      repeatMode={repeatMode}
      isLiked={currentTrack ? likedTrackIds.has(currentTrack.id) : false}
      rightPanelOpen={rightPanelOpen}
      rightPanelTab={rightPanelTab}
      eq={eq}
      position={customization.playerBarPosition}
      compact={customization.playerBarStyle === 'compact'}
      layout={customization.playerBarLayout}
      progressPlacement={customization.playerBarProgressPlacement}
      showAlbumArt={customization.showAlbumArtInPlayerBar}
      showLike={customization.showLikeInPlayerBar}
      showShare={customization.showShareInPlayerBar}
      showShuffleRepeat={customization.showShuffleRepeatInPlayerBar}
      showLyrics={customization.showLyricsInPlayerBar}
      showQueue={customization.showQueueInPlayerBar}
      showMiniPlayer={customization.showMiniPlayerInPlayerBar}
      showTools={customization.showToolsInPlayerBar}
      showEq={customization.showEqInPlayerBar}
      showVolume={customization.showVolumeInPlayerBar}
      showAmbientEdgeLine={customization.showAmbientEdgeLine}
      onTogglePlay={handleTogglePlay}
      onPrev={handlePrev}
      onNext={handleNext}
      onSeek={handleSeek}
      onVolumeChange={handleVolumeChange}
      onToggleMute={handleToggleMute}
      onToggleSmartShuffle={handleToggleSmartShuffle}
      onCycleRepeat={handleCycleRepeat}
      onToggleLike={handleToggleCurrentLike}
      onToggleRightPanel={handleToggleRightPanel}
      onEqChange={handleEqChange}
      onOpenFullscreenLyrics={handleOpenFullscreenLyricsCb}
      onOpenArtist={handleOpenArtistCb}
      onShareTrack={handleOpenShareTrack}
      miniPlayerOpen={miniPlayerOpen || detachedMiniPlayerOpen}
      miniPlayerClickThrough={miniPlayerClickThrough}
      onToggleMiniPlayer={handleToggleMiniPlayerCb}
      onUnlockMiniPlayerClickThrough={handleUnlockMiniPlayerClickThroughCb}
      sleepMode={sleepMode}
      sleepRemainingSec={sleepRemainingSec}
      playbackRate={playbackRate}
      loopA={loopA}
      loopB={loopB}
      shuffleMode={shuffleMode}
      onSetSleepMinutes={handleSetSleepMinutes}
      onSetSleepEndOfTrack={handleSetSleepEndOfTrack}
      onSetPlaybackRate={handleSetPlaybackRate}
      onSetLoopA={handleSetLoopA}
      onSetLoopB={handleSetLoopB}
      onClearLoop={handleClearLoop}
      onSetShuffleMode={handleSetShuffleMode}
      onBlockCurrentTrack={handleBlockCurrentTrack}
      onBlockCurrentArtist={handleBlockCurrentArtist}
      onMoreLikeThis={currentTrack ? handleMoreLikeCurrent : undefined}
      onSaveTrackOffline={handleSaveTrackOfflineCb}
      onRemoveOfflineTrack={handleRemoveOfflineTrackCb}
      onDownloadTrackFile={handleDownloadTrackFileCb}
      downloadingTrackId={downloadingTrackId}
      backgroundPlayback={settings.backgroundPlayback !== false}
      onToggleBackgroundPlayback={toggleBackgroundPlayback}
    />
  );

  return (
    <div
      className="vesper-app-shell flex h-[100dvh] w-full flex-col overflow-hidden bg-[#070709] text-[#FCFCFC]"
      style={{ '--vesper-ambient-rgb': ambientRgb } as React.CSSProperties}
    >
      {customization.playerBarPosition === 'top' && playerBarNode}

      {/* Main Desktop Workspace Row */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {customization.sidebarSide === 'left' && sidebarNode}
        {effectiveRightPanelSide === 'left' && rightPanelNode}

        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          {customization.topBarPosition === 'above' && (
            <TopBar
              searchQuery={searchQuery}
              canGoBack={historyIndex > 0}
              canGoForward={historyIndex < history.length - 1}
              isHomeActive={currentRoute.view === 'home'}
              isExploreActive={currentRoute.view === 'explore'}
              isLabsActive={currentRoute.view === 'labs'}
              showHistoryArrows={customization.showHistoryArrows}
              showPartyButton={customization.showPartyButton}
              showOfflineControl={customization.showOfflineControl}
              showRestoreSidebarButton={!customization.showSidebar}
              onRestoreSidebar={handleRestoreSidebar}
              position="above"
              searchAlign={customization.topBarSearchAlign}
              compact={customization.topBarStyle === 'compact'}
              onGoBack={goBack}
              onGoForward={goForward}
              onGoHome={handleGoHome}
              onGoExplore={handleGoExplore}
              onOpenLabs={handleOpenLabs}
              isAppOwner={isAppOwnerUser}
              isOwnerDashboardActive={currentRoute.view === 'owner'}
              onOpenOwnerDashboard={isAppOwnerUser ? handleOpenOwnerDashboard : undefined}
              onSearchChange={handleSearchChange}
              onSearchSubmit={handleSearchSubmit}
              onSearchFocus={handleSearchFocus}
              onOpenMobileMenu={handleOpenMobileSidebar}
              partyActive={Boolean(partyRoom)}
              partyMemberCount={partyRoom?.members.length ?? 0}
              onToggleParty={handleToggleParty}
              offlineMode={settings.offlineMode}
              isOnline={isOnline}
              onToggleOfflineMode={handleToggleOfflineMode}
              user={displayUser}
              authBusy={authBusy}
              cloudSyncing={cloudSyncing}
              onSignIn={handleTopBarSignIn}
              onOpenAccount={handleTopBarOpenAccount}
              onEditProfile={user ? handleOpenProfileEdit : undefined}
              onOpenImportLink={handleSidebarOpenImportLink}
              onOpenImportCsv={handleSidebarOpenImportCsv}
              onSignOut={user ? handleSignOutCb : undefined}
            />
          )}

          {customization.topBarPosition === 'hidden' && (
            <div className="pointer-events-none absolute top-3 right-3 z-30 flex items-center gap-1.5">
              {!customization.showSidebar && (
                <button
                  type="button"
                  onClick={handleRestoreSidebar}
                  aria-label="Show sidebar"
                  className="pointer-events-auto cursor-pointer rounded-full border border-white/[0.14] bg-[#121218]/90 px-3 py-1.5 text-[11.5px] font-medium text-[#e4e4ec] shadow-lg backdrop-blur-md transition-colors hover:bg-[#1a1a22] hover:text-[#FCFCFC]"
                >
                  Show sidebar
                </button>
              )}
              <button
                type="button"
                onClick={handleShowTopBar}
                aria-label="Show search bar"
                data-testid="restore-topbar-btn"
                className="pointer-events-auto cursor-pointer rounded-full border border-white/[0.14] bg-[#121218]/90 px-3 py-1.5 text-[11.5px] font-medium text-[#e4e4ec] shadow-lg backdrop-blur-md transition-colors hover:bg-[#1a1a22] hover:text-[#FCFCFC]"
              >
                Show search
              </button>
            </div>
          )}

          <OfflineIndicator
            offlineMode={settings.offlineMode}
            isOnline={isOnline}
            offlineTrackCount={offlineTracks.length}
            onDisableOfflineMode={handleDisableOfflineMode}
          />

          {globalAppConfig.announcementEnabled &&
            globalAppConfig.announcementText.trim().length > 0 &&
            bannerDismissedText !== globalAppConfig.announcementText && (
              <div
                role="status"
                aria-live="polite"
                className={`flex items-center justify-between gap-3 border-b px-4 py-2 text-[12.5px] font-medium ${
                  globalAppConfig.announcementLevel === 'alert'
                    ? 'border-[#F85038]/35 bg-[#F85038]/14 text-[#ffd9d2]'
                    : globalAppConfig.announcementLevel === 'warn'
                      ? 'border-[#f5ab5a]/35 bg-[#f5ab5a]/14 text-[#fde7ca]'
                      : 'border-[#69b8ff]/30 bg-[#69b8ff]/12 text-[#d8ecff]'
                }`}
              >
                <span className="min-w-0 truncate">{globalAppConfig.announcementText}</span>
                <button
                  type="button"
                  onClick={() => setBannerDismissedText(globalAppConfig.announcementText)}
                  className="shrink-0 cursor-pointer rounded px-2 py-0.5 text-[11px] font-semibold opacity-80 transition-opacity hover:opacity-100"
                >
                  Dismiss
                </button>
              </div>
            )}

          <main ref={mainScrollRef} className="vesper-ambient-canvas min-h-0 flex-1 overflow-y-auto">
            {currentRoute.view === 'home' && (
              <HomeView
                tracks={tracks}
                playlists={combinedPlaylists}
                recentIds={recentIds}
                likedTrackIds={likedTrackIds}
                followedArtists={followedArtists}
                playCounts={playCounts}
                blockedTrackIds={blockedTrackIdSet}
                blockedTrackKeys={blockedTrackKeySet}
                blockedArtistKeys={blockedArtistKeySet}
                vibeBoosts={vibeBoosts}
                userName={homeUserName}
                onOpenCuratedMix={handleOpenCuratedMix}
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
                onMoreLikeThis={handleHomeMoreLikeThis}
                recentCollections={recentCollections}
                activeCollectionKey={activeCollectionKey}
                onOpenRecentCollection={handleOpenRecentCollection}
                onPlayRecentCollection={handlePlayRecentCollection}
                onClearRecentCollections={handleClearRecentCollections}
                onRecordRecentMix={handleRecordRecentMix}
                onCreatePlaylist={handleHomeCreatePlaylist}
                onOpenImportLink={handleHomeOpenImportLink}
                onOpenImportCsv={handleHomeOpenImportCsv}
                effectiveOffline={effectiveOffline}
                onNotifyOffline={handleHomeNotifyOffline}
                communityPlaylists={communityPlaylists}
                communityLoading={communityLoading}
                loadingCommunityId={loadingCommunityId}
                onOpenCommunityPlaylist={handleHomeOpenCommunityPlaylist}
                onPlayCommunityPlaylist={handleHomePlayCommunityPlaylist}
                onOpenPublishCommunity={handleHomeOpenPublishCommunity}
                onRefreshCommunity={handleHomeRefreshCommunity}
                currentUserUid={user?.uid ?? null}
                homeShelves={customization.homeShelves}
              />
            )}

            {currentRoute.view === 'explore' && (
              <ExploreView
                tracks={tracks}
                playlists={combinedPlaylists}
                recentIds={recentIds}
                followedArtists={followedArtists}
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
                onShareTrack={handleOpenShareTrack}
                onNavigate={navigate}
                onSaveTrackOffline={handleSaveTrackOfflineCb}
                onRemoveOfflineTrack={handleRemoveOfflineTrackCb}
                onDownloadTrackFile={handleDownloadTrackFileCb}
                onChooseDownloadSource={handleOpenDownloadSourcePicker}
                downloadingTrackId={downloadingTrackId}
                blockedTrackIds={blockedTrackIdSet}
                blockedTrackKeys={blockedTrackKeySet}
                blockedArtistKeys={blockedArtistKeySet}
              />
            )}

            {currentRoute.view === 'labs' && (
              <LabsView
                tracks={tracks}
                playlists={combinedPlaylists}
                likedTrackIds={likedTrackIds}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                labEffects={labEffects}
                onChangeLabEffects={handleChangeLabEffects}
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
                onPauseMainPlayer={handlePauseMainPlaybackCb}
                onSaveMixAsPlaylist={handleSaveLabMixPlaylist}
              />
            )}

            {currentRoute.view === 'library' && (
              <LibraryView
                tracks={tracks}
                recentIds={recentIds}
                playlists={combinedPlaylists}
                likedTrackIds={likedTrackIds}
                sourceFilter={currentRoute.sourceFilter ?? 'recent'}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                autoMatchProgress={autoMatchProgress}
                onAutoMatchAll={handleAutoMatchAll}
                onSourceFilterChange={handleLibrarySourceFilterChange}
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
                onSmartShufflePlay={handleSmartShufflePlay}
                onToggleLike={handleToggleLike}
                onPlayNext={handlePlayNext}
                onAddToPlaylist={handleAddToPlaylist}
                onOpenSpotify={setSpotifyTrack}
                onLinkTrack={setLinkTrackTarget}
                onShareTrack={handleOpenShareTrack}
                onOpenImportCsv={handleHomeOpenImportCsv}
                onOpenPasteSpotifyLink={handleHomeOpenImportLink}
                onOpenAddLocal={handleOpenAddLocal}
                onOpenAddFolder={handleOpenAddFolder}
                onOpenAddAudioUrl={handleOpenAddAudioUrl}
                onSaveTrackOffline={handleSaveTrackOfflineCb}
                onRemoveOfflineTrack={handleRemoveOfflineTrackCb}
                onClearOfflineTracks={requestClearAllOfflineTracks}
                onRemoveRecentTrack={handleRemoveRecentTrack}
                onClearRecentTracks={handleClearRecentTracks}
                onClearFavorites={handleClearFavorites}
                onRemoveUnmatchedTrack={handleRemoveUnmatchedTrack}
                onClearUnmatchedTracks={handleClearUnmatchedTracks}
                onDownloadTrackFile={handleDownloadTrackFileCb}
                onChooseDownloadSource={handleOpenDownloadSourcePicker}
                downloadingTrackId={downloadingTrackId}
                activeDownloadIds={activeDownloadIds}
                failedDownloads={failedDownloadsList}
                upgradingPreviews={upgradingPreviews}
                effectiveOffline={effectiveOffline}
                playlistDownloadProgress={playlistDownloadProgress}
                onCancelPlaylistDownload={handleCancelPlaylistDownload}
                onRetryFailedDownload={handleRetryFailedDownload}
                onRetryAllFailedDownloads={handleRetryAllFailedDownloads}
                onDismissFailedDownload={clearFailedDownload}
                onClearFailedDownloads={handleClearFailedDownloads}
                onUpgradeAllPreviews={handleUpgradeAllPreviewsCb}
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
                onOpenPlaylist={handleOpenPlaylistCb}
                onOpenArtist={handleOpenArtistCb}
                blockedTrackIds={blockedTrackIdSet}
                blockedTrackKeys={blockedTrackKeySet}
                blockedArtistKeys={blockedArtistKeySet}
              />
            )}

            {currentRoute.view === 'artist' && (
              <ArtistView
                artistName={currentRoute.artistName}
                catalog={tracks}
                playlists={combinedPlaylists}
                likedTrackIds={likedTrackIds}
                currentTrackId={currentTrackId}
                isPlaying={isPlaying}
                onBack={goBack}
                onOpenArtist={handleOpenArtistCb}
                onPlayTrack={playTrack}
                onTogglePlay={handleTogglePlay}
                onSmartShufflePlay={handleSmartShufflePlay}
                onToggleLike={handleToggleLike}
                onPlayNext={handlePlayNext}
                onAddToPlaylist={handleAddToPlaylist}
                onAddOnlineTracks={handleAddOnlineTracks}
                onOpenSpotify={setSpotifyTrack}
                onLinkTrack={setLinkTrackTarget}
                onShareTrack={handleOpenShareTrack}
                onSaveTrackOffline={handleSaveTrackOfflineCb}
                onRemoveOfflineTrack={handleRemoveOfflineTrackCb}
                onDownloadTrackFile={handleDownloadTrackFileCb}
                onChooseDownloadSource={handleOpenDownloadSourcePicker}
                blockedTrackIds={blockedTrackIdSet}
                blockedTrackKeys={blockedTrackKeySet}
                blockedArtistKeys={blockedArtistKeySet}
                onUnblockArtist={handleUnblockArtist}
              />
            )}

            {((currentRoute.view === 'playlist' && activePlaylist) || currentRoute.view === 'mix') &&
              resolvedPlaylistView && (
                <PlaylistView
                  playlist={resolvedPlaylistView}
                  allTracks={tracks}
                  playlists={combinedPlaylists}
                  likedTrackIds={likedTrackIds}
                  currentTrackId={currentTrackId}
                  isPlaying={isPlaying}
                  onPlayTrack={handlePlaylistPlayTrack}
                  onTogglePlay={handleTogglePlay}
                  onSmartShufflePlay={handleSmartShufflePlay}
                  onToggleLike={handleToggleLike}
                  onPlayNext={handlePlayNext}
                  onMoreLikeThis={handleHomeMoreLikeThis}
                  onAddToPlaylist={handleAddToPlaylist}
                  onOpenSpotify={setSpotifyTrack}
                  onLinkTrack={setLinkTrackTarget}
                  onShareTrack={handleOpenShareTrack}
                  onMoveTrack={handleMovePlaylistTrack}
                  onReorderTrack={handleReorderPlaylistTrack}
                  onUpdatePlaylist={handleUpdatePlaylist}
                  onAddTracksToPlaylist={handleAddTracksToPlaylist}
                  onRemoveTrack={handleRemovePlaylistTrack}
                  onDeletePlaylist={requestDeletePlaylist}
                  onExportCsv={handleExportCsv}
                  onRemoveDuplicates={handleRemovePlaylistDuplicates}
                  onDuplicatePlaylist={handleDuplicatePlaylist}
                  onSortPlaylist={handleSortPlaylist}
                  onRepairPlaylist={handleRepairPlaylist}
                  autoMatchProgress={autoMatchProgress}
                  onAutoMatchTracks={handleAutoMatchTracksCb}
                  onSaveTrackOffline={handleSaveTrackOfflineCb}
                  onRemoveOfflineTrack={handleRemoveOfflineTrackCb}
                  onDownloadTrackFile={handleDownloadTrackFileCb}
                  onChooseDownloadSource={handleOpenDownloadSourcePicker}
                  onSavePlaylistOffline={handleSavePlaylistOfflineCb}
                  onRemovePlaylistOffline={requestRemovePlaylistOffline}
                  playlistDownloadProgress={playlistDownloadProgress}
                  onCancelPlaylistDownload={handleCancelPlaylistDownload}
                  downloadingTrackId={downloadingTrackId}
                  isEphemeralMix={currentRoute.view === 'mix'}
                  mixTracks={liveMixTracks}
                  mixExpanding={isLiveCuratedMix ? mixExpanding : false}
                  mixTargetCount={isLiveCuratedMix ? activeCuratedMix?.targetCount : undefined}
                  onRefreshMix={isLiveCuratedMix ? handleRefreshCuratedMix : undefined}
                  onSaveMixToLibrary={handleSaveMixToLibrary}
                  onSharePlaylist={handleOpenSharePlaylist}
                  onCheckPlaylistUpdates={handleCheckPlaylistUpdatesCb}
                  onTogglePlaylistAutoSync={handleTogglePlaylistAutoSync}
                  onLinkPlaylistSourceUrl={handleLinkPlaylistSourceUrl}
                  syncingPlaylistId={syncingPlaylistId}
                  onOpenArtist={handleOpenArtistCb}
                  onPauseMainPlayback={handlePauseMainPlaybackCb}
                  blockedTrackIds={blockedTrackIdSet}
                  blockedTrackKeys={blockedTrackKeySet}
                  blockedArtistKeys={blockedArtistKeySet}
                  isCollab={isResolvedCollab}
                  isCollabOwner={isResolvedCollabOwner}
                  canEditDetails={!isResolvedCollab || isResolvedCollabOwner}
                  canRemoveTrack={activePlaylistCanRemoveTrack}
                  collabMembers={activeCollabMembers}
                  collabTrackContributors={activeCollabTrackContributors}
                  onOpenCollaborate={handleOpenCollaborate}
                  isPublicCommunity={Boolean(activeCommunityDoc)}
                  communityOwnerName={activeCommunityDoc?.ownerName}
                  communityOwnerPhotoUrl={activeCommunityDoc?.ownerPhotoUrl}
                  communityOwnerBadge={activeCommunityDoc?.ownerBadge}
                  communityGenre={activeCommunityDoc?.genre}
                  isCommunityOwner={
                    currentRoute.view === 'mix' &&
                    isCommunityPlaylistOwner(activeCommunityDoc ?? undefined, user?.uid)
                  }
                  isPublishedInCommunity={
                    currentRoute.view === 'playlist' &&
                    Boolean(communityBySourceId[resolvedPlaylistView.id])
                  }
                  isSignedIn={Boolean(user)}
                  onOpenPublishCommunity={
                    currentRoute.view === 'playlist' && !isResolvedCollab
                      ? handlePlaylistOpenPublishCommunity
                      : undefined
                  }
                  onUnpublishCommunity={handlePlaylistUnpublishCommunity}
                />
              )}

            {currentRoute.view === 'search' && (
              <SearchView
                query={currentRoute.query}
                snapshot={searchSnapshot}
                recentSearches={recentSearches}
                globalHits={tracks
                  .filter(
                    (t) =>
                      t.playable &&
                      t.source !== 'radio' &&
                      !isHiddenTrack(t) &&
                      (t.source === 'deezer' || t.featuredTag === 'Trending')
                  )
                  .sort((a, b) => (b.plays || 0) - (a.plays || 0))
                  .slice(0, 12)}
                playlists={combinedPlaylists}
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
                onShareTrack={handleOpenShareTrack}
                onNavigate={navigate}
                onSaveTrackOffline={(t) => void handleSaveTrackOffline(t)}
                onRemoveOfflineTrack={(id) => void handleRemoveOfflineTrack(id)}
                onDownloadTrackFile={(t) => void handleDownloadTrackFile(t)}
                onChooseDownloadSource={handleOpenDownloadSourcePicker}
                downloadingTrackId={downloadingTrackId}
                blockedTrackIds={blockedTrackIdSet}
                blockedTrackKeys={blockedTrackKeySet}
                blockedArtistKeys={blockedArtistKeySet}
              />
            )}

            {currentRoute.view === 'settings' && (
              <SettingsView
                settings={settings}
                cacheStats={cacheStats}
                providerStatus={providerStatus}
                onUpdateSettings={handleUpdateSettings}
                onOpenAddLocal={handleOpenAddLocal}
                onScanFolder={handleScanFolder}
                onClearCache={handleClearCache}
                onExportBackup={handleExportBackup}
                onImportBackup={handleImportBackup}
                shuffleMode={shuffleMode}
                onSetShuffleMode={handleSetShuffleMode}
                startScreen={startScreen}
                onSetStartScreen={handleSetStartScreen}
                blockedTracks={blockedTracks}
                onUnblockTrack={handleUnblockTrack}
                onClearBlockedTracks={handleClearBlockedTracks}
                blockedArtists={blockedArtists}
                onUnblockArtist={handleUnblockArtist}
                onClearBlockedArtists={handleClearBlockedArtists}
                user={displayUser}
                authBusy={authBusy}
                cloudSyncing={cloudSyncing}
                lastCloudSyncedAt={lastCloudSyncedAt}
                onSignIn={() => void handleSignInWithGoogle()}
                onSignOut={() => void handleSignOutAccount()}
                onSyncNow={() => void handleSyncNow()}
                isOnline={isOnline}
                offlineTracks={savedOfflineTracks}
                offlineTotalBytes={offlineTotalBytes}
                onDownloadTrackFile={(t) => void handleDownloadTrackFile(t)}
                onRemoveOfflineTrack={(id) => void handleRemoveOfflineTrack(id)}
                onClearOfflineTracks={requestClearAllOfflineTracks}
                isDesktopRuntime={isDesktopRuntime}
                closeToTray={closeToTray}
                onToggleCloseToTray={handleToggleCloseToTray}
                discordRpcEnabled={discordRpcEnabled}
                onToggleDiscordRpc={handleToggleDiscordRpc}
                discordDisplayMode={discordDisplayMode}
                onChangeDiscordDisplayMode={handleChangeDiscordDisplayMode}
                discordPauseBehavior={discordPauseBehavior}
                onChangeDiscordPauseBehavior={handleChangeDiscordPauseBehavior}
                listenAlongHosting={
                  listenHostSessionId
                    ? {
                        sessionId: listenHostSessionId,
                        listenerCount: listenHostListenerCount,
                        inviteUrl: listenHostInviteUrl,
                      }
                    : null
                }
                listenAlongStatusMessage={listenHostStatusMessage}
                listenAlongBusy={listenHostBusy}
                onStartListenAlongHost={() => void handleStartLiveListenHost()}
                onStopListenAlongHost={() => void handleStopLiveListenHost()}
                onCopyListenAlongLink={() => void handleCopyLiveListenLink()}
                onEditProfile={user ? () => setProfileEditOpen(true) : undefined}
                requestedSection={settingsSectionRequest}
                desktopUpdateState={desktopUpdateState}
                onCheckForDesktopUpdates={() => void handleCheckDesktopUpdates({ manual: true })}
                onInstallDesktopUpdate={() => void handleInstallDesktopUpdate()}
                customization={customization}
                ambientRgb={ambientRgb}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                onClose={() => (historyIndex > 0 ? goBack() : navigate({ view: 'home' }))}
                onUpdateCustomization={handleUpdateCustomization}
                onUpdateMiniPlayerStyle={handleUpdateMiniPlayerStyle}
                onApplyPreset={handleApplyWorkspacePreset}
                onImportPreset={handleImportWorkspacePreset}
                onResetAppearance={handleResetAppearance}
                onResetAllCustomization={handleResetAllCustomization}
              />
            )}

            {currentRoute.view === 'owner' && isAppOwnerUser && (
              <Suspense
                fallback={
                  <div className="flex min-h-[40vh] items-center justify-center text-[13px] text-[#9696a4]">
                    Loading dashboard…
                  </div>
                }
              >
                <OwnerDashboardView
                  user={user}
                  playlists={playlists}
                  tracks={tracks}
                  onBack={() => (historyIndex > 0 ? goBack() : navigate({ view: 'home' }))}
                  onRepairPlaylist={handleRepairPlaylist}
                  onRepairAllPlaylists={handleRepairAllPlaylists}
                  onAppConfigUpdated={setGlobalAppConfig}
                  onToast={showToast}
                />
              </Suspense>
            )}
          </main>

          {customization.topBarPosition === 'below' && (
            <TopBar
              searchQuery={searchQuery}
              canGoBack={historyIndex > 0}
              canGoForward={historyIndex < history.length - 1}
              isHomeActive={currentRoute.view === 'home'}
              isExploreActive={currentRoute.view === 'explore'}
              isLabsActive={currentRoute.view === 'labs'}
              showHistoryArrows={customization.showHistoryArrows}
              showPartyButton={customization.showPartyButton}
              showOfflineControl={customization.showOfflineControl}
              showRestoreSidebarButton={!customization.showSidebar}
              onRestoreSidebar={() => handleUpdateCustomization({ showSidebar: true })}
              position="below"
              searchAlign={customization.topBarSearchAlign}
              compact={customization.topBarStyle === 'compact'}
              onGoBack={goBack}
              onGoForward={goForward}
              onGoHome={handleGoHome}
              onGoExplore={() => navigate({ view: 'explore' })}
              onOpenLabs={() => navigate({ view: 'labs' })}
              isAppOwner={isAppOwnerUser}
              isOwnerDashboardActive={currentRoute.view === 'owner'}
              onOpenOwnerDashboard={isAppOwnerUser ? handleOpenOwnerDashboard : undefined}
              onSearchChange={handleSearchChange}
              onSearchSubmit={handleSearchSubmit}
              onSearchFocus={handleSearchFocus}
              onOpenMobileMenu={handleOpenMobileSidebar}
              partyActive={Boolean(partyRoom)}
              partyMemberCount={partyRoom?.members.length ?? 0}
              onToggleParty={handleToggleParty}
              offlineMode={settings.offlineMode}
              isOnline={isOnline}
              onToggleOfflineMode={handleToggleOfflineMode}
              user={displayUser}
              authBusy={authBusy}
              cloudSyncing={cloudSyncing}
              onSignIn={handleTopBarSignIn}
              onOpenAccount={handleTopBarOpenAccount}
              onEditProfile={user ? () => setProfileEditOpen(true) : undefined}
              onOpenImportLink={handleSidebarOpenImportLink}
              onOpenImportCsv={handleSidebarOpenImportCsv}
              onSignOut={user ? () => void handleSignOutAccount() : undefined}
            />
          )}
        </div>

        {effectiveRightPanelSide === 'right' && rightPanelNode}
        {customization.sidebarSide === 'right' && sidebarNode}
      </div>

      {/* Persistent Transport Bar */}
      {customization.playerBarPosition !== 'top' && playerBarNode}

      {/* Mobile Bottom Tab Bar */}
      <MobileNavBar route={currentRoute} onNavigate={navigate} />

      {/* Persistent YouTube IFrame Host & Optional Draggable Mini-Player */}
      {currentTrack &&
        usesExternalYouTubePlayer(currentTrack, effectiveOffline) &&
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
              if (state === 'playing') {
                setIsPlaying(true);
              } else if (state === 'paused') {
                const bgPaused = isYouTubeBackgroundPause({
                  isPlaying: isPlayingRef.current,
                  pageHidden: typeof document !== 'undefined' && document.hidden,
                  hasExternalYouTube: true,
                  backgroundPlaybackEnabled: settingsRef.current.backgroundPlayback !== false,
                  lastUserPauseAtMs: manualPauseAtRef.current,
                  lastHiddenAtMs: lastHiddenAtRef.current,
                  nowMs: Date.now(),
                });
                if (!bgPaused) {
                  setIsPlaying(false);
                  return;
                }
                // Mobile OS or background tab suspended the video iframe — attempt resume & handoff to direct audio stream
                youtubePlayerController.resume();
                const pausedTrack = currentTrackRef.current;
                if (
                  pausedTrack &&
                  bgFallbackAttemptedTrackIdRef.current !== pausedTrack.id
                ) {
                  bgFallbackAttemptedTrackIdRef.current = pausedTrack.id;
                  audioEngine.holdBackgroundSessionForExternalResolve(true);
                  void (async () => {
                    try {
                      const directCandidates = filterFullLengthFallbackCandidates(
                        tracksRef.current,
                        pausedTrack.id
                      );
                      const localHit = pickBestFullTrackMatch(pausedTrack, directCandidates)?.track ?? null;
                      let fallbackTrack = localHit;
                      if (!fallbackTrack && !effectiveOfflineRef.current) {
                        const cleanQ = buildCleanResolverQuery(pausedTrack.title, pausedTrack.artist);
                        const [audRes, jamRes, arcRes] = await Promise.allSettled([
                          onlineStreamingService.searchAudiusTracks(cleanQ, 6),
                          onlineStreamingService.searchJamendoTracks(cleanQ, 4),
                          internetArchiveService.searchTracks(cleanQ, 4),
                        ]);
                        const fetched: Track[] = [];
                        if (audRes.status === 'fulfilled') fetched.push(...audRes.value.tracks);
                        if (jamRes.status === 'fulfilled') fetched.push(...jamRes.value.tracks);
                        if (arcRes.status === 'fulfilled') fetched.push(...arcRes.value.tracks);
                        const usable = filterFullLengthFallbackCandidates(fetched, pausedTrack.id);
                        fallbackTrack = pickBestFullTrackMatch(pausedTrack, usable)?.track ?? null;
                      }
                      if (
                        fallbackTrack &&
                        currentTrackIdRef.current === pausedTrack.id &&
                        isPlayingRef.current
                      ) {
                        const mergedFallback = mergeResolvedFullTrack(pausedTrack, fallbackTrack);
                        const resumePos = Math.max(
                          0,
                          Math.min(
                            Math.max(0, (mergedFallback.durationSec || pausedTrack.durationSec) - 2),
                            currentTimeSecRef.current
                          )
                        );
                        setTracks((prev) =>
                          prev.some((t) => t.id === mergedFallback.id)
                            ? prev.map((t) => (t.id === mergedFallback.id ? mergedFallback : t))
                            : [...prev, mergedFallback]
                        );
                        setQueueIds((prev) =>
                          prev.map((id) => (id === pausedTrack.id ? mergedFallback.id : id))
                        );
                        setCurrentTrackId(mergedFallback.id);
                        startEngineForTrack(mergedFallback, resumePos);
                      }
                    } finally {
                      audioEngine.holdBackgroundSessionForExternalResolve(false);
                    }
                  })();
                }
              } else if (state === 'ended') {
                handleTrackEndedRef.current();
              }
            }}
            onError={(msg, code) => {
              const failedTrack = currentTrackRef.current;
              const failedVideoId = failedTrack?.youtubeVideoId;
              const recoverable =
                code === undefined ||
                code === -1 ||
                code === -2 ||
                code === 2 ||
                code === 5 ||
                code === 100 ||
                code === 101 ||
                code === 150 ||
                code === 152 ||
                code === 153;

              if (
                !failedTrack ||
                !recoverable ||
                (failedVideoId && ytErrorFallbackAttemptedIdsRef.current.has(failedVideoId))
              ) {
                setIsPlaying(false);
                showToast(msg);
                return;
              }

              if (failedVideoId) {
                ytErrorFallbackAttemptedIdsRef.current.add(failedVideoId);
              }

              const targetId = failedTrack.id;
              const resumePos = Math.max(0, currentTimeSecRef.current);
              const skipMoreYouTube =
                code === 153 && ytErrorFallbackAttemptedIdsRef.current.size >= 2;

              // Try alternate playable track (different YT video ID or direct Audius/Archive stream)
              void (async () => {
                try {
                  const excludedIds = new Set(ytErrorFallbackAttemptedIdsRef.current);
                  const cleanQ = buildCleanResolverQuery(failedTrack.title, failedTrack.artist);
                  const [ytAlt, audRes, arcRes] = await Promise.allSettled([
                    effectiveOfflineRef.current || skipMoreYouTube
                      ? Promise.resolve({ tracks: [] as Track[], configured: false, online: false })
                      : youtubeService.searchTracks(`${cleanQ} official audio`, 8),
                    effectiveOfflineRef.current
                      ? Promise.resolve({ tracks: [] as Track[], online: false })
                      : onlineStreamingService.searchAudiusTracks(cleanQ, 6),
                    effectiveOfflineRef.current
                      ? Promise.resolve({ tracks: [] as Track[], online: false })
                      : internetArchiveService.searchTracks(cleanQ, 4),
                  ]);

                  const candidates: Track[] = [
                    ...tracksRef.current.filter(
                      (t) =>
                        t.id !== targetId &&
                        t.playable &&
                        !t.isPreview &&
                        !needsFullTrackUpgrade(t) &&
                        (!skipMoreYouTube || t.source !== 'youtube') &&
                        (!t.youtubeVideoId || !excludedIds.has(t.youtubeVideoId))
                    ),
                  ];
                  if (ytAlt.status === 'fulfilled' && !skipMoreYouTube) {
                    candidates.push(
                      ...ytAlt.value.tracks.filter(
                        (t) => t.youtubeVideoId && !excludedIds.has(t.youtubeVideoId)
                      )
                    );
                  }
                  if (audRes.status === 'fulfilled') candidates.push(...audRes.value.tracks);
                  if (arcRes.status === 'fulfilled') candidates.push(...arcRes.value.tracks);

                  const altMatch = pickBestFullTrackMatch(failedTrack, candidates)?.track ?? null;
                  if (
                    altMatch &&
                    currentTrackIdRef.current === targetId &&
                    isPlayingRef.current
                  ) {
                    const mergedAlt = mergeResolvedFullTrack(failedTrack, altMatch);
                    setTracks((prev) =>
                      prev.some((t) => t.id === mergedAlt.id)
                        ? prev.map((t) => (t.id === mergedAlt.id ? mergedAlt : t))
                        : [...prev, mergedAlt]
                    );
                    setQueueIds((prev) =>
                      prev.map((id) => (id === targetId ? mergedAlt.id : id))
                    );
                    setCurrentTrackId(mergedAlt.id);
                    startEngineForTrack(
                      mergedAlt,
                      Math.min(Math.max(0, (mergedAlt.durationSec || 180) - 2), resumePos)
                    );
                    showToast(`Switched to a playable version of "${failedTrack.title}"`);
                    return;
                  }
                } catch {
                  // Fall through to clean pause below
                }

                if (currentTrackIdRef.current === targetId) {
                  setIsPlaying(false);
                  showToast(msg);
                }
              })();
            }}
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
            onOpenLyricsOverlay={() => {
              if (!miniPlayerOpen && !detachedMiniPlayerOpen) {
                void handleToggleMiniPlayer();
              }
            }}
          />
        )}

      {/* Slim bottom-center unlock control (above PlayerBar) when Click-Through Lyrics Ghost Mode is active */}
      {miniPlayerClickThrough && (miniPlayerOpen || detachedMiniPlayerOpen) && (
        <div
          role="status"
          aria-live="polite"
          data-testid="click-through-unlock-bar"
          className="fixed bottom-[94px] left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-white/[0.16] bg-[#0b0b12]/92 px-3.5 py-1.5 text-[12px] text-[#f2f2f8] shadow-[0_14px_38px_-10px_rgba(0,0,0,0.9)] backdrop-blur-xl"
        >
          <Ghost className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
          <span className="font-medium whitespace-nowrap">Click-through lyrics</span>
          <span className="hidden text-[10.5px] text-[#8a8a9c] sm:inline">Ctrl+Shift+L</span>
          <button
            type="button"
            onClick={() => handleSetMiniPlayerClickThrough(false)}
            className="rounded-full bg-[#F06078] px-2.5 py-0.5 text-[11px] font-semibold text-[#070709] transition-colors hover:bg-[#ff7a90]"
          >
            Unlock
          </button>
        </div>
      )}

      {/* Floating Resizable Mini Player (Lyrics & Queue + optional OS PiP) */}
      {miniPlayerOpen && (
        <MiniPlayer
          currentTrack={currentTrack}
          isPlaying={isPlaying}
          currentTimeSec={currentTimeSec}
          durationSec={currentTrack?.durationSec ?? 0}
          lyrics={activeLyrics}
          queueTracks={queueTracks}
          smartShuffle={smartShuffle}
          repeatMode={repeatMode}
          continuationStartIndex={continuationStartIndex}
          continuationLabel={continuationState.label}
          lyricsOffsetSec={activeLyricsOffsetSec}
          miniPlayerTheme={settings.miniPlayerTheme}
          miniPlayerStyle={customization.miniPlayer}
          clickThrough={miniPlayerClickThrough}
          onToggleClickThrough={() => handleSetMiniPlayerClickThrough(!miniPlayerClickThrough)}
          onMiniPlayerThemeChange={(nextTheme) =>
            handleUpdateSettings({ miniPlayerTheme: nextTheme })
          }
          onAdjustLyricsOffset={handleAdjustLyricsOffset}
          onResetLyricsOffset={handleResetLyricsOffset}
          isLiked={currentTrack ? likedTrackIds.has(currentTrack.id) : false}
          onToggleLike={() => {
            if (currentTrack) handleToggleLike(currentTrack.id);
          }}
          volume={volume}
          muted={muted}
          onVolumeChange={handleVolumeChange}
          onToggleMute={handleToggleMute}
          onTogglePlay={handleTogglePlay}
          onPrev={handlePrev}
          onNext={handleNext}
          onSeek={handleSeek}
          onToggleSmartShuffle={handleToggleSmartShuffle}
          onCycleRepeat={handleCycleRepeat}
          onPlayFromQueue={(t) => playTrack(t)}
          onRemoveQueueItem={handleRemoveQueueItem}
          onClearQueue={handleClearQueue}
          onClose={() => {
            setMiniPlayerClickThrough(false);
            setMiniPlayerOpen(false);
          }}
        />
      )}

      {/* Fullscreen Lyrics / Mobile Now Playing Overlay */}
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
          lyricsOffsetSec={activeLyricsOffsetSec}
          onAdjustLyricsOffset={handleAdjustLyricsOffset}
          onResetLyricsOffset={handleResetLyricsOffset}
          queueTracks={queueTracks}
          continuationStartIndex={continuationStartIndex}
          continuationLabel={continuationState.label}
          smartShuffle={smartShuffle}
          repeatMode={repeatMode}
          playbackRate={playbackRate}
          sleepMode={sleepMode}
          sleepRemainingSec={sleepRemainingSec}
          loopA={loopA}
          loopB={loopB}
          shuffleMode={shuffleMode}
          eq={eq}
          backgroundPlayback={settings.backgroundPlayback !== false}
          onToggleSmartShuffle={handleToggleSmartShuffle}
          onCycleRepeat={handleCycleRepeat}
          onEqChange={handleEqChange}
          onSetSleepMinutes={handleSetSleepMinutes}
          onSetSleepEndOfTrack={handleSetSleepEndOfTrack}
          onSetPlaybackRate={handleSetPlaybackRate}
          onSetLoopA={handleSetLoopA}
          onSetLoopB={handleSetLoopB}
          onClearLoop={handleClearLoop}
          onSetShuffleMode={handleSetShuffleMode}
          onBlockCurrentTrack={handleBlockCurrentTrack}
          onBlockCurrentArtist={handleBlockCurrentArtist}
          onToggleBackgroundPlayback={toggleBackgroundPlayback}
          onPlayFromQueue={(t) => playTrack(t)}
          onRemoveQueueItem={handleRemoveQueueItem}
          onClearQueue={handleClearQueue}
          onShareTrack={handleOpenShareTrack}
          onMoreLikeThis={() => void handleMoreLikeThis(currentTrack)}
          onSaveTrackOffline={(t) => void handleSaveTrackOffline(t)}
          onRemoveOfflineTrack={(id) => void handleRemoveOfflineTrack(id)}
          downloadingTrackId={downloadingTrackId}
        />
      )}

      {/* Modals */}
      {importModalTab && (
        <ImportCsvModal
          catalog={tracks}
          initialTab={importModalTab}
          initialCsvFile={pendingCsvFile}
          currentTrackId={currentTrackId}
          isPlaying={isPlaying}
          previewFn={musicService.previewExportifyImport}
          onPreviewPlay={playTrack}
          onTogglePlay={handleTogglePlay}
          onConfirmImport={handleConfirmImport}
          onClose={() => {
            setImportModalTab(null);
            setPendingCsvFile(null);
          }}
        />
      )}

      {createPlaylistOpen && (
        <PlaylistBuilderModal
          mode="create"
          allTracks={tracks}
          playlists={combinedPlaylists}
          likedTrackIds={likedTrackIds}
          isMainPlaying={isPlaying}
          canCreateCollab={Boolean(user && isOnline && !settings.offlineMode)}
          onOpenJoinCollab={() => {
            setJoinCollabCodeError(null);
            setJoinCollabCodeOpen(true);
          }}
          onPauseMainPlayback={() => {
            if (isPlaying) {
              setIsPlaying(false);
              audioEngine.pause();
              youtubePlayerController.pause();
            }
          }}
          onSubmitCreate={handleCreatePlaylist}
          onClose={() => setCreatePlaylistOpen(false)}
        />
      )}

      {addLocalOpen && (
        <AddLocalFilesModal
          existingTracks={tracks}
          playlists={combinedPlaylists}
          initialMode={addLocalMode}
          onImportFiles={handleImportLocalFiles}
          onClose={() => setAddLocalOpen(false)}
        />
      )}

      {addAudioUrlOpen && (
        <AddAudioUrlModal
          playlists={combinedPlaylists}
          onAddTrack={handleAddAudioUrlTrack}
          onClose={() => setAddAudioUrlOpen(false)}
        />
      )}

      <GlobalDropOverlay visible={globalDropState.visible} hint={globalDropState.hint} />
      <DragGhost />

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
          mode={
            collabRoleById[deletePlaylistTarget.id] === 'owner'
              ? 'delete-collab'
              : collabRoleById[deletePlaylistTarget.id] === 'collaborator'
              ? 'leave-collab'
              : 'delete-local'
          }
          onConfirm={handleDeletePlaylist}
          onClose={() => setDeletePlaylistTarget(null)}
        />
      )}

      {sharePlaylistTarget && (
        <SharePlaylistModal
          playlist={sharePlaylistTarget.playlist}
          tracks={sharePlaylistTarget.tracks}
          shareUrl={sharePlaylistUrl}
          loading={sharePlaylistLoading}
          error={sharePlaylistError}
          sharedBy={sharePlaylistAuthor}
          onSharedByChange={setSharePlaylistAuthor}
          onCreateLink={() =>
            void createShareLinkForPlaylist(
              sharePlaylistTarget.playlist,
              sharePlaylistTarget.tracks,
              sharePlaylistAuthor
            )
          }
          onStartParty={() =>
            void handleStartPartyWithPlaylistTarget(
              sharePlaylistTarget.playlist,
              sharePlaylistTarget.tracks
            )
          }
          onClose={() => setSharePlaylistTarget(null)}
        />
      )}

      {incomingSharedState.open && (
        <SharedPlaylistPreviewModal
          shared={incomingSharedState.shared}
          loading={incomingSharedState.loading}
          error={incomingSharedState.error}
          onSaveToPlaylists={(shared) => handleSaveSharedPlaylist(shared, false)}
          onPlayNow={(shared) => handleSaveSharedPlaylist(shared, true)}
          onStartParty={(shared) => {
            const { playlist, newTracks } = materializeSharedPlaylist(shared, tracksRef.current);
            const merged = [...tracksRef.current, ...newTracks];
            const byId = new Map(merged.map((t) => [t.id, t]));
            const ordered = playlist.trackIds
              .map((id) => byId.get(id))
              .filter((t): t is Track => Boolean(t));
            void handleStartPartyWithPlaylistTarget(playlist, ordered, shared.name);
          }}
          onClose={() => {
            setIncomingSharedState({ open: false, shared: null, loading: false, error: null });
            clearSharedPlaylistQueryParam();
          }}
        />
      )}

      {shareTrackTarget && (
        <ShareTrackModal
          track={shareTrackTarget}
          shareUrl={shareTrackUrl}
          loading={shareTrackLoading}
          error={shareTrackError}
          sharedBy={sharePlaylistAuthor}
          onSharedByChange={setSharePlaylistAuthor}
          onCreateLink={() => void createShareLinkForTrack(shareTrackTarget, sharePlaylistAuthor)}
          onClose={() => setShareTrackTarget(null)}
        />
      )}

      {incomingSharedTrackState.open && (
        <SharedTrackPreviewModal
          shared={incomingSharedTrackState.shared}
          loading={incomingSharedTrackState.loading}
          error={incomingSharedTrackState.error}
          playlists={combinedPlaylists}
          likedTrackIds={likedTrackIds}
          onPlayNow={handlePlaySharedTrack}
          onQueueNext={handleQueueSharedTrack}
          onToggleLike={handleToggleLikeSharedTrack}
          onAddToPlaylist={handleAddSharedTrackToPlaylist}
          onClose={() => {
            setIncomingSharedTrackState({ open: false, shared: null, loading: false, error: null });
            clearSharedTrackQueryParam();
          }}
        />
      )}

      {clearOfflineConfirmTarget && (
        <ClearOfflineModal
          target={clearOfflineConfirmTarget}
          formatBytes={formatBytes}
          onConfirm={() => {
            if (clearOfflineConfirmTarget.mode === 'playlist' && clearOfflineConfirmTarget.trackIds) {
              void executeRemovePlaylistOffline(
                clearOfflineConfirmTarget.trackIds,
                clearOfflineConfirmTarget.playlistName || 'Playlist'
              );
            } else {
              void executeClearAllOfflineTracks();
            }
          }}
          onClose={() => setClearOfflineConfirmTarget(null)}
        />
      )}

      {/* Real-Time Listening Party Drawer */}
      <PartyDrawer
        open={partyOpen}
        onClose={() => setPartyOpen(false)}
        status={partyStatus}
        room={partyRoom}
        selfId={partySelfId}
        displayName={partyDisplayName}
        initialJoinCode={partyInitialJoinCode}
        currentTrack={currentTrack}
        playlists={combinedPlaylists}
        errorMessage={partyError}
        onDisplayNameChange={handlePartyDisplayNameChange}
        onCreateParty={handleCreateParty}
        onJoinParty={handleJoinParty}
        onLeaveParty={handleLeaveParty}
        onForceSync={() => partyRoom && applyPartyRoomState(partyRoom, true)}
        onSetHostOnly={(hostOnly) => partyClient.sendSetHostOnly(hostOnly)}
        onRenameRoom={(name) => partyClient.sendRename(name)}
        onShareCurrentTrack={handleShareCurrentTrackToParty}
        onPlayPartyTrack={handlePlayPartyTrackById}
        onRemoveQueueItem={(idx) => partyClient.sendQueueRemove(idx)}
        onQueueVote={(idx) => partyClient.sendQueueVote(idx)}
        onQueueMove={(fromIdx, toIdx) => partyClient.sendQueueMove(fromIdx, toIdx)}
        onQueueClear={() => partyClient.sendQueueClear()}
        onVoteSkip={() => partyClient.sendVoteSkip()}
        onPrevTrack={() => partyClient.sendPrev()}
        onNextTrack={() => partyClient.sendNext()}
        onTogglePlayPause={handleTogglePlay}
        onTransferHost={(targetMemberId) => partyClient.sendTransferHost(targetMemberId)}
        onKickMember={(targetMemberId) => partyClient.sendKick(targetMemberId)}
        onSearchTracks={handlePartySearchTracks}
        onQueueTrack={handleQueueTrackToParty}
        onLoadPlaylistToParty={handleLoadPlaylistToParty}
        onSaveQueueAsPlaylist={handleSavePartyQueueAsPlaylist}
        onSendChat={(text) => partyClient.sendChat(text)}
        onClearError={() => setPartyError(null)}
        liveListenSession={
          listenHostSessionId
            ? {
                sessionId: listenHostSessionId,
                listenerCount: listenHostListenerCount,
                inviteUrl: listenHostInviteUrl,
              }
            : null
        }
        liveListenBusy={listenHostBusy}
        liveListenMessage={listenHostStatusMessage}
        onStartLiveListen={() => void handleStartLiveListenHost()}
        onStopLiveListen={() => void handleStopLiveListenHost()}
        onCopyLiveListenLink={() => void handleCopyLiveListenLink()}
      />

      {profileEditOpen && user && (
        <ProfileEditModal
          user={user}
          googlePhotoUrl={googlePhotoUrlRef.current}
          localPhotoDataUrl={localAvatarDataUrl}
          onSave={handleSaveUserProfile}
          onClose={() => setProfileEditOpen(false)}
        />
      )}

      {activeCollabManageId && user && (() => {
        const managedCollab = collabPlaylists.find((c) => c.collabId === activeCollabManageId);
        if (!managedCollab) return null;
        return (
          <CollabManageModal
            collab={managedCollab}
            members={collabMembersById[managedCollab.collabId] ?? []}
            currentUser={user}
            onToggleInvites={async (enabled) => {
              await updateCollabInviteEnabled({
                collabId: managedCollab.collabId,
                inviteCode: managedCollab.inviteCode,
                enabled,
              });
              showToast(enabled ? 'Invite link enabled.' : 'Invite link paused.');
            }}
            onRegenerateInvite={async () => {
              await regenerateCollabInviteCode({ collab: managedCollab });
              showToast('Created a fresh 7-day invite link.');
            }}
            onRemoveMember={async (memberUid) => {
              await removeCollaboratorFromCollab({
                collabId: managedCollab.collabId,
                memberUid,
              });
              showToast('Collaborator removed.');
            }}
            onLeave={async () => {
              await leaveCollabPlaylist({ uid: user.uid, collabId: managedCollab.collabId });
              setCollabPlaylists((prev) => prev.filter((c) => c.collabId !== managedCollab.collabId));
              if (currentRoute.view === 'playlist' && currentRoute.playlistId === managedCollab.collabId) {
                navigate({ view: 'home' });
              }
              showToast(`Left "${managedCollab.name}".`);
            }}
            onDelete={async () => {
              const tIds = (collabTracksById[managedCollab.collabId] ?? []).map((t) => t.trackId);
              await deleteCollabPlaylistCompletely({ collab: managedCollab, trackIds: tIds });
              setCollabPlaylists((prev) => prev.filter((c) => c.collabId !== managedCollab.collabId));
              if (currentRoute.view === 'playlist' && currentRoute.playlistId === managedCollab.collabId) {
                navigate({ view: 'home' });
              }
              showToast(`Deleted "${managedCollab.name}".`);
            }}
            onClose={() => setActiveCollabManageId(null)}
          />
        );
      })()}

      {communityModalState.open && (
        <CommunityPublishModal
          open={communityModalState.open}
          isSignedIn={Boolean(user)}
          authBusy={authBusy}
          playlists={playlists}
          allTracks={tracks}
          initialPlaylistId={communityModalState.initialPlaylistId}
          existingBySourceId={communityBySourceId}
          creatorName={
            user
              ? user.displayName || (user.username ? `@${user.username}` : 'Vesper Listener')
              : 'Vesper Listener'
          }
          isAppOwner={isAppOwnerUser}
          onSignIn={() => void handleSignInWithGoogle()}
          onPublish={handlePublishCommunityPlaylist}
          onUnpublish={handleUnpublishCommunityPlaylist}
          onClose={() => setCommunityModalState({ open: false, initialPlaylistId: null })}
        />
      )}

      {joinCollabCodeOpen && (
        <CollabJoinByCodeModal
          loading={joinCollabCodeLoading}
          error={joinCollabCodeError}
          onSubmitCode={(code) => {
            if (!isOnline || settings.offlineMode) {
              setJoinCollabCodeError('Go online to look up a shared playlist invite.');
              return;
            }
            setJoinCollabCodeLoading(true);
            setJoinCollabCodeError(null);
            void fetchCollabInvitePreview(code)
              .then((invite) => {
                setJoinCollabCodeLoading(false);
                if (!invite) {
                  setJoinCollabCodeError('No shared playlist found for that invite link or code.');
                  return;
                }
                setJoinCollabCodeOpen(false);
                setIncomingCollabState({
                  open: true,
                  loading: false,
                  invite,
                  error: null,
                  joining: false,
                });
              })
              .catch(() => {
                setJoinCollabCodeLoading(false);
                setJoinCollabCodeError('Could not load invite details. Check the link or try again.');
              });
          }}
          onClose={() => {
            setJoinCollabCodeOpen(false);
            setJoinCollabCodeError(null);
          }}
        />
      )}

      {incomingCollabState.open && (
        <CollabInviteJoinModal
          loading={incomingCollabState.loading}
          invite={incomingCollabState.invite}
          error={incomingCollabState.error}
          user={user}
          joining={incomingCollabState.joining}
          onSignIn={() => void handleSignInWithGoogle()}
          onJoin={() => {
            if (!user || !incomingCollabState.invite) return;
            setIncomingCollabState((prev) => ({ ...prev, joining: true, error: null }));
            void joinCollabPlaylist({ user, invite: incomingCollabState.invite })
              .then((joinedCollabId) => {
                setIncomingCollabState({ open: false, loading: false, invite: null, error: null, joining: false });
                navigate({ view: 'playlist', playlistId: joinedCollabId });
                showToast(`Joined "${incomingCollabState.invite?.name}"!`);
              })
              .catch(() => {
                setIncomingCollabState((prev) => ({
                  ...prev,
                  joining: false,
                  error: 'Could not join this playlist. The invite may have expired or been paused.',
                }));
              });
          }}
          onClose={() =>
            setIncomingCollabState({ open: false, loading: false, invite: null, error: null, joining: false })
          }
        />
      )}

      {/* Subtle Action Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-[calc(124px+env(safe-area-inset-bottom))] md:bottom-[102px] left-1/2 z-50 flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-3 rounded-full border border-[#303038] bg-[#1b1b21] px-4 py-2 text-center text-[12.5px] font-medium text-[#FCFCFC] shadow-xl ${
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
      {/* Desktop-only waiting modal for system-browser Google Sign-In */}
      {isDesktopRuntime && (
        <DesktopAuthModal
          open={desktopAuthModalOpen}
          phase={desktopAuthPhase}
          session={desktopAuthSession}
          connectedName={desktopAuthConnectedName}
          errorMessage={desktopAuthError}
          onReopenBrowser={() => void handleReopenDesktopAuthBrowser()}
          onCopyLink={handleCopyDesktopAuthLink}
          onCancel={() => void handleCancelDesktopSignIn()}
          onRetry={() => void handleSignInWithGoogle()}
          onDismiss={handleDismissDesktopAuthModal}
        />
      )}
      {/* Subtle desktop-only auto-update prompt (never rendered on web/Cloudflare) */}
      {isDesktopRuntime && (
        <UpdatePrompt
          state={desktopUpdateState}
          dismissedVersion={dismissedUpdateVersion}
          onInstall={() => void handleInstallDesktopUpdate()}
          onDismiss={(ver) => setDismissedUpdateVersion(ver)}
        />
      )}
      {/* Floating Discord deep-link autoplay prompt & live Listen Along status pill */}
      <ListenAlongBanner
        autoplayBlocked={autoplayBlockedState}
        onUnlockAutoplay={handleUnlockAutoplay}
        onDismissAutoplayBlocked={() => {
          deepLinkAutoplayCheckRef.current = null;
          setAutoplayBlockedState(null);
        }}
        resolvingQuery={deepLinkResolvingQuery}
        onDismissResolving={() => {
          deepLinkResolveCancelRef.current?.();
          deepLinkResolveCancelRef.current = null;
        }}
        hostingSession={
          listenHostSessionId
            ? {
                sessionId: listenHostSessionId,
                listenerCount: listenHostListenerCount,
                inviteUrl: listenHostInviteUrl,
              }
            : null
        }
        onCopyHostLink={() => void handleCopyLiveListenLink()}
        onStopHosting={() => void handleStopLiveListenHost()}
        followingSession={
          listenFollowSessionId && listenFollowSession
            ? {
                hostName: listenFollowSession.hostName,
                isPlaying: listenFollowSession.isPlaying,
                positionSec: computeListenSessionPosition(listenFollowSession, Date.now()),
                ended: listenFollowEnded,
              }
            : null
        }
        onResyncFollowing={handleResyncFollowingSession}
        onLeaveFollowing={() => {
          setListenFollowSessionId(null);
          setListenFollowSession(null);
          setListenFollowEnded(false);
        }}
      />
      {/* Manual download source picker modal (audition, inspect length, replace wrong track) */}
      <DownloadSourcePickerModal
        open={downloadPickerState.open}
        track={downloadPickerState.track}
        initialMode={downloadPickerState.mode}
        allowPreviewFallback={effectiveOfflineOptions.allowPreviewFallback}
        quality={effectiveOfflineOptions.quality}
        disabledProviders={effectiveOfflineOptions.disabledProviders}
        strictMatch={effectiveOfflineOptions.strictMatch}
        onClose={() => setDownloadPickerState((prev) => ({ ...prev, open: false }))}
        onPauseMainPlayer={() => {
          if (isPlaying) {
            setIsPlaying(false);
            audioEngine.pause();
            youtubePlayerController.pause();
          }
        }}
        onChooseOfflineCandidate={(track, candidate) =>
          handleSaveTrackOffline(track, {
            overrideCandidate: candidate,
            skipManualPicker: true,
          })
        }
        onDownloadFileCandidate={(track, candidate) =>
          handleDownloadTrackFile(track, {
            overrideCandidate: candidate,
            skipManualPicker: true,
          })
        }
      />
    </div>
  );
}
