import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOwnerAuditLogPayload,
  isVerifiedAppOwner,
  OWNER_CONFIG_LIMITS,
  sanitizeGlobalAppConfig,
} from './ownerAccess';
import {
  computePlaylistHealth,
  createDuplicatePlaylistName,
  createSafePlaylistId,
  dedupePlaylistTrackIds,
  duplicatePlaylistRecord,
  removeTrackAtIndex,
  restoreTrackAtIndex,
  sanitizeAndRepairPlaylist,
  sortPlaylistTrackIds,
} from './playlistLogic';
import type { Playlist } from '../types/music';
import {
  buildSpotifyMetadataFromResponses,
  extractSpotifyEmbedEntity,
} from './spotifyEmbed';
import {
  matchArtistPortraitCandidate,
  matchOfficialCoverCandidate,
} from './officialArtwork';
import {
  buildPublicPlaylistId,
  buildPublicPlaylistPayload,
  buildPublicPlaylistTrackPayload,
  buildPublishedSyncFingerprint,
  COMMUNITY_LIMITS,
  extractCommunityCoverUrls,
  extractCommunityGenres,
  filterPublishableTracks,
  formatCommunityFreshness,
  formatCommunityMetaLine,
  getPublishAuthStatus,
  isCommunityPlaylistOwner,
  isOfficialOwnerCommunityDoc,
  publicPlaylistDocToPlaylist,
  publicPlaylistTrackDocToTrack,
  rankCommunityPlaylistsForTaste,
  sanitizeHttpsUrlForCommunity,
  shouldAutoSyncPublishedPlaylist,
  sortCommunityPlaylists,
} from './communityPlaylist';
import {
  LIKED_LIBRARY_KEY,
  OFFLINE_LIBRARY_KEY,
  reconcileLibraryOrder,
  reorderLibraryOrder,
  toPlaylistLibraryKey,
} from './libraryOrder';
import { hasCrossedDragThreshold } from './pointerDrag';
import { isCollabShareableTrack } from './collabPlaylist';
import {
  MOBILE_NAV_DESTINATIONS,
  isMobileNavItemActive,
  getRouteForMobileNavItem,
  computeSwipeDismissState,
  detectHorizontalSkipSwipe,
  clampSeekDeltaSec,
} from './mobileLayout';
import {
  computeAutoScrollDelta,
  computeDropPosition,
  computeReorderedIndex,
  hasDraggedFiles,
  hasDraggedVesperTrack,
  nextDragDepth,
  parseTrackDragPayload,
  reorderArrayItems,
  serializeTrackDragPayload,
  VESPER_TRACK_DRAG_MIME,
} from './dragLogic';
import {
  classifyImportFiles,
  isCsvFile,
  isSupportedAudioFile,
  parseAudioFilename,
  validateDirectAudioUrl,
} from './musicImport';
import {
  buildPlaylistDraftResult,
  computePlaylistDraftStats,
  decodeArtworkMotifFromCloud,
  deriveAutoMonogram,
  encodeArtworkMotifForCloud,
  getOtherPlaylistSources,
  getSmartTrackSuggestionItems,
  getSmartTrackSuggestions,
  isCloudSyncableCoverUrl,
  mergeUniqueTrackIds,
  sanitizePlaylistMonogram,
  validateCoverImageUrl,
} from './playlistBuilder';
import {
  clampWindowBoundsState,
  DEFAULT_WORKSPACE_STATE,
  parseWorkspaceState,
  resolveRestoredPlaylistRoute,
  sanitizeRightPanelTab,
  sanitizeWorkspaceRoute,
} from './workspaceState';
import {
  computeResponsiveWorkspaceLayout,
  WORKSPACE_COMPACT_RAIL_WIDTH,
  WORKSPACE_EDGE_HANDLE_WIDTH,
  WORKSPACE_MIN_MAIN_WIDTH,
} from './responsiveWorkspace';
import {
  buildSilentKeepAliveWavDataUri,
  computeTrackProgressAfterHiddenGap,
  isYouTubeBackgroundPause,
} from './backgroundAudio';
import {
  compareVersions,
  computeDownloadProgressPct,
  formatUpdateErrorMessage,
  formatUpdateNotesPreview,
  isTauriAndroidRuntime,
  isTauriDesktopRuntime,
  isTauriRuntime,
  isValidSemverVersion,
  shouldAutoCheckForUpdates,
} from './desktopUpdater';
import { resolveMobileBackAction, type MobileBackState } from './mobileBack';
import {
  buildDiscordArtistUrl,
  buildDiscordListenAlongUrl,
  buildDiscordPartyUrl,
  buildDiscordPresenceKey,
  buildDiscordTrackUrl,
  computeDiscordDeepLinkSeekSec,
  DEFAULT_CLOSE_TO_TRAY,
  DEFAULT_DISCORD_DISPLAY_MODE,
  DEFAULT_DISCORD_PAUSE_BEHAVIOR,
  DEFAULT_DISCORD_RPC_ENABLED,
  formatSyncTimestamp,
  formatTrayTooltip,
  getTrayMiniClickThroughLabel,
  getTrayPlayPauseLabel,
  isValidDiscordPauseBehavior,
  isValidTrayAction,
  loadCloseToTrayPreference,
  loadDiscordDisplayModePreference,
  loadDiscordPauseBehaviorPreference,
  loadDiscordRpcPreference,
  parseDiscordDeepLink,
  sanitizeDiscordAlbumForPresence,
  sanitizeDiscordArtworkUrl,
  sanitizeDiscordButtonUrl,
  saveCloseToTrayPreference,
  saveDiscordDisplayModePreference,
  saveDiscordPauseBehaviorPreference,
  saveDiscordRpcPreference,
  shouldPushDiscordPresenceUpdate,
  VESPER_DISCORD_LOGO_URL,
  buildDiscordPresenceText,
} from './desktopShell';
import {
  buildListenAlongInviteUrl,
  buildListenSessionHostPayload,
  computeListenSessionPosition,
  extractListenSessionIdFromLocation,
  extractListenSessionIdFromPath,
  extractListenSessionIdFromSearch,
  generateListenSessionId,
  isListenSessionStale,
  isValidListenSessionId,
  LISTEN_SESSION_MAX_AGE_MS,
  listenSessionTrackToTrack,
  normalizeListenSessionId,
  sanitizeIncomingListenSession,
  shouldSeekForListenSync,
  trackToListenSessionTrack,
} from './listenAlong';
import {
  AVATAR_PRESETS,
  clearLocalAvatarDataUrl,
  clearLocalProfileOverride,
  formatUserHandle,
  getAvatarPreset,
  isValidLocalAvatarDataUrl,
  loadLocalAvatarDataUrl,
  loadLocalProfileOverride,
  normalizeUsername,
  sanitizeAvatarChoice,
  saveLocalAvatarDataUrl,
  saveLocalProfileOverride,
  toAvatarPresetUrl,
  validateDisplayName,
  validateUsername,
} from './userProfile';
import {
  buildCollabInviteUrl,
  buildCollabPlaylistPayload,
  buildCollabReorderUpdates,
  buildCollabTrackPayload,
  canMemberRemoveCollabTrack,
  collabPlaylistToPlaylist,
  collabTrackToTrack,
  extractCollabCodeFromInput,
  extractCollabCodeFromLocation,
  extractCollabCodeFromPath,
  extractCollabCodeFromSearch,
  formatCollabExpiryLabel,
  generateCollabInviteCode,
  isCollabInviteExpired,
  isCollabOwner,
  normalizeCollabInviteCode,
} from './collabPlaylist';
import { sanitizeAvatarUrlForCloud } from './cloudSync';
import {
  buildHomeRecentShortcuts,
  formatRecentCollectionMeta,
  getRecentGridLayout,
  isAutoplayOrVibeLabel,
  isCollectionActivelyPlaying,
  isSafeRecentCoverUrl,
  makeRecentCollectionKey,
  recordRecentCollection,
  removeRecentCollection,
  sanitizeRestoredActiveCollectionKey,
  shouldClearActiveCollectionForQueuePick,
} from './recentPlaylists';
import {
  buildPlaybackSessionSnapshot,
  clearPlaybackSession,
  loadPlaybackSession,
  parsePlaybackSession,
  PLAYBACK_SESSION_KEY,
  sanitizeSessionTrack,
  savePlaybackSession,
} from './playbackSession';
import {
  buildContinuationQueries,
  buildEnhancedVibeQueries,
  buildForwardQueueIds,
  buildPlaylistTasteCentroid,
  computeQueueTopUpCount,
  createEmptySkipFeedback,
  pickDiverseAnchorSeeds,
  recordEarlySkipFeedback,
  rerankWithMMRAndDiversity,
  scoreCandidateForCentroid,
  TARGET_QUEUE_UP_NEXT,
} from './vibeQueue';
import {
  clampMiniPlayerRect,
  COMPACT_MINI_HEIGHT,
  computeKaraokeSweepMask,
  computeResizedMiniPlayerRect,
  formatRemainingTime,
  getDefaultMiniPlayerState,
  getGhostLyricWindow,
  getMiniPlayerLyricScale,
  GHOST_LYRIC_TEXT_SHADOW,
  MAX_MINI_HEIGHT,
  MAX_MINI_WIDTH,
  MIN_MINI_HEIGHT,
  MIN_MINI_WIDTH,
  normalizeMiniPlayerTab,
  switchMiniPlayerTabWithResize,
} from './lyricsMiniPlayer';
import {
  applyThemeToDocument,
  DEFAULT_GLASS_ACCENT,
  DEFAULT_MINI_PLAYER_THEME,
  DEFAULT_THEME_MODE,
  getGlassAccentOption,
  getMiniPlayerThemeOption,
  GLASS_ACCENT_OPTIONS,
  MINI_PLAYER_THEME_OPTIONS,
  normalizeGlassAccent,
  normalizeMiniPlayerTheme,
  normalizeThemeMode,
} from './theme';
import {
  applyCustomizationToDocument,
  createSavedPreset,
  DEFAULT_CUSTOMIZATION,
  deleteSavedPreset,
  doesPresetMatchState,
  duplicateSavedPreset,
  exportCustomizationJson,
  getLayoutAdaptationSuggestion,
  getResolvedAccentHex,
  importCustomizationJson,
  moveHomeShelf,
  normalizeCustomization,
  normalizeSavedPresets,
  renameSavedPreset,
  reorderHomeShelf,
  resetHomeShelves,
  resolveEffectiveRightPanelSide,
  toggleHomeShelf,
  updateSavedPreset,
} from './customization';
import {
  matchesSettingsQuery,
  summarizeSettingsSearchCategories,
  tokenizeSettingsQuery,
} from './settingsSearch';
import {
  buildAutoMixQueue,
  buildLabMix,
  buildProxiedStreamUrl,
  computeAutoMixFrame,
  computeAutoMixRate,
  computeBpmSyncRate,
  computeCrossfaderGains,
  computeDeckCompatibility,
  computeLoopBounds,
  computeMixTransitionScore,
  computeTapTempoBpm,
  computeTransitionQuality,
  formatCutoffHz,
  formatSweepLabel,
  getEffectiveAutoMixFadeSec,
  isDirectDeckTrack,
  LAB_PRESETS,
  labStateToEq,
  loadCustomLabPresets,
  resolveWebAudioStreamUrl,
  sanitizeLabState,
  saveCustomLabPresets,
  shouldTriggerAutoMix,
  sweepValueToFilter,
} from './labsMixer';
import { formatDisplayTitle, formatTime, formatTotalDuration, getSourceLabel, getSpotifyDeepUri, getSpotifyWebUrl, normalizeText, upgradeArtworkUrl } from './formatters';
import { parseCsvLine, parseExportifyCsv, serializeTracksToCsv } from './exportifyParser';
import { buildImportPreview, computeDiceSimilarity, foldStylizedText, matchRowToCatalog } from './trackMatcher';
import { computeSmartShuffleOrder } from './smartShuffle';
import {
  getActiveLyricIndex,
  getActiveLyricProgress,
  getInstrumentalGapInfo,
  sanitizeLyricsForDuration,
} from './lyrics';
import { buildLibraryAlbums, createMockMusicService } from '../services/musicService';
import { autoMatchUnmatchedTracks } from '../services/autoMatchService';
import {
  buildCleanResolverQuery,
  clearFullTrackResolverCache,
  filterFullLengthFallbackCandidates,
  getTargetFullDurationSec,
  mergeResolvedFullTrack,
  needsFullTrackUpgrade,
  pickBestFullTrackMatch,
  resolveFullTrack,
} from '../services/fullTrackResolverService';
import { createOpenverseService, isSafeHttpsUrl } from '../services/openverseService';
import {
  createCcMixterService,
  isAllowedCcMixterStreamUrl,
  parseCcMixterDurationSec,
} from '../services/ccmixterService';
import { createListenBrainzService } from '../services/listenBrainzService';
import {
  deriveArtists,
  isValidSearchArtistName,
  pickTopResult,
  rankAndDeduplicateAlbums,
  rankAndDeduplicateTracks,
} from '../services/unifiedSearchService';
import {
  clampAmbientRgb,
  deriveCoverControlsPalette,
  extractAmbientPaletteFromPixels,
  getAmbientRgbFromArtwork,
  getContrastInkHexFromRgb,
  harmonizeCoverTone,
  parseRgbTriplet,
} from './accentColor';
import {
  buildArtworkProxyUrl,
  buildArtworkCandidateChain,
  clearArtworkFailureCache,
  clearArtworkLoadedCache,
  getTrackFallbackArtworkUrl,
  isArtworkUrlKnownBad,
  isArtworkUrlLoaded,
  isYouTubePlaceholderImage,
  markArtworkUrlFailed,
  markArtworkUrlLoaded,
} from './artworkCandidates';
import { selectNextOfficialCoverBatch, trackNeedsOfficialCover } from './officialArtwork';
import { buildAutoplaySeedQuery, pickNextAutoplayTrack } from './autoplay';
import { buildBackupPayload, parseAndValidateBackup } from './backup';
import { createOnlineStreamingService } from '../services/onlineStreamingService';
import { parseYouTubeDurationSec, splitYouTubeTitle, youtubeService } from '../services/youtubeService';
import { deezerService, isGlobalChartQuery } from '../services/deezerService';
import { createCatalogSearchService } from '../services/catalogSearchService';
import { getYouTubeErrorMessage } from '../services/youtubePlayerService';
import { parseLrcLyrics, pickBestLrcMatch } from '../services/lyricsService';
import { getCacheShardBucket, formatCacheSize } from './cacheSharding';
import { buildDailyMixes, filterTracksByMood } from './mixGenerator';
import {
  buildCuratedHomeShelves,
  createSeededRandom,
  enforceDiversityOrder,
  getDailySeedKey,
  getWeeklySeedKey,
  mergeAndDiversifyMixTracks,
  prioritizeByExposure,
  TARGET_MIX_TRACK_COUNT,
} from './discoveryEngine';
import {
  buildArtistMixSubtitle,
  buildLocalArtistMixSeed,
  buildTasteDiscoveryQueries,
  buildTasteProfile,
  extractRelatedArtistNames,
  formatPlaylistSpotlightSubtitle,
  getTasteMatchReason,
  getTasteRecommendations,
  isNonArtistCredit,
  splitArtistNames,
} from './taste';
import {
  dedupeAndRankArtistTracks,
  enrichArtistTrackYearsAndAlbums,
  filterAndDedupeArtistAlbums,
  formatReleaseTitle,
  isAudioDbArtistMatch,
  isSingleOrEpRelease,
  matchesArtistName,
  parseArtistCreditParts,
  pickMatchingAudioDbArtist,
  scoreArtistCatalogOverlap,
  sortArtistTracksByMode,
  splitArtistCredits,
} from './artistMatch';
import {
  clampLyricsOffset,
  clampPlaybackRate,
  createTrueShuffleOrder,
  filterHiddenTracks,
  findDuplicateTrackIndices,
  formatCountdown,
  formatLyricsOffset,
  formatPlaybackRate,
  getNormalizedTrackBlockKey,
  getPrimaryArtistName,
  isArtistBlocked,
  isTrackBlocked,
  isTrackHidden,
  normalizeArtistKey,
  normalizeStartScreen,
  prioritizeUnplayedShuffle,
  recordVibeBoost,
  removeDuplicateTrackIds,
  shouldLoopAb,
  unblockArtistEntries,
  unblockTrackEntries,
} from './playbackTools';
import {
  getCoreTrackKey,
  getUserShowcasePlaylists,
  isDemoSeedTrack,
  isJunkHomeTrack,
  isOfficialArtworkUrl,
  isOverlongForVibe,
  isVideoThumbnailUrl,
  pickPreferredArtwork,
} from './officialArtwork';
import {
  getTrackQualityScore,
  hasAiDisclosureText,
  isCleanMusicTrack,
  isConfirmedAiArtist,
  isLikelyAiOrSlopTrack,
  isLowTrustAlgorithmicTrack,
  isSlopArtistName,
  isSlopEditVariant,
} from './trackQuality';
import {
  buildYouTubeEmbedUrl,
  buildYouTubePlayerVars,
  clampMiniPlayerPosition,
  getMiniPlayerDimensions,
  normalizeMiniPlayerCorner,
  normalizeYouTubeMiniPlayerMode,
} from './miniPlayer';
import {
  buildInnertubeMusicSearchBody,
  buildInnertubeNextBody,
  buildInnertubeWebSearchBody,
  parseInnertubeMusicSearchTracks,
  parseInnertubeNextTracks,
  parseInnertubeWebSearchTracks,
  parseMmSsDuration,
  upgradeInnertubeThumbUrl,
} from './innertube';
import {
  interleaveDeezerRelatedTracks,
  mapDeezerApiTrack,
  parseDeezerRelatedArtists,
  pickBestDeezerArtistId,
} from './deezerPublic';
import { fetchSpotifyMetadata, isSpotifyShortLink, parseSpotifyUrl, spotifyImportService } from '../services/spotifyImportService';
import { theAudioDbService } from '../services/theAudioDbService';
import { internetArchiveService } from '../services/internetArchiveService';
import {
  buildPartyInviteUrl,
  computeExpectedPartyPosition,
  computeSkipVoteThreshold,
  filterAppendablePartyTracks,
  extractPartyCodeFromLocation,
  extractPartyCodeFromPath,
  extractPartyCodeFromSearch,
  isValidRoomCode,
  normalizeRoomCode,
  partyTrackToTrack,
  reorderPartyQueue,
  sanitizePartyDisplayName,
  sanitizePartyUrl,
  sanitizeRoomName,
  shouldResyncPosition,
  sortPartyQueueByVotes,
  trackToPartyTrack,
  type PartyTrack,
} from './partySync';
import {
  buildInlineSharedPlaylistUrl,
  buildInlineSharedTrackUrl,
  buildSharedPlaylistUrl,
  buildSharedTrackUrl,
  extractInlineSharedPlaylistFromInput,
  extractInlineSharedTrackFromInput,
  extractSharedPlaylistIdFromInput,
  extractSharedPlaylistIdFromLocation,
  extractSharedPlaylistIdFromPath,
  extractSharedPlaylistIdFromSearch,
  extractSharedPlaylistPayloadFromHash,
  extractSharedTrackIdFromInput,
  extractSharedTrackIdFromLocation,
  extractSharedTrackIdFromPath,
  extractSharedTrackIdFromSearch,
  extractSharedTrackPayloadFromHash,
  formatShareErrorMessage,
  materializeSharedPlaylist,
  materializeSharedTrack,
  playlistToShareRequest,
  sanitizeSharedPlaylistInput,
  sanitizeSharedTrackInput,
  sanitizeSharedTrackPayload,
  stripShareParamsFromHash,
  trackToShareRequest,
} from './playlistShare';
import {
  diffImportedPlaylistRows,
  isPlaylistDueForOpenRecheck,
  isPlaylistDueForSync,
  isSpotifyPlaylistSourceUrl,
  countCustomTracksPreserved,
  mergeSyncedPlaylistTracks,
  normalizePlaylistSyncInterval,
  shouldBackoffPlaylistSync,
} from './playlistSync';
import {
  BLUEPRINT_ID_REGEX,
  BLUEPRINT_LIMITS,
  buildCloudLibraryStatePayload,
  buildCloudPlaylistPayload,
  buildCloudTrackPayload,
  buildUserPrivateAccountPayload,
  buildUserPublicProfilePayload,
  cloudPlaylistToPlaylist,
  cloudTrackToTrack,
  extractFirestoreErrorMessage,
  formatCloudSyncError,
  isTimestampLike,
  mergeCloudAndLocalIds,
  sanitizeHttpUrlForCloud,
  toSafeFirestoreId,
} from './cloudSync';
import {
  buildAudioDownloadAttemptUrls,
  buildDownloadFilename,
  buildMergedOfflineTrack,
  buildOfflineLibraryGroups,
  buildProxyDownloadUrl,
  filterAndSortOfflineTracks,
  evaluateOfflineCandidate,
  formatBytes,
  getAllowedDurationDeltaSec,
  getOfflineStats,
  getPlaylistOfflineSummary,
  getTrackProviderKey,
  inferAudioExtension,
  isAudioDurationAcceptable,
  isDirectDownloadableTrack,
  isJamendoHostedUrl,
  isOfflinePlayableTrack,
  isPreviewOnlyTrack,
  isSavedTrackDurationMismatch,
  isTrackAvailableOffline,
  isValidAudioContentType,
  looksLikeNonAudioPayloadStart,
  OFFLINE_PROVIDER_OPTIONS,
  pickAdjacentOfflinePlayableTrack,
  pickBestArchiveAudioFileClient,
  rankOfflineAudioCandidates,
  shouldPlayOfflineBlob,
  usesExternalYouTubePlayer,
} from './offline';
import {
  isSecondaryLibraryFilter,
  LIBRARY_PRIMARY_TABS,
  normalizeLibraryTab,
  removeIdsFromTracksAndPlaylists,
  removeTrackIdFromList,
  restoreRemovedTracksAndPlaylists,
} from './libraryManage';
import {
  isIpLiteralAddress,
  isPrivateOrReservedIp,
  isSafeWebSocketOrigin,
  sanitizeMimeHeader,
  SlidingWindowRateLimiter,
  validatePublicHttpsUrlSyntax,
} from './serverSecurity';
import {
  DEFAULT_DESKTOP_API_BASE_URL,
  formatGoogleSignInError,
  getApiBaseUrl,
  isBackendApiAvailable,
  isJsonApiResponse,
  normalizeApiBaseUrl,
  resolveApiUrl,
  resolveWsUrl,
  setBackendApiAvailable,
  shouldPreferDirectKeylessApi,
} from './apiBase';
import {
  computeDetachedMiniPlayerBounds,
  isDetachedMiniPlayerWindow,
  isValidMiniPlayerAction,
} from './desktopMiniPlayer';
import {
  buildDesktopAuthBridgeUrl,
  buildDesktopAuthCallbackUrl,
  consumePendingDesktopAuthBridge,
  DEFAULT_DESKTOP_AUTH_BRIDGE_ORIGIN,
  formatDesktopAuthCountdown,
  formatDesktopAuthError,
  formatDesktopAuthPairingCode,
  generateDesktopAuthState,
  isDesktopAuthBridgeRequest,
  isValidDesktopAuthCallbackPayload,
  isValidDesktopAuthCancelledPayload,
  isValidDesktopAuthPort,
  isValidDesktopAuthState,
  parseDesktopAuthBridgeParams,
  resolveDesktopAuthBridgeOrigin,
  savePendingDesktopAuthBridge,
} from './desktopAuth';
import type { Track } from '../types/music';

const makeTrack = (overrides: Partial<Track>): Track => ({
  id: 't1',
  title: 'Night Glass',
  artist: 'Sable Drive',
  album: 'Afterimage',
  durationSec: 210,
  source: 'local',
  playable: true,
  formatLabel: 'FLAC',
  genre: 'Electronic',
  energy: 0.6,
  plays: 100,
  addedAt: '2026-12-01',
  artwork: { palette: ['#070709', '#242428', '#D01840'], motif: 'rings' },
  ...overrides,
});

test('formatTime formats mm:ss and h:mm:ss cleanly', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(65), '1:05');
  assert.equal(formatTime(3661), '1:01:01');
  assert.equal(formatTime(-5), '0:00');
});

test('formatTotalDuration excludes live radio streams', () => {
  const total = formatTotalDuration([
    { durationSec: 180, isLive: false },
    { durationSec: 240, isLive: false },
    { durationSec: 9999, isLive: true },
  ]);
  assert.equal(total, '7 min');
});

test('normalizeText strips feat tags and punctuation', () => {
  assert.equal(normalizeText('Velvet Echo (feat. Mara)'), 'velvet echo');
  assert.equal(normalizeText('Nocturne No. 4 [Remastered 2024]'), 'nocturne no 4');
});

test('Spotify handoff builders support direct URI and search fallback', () => {
  assert.equal(
    getSpotifyWebUrl({ spotifyUri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC', title: 'X', artist: 'Y' }),
    'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC'
  );
  assert.equal(
    getSpotifyDeepUri({ title: 'After Rain', artist: 'Kora Lin' }),
    'spotify:search:Kora%20Lin%20After%20Rain'
  );
});

test('parseCsvLine honors quoted commas and escaped quotes', () => {
  const cols = parseCsvLine('"spotify:track:123","Hello, ""World""","Artist, One","Album",215000');
  assert.equal(cols.length, 5);
  assert.equal(cols[1], 'Hello, "World"');
  assert.equal(cols[2], 'Artist, One');
});

test('parseExportifyCsv parses valid rows and skips malformed entries', () => {
  const csv = [
    'Track URI,Track Name,Artist Name(s),Album Name,Duration (ms),Release Date,Genres',
    '"spotify:track:abc","Night Glass","Sable Drive","Afterimage",212000,"2025","synthwave"',
    '"spotify:track:bad","","No Title","Empty",180000,"2024",""',
    '"spotify:track:xyz","Missing Track","Ghost Band","Phantom LP",195000,"2023","indie"',
  ].join('\n');

  const res = parseExportifyCsv(csv);
  assert.equal(res.error, undefined);
  assert.equal(res.rows.length, 2);
  assert.equal(res.skippedRows, 1);
  assert.equal(res.rows[0].trackName, 'Night Glass');
});

test('serializeTracksToCsv round-trips through parseExportifyCsv', () => {
  const csv = serializeTracksToCsv([
    { spotifyUri: 'spotify:track:99', title: 'Redline, Pt. 2', artist: 'Mira', album: 'Pulse', durationSec: 200, year: 2026, genre: 'Ambient' },
  ]);
  const parsed = parseExportifyCsv(csv);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].trackName, 'Redline, Pt. 2');
  assert.equal(parsed.rows[0].durationMs, 200000);
});

test('matchRowToCatalog matches exact, normalized, fuzzy, and leaves unmatched', () => {
  const catalog: Track[] = [
    makeTrack({ id: 'l1', title: 'Night Glass', artist: 'Sable Drive', durationSec: 210, source: 'local' }),
    makeTrack({ id: 'a1', title: 'Amber Static (Live)', artist: 'Nora Vane', durationSec: 245, source: 'audius' }),
  ];

  const exact = matchRowToCatalog(
    { trackName: 'Night Glass', artistNames: 'Sable Drive', albumName: 'Afterimage', durationMs: 210000 },
    catalog
  );
  assert.equal(exact.matchedTrack?.id, 'l1');
  assert.equal(exact.matchReason, 'exact');

  const norm = matchRowToCatalog(
    { trackName: 'Amber Static', artistNames: 'Nora Vane', albumName: 'Tape', durationMs: 245000 },
    catalog
  );
  assert.equal(norm.matchedTrack?.id, 'a1');
  assert.equal(norm.matchReason, 'normalized');

  const preview = buildImportPreview(
    'Late Night',
    [
      { trackName: 'Night Glass', artistNames: 'Sable Drive', albumName: 'A', durationMs: 210000 },
      { trackName: 'Unobtainium', artistNames: 'Mystery Duo', albumName: 'B', durationMs: 180000 },
    ],
    0,
    catalog
  );
  assert.equal(preview.matchedCount, 1);
  assert.equal(preview.unmatchedCount, 1);
});

test('computeSmartShuffleOrder avoids back-to-back artists and skips unplayable tracks', () => {
  const catalog: Track[] = [
    makeTrack({ id: 'a1', artist: 'Artist A', energy: 0.4, source: 'local' }),
    makeTrack({ id: 'a2', artist: 'Artist A', energy: 0.42, source: 'local' }),
    makeTrack({ id: 'b1', artist: 'Artist B', energy: 0.45, source: 'audius' }),
    makeTrack({ id: 'c1', artist: 'Artist C', energy: 0.5, source: 'local' }),
    makeTrack({ id: 'u1', artist: 'Artist D', playable: false, source: 'imported' }),
  ];

  const result = computeSmartShuffleOrder(catalog, { currentTrackId: 'a1', seed: 42 });
  assert.equal(result.orderedTrackIds.length, 4);
  assert.equal(result.orderedTrackIds[0], 'a1');
  assert.equal(result.orderedTrackIds.includes('u1'), false);
  // Next item should not be Artist A when Artist B and C are available
  assert.notEqual(result.orderedTrackIds[1], 'a2');
});

test('getActiveLyricIndex resolves correct line with binary search', () => {
  const lines = [
    { timeSec: 5, text: 'First line' },
    { timeSec: 12, text: 'Second line' },
    { timeSec: 20, text: 'Third line' },
  ];
  assert.equal(getActiveLyricIndex(lines, 0), -1);
  assert.equal(getActiveLyricIndex(lines, 5), 0);
  assert.equal(getActiveLyricIndex(lines, 11.9), 0);
  assert.equal(getActiveLyricIndex(lines, 12), 1);
  assert.equal(getActiveLyricIndex(lines, 99), 2);
});

test('sanitizeLyricsForDuration rescales timestamps exceeding track duration', () => {
  const mismatched = [
    { timeSec: 0, text: 'Intro' },
    { timeSec: 246, text: 'Chorus' },
    { timeSec: 492, text: 'Outro at 8:12' }, // 8:12 on a 3:58 (238s) track
  ];
  const fixed = sanitizeLyricsForDuration(mismatched, 238);
  assert.equal(fixed.length, 3);
  assert.equal(fixed[0].timeSec, 0);
  assert.ok(fixed[1].timeSec > fixed[0].timeSec);
  assert.ok(fixed[2].timeSec <= 236);
  assert.ok(fixed[2].timeSec > fixed[1].timeSec);

  const valid = [
    { timeSec: 0, text: 'Line 1' },
    { timeSec: 190, text: 'Line 2' },
  ];
  assert.deepEqual(sanitizeLyricsForDuration(valid, 238), valid);
});

test('getSourceLabel returns exact user-facing badges including YouTube, Jamendo, Deezer, Preview, and Metadata Only', () => {
  assert.equal(getSourceLabel('local', true), 'Local');
  assert.equal(getSourceLabel('youtube', true), 'YouTube');
  assert.equal(getSourceLabel('audius', true), 'Audius');
  assert.equal(getSourceLabel('jamendo', true), 'Jamendo');
  assert.equal(getSourceLabel('deezer', true), 'Deezer');
  assert.equal(getSourceLabel('preview', true), 'Preview');
  assert.equal(getSourceLabel('radio', true), 'Radio');
  assert.equal(getSourceLabel('imported', false), 'Metadata Only');
});

test('parseLrcLyrics parses synced LRC lines and sorts chronologically', () => {
  const sample = '[01:05.50] Chorus line\n[00:12.20] Opening line\n[00:30.00]';
  const parsed = parseLrcLyrics(sample);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].text, 'Opening line');
  assert.equal(parsed[0].timeSec, 12.2);
  assert.equal(parsed[1].text, 'Chorus line');
  assert.equal(parsed[1].timeSec, 65.5);
});

test('buildLibraryAlbums groups playable non-radio tracks into sorted albums', () => {
  const albums = buildLibraryAlbums([
    makeTrack({ id: 't1', album: 'Obsidian Tape', artist: 'Kora Lin', year: 2025, source: 'local' }),
    makeTrack({ id: 't2', album: 'Obsidian Tape', artist: 'Kora Lin', year: 2025, source: 'local' }),
    makeTrack({ id: 't3', album: 'Cloud Drop', artist: 'Sable', year: 2026, source: 'audius' }),
    makeTrack({ id: 'r1', album: 'Live FM', artist: 'Radio', isLive: true, source: 'radio' }),
    makeTrack({ id: 'p1', album: 'Preview Single', artist: 'Mainstream', isPreview: true, source: 'preview' }),
    makeTrack({ id: 'u1', album: 'Ghost LP', artist: 'Ghost', playable: false, source: 'imported' }),
  ]);
  assert.equal(albums.length, 2);
  const obsidian = albums.find((a) => a.title === 'Obsidian Tape');
  assert.ok(obsidian);
  assert.equal(obsidian.trackCount, 2);
  assert.equal(obsidian.source, 'local');
  assert.ok(albums.find((a) => a.title === 'Cloud Drop' && a.source === 'audius'));
});

test('buildDailyMixes and filterTracksByMood organize playable tracks into mood shelves', () => {
  const catalog = [
    makeTrack({ id: 'a1', title: 'Dawn Drone', genre: 'Ambient', energy: 0.25, source: 'local' }),
    makeTrack({ id: 'a2', title: 'Midnight Drive', genre: 'Synthwave', energy: 0.5, source: 'audius' }),
    makeTrack({ id: 'aud-live-1', title: 'Club Pulse', genre: 'House', energy: 0.85, source: 'audius' }),
    makeTrack({ id: 'rad-1', title: 'Live FM', genre: 'Radio', isLive: true, source: 'radio' }),
  ];

  const focus = filterTracksByMood(catalog, 'focus');
  assert.ok(focus.some((t) => t.id === 'a1'));
  assert.equal(focus.some((t) => t.id === 'rad-1'), false);

  const mixes = buildDailyMixes(catalog, new Set(['a1']));
  assert.equal(mixes.length, 4);
  assert.equal(mixes[0].accentLabel, 'Top Rotation');
  assert.equal(mixes[0].tracks[0].id, 'aud-live-1');
});

test('searchJamendoTracks proxies through /api/jamendo/tracks without exposing any API key', async () => {
  const service = createOnlineStreamingService();
  service.clearCache();

  const origFetch = globalThis.fetch;
  let requestedUrl = '';
  globalThis.fetch = (async (input: URL | RequestInfo) => {
    requestedUrl = String(input);
    return new Response(
      JSON.stringify({
        configured: true,
        online: true,
        tracks: [
          {
            id: 'jam-123',
            title: 'Signal Drift',
            artist: 'Unit Artist',
            album: 'CC Sessions',
            durationSec: 195,
            source: 'jamendo',
            playable: true,
            streamUrl: '/api/jamendo/stream/123',
            formatLabel: 'Jamendo · CC MP3',
            genre: 'Ambient',
            plays: 0,
            addedAt: '2026-12-19',
            artwork: { palette: ['#160c14', '#381a2c', '#f06078'], motif: 'waves' },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const popular = await service.searchJamendoTracks('');
    assert.equal(popular.configured, true);
    assert.equal(popular.online, true);
    assert.equal(popular.tracks.length, 1);
    assert.equal(popular.tracks[0].source, 'jamendo');
    assert.match(requestedUrl, /^\/api\/jamendo\/tracks\?/);
    assert.doesNotMatch(requestedUrl, /client_id=/);

    const searched = await service.searchJamendoTracks('ambient');
    assert.equal(searched.configured, true);
    assert.match(requestedUrl, /^\/api\/jamendo\/tracks\?/);
    assert.match(requestedUrl, /q=ambient/);
    assert.doesNotMatch(requestedUrl, /client_id=/);
  } finally {
    globalThis.fetch = origFetch;
    service.clearCache();
  }
});

test('exportifyParser round-trips ISRC values cleanly', () => {
  const csv = serializeTracksToCsv([
    {
      spotifyUri: 'spotify:track:isrc1',
      isrc: 'USRC17607839',
      title: 'Midnight Glass',
      artist: 'Daft Punk',
      album: 'Discovery',
      durationSec: 215,
      year: 2001,
      genre: 'Electronic',
    },
  ]);
  const parsed = parseExportifyCsv(csv);
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.rows[0].isrc, 'USRC17607839');
  assert.equal(parsed.rows[0].trackName, 'Midnight Glass');
});

test('matchRowToCatalog matches ISRC first, includes Jamendo, and rejects wild duration mismatches', () => {
  const catalog: Track[] = [
    makeTrack({ id: 'jam-1', title: 'Different Radio Title', artist: 'CC Artist', isrc: 'FRZ110000123', durationSec: 198, source: 'jamendo' }),
    makeTrack({ id: 'dj-mix', title: 'Amber Echo', artist: 'Mira', durationSec: 840, source: 'audius' }),
    makeTrack({ id: 'jam-exact', title: 'Open Road', artist: 'Nora Vane', durationSec: 204, source: 'jamendo' }),
  ];

  // ISRC matches even when title/artist differ slightly
  const byIsrc = matchRowToCatalog(
    { isrc: 'fr-z11-000-0123', trackName: 'Radio Title', artistNames: 'CC Artist', albumName: 'LP', durationMs: 198000 },
    catalog
  );
  assert.equal(byIsrc.matchedTrack?.id, 'jam-1');
  assert.equal(byIsrc.matchReason, 'isrc');

  // Jamendo tracks participate in title/artist matching
  const jamMatch = matchRowToCatalog(
    { trackName: 'Open Road', artistNames: 'Nora Vane', albumName: 'LP', durationMs: 205000 },
    catalog
  );
  assert.equal(jamMatch.matchedTrack?.id, 'jam-exact');

  // 14-minute DJ mix must NOT falsely match a 3:30 studio track
  const rejected = matchRowToCatalog(
    { trackName: 'Amber Echo', artistNames: 'Mira', albumName: 'LP', durationMs: 210000 },
    catalog
  );
  assert.equal(rejected.matchedTrack, null);
  assert.equal(rejected.matchReason, 'unmatched');
});

test('pickBestLrcMatch rejects unrelated B-sides and wrong-duration entries', () => {
  const candidates = [
    { trackName: 'Wrong B-Side', artistName: 'Sable Drive', duration: 210, syncedLyrics: '[00:01.00] nope' },
    { trackName: 'Night Glass', artistName: 'Sable Drive', duration: 480, syncedLyrics: '[07:00.00] live jam' },
    { trackName: 'Night Glass', artistName: 'Sable Drive', duration: 211, syncedLyrics: '[00:05.00] real line' },
  ];
  const chosen = pickBestLrcMatch(candidates, {
    title: 'Night Glass',
    artist: 'Sable Drive',
    durationSec: 210,
  });
  assert.ok(chosen);
  assert.equal(chosen.duration, 211);
  assert.equal(chosen.syncedLyrics, '[00:05.00] real line');

  const none = pickBestLrcMatch(
    [{ trackName: 'Wrong B-Side', artistName: 'Other Artist', duration: 210, syncedLyrics: '[00:01.00] bad' }],
    { title: 'Night Glass', artist: 'Sable Drive', durationSec: 210 }
  );
  assert.equal(none, null);
});

test('computeSmartShuffleOrder avoids placing recently played tracks first and supports random mode', () => {
  const catalog: Track[] = [
    makeTrack({ id: 't1', artist: 'A', energy: 0.5 }),
    makeTrack({ id: 't2', artist: 'B', energy: 0.5 }),
    makeTrack({ id: 't3', artist: 'C', energy: 0.5 }),
    makeTrack({ id: 't4', artist: 'D', energy: 0.5 }),
    makeTrack({ id: 't5', artist: 'E', energy: 0.5 }),
    makeTrack({ id: 't6', artist: 'F', energy: 0.5 }),
  ];
  const smart = computeSmartShuffleOrder(catalog, {
    seed: 101,
    fewerRepeats: true,
    recentlyPlayedIds: ['t1', 't2', 't3'],
  });
  assert.equal(smart.orderedTrackIds.length, 6);
  // Most recently played track should not open the fresh queue
  assert.notEqual(smart.orderedTrackIds[0], 't1');

  const random = computeSmartShuffleOrder(catalog, {
    seed: 101,
    mode: 'random',
    currentTrackId: 't3',
  });
  assert.equal(random.orderedTrackIds.length, 6);
  assert.equal(random.orderedTrackIds[0], 't3');
});

test('getCacheShardBucket produces 2-char hex shards and formatCacheSize formats cleanly', () => {
  const bucket = getCacheShardBucket('vesper_online_cache_v1:audius:trending');
  assert.match(bucket, /^[0-9a-f]{2}$/);
  assert.equal(formatCacheSize({ entries: 0, usedBytes: 0, usedMb: 0, activeBuckets: 0, totalBuckets: 256 }), '0 KB');
  assert.equal(formatCacheSize({ entries: 3, usedBytes: 128 * 1024, usedMb: 0.12, activeBuckets: 3, totalBuckets: 256 }), '128 KB');
  assert.equal(formatCacheSize({ entries: 9, usedBytes: 2 * 1024 * 1024, usedMb: 2.0, activeBuckets: 9, totalBuckets: 256 }), '2.00 MB');
});

test('searchWithFallback cascades YouTube -> Audius -> Jamendo -> Deezer cleanly', async () => {
  const service = createOnlineStreamingService();
  service.clearCache();
  youtubeService.clearCache();
  deezerService.clearCache();
  const origFetch = globalThis.fetch;
  const calls: string[] = [];

  globalThis.fetch = (async (input: URL | RequestInfo) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith('/api/youtube/search')) {
      return new Response(JSON.stringify({ tracks: [], configured: false, online: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('api.audius.co')) {
      return new Response('down', { status: 503 });
    }
    if (url.startsWith('/api/jamendo/tracks')) {
      return new Response(
        JSON.stringify({
          configured: true,
          online: true,
          tracks: [
            {
              id: 'jam-fallback-1',
              title: 'Fallback Echo',
              artist: 'Studio Unit',
              album: 'Jamendo Release',
              durationSec: 185,
              source: 'jamendo',
              playable: true,
              streamUrl: '/api/jamendo/stream/1',
              formatLabel: 'Jamendo · CC MP3',
              genre: 'Ambient',
              plays: 0,
              addedAt: '2026-12-19',
              artwork: { palette: ['#160c14', '#381a2c', '#f06078'], motif: 'waves' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ tracks: [], online: false }), { status: 502 });
  }) as typeof fetch;

  try {
    const res = await service.searchWithFallback('ambient');
    assert.equal(res.online, true);
    assert.equal(res.source, 'jamendo');
    assert.equal(res.tracks.length, 1);
    assert.equal(res.tracks[0].title, 'Fallback Echo');
    assert.ok(calls.some((u) => u.startsWith('/api/youtube/search')));
    assert.ok(calls.some((u) => u.includes('api.audius.co')));
    assert.ok(calls.some((u) => u.startsWith('/api/jamendo/tracks')));
  } finally {
    globalThis.fetch = origFetch;
    service.clearCache();
    youtubeService.clearCache();
    deezerService.clearCache();
  }
});

test('YouTube duration parser, title splitter, and error messages work cleanly', () => {
  assert.equal(parseYouTubeDurationSec('PT3M42S'), 222);
  assert.equal(parseYouTubeDurationSec('PT1H02M05S'), 3725);
  assert.equal(parseYouTubeDurationSec('PT45S'), 45);
  assert.equal(parseYouTubeDurationSec('INVALID'), 0);

  const parsed = splitYouTubeTitle('The Weeknd - Blinding Lights (Official Audio)', 'TheWeekndVEVO');
  assert.equal(parsed.artist, 'The Weeknd');
  assert.equal(parsed.title, 'Blinding Lights');

  const topicParsed = splitYouTubeTitle('Midnight City', 'M83 - Topic');
  assert.equal(topicParsed.artist, 'M83');
  assert.equal(topicParsed.title, 'Midnight City');

  assert.match(getYouTubeErrorMessage(150), /embedded/i);
  assert.match(getYouTubeErrorMessage(100), /removed|private/i);
});

test('deezerService gracefully degrades when backend endpoint is unreachable', async () => {
  deezerService.clearCache();
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error('CORS blocked');
  }) as typeof fetch;

  try {
    const res = await deezerService.searchTracks('Daft Punk');
    assert.equal(res.online, false);
    assert.deepEqual(res.tracks, []);
  } finally {
    globalThis.fetch = origFetch;
    deezerService.clearCache();
  }
});

test('YouTube Music is prioritized first in buildDailyMixes and fetchTrendingWithFallback', async () => {
  const catalog = [
    makeTrack({ id: 'yt-1', youtubeVideoId: 'abc123', title: 'Main Hit', source: 'youtube', streamUrl: undefined, energy: 0.7 }),
    makeTrack({ id: 'aud-live-1', title: 'Indie Drop', source: 'audius', streamUrl: 'https://example.com/a.mp3', energy: 0.7 }),
    makeTrack({ id: 'jam-1', title: 'CC Track', source: 'jamendo', streamUrl: 'https://example.com/j.mp3', energy: 0.6 }),
    makeTrack({ id: 'loc-1', title: 'Vault Track', source: 'local', energy: 0.4 }),
  ];

  const mixes = buildDailyMixes(catalog, new Set(['loc-1']));
  assert.equal(mixes[0].accentLabel, 'Top Rotation');
  assert.equal(mixes[0].tracks[0].id, 'yt-1');

  const service = createOnlineStreamingService();
  service.clearCache();
  youtubeService.clearCache();
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: URL | RequestInfo) => {
    const url = String(input);
    if (url.startsWith('/api/youtube/trending')) {
      return new Response(
        JSON.stringify({
          configured: true,
          online: true,
          tracks: [
            makeTrack({ id: 'yt-trend-1', youtubeVideoId: 'xyz789', title: 'Trending YT', source: 'youtube', streamUrl: undefined }),
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ data: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const res = await service.fetchTrendingWithFallback(6);
    assert.equal(res.online, true);
    assert.equal(res.source, 'youtube');
    assert.equal(res.tracks[0].id, 'yt-trend-1');
  } finally {
    globalThis.fetch = origFetch;
    service.clearCache();
    youtubeService.clearCache();
  }
});

test('miniPlayer helpers clamp coordinates inside viewport and normalize preferences safely', () => {
  assert.equal(normalizeYouTubeMiniPlayerMode('compact'), 'compact');
  assert.equal(normalizeYouTubeMiniPlayerMode('expanded'), 'expanded');
  assert.equal(normalizeYouTubeMiniPlayerMode('audio'), 'audio');
  assert.equal(normalizeYouTubeMiniPlayerMode('invalid'), 'audio');

  assert.equal(normalizeMiniPlayerCorner('bottom-left'), 'bottom-left');
  assert.equal(normalizeMiniPlayerCorner('top-right'), 'bottom-right');

  const compact = getMiniPlayerDimensions('compact');
  const expanded = getMiniPlayerDimensions('expanded');
  assert.ok(compact.width < expanded.width);
  assert.ok(compact.totalHeight < expanded.totalHeight);

  const clampedOverflow = clampMiniPlayerPosition(
    { x: 2000, y: 1200 },
    { width: compact.width, height: compact.totalHeight },
    { width: 1440, height: 900 },
    350
  );
  assert.equal(clampedOverflow.x, 1440 - 350 - compact.width - 16);
  assert.equal(clampedOverflow.y, 900 - 84 - compact.totalHeight - 16);

  const clampedNeg = clampMiniPlayerPosition(
    { x: -120, y: -40 },
    { width: compact.width, height: compact.totalHeight },
    { width: 1440, height: 900 },
    0
  );
  assert.equal(clampedNeg.x, 16);
  assert.equal(clampedNeg.y, 16);
});

test('buildYouTubePlayerVars suppresses cluttered native controls and validates origin', () => {
  const vars = buildYouTubePlayerVars(true, 'https://vesper.app');
  assert.equal(vars.autoplay, 1);
  assert.equal(vars.controls, 0);
  assert.equal(vars.iv_load_policy, 3);
  assert.equal(vars.cc_load_policy, 0);
  assert.equal(vars.fs, 0);
  assert.equal(vars.disablekb, 1);
  assert.equal(vars.rel, 0);
  assert.equal(vars.origin, 'https://vesper.app');

  const badOrigin = buildYouTubePlayerVars(false, 'javascript:alert(1)');
  assert.equal(badOrigin.autoplay, 0);
  assert.equal(badOrigin.origin, undefined);

  const tauriHttp = buildYouTubePlayerVars(true, 'http://tauri.localhost');
  assert.equal(tauriHttp.origin, undefined);
  const tauriScheme = buildYouTubePlayerVars(true, 'tauri://localhost');
  assert.equal(tauriScheme.origin, undefined);

  const webEmbed = new URL(buildYouTubeEmbedUrl('NMRhx71bGo4', true, 'https://vesper.ds-yukas.workers.dev', 42.9));
  assert.equal(webEmbed.origin, 'https://www.youtube.com');
  assert.equal(webEmbed.pathname, '/embed/NMRhx71bGo4');
  assert.equal(webEmbed.searchParams.get('enablejsapi'), '1');
  assert.equal(webEmbed.searchParams.get('autoplay'), '1');
  assert.equal(webEmbed.searchParams.get('origin'), 'https://vesper.ds-yukas.workers.dev');
  assert.equal(webEmbed.searchParams.get('start'), '42');

  const tauriEmbed = new URL(buildYouTubeEmbedUrl('NMRhx71bGo4', false, 'http://tauri.localhost', 0));
  assert.equal(tauriEmbed.searchParams.get('origin'), null);
  assert.equal(tauriEmbed.searchParams.get('autoplay'), '0');
  assert.equal(tauriEmbed.searchParams.get('start'), null);

  const badIdEmbed = new URL(buildYouTubeEmbedUrl('bad/id?<script>', true, 'https://vesper.app'));
  assert.equal(badIdEmbed.pathname, '/embed/');
});

test('parseSpotifyUrl accepts public track/album/playlist links and URIs and rejects unsafe URLs', () => {
  const track = parseSpotifyUrl('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=abc');
  assert.deepEqual(track, {
    kind: 'track',
    id: '4uLU6hMCjMI75M1A2tKUQC',
    canonicalUrl: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
  });

  const intlAlbum = parseSpotifyUrl('https://open.spotify.com/intl-de/album/4yP0hdKOZPNshxUOjY0cZj');
  assert.equal(intlAlbum?.kind, 'album');
  assert.equal(intlAlbum?.id, '4yP0hdKOZPNshxUOjY0cZj');

  const playlistUri = parseSpotifyUrl('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(playlistUri?.kind, 'playlist');
  assert.equal(playlistUri?.canonicalUrl, 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M');

  const bareHost = parseSpotifyUrl('open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC');
  assert.equal(bareHost?.kind, 'track');

  assert.equal(parseSpotifyUrl('https://evil.example.com/track/4uLU6hMCjMI75M1A2tKUQC'), null);
  assert.equal(parseSpotifyUrl('javascript:alert(1)'), null);
  assert.equal(parseSpotifyUrl('https://open.spotify.com/user/someuser'), null);
  assert.equal(parseSpotifyUrl('https://open.spotify.com/track/short'), null);
});

test('getSourceLabel and matchRowToCatalog support Internet Archive tracks', () => {
  assert.equal(getSourceLabel('archive', true), 'Internet Archive');

  const catalog: Track[] = [
    makeTrack({
      id: 'arc-night',
      title: 'Midnight Signal (Remastered)',
      artist: 'Archive Quartet',
      durationSec: 215,
      source: 'archive',
      streamUrl: 'https://archive.org/download/test/signal.mp3',
    }),
  ];

  const match = matchRowToCatalog(
    {
      trackName: 'Midnight Signal',
      artistNames: 'Archive Quartet',
      albumName: 'Public Sessions',
      durationMs: 216000,
    },
    catalog
  );
  assert.equal(match.matchedTrack?.id, 'arc-night');
  assert.equal(match.matchedTrack?.source, 'archive');
  assert.equal(match.matchReason, 'normalized');

  const wrongDuration = matchRowToCatalog(
    {
      trackName: 'Midnight Signal',
      artistNames: 'Archive Quartet',
      albumName: 'Public Sessions',
      durationMs: 60000,
    },
    catalog
  );
  assert.equal(wrongDuration.matchedTrack, null);
});

test('fetchSpotifyMetadata handles metadata-only mapping, private 404s, and rate limits cleanly', async () => {
  spotifyImportService.clearCache();
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async (input: URL | RequestInfo) => {
    const url = String(input);
    if (url.includes('4yP0hdKOZPNshxUOjY0cZj')) {
      return new Response(
        JSON.stringify({
          kind: 'album',
          spotifyId: '4yP0hdKOZPNshxUOjY0cZj',
          spotifyUrl: 'https://open.spotify.com/album/4yP0hdKOZPNshxUOjY0cZj',
          name: 'After Hours',
          subtitle: 'The Weeknd',
          coverUrl: 'https://i.scdn.co/image/cover123',
          partial: false,
          truncated: false,
          totalReportedTracks: 1,
          tracks: [
            {
              spotifyUri: 'spotify:track:0VjIjW4GlUZAMYd2vXMi3b',
              title: 'Blinding Lights',
              artist: 'The Weeknd',
              album: 'After Hours',
              durationMs: 200040,
              audioPreview: 'https://p.scdn.co/mp3-preview/should-be-ignored',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('1111111111111111111111')) {
      return new Response(JSON.stringify({ error: 'Private playlist' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'Rate limited' }), {
      status: 429,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const ok = await fetchSpotifyMetadata('https://open.spotify.com/album/4yP0hdKOZPNshxUOjY0cZj');
    assert.equal(ok.error, undefined);
    assert.equal(ok.metadata?.tracks.length, 1);
    assert.equal(ok.metadata?.tracks[0].trackName, 'Blinding Lights');
    assert.equal(ok.metadata?.tracks[0].coverUrl, 'https://i.scdn.co/image/cover123');
    // Ensure unexpected audioPreview field is never retained
    assert.equal('audioPreview' in (ok.metadata?.tracks[0] ?? {}), false);

    const notFound = await fetchSpotifyMetadata('https://open.spotify.com/playlist/1111111111111111111111');
    assert.equal(notFound.metadata, null);
    assert.match(notFound.error ?? '', /private/i);

    const rateLimited = await fetchSpotifyMetadata('https://open.spotify.com/playlist/2222222222222222222222');
    assert.equal(rateLimited.metadata, null);
    assert.match(rateLimited.error ?? '', /rate/i);
  } finally {
    globalThis.fetch = origFetch;
    spotifyImportService.clearCache();
  }
});

test('theAudioDbService proxies /api/audiodb/artist, strips non-HTTPS URLs, and caches results', async () => {
  theAudioDbService.clearCache();
  const origFetch = globalThis.fetch;
  let calls = 0;

  globalThis.fetch = (async (input: URL | RequestInfo) => {
    calls += 1;
    assert.match(String(input), /^\/api\/audiodb\/artist\?name=Daft%20Punk$/);
    return new Response(
      JSON.stringify({
        online: true,
        artist: {
          id: '111258',
          name: 'Daft Punk',
          thumbUrl: 'https://www.theaudiodb.com/images/media/artist/thumb/dp.jpg',
          bannerUrl: 'http://insecure.example.com/banner.jpg',
          logoUrl: 'javascript:alert(1)',
          bio: 'French electronic duo.',
          genre: 'House',
          country: 'France',
          formedYear: '1992',
          website: 'https://daftpunk.com',
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const first = await theAudioDbService.fetchArtistProfile('Daft Punk');
    assert.equal(first.online, true);
    assert.equal(first.artist?.name, 'Daft Punk');
    assert.equal(first.artist?.thumbUrl, 'https://www.theaudiodb.com/images/media/artist/thumb/dp.jpg');
    assert.equal(first.artist?.bannerUrl, undefined);
    assert.equal(first.artist?.logoUrl, undefined);
    assert.equal(first.artist?.website, 'https://daftpunk.com/');
    assert.equal(calls, 1);

    const cached = await theAudioDbService.fetchArtistProfile('Daft Punk');
    assert.equal(cached.artist?.name, 'Daft Punk');
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = origFetch;
    theAudioDbService.clearCache();
  }
});

test('searchJamendoTracks never writes Jamendo results to localStorage disk cache', async () => {
  const service = createOnlineStreamingService();
  service.clearCache();
  const origFetch = globalThis.fetch;
  const origStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const writes: string[] = [];

  (globalThis as { localStorage?: Storage }).localStorage = {
    get length() {
      return 0;
    },
    clear() {},
    getItem() {
      return null;
    },
    key() {
      return null;
    },
    removeItem() {},
    setItem(key: string) {
      writes.push(key);
    },
  };

  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        configured: true,
        online: true,
        tracks: [
          makeTrack({
            id: 'jam-nocache-1',
            title: 'Stream Only CC',
            source: 'jamendo',
            streamUrl: '/api/jamendo/stream/999',
          }),
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const res = await service.searchJamendoTracks('cc-only');
    assert.equal(res.tracks.length, 1);
    assert.equal(
      writes.some((k) => k.toLowerCase().includes('jamendo')),
      false
    );
  } finally {
    globalThis.fetch = origFetch;
    if (origStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage?: Storage }).localStorage = origStorage;
    }
    service.clearCache();
  }
});

test('internetArchiveService prefers proxy and falls back directly to archive.org on 502', async () => {
  internetArchiveService.clearCache();
  const origFetch = globalThis.fetch;
  const urls: string[] = [];

  globalThis.fetch = (async (input: URL | RequestInfo) => {
    const url = String(input);
    urls.push(url);
    if (url.startsWith('/api/archive/search')) {
      return new Response('bad gateway', { status: 502 });
    }
    if (url.includes('archive.org/advancedsearch.php')) {
      return new Response(
        JSON.stringify({
          response: {
            docs: [{ identifier: 'live-session-1', title: 'Live Session', creator: 'Open Trio', year: '2022' }],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('archive.org/metadata/live-session-1')) {
      return new Response(
        JSON.stringify({
          files: [
            { name: 'track01.flac', length: '240' },
            { name: 'track01.mp3', length: '240' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  try {
    const res = await internetArchiveService.searchTracks('Open Trio', 2);
    assert.equal(res.online, true);
    assert.equal(res.tracks.length, 1);
    assert.equal(res.tracks[0].source, 'archive');
    assert.equal(res.tracks[0].streamUrl, 'https://archive.org/download/live-session-1/track01.mp3');
    assert.equal(res.tracks[0].durationSec, 240);
    assert.ok(urls.some((u) => u.startsWith('/api/archive/search')));
    assert.ok(urls.some((u) => u.includes('archive.org/advancedsearch.php')));
  } finally {
    globalThis.fetch = origFetch;
    internetArchiveService.clearCache();
  }
});

test('searchWithFallback cascades all the way to Internet Archive and iTunes when earlier sources fail', async () => {
  const service = createOnlineStreamingService();
  service.clearCache();
  youtubeService.clearCache();
  deezerService.clearCache();
  internetArchiveService.clearCache();
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async (input: URL | RequestInfo) => {
    const url = String(input);
    if (url.startsWith('/api/youtube/search')) {
      return new Response(JSON.stringify({ tracks: [], configured: false, online: true }), { status: 200 });
    }
    if (url.includes('api.audius.co')) {
      return new Response('down', { status: 503 });
    }
    if (url.startsWith('/api/jamendo/tracks')) {
      return new Response(JSON.stringify({ tracks: [], configured: false, online: true }), { status: 200 });
    }
    if (url.startsWith('/api/archive/search')) {
      return new Response(
        JSON.stringify({
          online: true,
          tracks: [
            makeTrack({
              id: 'arc-fb-1',
              title: 'Archive Cascade',
              source: 'archive',
              streamUrl: 'https://archive.org/download/demo/a.mp3',
            }),
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.startsWith('/api/deezer/search')) {
      return new Response(JSON.stringify({ tracks: [], online: false }), { status: 502 });
    }
    if (url.includes('itunes.apple.com/search')) {
      return new Response(
        JSON.stringify({
          results: [
            {
              trackId: 9001,
              trackName: 'iTunes Fallback',
              artistName: 'Pop Star',
              collectionName: 'Hits',
              trackTimeMillis: 190000,
              previewUrl: 'https://audio-ssl.itunes.apple.com/sample.m4a',
              artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  try {
    const viaArchive = await service.searchWithFallback('archive-test');
    assert.equal(viaArchive.source, 'archive');
    assert.equal(viaArchive.tracks[0].id, 'arc-fb-1');
  } finally {
    globalThis.fetch = origFetch;
    service.clearCache();
    youtubeService.clearCache();
    deezerService.clearCache();
    internetArchiveService.clearCache();
  }

  // Also verify iTunes final fallback when Archive & Deezer return nothing
  globalThis.fetch = (async (input: URL | RequestInfo) => {
    const url = String(input);
    if (url.startsWith('/api/youtube/search')) {
      return new Response(JSON.stringify({ tracks: [], configured: false, online: true }), { status: 200 });
    }
    if (url.includes('api.audius.co')) {
      return new Response('down', { status: 503 });
    }
    if (url.startsWith('/api/jamendo/tracks')) {
      return new Response(JSON.stringify({ tracks: [], configured: false, online: true }), { status: 200 });
    }
    if (url.startsWith('/api/archive/search')) {
      return new Response(JSON.stringify({ tracks: [], online: true }), { status: 200 });
    }
    if (url.startsWith('/api/deezer/search')) {
      return new Response(JSON.stringify({ tracks: [], online: false }), { status: 502 });
    }
    if (url.includes('itunes.apple.com/search')) {
      return new Response(
        JSON.stringify({
          results: [
            {
              trackId: 9001,
              trackName: 'iTunes Fallback',
              artistName: 'Pop Star',
              collectionName: 'Hits',
              trackTimeMillis: 190000,
              previewUrl: 'https://audio-ssl.itunes.apple.com/sample.m4a',
              artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/100x100bb.jpg',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  try {
    const viaItunes = await service.searchWithFallback('itunes-test');
    assert.equal(viaItunes.source, 'itunes');
    assert.equal(viaItunes.tracks[0].title, 'iTunes Fallback');
  } finally {
    globalThis.fetch = origFetch;
    service.clearCache();
    youtubeService.clearCache();
    deezerService.clearCache();
    internetArchiveService.clearCache();
  }
});

test('autoMatchUnmatchedTracks matches local library first, falls back online, rejects wrong durations, and preserves youtubeVideoId', async () => {
  const unmatchedLocalHit = makeTrack({
    id: 'imp-1',
    title: 'Night Glass',
    artist: 'Sable Drive',
    durationSec: 210,
    source: 'imported',
    playable: false,
  });
  const unmatchedLiveHit = makeTrack({
    id: 'imp-2',
    title: 'Blinding Lights',
    artist: 'The Weeknd',
    durationSec: 200,
    source: 'imported',
    playable: false,
  });
  const unmatchedBadDur = makeTrack({
    id: 'imp-3',
    title: 'Midnight Echo',
    artist: 'Ghost Duo',
    durationSec: 200,
    source: 'imported',
    playable: false,
  });

  const catalog: Track[] = [
    unmatchedLocalHit,
    unmatchedLiveHit,
    unmatchedBadDur,
    makeTrack({ id: 'loc-hit', title: 'Night Glass', artist: 'Sable Drive', durationSec: 211, source: 'local', playable: true }),
  ];

  const progressSteps: number[] = [];
  const summary = await autoMatchUnmatchedTracks([unmatchedLocalHit, unmatchedLiveHit, unmatchedBadDur], catalog, {
    onProgress: (done) => progressSteps.push(done),
    lookupCandidates: async (_q, title) => {
      if (title.includes('Blinding')) {
        return [
          makeTrack({
            id: 'yt-bl',
            title: 'Blinding Lights',
            artist: 'The Weeknd',
            durationSec: 200,
            source: 'youtube',
            youtubeVideoId: '4NRXx6U8ABQ',
            playable: true,
          }),
        ];
      }
      return [
        makeTrack({
          id: 'bad-dur',
          title: 'Midnight Echo',
          artist: 'Ghost Duo',
          durationSec: 650,
          source: 'audius',
          playable: true,
        }),
      ];
    },
  });

  assert.equal(summary.checked, 3);
  assert.equal(summary.matchedCount, 2);
  assert.ok(progressSteps.includes(3));

  const ytMatch = summary.matches.find((m) => m.unmatchedId === 'imp-2');
  assert.ok(ytMatch);
  const service = createMockMusicService();
  const linked = service.linkUnmatchedTrack(unmatchedLiveHit, { mode: 'audius', matchedTrack: ytMatch.matchedTrack });
  assert.equal(linked.playable, true);
  assert.equal(linked.source, 'youtube');
  assert.equal(linked.youtubeVideoId, '4NRXx6U8ABQ');
});

test('openverseService validates HTTPS URLs, skips short SFX clips, and maps tracks cleanly', async () => {
  assert.equal(isSafeHttpsUrl('https://prod-1.storage.jamendo.com/track.mp3'), true);
  assert.equal(isSafeHttpsUrl('http://insecure.example/track.mp3'), false);
  assert.equal(isSafeHttpsUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpsUrl('https://127.0.0.1/secret'), false);
  assert.equal(isSafeHttpsUrl('https://169.254.169.254/latest/meta-data/'), false);

  const origFetch = globalThis.fetch;
  const ov = createOpenverseService();
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        online: true,
        results: [
          {
            id: 'sfx-1',
            title: 'Short Door Click',
            creator: 'FX',
            url: 'https://cdn.example.org/click.mp3',
            durationMs: 4000,
          },
          {
            id: 'bad-url',
            title: 'Unsafe Track',
            creator: 'Nope',
            url: 'http://cdn.example.org/bad.mp3',
            durationMs: 180000,
          },
          {
            id: 'song-1',
            title: 'Solar Drift',
            creator: 'Kairo',
            album: 'Open Skies',
            url: 'https://cdn.example.org/solar.mp3',
            thumbnail: 'https://cdn.example.org/solar.jpg',
            durationMs: 215000,
            filetype: 'MP3',
            license: 'CC-BY',
            tags: ['ambient'],
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const res = await ov.searchTracks('solar', 5);
    assert.equal(res.online, true);
    assert.equal(res.tracks.length, 1);
    assert.equal(res.tracks[0].source, 'openverse');
    assert.equal(res.tracks[0].title, 'Solar Drift');
    assert.equal(res.tracks[0].durationSec, 215);
    assert.equal(res.tracks[0].artwork.imageUrl, 'https://cdn.example.org/solar.jpg');
  } finally {
    globalThis.fetch = origFetch;
    ov.clearCache();
  }
});

test('listenBrainzService maps fresh releases and degrades cleanly offline', async () => {
  const origFetch = globalThis.fetch;
  const lb = createListenBrainzService();
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        online: true,
        releases: [
          {
            releaseMbid: 'rel-1',
            releaseGroupMbid: 'rg-1',
            title: 'Night Signal',
            artist: 'Mira',
            year: 2026,
            coverUrl: 'https://coverartarchive.org/release/abc/front-500',
            genre: 'Electronic',
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const res = await lb.fetchFreshReleases(4);
    assert.equal(res.online, true);
    assert.equal(res.albums.length, 1);
    assert.equal(res.albums[0].title, 'Night Signal');
    assert.equal(res.albums[0].coverUrl, 'https://coverartarchive.org/release/abc/front-500');
  } finally {
    globalThis.fetch = origFetch;
    lb.clearCache();
  }
});

test('unifiedSearchService deduplicates preferring full tracks over previews, preserves cover art, and picks Top Result', () => {
  const previewTrack = makeTrack({
    id: 'dzr-1',
    title: 'Kilowat',
    artist: 'Stormy',
    durationSec: 30,
    source: 'deezer',
    playable: true,
    isPreview: true,
    artwork: { imageUrl: 'https://e-cdns-images.dzcdn.net/cover.jpg', palette: ['#000', '#111', '#222'], motif: 'rings' },
  });
  const fullTrack = makeTrack({
    id: 'aud-1',
    title: 'KILOWAT',
    artist: 'Stormy',
    durationSec: 164,
    source: 'audius',
    playable: true,
    isPreview: false,
    artwork: { palette: ['#000', '#111', '#222'], motif: 'waves' },
  });
  const otherTrack = makeTrack({
    id: 'yt-2',
    title: 'Moon',
    artist: 'Stormy',
    durationSec: 209,
    source: 'youtube',
    playable: true,
  });

  const ranked = rankAndDeduplicateTracks([previewTrack, fullTrack, otherTrack], 'stormy');
  assert.equal(ranked.length, 2);
  const kilowat = ranked.find((t) => t.title.toLowerCase() === 'kilowat');
  assert.ok(kilowat);
  assert.equal(kilowat.source, 'audius');
  assert.equal(kilowat.isPreview, false);
  assert.equal(kilowat.artwork.imageUrl, 'https://e-cdns-images.dzcdn.net/cover.jpg');

  const topForArtist = pickTopResult(
    'stormy',
    ranked,
    [{ name: 'Stormy', trackCount: 2, verified: true }],
    []
  );
  assert.equal(topForArtist?.kind, 'artist');

  const topForSong = pickTopResult(
    'kilowat',
    ranked,
    [{ name: 'Stormy', trackCount: 2, verified: true }],
    []
  );
  assert.equal(topForSong?.kind, 'track');

  const dedupedAlbums = rankAndDeduplicateAlbums(
    [
      { id: 'a1', title: 'ICEBERG', artist: 'Stormy', palette: ['#000', '#111', '#222'], motif: 'grid', source: 'musicbrainz' },
      { id: 'a2', title: 'Iceberg', artist: 'Stormy', year: 2024, coverUrl: 'https://img.example/ice.jpg', trackCount: 14, palette: ['#000', '#111', '#222'], motif: 'grid', source: 'deezer' },
    ],
    'iceberg'
  );
  assert.equal(dedupedAlbums.length, 1);
  assert.equal(dedupedAlbums[0].coverUrl, 'https://img.example/ice.jpg');
});

test('accentColor derives safe ambient RGB from artwork palettes and falls back cleanly on grayscale', () => {
  assert.equal(clampAmbientRgb(20, 20, 20), '208, 24, 64');
  assert.equal(clampAmbientRgb(255, 255, 255), '208, 24, 64');
  const blueRgb = getAmbientRgbFromArtwork({
    palette: ['#0a1020', '#2060d0', '#60a0ff'],
    motif: 'waves',
  });
  assert.ok(blueRgb !== '208, 24, 64');
  assert.equal(blueRgb.split(',').length, 3);
});

test('pickNextAutoplayTrack favors matching genre full tracks and avoids recently played songs', () => {
  const current = makeTrack({
    id: 'cur',
    title: 'Neon Pulse',
    artist: 'Nova',
    genre: 'Electronic',
    energy: 0.7,
    source: 'audius',
    playable: true,
  });
  const recentMatch = makeTrack({
    id: 'rec',
    title: 'Recent Track',
    artist: 'Nova',
    genre: 'Electronic',
    energy: 0.7,
    source: 'audius',
    playable: true,
  });
  const goodPick = makeTrack({
    id: 'best',
    title: 'Starlight Drive',
    artist: 'SynthLab',
    genre: 'Electronic',
    energy: 0.72,
    source: 'youtube',
    playable: true,
  });
  const previewOnly = makeTrack({
    id: 'prev',
    title: 'Preview Song',
    artist: 'SynthLab',
    genre: 'Electronic',
    isPreview: true,
    source: 'deezer',
    playable: true,
  });
  const unrelated = makeTrack({
    id: 'folk',
    title: 'Acoustic Porch',
    artist: 'River',
    genre: 'Folk',
    energy: 0.2,
    source: 'local',
    playable: true,
  });

  const pick = pickNextAutoplayTrack(current, [current, recentMatch, previewOnly, unrelated, goodPick], ['rec']);
  assert.equal(pick?.id, 'best');
  assert.equal(buildAutoplaySeedQuery(current), 'Nova Electronic');
});

test('backup export/import round-trips state, excludes Jamendo tracks, and rejects unsafe URLs', () => {
  const jamendoTrack = makeTrack({ id: 'jam-1', title: 'CC Song', artist: 'A', source: 'jamendo', playable: true });
  const localTrack = makeTrack({ id: 'loc-9', title: 'My Song', artist: 'Me', source: 'local', playable: true, blobUrl: 'blob:temp' });
  const badUrlTrack = makeTrack({
    id: 'bad-9',
    title: 'Bad',
    artist: 'X',
    source: 'audius',
    playable: true,
    streamUrl: 'javascript:alert(1)',
  });

  const payload = buildBackupPayload({
    customTracks: [jamendoTrack, localTrack],
    playlists: [
      {
        id: 'pl-1',
        name: 'Road Trip',
        description: 'Favorites',
        trackIds: ['loc-9'],
        createdAt: '2026-01-01',
        updatedAt: '2026-01-02',
        origin: 'user',
        artwork: { palette: ['#000', '#D01840', '#F06078'], motif: 'rings' },
      },
    ],
    likedTrackIds: ['loc-9'],
    recentlyPlayedIds: ['loc-9'],
    followedArtists: ['Stormy', 'The Weeknd'],
    eq: { enabled: true, preset: 'Warm', bassDb: 2, midDb: 0, trebleDb: 1 },
    settings: {
      localFolders: ['~/Music'],
      diskCacheLimitMb: 1024,
      audioOutputDevice: 'System Default Output',
      wasapiExclusive: false,
      loudnessMode: 'normal',
      crossfadeSec: 3,
      fewerRepeats: true,
      autoplay: true,
      youtubeMiniPlayerMode: 'audio',
      youtubeMiniPlayerCorner: 'bottom-right',
      offlineMode: false,
      playlistSyncIntervalMin: 30,
    },
    volume: 0.8,
    smartShuffle: true,
    repeatMode: 'off',
  });

  assert.equal(payload.customTracks.length, 1);
  assert.equal(payload.customTracks[0].id, 'loc-9');
  assert.equal(payload.customTracks[0].blobUrl, undefined);

  const injected = { ...payload, customTracks: [...payload.customTracks, jamendoTrack, badUrlTrack] };
  const parsed = parseAndValidateBackup(JSON.stringify(injected));
  assert.ok(parsed.payload);
  assert.equal(parsed.payload.customTracks.length, 1);
  assert.deepEqual(parsed.payload.followedArtists, ['Stormy', 'The Weeknd']);
  assert.equal(parsed.payload.playlists[0].name, 'Road Trip');

  const wrongApp = parseAndValidateBackup(JSON.stringify({ app: 'other' }));
  assert.equal(wrongApp.payload, null);
  assert.ok(wrongApp.error);
});

test('buildCleanResolverQuery strips edition tags and featuring clutter', () => {
  assert.equal(
    buildCleanResolverQuery('Blinding Lights (Remastered 2023) [Official Audio]', 'The Weeknd'),
    'The Weeknd Blinding Lights'
  );
  assert.equal(
    buildCleanResolverQuery('Starboy (feat. Daft Punk) (Explicit)', 'The Weeknd, Daft Punk'),
    'The Weeknd Starboy'
  );
});

test('getTargetFullDurationSec extracts full length from previews', () => {
  assert.equal(
    getTargetFullDurationSec({
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      durationSec: 30,
      fullDurationSec: 200,
      isPreview: true,
    }),
    200
  );
  assert.equal(
    getTargetFullDurationSec({
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      durationSec: 30,
      isPreview: true,
      subtitle: 'Deezer 30s preview (full length 3:20)',
    }),
    200
  );
  assert.equal(
    getTargetFullDurationSec({
      title: 'Mystery',
      artist: 'Artist',
      durationSec: 30,
      isPreview: true,
    }),
    null
  );
});

test('pickBestFullTrackMatch picks studio ±3s match and rejects previews, slowed, karaoke, and wrong length', () => {
  const target = {
    id: 'dzr-1',
    title: 'Blinding Lights',
    artist: 'The Weeknd',
    durationSec: 30,
    fullDurationSec: 200,
    isPreview: true,
  };
  const candidates: Track[] = [
    makeTrack({ id: 'dzr-dup', title: 'Blinding Lights', artist: 'The Weeknd', source: 'deezer', isPreview: true, durationSec: 30 }),
    makeTrack({ id: 'yt-slowed', title: 'Blinding Lights (Slowed + Reverb)', artist: 'The Weeknd', source: 'youtube', durationSec: 201 }),
    makeTrack({ id: 'yt-karaoke', title: 'Blinding Lights Karaoke', artist: 'The Weeknd', source: 'youtube', durationSec: 200 }),
    makeTrack({ id: 'yt-wronglen', title: 'Blinding Lights', artist: 'The Weeknd', source: 'youtube', durationSec: 360 }),
    makeTrack({ id: 'yt-official', title: 'Blinding Lights', artist: 'The Weeknd', source: 'youtube', durationSec: 202 }),
  ];
  const hit = pickBestFullTrackMatch(target, candidates);
  assert.ok(hit);
  assert.equal(hit.track.id, 'yt-official');
  assert.equal(hit.durationDeltaSec, 2);
});

test('pickBestFullTrackMatch matches exact ISRC and preserves live when requested', () => {
  const isrcHit = pickBestFullTrackMatch(
    { title: 'Song A', artist: 'Artist X', isrc: 'USUG11904206', durationSec: 30, isPreview: true },
    [
      makeTrack({
        id: 'full-isrc',
        title: 'Different Title',
        artist: 'Artist X',
        isrc: 'USUG11904206',
        source: 'audius',
        durationSec: 200,
      }),
    ]
  );
  assert.ok(isrcHit);
  assert.equal(isrcHit.reason, 'isrc');
  assert.equal(isrcHit.track.id, 'full-isrc');

  const liveHit = pickBestFullTrackMatch(
    { title: 'Midnight (Live)', artist: 'Band Y', durationSec: 240 },
    [
      makeTrack({
        id: 'live-ok',
        title: 'Midnight (Live)',
        artist: 'Band Y',
        source: 'archive',
        durationSec: 242,
      }),
    ]
  );
  assert.ok(liveHit);
  assert.equal(liveHit.track.id, 'live-ok');
});

test('resolveFullTrack uses in-memory cache and preserves original artwork', async () => {
  clearFullTrackResolverCache();
  let calls = 0;
  const target = {
    id: 'dzr-99',
    title: 'Afterimage',
    artist: 'Sable Drive',
    durationSec: 30,
    fullDurationSec: 210,
    isPreview: true,
    artwork: { imageUrl: 'https://cdn.example.com/cover.jpg', palette: ['#000', '#111', '#f06'] as [string, string, string], motif: 'rings' as const },
  };
  const searchPrimary = async () => {
    calls += 1;
    return [
      makeTrack({
        id: 'yt-afterimage',
        title: 'Afterimage',
        artist: 'Sable Drive',
        source: 'youtube',
        durationSec: 211,
        artwork: { palette: ['#000', '#111', '#222'], motif: 'bars' },
      }),
    ];
  };
  const first = await resolveFullTrack(target, [], { searchPrimary, searchFallback: async () => [] });
  const second = await resolveFullTrack(target, [], { searchPrimary, searchFallback: async () => [] });
  assert.ok(first);
  assert.equal(first.track.id, 'yt-afterimage');
  assert.equal(first.track.artwork.imageUrl, 'https://cdn.example.com/cover.jpg');
  assert.ok(second);
  assert.equal(calls, 1);
  clearFullTrackResolverCache();
});

test('isGlobalChartQuery matches chart intent phrases without catching artist names', () => {
  assert.equal(isGlobalChartQuery('global hits'), true);
  assert.equal(isGlobalChartQuery('Top Charts'), true);
  assert.equal(isGlobalChartQuery('trending'), true);
  assert.equal(isGlobalChartQuery('top 50'), true);
  assert.equal(isGlobalChartQuery('Stormy'), false);
  assert.equal(isGlobalChartQuery('Daft Punk'), false);
  assert.equal(isGlobalChartQuery(''), false);
});

test('catalogSearchService.fetchTopCharts prefers Deezer charts and falls back to iTunes RSS', async () => {
  deezerService.clearCache();
  const svc = createCatalogSearchService();
  svc.clearCache();
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async (input: URL | RequestInfo) => {
    const url = String(input);
    if (url.startsWith('/api/deezer/charts')) {
      return new Response(
        JSON.stringify({
          online: true,
          tracks: [
            makeTrack({
              id: 'dzr-global-1',
              title: 'Global Hit',
              artist: 'Top Star',
              source: 'deezer',
              isPreview: true,
              durationSec: 30,
              fullDurationSec: 205,
              plays: 980000,
            }),
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  try {
    const res = await svc.fetchTopCharts(10);
    assert.equal(res.online, true);
    assert.equal(res.tracks[0].id, 'dzr-global-1');
    assert.equal(res.tracks[0].featuredTag, 'Trending');
  } finally {
    globalThis.fetch = origFetch;
    svc.clearCache();
    deezerService.clearCache();
  }

  // Fallback to iTunes RSS when Deezer charts returns 502
  globalThis.fetch = (async (input: URL | RequestInfo) => {
    const url = String(input);
    if (url.startsWith('/api/deezer/charts')) {
      return new Response(JSON.stringify({ tracks: [], online: false }), { status: 502 });
    }
    if (url.includes('itunes.apple.com/us/rss/topsongs')) {
      return new Response(
        JSON.stringify({
          feed: {
            entry: [
              {
                id: { attributes: { 'im:id': '12345' } },
                'im:name': { label: 'RSS Hit' },
                'im:artist': { label: 'Chart Artist' },
                link: [{ attributes: { type: 'audio/x-m4a', href: 'https://audio-ssl.itunes.apple.com/rss.m4a' } }],
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  try {
    const res = await svc.fetchTopCharts(10);
    assert.equal(res.online, true);
    assert.equal(res.tracks[0].id, 'itv-chart-12345');
  } finally {
    globalThis.fetch = origFetch;
    svc.clearCache();
    deezerService.clearCache();
  }
});

test('rankAndDeduplicateTracks preserves isrc, fullDurationSec, and max plays when merging Deezer hit with full stream', () => {
  const deezerHit = makeTrack({
    id: 'dzr-50',
    title: 'Solar Echo',
    artist: 'Nova',
    source: 'deezer',
    isPreview: true,
    durationSec: 30,
    fullDurationSec: 215,
    isrc: 'USABC2600001',
    plays: 970000,
    featuredTag: 'Trending',
    artwork: { imageUrl: 'https://cdn.example.com/hd.jpg', palette: ['#000', '#111', '#f06'], motif: 'rings' },
  });
  const ytFull = makeTrack({
    id: 'yt-50',
    title: 'Solar Echo',
    artist: 'Nova',
    source: 'youtube',
    durationSec: 216,
    plays: 1200,
    artwork: { palette: ['#000', '#111', '#222'], motif: 'bars' },
  });

  const ranked = rankAndDeduplicateTracks([deezerHit, ytFull], 'Solar Echo');
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].id, 'yt-50');
  assert.equal(ranked[0].isrc, 'USABC2600001');
  assert.equal(ranked[0].fullDurationSec, 215);
  assert.equal(ranked[0].plays, 970000);
  assert.equal(ranked[0].featuredTag, 'Trending');
  assert.equal(ranked[0].artwork.imageUrl, 'https://cdn.example.com/hd.jpg');
});

test('onlineStreamingService enriches trending with Deezer global hits and serves Deezer for chart queries', async () => {
  const service = createOnlineStreamingService();
  service.clearCache();
  youtubeService.clearCache();
  deezerService.clearCache();
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async (input: URL | RequestInfo) => {
    const url = String(input);
    if (url.startsWith('/api/youtube/trending')) {
      return new Response(
        JSON.stringify({
          configured: true,
          online: true,
          tracks: [makeTrack({ id: 'yt-t1', youtubeVideoId: 'yt1', title: 'YT Trend', artist: 'A', source: 'youtube' })],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.startsWith('/api/deezer/charts')) {
      return new Response(
        JSON.stringify({
          online: true,
          tracks: [
            makeTrack({
              id: 'dzr-hit-1',
              title: 'World #1',
              artist: 'Global Star',
              source: 'deezer',
              isPreview: true,
              durationSec: 30,
              fullDurationSec: 198,
              plays: 995000,
            }),
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  }) as typeof fetch;

  try {
    const trend = await service.fetchTrendingWithFallback(10);
    assert.equal(trend.source, 'youtube');
    assert.equal(trend.tracks.length, 2);
    assert.equal(trend.tracks[0].id, 'yt-t1');
    assert.equal(trend.tracks[1].id, 'dzr-hit-1');

    const chartSearch = await service.searchWithFallback('global hits', 10);
    assert.equal(chartSearch.source, 'deezer');
    assert.equal(chartSearch.tracks[0].id, 'dzr-hit-1');
  } finally {
    globalThis.fetch = origFetch;
    service.clearCache();
    youtubeService.clearCache();
    deezerService.clearCache();
  }
});

test('ccmixterService validates allowlisted stream URLs, parses durations, and skips short clips', async () => {
  assert.equal(parseCcMixterDurationSec('3:26'), 206);
  assert.equal(parseCcMixterDurationSec('1:02:03'), 3723);
  assert.equal(parseCcMixterDurationSec('bad'), 0);

  assert.equal(isAllowedCcMixterStreamUrl('/api/ccmixter/stream?url=https%3A%2F%2Fccmixter.org%2Fcontent%2Fa%2Fb.mp3'), true);
  assert.equal(isAllowedCcMixterStreamUrl('https://ccmixter.org/content/artist/song.mp3'), true);
  assert.equal(isAllowedCcMixterStreamUrl('https://evil.example.com/content/song.mp3'), false);
  assert.equal(isAllowedCcMixterStreamUrl('http://ccmixter.org/content/artist/song.mp3'), false);

  const svc = createCcMixterService();
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        online: true,
        results: [
          {
            id: '101',
            title: 'Short Stinger',
            artist: 'Test',
            streamUrl: '/api/ccmixter/stream?url=https%3A%2F%2Fccmixter.org%2Fcontent%2Fa%2Fshort.mp3',
            durationSec: 12,
          },
          {
            id: '102',
            title: 'Evil URL',
            artist: 'Test',
            streamUrl: 'https://evil.example.com/song.mp3',
            durationSec: 200,
          },
          {
            id: '103',
            title: 'Night Flight',
            artist: 'cdk',
            streamUrl: '/api/ccmixter/stream?url=https%3A%2F%2Fccmixter.org%2Fcontent%2Fcdk%2Fflight.mp3',
            durationSec: 196,
            bpm: 95,
            license: 'CC BY',
            tags: ['lofi', 'chill'],
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const res = await svc.searchTracks('lofi', 8);
    assert.equal(res.online, true);
    assert.equal(res.tracks.length, 1);
    assert.equal(res.tracks[0].source, 'ccmixter');
    assert.equal(res.tracks[0].id, 'ccm-103');
    assert.equal(res.tracks[0].bpm, 95);
  } finally {
    globalThis.fetch = origFetch;
    svc.clearCache();
  }
});

test('normalizeText preserves Cyrillic/Unicode scripts and matchRowToCatalog filters shorts/chords noise', () => {
  assert.equal(normalizeText('Любовь в ресторане'), 'любовь в ресторане');
  assert.equal(normalizeText('Doué'), 'doue');
  assert.equal(normalizeText("Shotta's."), 'shottas');

  const baseArt = { palette: ['#111', '#222', '#333'] as [string, string, string], motif: 'waves' as const, monogram: 'LC' };
  const ytShorts: Track = {
    id: 'yt-short',
    title: 'Last Christmas #shorts',
    artist: 'Wham!',
    album: 'YouTube Music',
    durationSec: 17,
    source: 'youtube',
    playable: true,
    formatLabel: 'YouTube · Full Song',
    genre: 'Pop',
    plays: 0,
    addedAt: '2026-01-01',
    artwork: baseArt,
  };
  const ytGuitarLesson: Track = {
    ...ytShorts,
    id: 'yt-guitar',
    title: 'Любовь в ресторане на гитаре || аккорды',
    artist: 'Isko',
    durationSec: 350,
  };
  const ytStudioRu: Track = {
    ...ytShorts,
    id: 'yt-ru-ok',
    title: 'Любовь в ресторане (Lyrics)',
    artist: 'ISKO',
    durationSec: 89,
  };
  const ytStudioWham: Track = {
    ...ytShorts,
    id: 'yt-wham-ok',
    title: 'Last Christmas (Remastered)',
    artist: 'Wham!',
    durationSec: 268,
  };

  const ruMatch = matchRowToCatalog(
    { trackName: 'Любовь в ресторане', artistNames: 'Isko', albumName: 'Spotify Playlist', durationMs: 89000 },
    [ytGuitarLesson, ytStudioRu],
    { includeExtendedSources: true }
  );
  assert.equal(ruMatch.matchedTrack?.id, 'yt-ru-ok');

  const whamMatch = matchRowToCatalog(
    { trackName: 'Last Christmas', artistNames: 'Wham!', albumName: 'Spotify Playlist', durationMs: 264000 },
    [ytShorts, ytStudioWham],
    { includeExtendedSources: true }
  );
  assert.equal(whamMatch.matchedTrack?.id, 'yt-wham-ok');
});

test('autoMatchUnmatchedTracks does not short-circuit on 30s Deezer previews when a full stream exists online', async () => {
  const baseArt = { palette: ['#111', '#222', '#333'] as [string, string, string], motif: 'waves' as const, monogram: 'LC' };
  const unmatched: Track = {
    id: 'imp-lc',
    title: 'Last Christmas',
    artist: 'Wham!',
    album: 'Spotify Playlist',
    durationSec: 264,
    source: 'imported',
    playable: false,
    formatLabel: 'Spotify Link',
    genre: 'Imported',
    plays: 0,
    addedAt: '2026-01-01',
    artwork: baseArt,
  };
  const dzrPreview: Track = {
    ...unmatched,
    id: 'dzr-1036586',
    album: 'LAST CHRISTMAS',
    durationSec: 30,
    source: 'deezer',
    playable: true,
    isPreview: true,
  };
  const fullYt: Track = {
    ...unmatched,
    id: 'yt-E8gmARGvPlI',
    album: 'YouTube Music',
    durationSec: 279,
    source: 'youtube',
    playable: true,
    youtubeVideoId: 'E8gmARGvPlI',
  };

  const summary = await autoMatchUnmatchedTracks([unmatched], [dzrPreview], {
    lookupCandidates: async () => [dzrPreview, fullYt],
  });
  assert.equal(summary.matchedCount, 1);
  assert.equal(summary.matches[0].matchedTrack.id, 'yt-E8gmARGvPlI');
});

test('enhanced taste profile learns from personal play counts, multi-artist tracks, and imported playlists', () => {
  const art = { palette: ['#111', '#222', '#333'] as [string, string, string], motif: 'waves' as const, monogram: 'TS' };
  const make = (over: Partial<Track> & Pick<Track, 'id' | 'title' | 'artist' | 'genre'>): Track => ({
    album: 'Test Album',
    durationSec: 210,
    source: 'youtube',
    playable: true,
    youtubeVideoId: `vid-${over.id}`,
    formatLabel: 'YouTube',
    plays: 0,
    addedAt: '2026-01-01',
    artwork: art,
    ...over,
  });

  const synthSeed = make({ id: 't1', title: 'Neon Corridor', artist: 'The Weeknd, Kora', genre: 'Synthwave', energy: 0.55, bpm: 118 });
  const synthMatch = make({ id: 't2', title: 'Glass Horizon', artist: 'The Weeknd', genre: 'Synthwave', energy: 0.58, bpm: 120 });
  const synthDiscovery = make({ id: 't3', title: 'Midnight Analog', artist: 'Daft Punk', genre: 'Synthwave', energy: 0.52, bpm: 115 });
  const countryNoise = make({ id: 't4', title: 'Dusty Boots', artist: 'Barnaby Hayes', genre: 'Country', energy: 0.9, bpm: 160 });

  assert.deepEqual(splitArtistNames('Ricky Rich, ARAM Mafia feat. Guest'), ['Ricky Rich', 'ARAM Mafia', 'Guest']);

  const profile = buildTasteProfile(
    [synthSeed, synthMatch, synthDiscovery, countryNoise],
    new Set(),
    [],
    [],
    [
      {
        id: 'pl-user',
        name: 'My Synth Imports',
        description: '',
        origin: 'spotify_link',
        trackIds: ['t1'],
        artwork: art,
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
    ],
    { t1: 6 }
  );

  assert.equal(profile.hasSignal, true);
  assert.equal(profile.topArtists[0], 'The Weeknd');
  assert.equal(profile.topGenres[0], 'Synthwave');
  assert.ok(profile.seedTracks.some((t) => t.id === 't1'));

  const queries = buildTasteDiscoveryQueries(profile, 3);
  assert.ok(queries.length >= 2);
  assert.ok(queries[0].toLowerCase().includes('the weeknd'));

  const recs = getTasteRecommendations(
    [countryNoise, synthDiscovery, synthMatch, synthSeed],
    profile,
    new Set(),
    [],
    ['t1'],
    3,
    { t1: 6 }
  );
  assert.equal(recs[0].id, 't2');
  assert.equal(recs[1].id, 't3');
  assert.equal(getTasteMatchReason(synthMatch, profile), 'Synthwave');
  assert.equal(getTasteMatchReason(synthDiscovery, profile), 'Synthwave');
});

test('pickPreferredArtwork prefers official square studio covers over YouTube video stills', () => {
  const ytThumb = {
    imageUrl: 'https://i.ytimg.com/vi/E8gmARGvPlI/hqdefault.jpg',
    palette: ['#111', '#222', '#333'] as [string, string, string],
    motif: 'waves' as const,
    monogram: 'LC',
  };
  const deezerOfficial = {
    imageUrl: 'https://cdn-images.dzcdn.net/images/cover/abc123/500x500-000000-80-0-0.jpg',
    palette: ['#111', '#222', '#333'] as [string, string, string],
    motif: 'waves' as const,
    monogram: 'LC',
  };
  assert.equal(isVideoThumbnailUrl(ytThumb.imageUrl), true);
  assert.equal(isOfficialArtworkUrl(deezerOfficial.imageUrl), true);
  assert.equal(pickPreferredArtwork(ytThumb, deezerOfficial).imageUrl, deezerOfficial.imageUrl);
  assert.equal(pickPreferredArtwork(deezerOfficial, ytThumb).imageUrl, deezerOfficial.imageUrl);
});

test('Home hygiene helpers filter junk uploads, detect demo tracks, and deduplicate remixes', () => {
  const voicemail = makeTrack({
    id: 'yt-vm',
    title: 'a voicemail I got from a Burger King',
    artist: 'Ronnie Stelly',
    durationSec: 120,
    source: 'youtube',
  });
  const shortClip = makeTrack({
    id: 'yt-short',
    title: 'Tiny intro',
    artist: 'Artist',
    durationSec: 18,
    source: 'youtube',
  });
  const cleanSong = makeTrack({
    id: 'dzr-1',
    title: 'Habibi',
    artist: 'Ricky Rich',
    durationSec: 210,
    source: 'deezer',
  });
  const remixSong = makeTrack({
    id: 'yt-2',
    title: 'Habibi (German Remix)',
    artist: 'Ricky Rich, Dardan & Zuna',
    durationSec: 205,
    source: 'youtube',
  });
  const demoTrack = makeTrack({
    id: 'loc-01',
    title: 'Afterglow in Smoked Glass',
    artist: 'Hana Mercer',
    source: 'local',
  });

  const spamPlaylist = makeTrack({
    id: 'yt-spam',
    title: 'top 10 dark ambient songs @playlists.ineuse #ambient #darkambient #playlist',
    artist: 'Deep Escape',
    durationSec: 180,
    source: 'youtube',
  });

  const previewSong = makeTrack({
    id: 'itv-12345',
    title: 'KILOWAT',
    artist: 'Stormy',
    durationSec: 30,
    fullDurationSec: 164,
    isPreview: true,
    source: 'preview',
  });

  assert.equal(isJunkHomeTrack(voicemail), true);
  assert.equal(isJunkHomeTrack(shortClip), true);
  assert.equal(isJunkHomeTrack(spamPlaylist), true);
  assert.equal(isJunkHomeTrack(cleanSong), false);
  assert.equal(isJunkHomeTrack(previewSong), false);
  assert.equal(getCoreTrackKey(cleanSong), getCoreTrackKey(remixSong));
  assert.equal(isDemoSeedTrack(demoTrack), true);
  assert.equal(isDemoSeedTrack(cleanSong), false);
});

test('getUserShowcasePlaylists returns only user-created or imported playlists', () => {
  const art = { palette: ['#111', '#222', '#333'] as [string, string, string], motif: 'waves' as const, monogram: 'PL' };
  const makePl = (id: string, name: string, origin: 'curated' | 'user' | 'exportify' | 'spotify_link') => ({
    id,
    name,
    description: '',
    trackIds: ['t1'],
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    origin,
    artwork: art,
  });

  const seeded = makePl('pl-midnight', 'After Hours Obsidian', 'curated');
  const seededUser = makePl('pl-analog', 'Warm Analog & Tape', 'user');
  const importedOne = makePl('pl-sp-1', 'Deaduo', 'spotify_link');
  const customTwo = makePl('pl-user-2', 'Late Drive', 'user');

  assert.equal(getUserShowcasePlaylists([seeded, seededUser]).length, 0);
  assert.deepEqual(
    getUserShowcasePlaylists([seeded, importedOne]).map((p) => p.name),
    ['Deaduo']
  );
  assert.deepEqual(
    getUserShowcasePlaylists([seeded, importedOne, customTwo]).map((p) => p.name),
    ['Deaduo', 'Late Drive']
  );
});

test('trackMatcher resolves OST/edition tracks with artist-in-title and rejects covers/loops', () => {
  const row = {
    trackName: 'Futari No Kimochi - Original',
    artistNames: 'Kaoru Wada, Innuyasha',
    albumName: 'Inuyasha OST',
    durationMs: 159000,
  };
  const candidates: Track[] = [
    makeTrack({
      id: 'yt-bad-loop',
      title: 'Sad Inuyasha OST - Futari No Kimochi (1 Hour Version)',
      artist: 'AnimeMix',
      durationSec: 3600,
      source: 'youtube',
      playable: true,
    }),
    makeTrack({
      id: 'yt-bad-violin',
      title: 'InuYasha - Futari No Kimochi (Violin)',
      artist: 'ViolinCover',
      durationSec: 159,
      source: 'youtube',
      playable: true,
    }),
    makeTrack({
      id: 'yt-bad-slowed',
      title: 'Kaoru Wada - Futari No Kimochi (Slowed + Reverb)',
      artist: 'Phantom',
      durationSec: 201,
      source: 'youtube',
      playable: true,
    }),
    makeTrack({
      id: 'yt-good',
      title: 'Futari No Kimochi - Kaoru Wada (Inuyasha OST)',
      artist: 'Amazing Music',
      durationSec: 156,
      source: 'youtube',
      playable: true,
    }),
  ];

  const hit = matchRowToCatalog(row, candidates, { includeExtendedSources: true });
  assert.equal(hit.matchedTrack?.id, 'yt-good');
});

test('formatPlaylistSpotlightSubtitle replaces raw import debug copy while keeping custom notes', () => {
  assert.equal(
    formatPlaylistSpotlightSubtitle(
      {
        origin: 'spotify_link',
        description: 'Imported metadata from Spotify link on 2026-12-20 (0 matched, 7 unmatched).',
      },
      7,
      0
    ),
    'Press play to auto-match and listen right away'
  );
  assert.equal(
    formatPlaylistSpotlightSubtitle(
      {
        origin: 'spotify_link',
        description: 'Imported metadata from Spotify link on 2026-12-20 (3 matched, 4 unmatched).',
      },
      7,
      3
    ),
    '3 of 7 ready to play · more match on demand'
  );
  assert.equal(
    formatPlaylistSpotlightSubtitle(
      {
        origin: 'user',
        description: 'Late night drive favorites',
      },
      10,
      10
    ),
    'Late night drive favorites'
  );
});

test('extractRelatedArtistNames and buildArtistMixSubtitle exclude seed artist and deduplicate', () => {
  const sampleTracks = [
    makeTrack({ id: '1', title: 'Track 1', artist: 'Stormy', playable: true, source: 'youtube' }),
    makeTrack({ id: '2', title: 'Track 2', artist: 'Shaw, Draganov', playable: true, source: 'youtube' }),
    makeTrack({ id: '3', title: 'Track 3', artist: 'Dizzy DROS feat. Shaw', playable: true, source: 'youtube' }),
    makeTrack({ id: '4', title: 'Track 4', artist: 'ElGrandeToto', playable: true, source: 'youtube' }),
  ];

  const related = extractRelatedArtistNames('Stormy', sampleTracks, 3);
  assert.deepEqual(related, ['Shaw', 'Draganov', 'Dizzy DROS']);
  assert.equal(
    buildArtistMixSubtitle('Stormy', related),
    'With Shaw, Draganov, Dizzy DROS and more'
  );
  assert.equal(
    buildArtistMixSubtitle('Stormy', ['Stormy', 'Shaw']),
    'With Shaw'
  );
});

test('playbackTools helpers handle countdowns, playback speed, A-B looping, true shuffle, and blocking', () => {
  assert.equal(formatCountdown(0), '0:00');
  assert.equal(formatCountdown(892), '14:52');
  assert.equal(formatCountdown(3725), '1:02:05');

  assert.equal(clampPlaybackRate(0.1), 0.5);
  assert.equal(clampPlaybackRate(3.0), 2);
  assert.equal(formatPlaybackRate(1), '1×');
  assert.equal(formatPlaybackRate(1.25), '1.25×');

  assert.equal(shouldLoopAb(20, null, 25), false);
  assert.equal(shouldLoopAb(10.5, 10, 10.6), false); // gap < 1s ignored
  assert.equal(shouldLoopAb(24.9, 10, 25), false);
  assert.equal(shouldLoopAb(25.0, 10, 25), true);

  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  let seed = 0.42;
  const deterministicRng = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const shuffled = createTrueShuffleOrder(items, 'b', deterministicRng);
  assert.equal(shuffled[0].id, 'b');
  assert.equal(shuffled.length, 4);
  assert.deepEqual(
    shuffled.map((i) => i.id).sort(),
    ['a', 'b', 'c', 'd']
  );

  const blocked = new Set(['track-x']);
  assert.equal(isTrackBlocked('track-x', blocked), true);
  assert.equal(isTrackBlocked('track-y', blocked), false);
  assert.equal(isTrackBlocked(null, blocked), false);
});

test('start screen, artist blocking, shuffle memory, duplicate cleaner, and lyrics offset work accurately', () => {
  assert.equal(normalizeStartScreen('favorites'), 'favorites');
  assert.equal(normalizeStartScreen('library'), 'library');
  assert.equal(normalizeStartScreen('invalid'), 'home');

  const blockedArtistKeys = new Set([normalizeArtistKey('Drake')]);
  assert.equal(isArtistBlocked('Drake', blockedArtistKeys), true);
  assert.equal(isArtistBlocked('Drake feat. Future', blockedArtistKeys), true);
  assert.equal(isArtistBlocked('Future, Drake', blockedArtistKeys), true);
  assert.equal(isArtistBlocked('21 Savage & Drake', blockedArtistKeys), true);
  assert.equal(isArtistBlocked('The Weeknd', blockedArtistKeys), false);

  // Featured/collab artist matching without false substring hits or splitting compound bands
  const collabBlocked = new Set([normalizeArtistKey('mikeeysmind'), normalizeArtistKey('Nas')]);
  assert.equal(isArtistBlocked('Stormy, mikeeysmind', collabBlocked), true);
  assert.equal(isArtistBlocked('mikeeysmind, Stormy', collabBlocked), true);
  assert.equal(isArtistBlocked('Artist (feat. mikeeysmind)', collabBlocked), true);
  assert.equal(isArtistBlocked('Lil Nas X', collabBlocked), false);
  assert.equal(getPrimaryArtistName('Earth, Wind & Fire'), 'Earth, Wind & Fire');
  assert.equal(getPrimaryArtistName('Tyler, The Creator'), 'Tyler, The Creator');

  const compoundBlocked = new Set([normalizeArtistKey('Earth, Wind & Fire')]);
  assert.equal(isArtistBlocked('Earth, Wind & Fire', compoundBlocked), true);
  assert.equal(isArtistBlocked('Earth', compoundBlocked), false);

  // Normalized song key catches alternate-ID duplicate uploads across providers
  const k1 = getNormalizedTrackBlockKey({ title: 'Night Drive (Official Video)', artist: 'Kavinsky' });
  const k2 = getNormalizedTrackBlockKey({ title: 'Night Drive', artist: 'Kavinsky feat. Lovefoxxx' });
  assert.equal(k1, k2);
  const blockedTrackKeys = new Set([k1]);
  const blockedIds = new Set(['yt-1']);
  const candidates = [
    { id: 'yt-1', title: 'Night Drive (Official Video)', artist: 'Kavinsky' },
    { id: 'dz-99', title: 'Night Drive', artist: 'Kavinsky feat. Lovefoxxx' },
    { id: 'dz-100', title: 'Track Two', artist: 'Stormy, mikeeysmind' },
    { id: 'dz-101', title: 'Keep Me', artist: 'The Weeknd' },
  ];
  assert.equal(isTrackHidden(candidates[1], blockedIds, collabBlocked, blockedTrackKeys), true);
  assert.equal(isTrackHidden(candidates[2], blockedIds, collabBlocked, blockedTrackKeys), true);
  assert.equal(isTrackHidden(candidates[3], blockedIds, collabBlocked, blockedTrackKeys), false);
  assert.deepEqual(
    filterHiddenTracks(candidates, blockedIds, collabBlocked, blockedTrackKeys).map((t) => t.id),
    ['dz-101']
  );

  const pool = [{ id: 't1' }, { id: 't2' }, { id: 't3' }, { id: 't4' }];
  const pass1 = prioritizeUnplayedShuffle(pool, ['t1', 't2'], () => 0.1);
  assert.equal(pass1.reset, false);
  assert.deepEqual(
    pass1.ordered.slice(0, 2).map((t) => t.id).sort(),
    ['t3', 't4']
  );
  const pass2 = prioritizeUnplayedShuffle(pool, ['t1', 't2', 't3', 't4'], () => 0.5);
  assert.equal(pass2.reset, true);
  assert.equal(pass2.ordered.length, 4);

  const tracks = [
    { id: '1', title: 'Midnight City', artist: 'M83' },
    { id: '2', title: 'Midnight City (Live)', artist: 'M83' },
    { id: '3', title: 'Other Song', artist: 'Daft Punk' },
    { id: '1', title: 'Midnight City', artist: 'M83' },
  ];
  assert.deepEqual(findDuplicateTrackIndices(tracks), [1, 3]);
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const deduped = removeDuplicateTrackIds(['1', '2', '3', '1'], byId);
  assert.deepEqual(deduped.cleanedIds, ['1', '3']);
  assert.equal(deduped.removedCount, 2);

  assert.equal(clampLyricsOffset(15), 10);
  assert.equal(clampLyricsOffset(-15), -10);
  assert.equal(formatLyricsOffset(0), '0.0s');
  assert.equal(formatLyricsOffset(1.5), '+1.5s');
  assert.equal(formatLyricsOffset(-0.5), '-0.5s');
});

test('recordVibeBoost dedupes/prepends/caps and buildTasteProfile boosts vibes while excluding blocked artists', () => {
  let boosts = recordVibeBoost([], { id: 'a1', title: 'Midnight Drive', artist: 'Kavinsky', genre: 'Synthwave' }, 100);
  boosts = recordVibeBoost(boosts, { id: 'a2', title: 'Starlight', artist: 'Daft Punk', genre: 'French House' }, 200);
  boosts = recordVibeBoost(boosts, { id: 'a1', title: 'Midnight Drive', artist: 'Kavinsky', genre: 'Synthwave' }, 300);
  assert.equal(boosts.length, 2);
  assert.equal(boosts[0].trackId, 'a1');
  assert.equal(boosts[0].boostedAt, 300);

  let many = boosts;
  for (let i = 0; i < 45; i++) {
    many = recordVibeBoost(many, { id: `cap-${i}`, title: `T${i}`, artist: `Artist${i}` }, 1000 + i);
  }
  assert.equal(many.length, 40);

  const synthTrack = makeTrack({ id: 'vb-1', title: 'Nightcall', artist: 'Kavinsky', genre: 'Synthwave' });
  const blockedTrack = makeTrack({ id: 'vb-2', title: 'Blocked Hit', artist: 'Blocked Artist', genre: 'Pop' });
  const blockedKeys = new Set([normalizeArtistKey('Blocked Artist')]);

  const profile = buildTasteProfile(
    [synthTrack, blockedTrack],
    new Set(['vb-2']),
    ['vb-2'],
    ['Blocked Artist'],
    [],
    { 'vb-2': 10 },
    boosts,
    blockedKeys
  );
  assert.equal(profile.topArtists.includes('Blocked Artist'), false);
  assert.equal(profile.topArtists[0], 'Kavinsky');
  assert.ok(profile.signature.includes('a1'));
});

test('partySync helpers validate room codes, compute synced positions, filter unsafe URLs, and convert tracks', () => {
  assert.equal(normalizeRoomCode('k7-m9 p2'), 'K7M9P2');
  assert.equal(isValidRoomCode('k7m9p2'), true);
  assert.equal(isValidRoomCode('ab'), false);
  assert.equal(sanitizePartyDisplayName('  <b>Alex</b>  '), 'bAlex/b');

  assert.equal(sanitizePartyUrl('https://cdn.example.com/song.mp3'), 'https://cdn.example.com/song.mp3');
  assert.equal(sanitizePartyUrl('/api/jamendo/stream/123'), '/api/jamendo/stream/123');
  assert.equal(sanitizePartyUrl('javascript:alert(1)'), undefined);
  assert.equal(sanitizePartyUrl('https://127.0.0.1/secret'), undefined);
  assert.equal(sanitizePartyUrl('https://192.168.1.5/a.mp3'), undefined);
  assert.equal(sanitizePartyUrl('/api/../etc/passwd'), undefined);

  const expectedPlaying = computeExpectedPartyPosition(
    { isPlaying: true, positionSec: 40, stateUpdatedAt: 10000, playbackRate: 1.5, durationSec: 200 },
    14000
  );
  assert.equal(expectedPlaying, 46);
  const expectedPaused = computeExpectedPartyPosition(
    { isPlaying: false, positionSec: 40, stateUpdatedAt: 10000, playbackRate: 1.5, durationSec: 200 },
    14000
  );
  assert.equal(expectedPaused, 40);
  assert.equal(shouldResyncPosition(40, 42.2, 1.6), true);
  assert.equal(shouldResyncPosition(40, 41.0, 1.6), false);

  const localOnly = makeTrack({ id: 'loc-1', source: 'local', streamUrl: undefined, youtubeVideoId: undefined });
  assert.equal(trackToPartyTrack(localOnly), null);

  const ytTrack = makeTrack({
    id: 'yt-party-1',
    title: 'After Dark',
    artist: 'Mr.Kitty',
    source: 'youtube',
    youtubeVideoId: 'sVx1mJDeUjY',
    durationSec: 257,
    artwork: { imageUrl: 'https://i.ytimg.com/vi/sVx1mJDeUjY/hqdefault.jpg', palette: ['#070709', '#3a0d1c', '#D01840'], motif: 'waves' },
  });
  const pt = trackToPartyTrack(ytTrack);
  assert.ok(pt);
  const roundTrip = partyTrackToTrack(pt);
  assert.equal(roundTrip.id, 'yt-party-1');
  assert.equal(roundTrip.youtubeVideoId, 'sVx1mJDeUjY');
  assert.equal(roundTrip.playable, true);

  const invite = buildPartyInviteUrl('https://vesper.example.com/library?party=OLD123#hash', 'k7m9p2');
  assert.equal(invite, 'https://vesper.example.com/j/K7M9P2');
  assert.equal(extractPartyCodeFromPath('/j/k7m9p2'), 'K7M9P2');
  assert.equal(extractPartyCodeFromPath('/party/k7m9p2'), 'K7M9P2');
  assert.equal(extractPartyCodeFromSearch('?party=k7m9p2'), 'K7M9P2');
  assert.equal(extractPartyCodeFromLocation({ pathname: '/j/K7M9P2', search: '' }), 'K7M9P2');
  assert.equal(extractPartyCodeFromLocation({ pathname: '/', search: '?party=k7m9p2' }), 'K7M9P2');
  assert.equal(extractPartyCodeFromSearch('?other=1'), null);
});

test('isNonArtistCredit & isValidSearchArtistName strip platform, soundtrack, and ticker noise from mixes and search', () => {
  assert.equal(isNonArtistCredit('YouTube Music'), true);
  assert.equal(isNonArtistCredit('COLORS'), true);
  assert.equal(isNonArtistCredit('Grand Theft Auto VI'), true);
  assert.equal(isNonArtistCredit('Various Artists'), true);
  assert.equal(isNonArtistCredit('$TOKEN'), true);
  assert.equal(isNonArtistCredit('Daft Punk'), false);
  assert.equal(isNonArtistCredit('Justice'), false);

  const mixTracks: Track[] = [
    makeTrack({ id: 'm1', title: 'Song 1', artist: 'YouTube Music', source: 'youtube' }),
    makeTrack({ id: 'm2', title: 'Song 2', artist: 'COLORS', source: 'youtube' }),
    makeTrack({ id: 'm3', title: 'Song 3', artist: 'Grand Theft Auto VI', source: 'youtube' }),
    makeTrack({ id: 'm4', title: 'Song 4', artist: 'The Weeknd', source: 'youtube' }),
    makeTrack({ id: 'm5', title: 'Song 5', artist: 'Daft Punk, Pharrell Williams', source: 'youtube' }),
    makeTrack({ id: 'm6', title: 'Song 6', artist: 'Kavinsky', source: 'youtube' }),
  ];
  const related = extractRelatedArtistNames('Daft Punk', mixTracks, 4);
  assert.deepEqual(related, ['The Weeknd', 'Pharrell Williams', 'Kavinsky']);

  assert.equal(isValidSearchArtistName('$DAFTPUNK FanToken'), false);
  assert.equal(isValidSearchArtistName('YouTube Music'), false);
  assert.equal(isValidSearchArtistName('Unknown Artist'), false);
  assert.equal(isValidSearchArtistName('Independent Artist'), false);
  assert.equal(isValidSearchArtistName('Daft Punk'), true);

  const searchTracks: Track[] = [
    makeTrack({ id: 's1', title: 'Airdrop Promo', artist: '$DAFTPUNK FanToken', source: 'audius' }),
    makeTrack({ id: 's2', title: 'Get Lucky', artist: 'Daft Punk', source: 'youtube' }),
    makeTrack({ id: 's3', title: 'Mix Upload', artist: 'YouTube Music', source: 'youtube' }),
  ];
  const derived = deriveArtists(searchTracks, [], 'Daft Punk', null);
  assert.deepEqual(
    derived.map((a) => a.name),
    ['Daft Punk']
  );
});

test('cloudSync enforces blueprint regexes, size limits, PII isolation, and zero undefined fields', () => {
  const safeId = toSafeFirestoreId('pl/custom:2026?v=1', 'pl');
  assert.match(safeId, BLUEPRINT_ID_REGEX);
  assert.ok(safeId.length <= BLUEPRINT_LIMITS.idMax);

  const pub = buildUserPublicProfilePayload({
    uid: 'user:123',
    displayName: 'A'.repeat(120),
    photoUrl: 'https://lh3.googleusercontent.com/avatar.png',
  });
  assert.equal(pub.displayName.length, BLUEPRINT_LIMITS.displayNameMax);
  assert.equal('email' in pub, false);

  const priv = buildUserPrivateAccountPayload({
    uid: 'user:123',
    email: 'listener@example.com',
  });
  assert.equal(priv.email, 'listener@example.com');

  assert.equal(sanitizeHttpUrlForCloud('blob:http://localhost/123', 400), '');
  assert.equal(sanitizeHttpUrlForCloud('data:image/png;base64,abc', 400), '');
  assert.equal(sanitizeHttpUrlForCloud('/api/jamendo/stream/42', 400), '/api/jamendo/stream/42');

  const libPayload = buildCloudLibraryStatePayload({
    uid: 'uid_abc',
    likedTrackIds: ['t1', 't2', 't1'],
    recentlyPlayedIds: Array.from({ length: 80 }, (_, i) => `r-${i}`),
    followedArtists: ['Daft Punk'],
    blockedArtistNames: [],
    blockedTrackIds: [],
    eq: { enabled: true, preset: 'Flat', bassDb: 40, midDb: 0, trebleDb: -30 },
    volume: 1.5,
    smartShuffle: true,
    repeatMode: 'all',
    crossfadeSec: 20,
    normalizeVolume: false,
    autoplay: true,
    playbackRate: 4,
    youtubeMiniPlayer: true,
    offlineMode: false,
    startScreen: 'home',
    lyricsOffsetSec: -50,
  });
  assert.deepEqual(libPayload.likedTrackIds, ['t1', 't2']);
  assert.equal(libPayload.recentlyPlayedIds.length, BLUEPRINT_LIMITS.recentlyPlayedIdsMax);
  assert.equal(libPayload.eq.low, 24);
  assert.equal(libPayload.settings.volume, 1);
  assert.equal(libPayload.settings.crossfadeSec, 12);
  assert.equal(libPayload.settings.playbackRate, 2);
  assert.equal(libPayload.settings.lyricsOffsetSec, -15);

  const plDoc = buildCloudPlaylistPayload('uid_abc', {
    id: 'pl-1',
    name: 'N'.repeat(160),
    description: 'Desc',
    origin: 'user',
    trackIds: ['t1', 't2'],
    createdAt: '2026-12-20',
    updatedAt: '2026-12-20',
    artwork: { palette: ['#070709', '#16161b', '#D01840'], motif: 'rings', monogram: 'PL' },
  });
  assert.equal(plDoc.name.length, BLUEPRINT_LIMITS.playlistNameMax);
  for (const val of Object.values(plDoc)) {
    assert.notEqual(val, undefined);
  }
  const restoredPl = cloudPlaylistToPlaylist(plDoc);
  assert.equal(restoredPl.id, 'pl-1');

  const trkDoc = buildCloudTrackPayload('uid_abc', {
    ...makeTrack({ id: 'yt-abc', title: 'Midnight City', artist: 'M83', source: 'youtube', youtubeVideoId: 'dX3k_QDnzHE' }),
    streamUrl: 'blob:http://localhost/xyz',
  });
  assert.equal(trkDoc.streamUrl, '');
  for (const val of Object.values(trkDoc)) {
    assert.notEqual(val, undefined);
  }
  const restoredTrk = cloudTrackToTrack(trkDoc);
  assert.equal(restoredTrk.id, 'yt-abc');
  assert.equal(restoredTrk.youtubeVideoId, 'dX3k_QDnzHE');

  assert.deepEqual(mergeCloudAndLocalIds(['c1', 'c2'], ['l1', 'c1'], 3), ['l1', 'c1', 'c2']);
});

test('offline utilities format sizes, build safe filenames, and check downloadability', () => {
  assert.equal(formatBytes(0), '0 KB');
  assert.equal(formatBytes(512000), '500 KB');
  assert.equal(formatBytes(3.5 * 1024 * 1024), '3.5 MB');

  assert.equal(inferAudioExtension('audio/flac'), 'flac');
  assert.equal(inferAudioExtension('https://cdn.example.com/song.m4a?token=1'), 'm4a');
  assert.equal(inferAudioExtension('https://cdn.example.com/stream'), 'mp3');

  assert.equal(
    buildDownloadFilename({ artist: 'A/B: Artist', title: 'Song? *Test*' }, 'mp3'),
    'A B Artist - Song Test .mp3'.replace(' .mp3', '.mp3')
  );

  assert.equal(
    isDirectDownloadableTrack({
      source: 'audius',
      playable: true,
      streamUrl: 'https://cn.audius.co/track/1',
    }),
    true
  );
  assert.equal(
    isDirectDownloadableTrack({
      source: 'youtube',
      playable: true,
      streamUrl: undefined,
    }),
    false
  );
  assert.equal(
    isTrackAvailableOffline({ source: 'audius', offlineCached: true }),
    true
  );
  assert.equal(
    buildProxyDownloadUrl('/api/jamendo/stream/1', 'test.mp3'),
    '/api/jamendo/stream/1'
  );
  assert.match(
    buildProxyDownloadUrl('https://example.com/audio.mp3', 'Artist - Song.mp3'),
    /^\/api\/audio\/download\?url=/
  );
});

test('enhanced party room helpers sanitize names, compute vote thresholds, and reorder/sort queues', () => {
  assert.equal(sanitizeRoomName('  <script>Late Night   Mix '), 'scriptLate Night Mix');
  assert.equal(sanitizeRoomName('   '), 'Vesper Party');

  assert.equal(computeSkipVoteThreshold(1), 1);
  assert.equal(computeSkipVoteThreshold(2), 2);
  assert.equal(computeSkipVoteThreshold(3), 2);
  assert.equal(computeSkipVoteThreshold(4), 2);
  assert.equal(computeSkipVoteThreshold(5), 3);

  const mkPartyTrack = (id: string, votes: number): PartyTrack => ({
    id,
    title: id,
    artist: 'Artist',
    album: 'Album',
    durationSec: 180,
    source: 'audius',
    streamUrl: `https://example.com/${id}.mp3`,
    palette: ['#070709', '#16161b', '#D01840'],
    votes,
  });

  const q = [mkPartyTrack('a', 0), mkPartyTrack('b', 3), mkPartyTrack('c', 1)];
  assert.deepEqual(
    sortPartyQueueByVotes(q).map((t) => t.id),
    ['b', 'c', 'a']
  );
  assert.deepEqual(
    reorderPartyQueue(q, 2, 0).map((t) => t.id),
    ['c', 'a', 'b']
  );
});

test('offline routing prefers cached full blobs even for YouTube tracks and falls back cleanly for 30s previews', () => {
  const fullYtOffline = makeTrack({
    id: 'yt-full',
    source: 'youtube',
    youtubeVideoId: 'dQw4w9WgXcQ',
    blobUrl: 'blob:http://localhost:3000/full',
    offlineCached: true,
    offlineIsPreview: false,
  });
  assert.equal(shouldPlayOfflineBlob(fullYtOffline, false), true);
  assert.equal(usesExternalYouTubePlayer(fullYtOffline, false), false);
  assert.equal(usesExternalYouTubePlayer(fullYtOffline, true), false);

  const previewYtOffline = makeTrack({
    id: 'yt-prev',
    source: 'youtube',
    youtubeVideoId: 'dQw4w9WgXcQ',
    blobUrl: 'blob:http://localhost:3000/prev',
    offlineCached: true,
    offlineIsPreview: true,
  });
  assert.equal(shouldPlayOfflineBlob(previewYtOffline, false), false);
  assert.equal(usesExternalYouTubePlayer(previewYtOffline, false), true);
  assert.equal(shouldPlayOfflineBlob(previewYtOffline, true), true);
  assert.equal(usesExternalYouTubePlayer(previewYtOffline, true), false);

  const onlineYtOnly = makeTrack({
    id: 'yt-online',
    source: 'youtube',
    youtubeVideoId: 'dQw4w9WgXcQ',
  });
  assert.equal(usesExternalYouTubePlayer(onlineYtOnly, false), true);
});

test('getPlaylistOfflineSummary computes none, partial, and full offline states with byte totals', () => {
  const t1 = makeTrack({
    id: 'p1',
    offlineCached: true,
    blobUrl: 'blob:http://localhost/1',
    offlineSizeBytes: 2_000_000,
  });
  const t2 = makeTrack({
    id: 'p2',
    offlineCached: false,
  });
  const t3 = makeTrack({
    id: 'p3',
    offlineCached: true,
    blobUrl: 'blob:http://localhost/3',
    offlineSizeBytes: 3_500_000,
  });
  const map = new Map<string, Track>([
    ['p1', t1],
    ['p2', t2],
    ['p3', t3],
  ]);

  const partial = getPlaylistOfflineSummary(['p1', 'p2', 'p3'], map);
  assert.equal(partial.status, 'partial');
  assert.equal(partial.totalCount, 3);
  assert.equal(partial.cachedCount, 2);
  assert.equal(partial.availableOfflineCount, 2);
  assert.equal(partial.totalBytes, 5_500_000);

  const full = getPlaylistOfflineSummary(['p1', 'p3'], map);
  assert.equal(full.status, 'full');
  assert.equal(full.availableOfflineCount, 2);

  const none = getPlaylistOfflineSummary(['p2'], map);
  assert.equal(none.status, 'none');
  assert.equal(none.totalBytes, 0);
});

test('rankOfflineAudioCandidates prefers full matching streams and rejects unrelated songs', () => {
  const target = makeTrack({
    id: 'imp-1',
    title: 'Last Christmas',
    artist: 'Wham!',
    durationSec: 263,
    source: 'youtube',
  });

  const candidates: Track[] = [
    makeTrack({
      id: 'bad',
      title: 'Totally Different Techno Jam',
      artist: 'Someone Else',
      source: 'audius',
      streamUrl: 'https://cdn.example.com/bad.mp3',
      durationSec: 260,
    }),
    makeTrack({
      id: 'dzr-prev',
      title: 'Last Christmas',
      artist: 'Wham!',
      source: 'deezer',
      isPreview: true,
      streamUrl: 'https://cdn.example.com/dzr.mp3',
      durationSec: 30,
    }),
    makeTrack({
      id: 'aud-full',
      title: 'Last Christmas',
      artist: 'Wham!',
      source: 'audius',
      isPreview: false,
      streamUrl: 'https://cdn.example.com/aud.mp3',
      durationSec: 262,
    }),
  ];

  const ranked = rankOfflineAudioCandidates(target, candidates);
  assert.equal(ranked.some((c) => c.id === 'bad'), false);
  assert.equal(ranked[0]?.id, 'aud-full');
  assert.equal(ranked[1]?.id, 'dzr-prev');
});

test('normalizeText strips apostrophes cleanly and rankOfflineAudioCandidates puts full tracks strictly ahead of previews', () => {
  assert.equal(normalizeText("Shotta's."), 'shottas');
  assert.equal(normalizeText('Doué — KULTURR'), 'doue kulturr');

  const target = makeTrack({
    id: 'dzr-30s',
    title: 'Last Christmas',
    artist: 'Wham!',
    durationSec: 30,
    source: 'deezer',
    isPreview: true,
    streamUrl: 'https://cdnt-preview.dzcdn.net/api/1/1/test.mp3',
  });
  assert.equal(isPreviewOnlyTrack(target), true);

  const previewSelf = makeTrack({
    id: 'dzr-self',
    title: 'Last Christmas',
    artist: 'Wham!',
    durationSec: 30,
    source: 'deezer',
    isPreview: true,
    streamUrl: 'https://cdnt-preview.dzcdn.net/api/1/1/test.mp3',
  });
  const fullArchive = makeTrack({
    id: 'arch-1',
    title: 'Last Christmas',
    artist: 'Wham!',
    durationSec: 263,
    source: 'archive',
    isPreview: false,
    streamUrl: 'https://archive.org/download/test/last-christmas.mp3',
  });
  const ranked = rankOfflineAudioCandidates(target, [previewSelf, fullArchive]);
  assert.equal(ranked[0]?.id, 'arch-1');
  assert.equal(ranked[1]?.id, 'dzr-self');
});

test('buildMergedOfflineTrack upgrades a 30s preview track when full offline audio is saved', () => {
  const existingPreview = makeTrack({
    id: 'dzr-lc',
    title: 'Last Christmas',
    artist: 'Wham!',
    durationSec: 30,
    source: 'deezer',
    isPreview: true,
    formatLabel: 'MP3 30s Preview',
  });

  const savedFull = makeTrack({
    id: 'dzr-lc',
    title: 'Last Christmas',
    artist: 'Wham!',
    durationSec: 263,
    fullDurationSec: 263,
    source: 'archive',
    isPreview: false,
    formatLabel: 'MP3 Offline',
    blobUrl: 'blob:http://localhost:3000/full',
    offlineCached: true,
    offlineSizeBytes: 10_800_000,
    offlineIsPreview: false,
  });

  const upgraded = buildMergedOfflineTrack(existingPreview, savedFull);
  assert.equal(upgraded.durationSec, 263);
  assert.equal(upgraded.isPreview, false);
  assert.equal(upgraded.offlineIsPreview, false);
  assert.equal(upgraded.source, 'archive');
  assert.equal(upgraded.formatLabel, 'MP3 Offline');

  const savedPreviewFallback = makeTrack({
    id: 'yt-shotta',
    title: "Shotta's.",
    artist: 'Season 25',
    durationSec: 143,
    source: 'youtube',
    blobUrl: 'blob:http://localhost:3000/prev',
    offlineCached: true,
    offlineSizeBytes: 480_000,
    offlineIsPreview: true,
  });
  const existingFullMeta = makeTrack({
    id: 'yt-shotta',
    title: "Shotta's.",
    artist: 'Season 25',
    durationSec: 143,
    source: 'youtube',
    formatLabel: 'YouTube Full',
  });

  const fallbackMerged = buildMergedOfflineTrack(existingFullMeta, savedPreviewFallback);
  assert.equal(fallbackMerged.durationSec, 143);
  assert.equal(fallbackMerged.offlineIsPreview, true);
  assert.equal(fallbackMerged.source, 'youtube');
});

test('playlistShare builds clean short URLs, extracts share IDs from paths & legacy queries, sanitizes local/unsafe tracks, and materializes playlists', () => {
  const shareUrl = buildSharedPlaylistUrl('https://vesper.example/old?party=ABCD12#frag', 'vp_abc123XYZ');
  assert.equal(shareUrl, 'https://vesper.example/p/vp_abc123XYZ');
  assert.equal(extractSharedPlaylistIdFromPath('/p/vp_abc123XYZ'), 'vp_abc123XYZ');
  assert.equal(extractSharedPlaylistIdFromPath('/shared-playlist/vp_abc123XYZ'), 'vp_abc123XYZ');
  assert.equal(extractSharedPlaylistIdFromSearch('?sharedPlaylist=vp_abc123XYZ'), 'vp_abc123XYZ');
  assert.equal(extractSharedPlaylistIdFromSearch('?sharedPlaylist=bad!id'), null);
  assert.equal(extractSharedPlaylistIdFromLocation({ pathname: '/p/vp_abc123XYZ', search: '' }), 'vp_abc123XYZ');
  assert.equal(extractSharedPlaylistIdFromLocation({ pathname: '/', search: '?sharedPlaylist=vp_abc123XYZ' }), 'vp_abc123XYZ');
  assert.equal(extractSharedPlaylistIdFromInput(shareUrl), 'vp_abc123XYZ');
  assert.equal(extractSharedPlaylistIdFromInput('https://vesper.example/?sharedPlaylist=vp_abc123XYZ'), 'vp_abc123XYZ');
  assert.equal(extractSharedPlaylistIdFromInput('vp_abc123XYZ'), 'vp_abc123XYZ');
  assert.equal(extractSharedPlaylistIdFromInput('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M'), null);

  const localTrack = makeTrack({
    id: 'loc-file-1',
    title: 'My Voice Memo',
    artist: 'Me',
    source: 'local',
    playable: true,
    blobUrl: 'blob:https://vesper.example/1234',
  });
  const ytTrack = makeTrack({
    id: 'yt-1',
    title: 'Midnight City',
    artist: 'M83',
    source: 'youtube',
    playable: true,
    youtubeVideoId: 'dX3k_QDnzHE',
    artwork: {
      imageUrl: 'https://i.ytimg.com/vi/dX3k_QDnzHE/hqdefault.jpg',
      palette: ['#101018', '#301020', '#D01840'],
      motif: 'waves',
    },
  });
  const pl = {
    id: 'pl-share-1',
    name: 'Late Drive',
    description: 'Night vibes',
    trackIds: ['loc-file-1', 'yt-1'],
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    origin: 'user' as const,
    artwork: { palette: ['#101018', '#301020', '#D01840'] as [string, string, string], motif: 'prism' as const },
  };

  const req = playlistToShareRequest(pl, [localTrack, ytTrack], 'Alex');
  const sanitized = sanitizeSharedPlaylistInput(req);
  assert.ok(sanitized);
  assert.equal(sanitized.tracks.length, 2);
  // Local blob track must downgrade safely to non-playable imported metadata
  assert.equal(sanitized.tracks[0].source, 'imported');
  assert.equal(sanitized.tracks[0].playable, false);
  assert.equal(sanitized.tracks[0].streamUrl, undefined);
  // Online YouTube track remains playable
  assert.equal(sanitized.tracks[1].source, 'youtube');
  assert.equal(sanitized.tracks[1].playable, true);
  assert.equal(sanitized.tracks[1].youtubeVideoId, 'dX3k_QDnzHE');

  const materialized = materializeSharedPlaylist(
    {
      id: 'vp_abc123XYZ',
      createdAt: '2026-01-01T00:00:00.000Z',
      ...sanitized,
    },
    []
  );
  assert.equal(materialized.playlist.name, 'Late Drive');
  assert.equal(materialized.playlist.trackIds.length, 2);
  assert.equal(materialized.newTracks.length, 2);
  assert.equal(materialized.newTracks[1].playable, true);
});

test('filterAppendablePartyTracks deduplicates currentTrack and queue items and respects queue limit', () => {
  const mkPt = (id: string): PartyTrack => ({
    id,
    title: `Track ${id}`,
    artist: 'Artist',
    album: 'Album',
    durationSec: 180,
    source: 'youtube',
    youtubeVideoId: `vid_${id}_00`,
    palette: ['#070709', '#3a0d1c', '#D01840'],
  });

  const existing = [mkPt('a'), mkPt('b')];
  const incoming = [mkPt('cur'), mkPt('b'), mkPt('c'), mkPt('c'), mkPt('d'), mkPt('e')];
  const filtered = filterAppendablePartyTracks(existing, 'cur', incoming, 4);
  assert.deepEqual(
    filtered.map((t) => t.id),
    ['c', 'd']
  );
});

test('playlistSync normalizes intervals, detects due playlists, diffs additions, and merges IDs cleanly', () => {
  assert.equal(normalizePlaylistSyncInterval(undefined), 30);
  assert.equal(normalizePlaylistSyncInterval(0), 0);
  assert.equal(normalizePlaylistSyncInterval(12), 15);
  assert.equal(normalizePlaylistSyncInterval(45), 60);

  const now = Date.parse('2026-12-20T12:00:00.000Z');
  assert.equal(
    isPlaylistDueForSync(
      {
        sourceUrl: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
        autoSync: true,
        lastSyncedAt: '2026-12-20T11:20:00.000Z',
      },
      now,
      30
    ),
    true
  );
  assert.equal(
    isPlaylistDueForSync(
      {
        sourceUrl: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
        autoSync: true,
        lastSyncedAt: '2026-12-20T11:45:00.000Z',
      },
      now,
      30
    ),
    false
  );
  assert.equal(
    isPlaylistDueForSync(
      {
        sourceUrl: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
        autoSync: false,
      },
      now,
      30
    ),
    false
  );

  const existing = [
    makeTrack({
      id: 't1',
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      spotifyUri: 'spotify:track:0VjIjW4GlUZAMYd2vXMi3b',
    }),
  ];
  const incomingRows = [
    { trackName: 'Blinding Lights', artistNames: 'The Weeknd', albumName: 'After Hours', durationMs: 200000, trackUri: 'spotify:track:0VjIjW4GlUZAMYd2vXMi3b' },
    { trackName: 'Starboy', artistNames: 'The Weeknd, Daft Punk', albumName: 'Starboy', durationMs: 230000 },
    { trackName: 'Starboy (feat. Daft Punk)', artistNames: 'The Weeknd', albumName: 'Starboy', durationMs: 230000 },
  ];
  const added = diffImportedPlaylistRows(incomingRows, existing);
  assert.equal(added.length, 1);
  assert.equal(added[0].trackName, 'Starboy');
  assert.deepEqual(mergeSyncedPlaylistTracks(['t1', 't2'], ['t2', 't3']), ['t1', 't2', 't3']);
});

test('strict artist matching rejects title-only matches like SNK SOUND TEAM and partial substring collisions like Lil Nas X', () => {
  // Never leak tracks whose title contains the artist name when artist credit is unrelated
  assert.equal(matchesArtistName('SNK SOUND TEAM', 'Stormy'), false);
  assert.equal(matchesArtistName('Stormy Weather Band', 'Stormy'), false);
  assert.equal(matchesArtistName('Lil Nas X', 'Nas'), false);

  // Correctly match primary and collaborator credits (including parenthesized feat.)
  assert.equal(matchesArtistName('Stormy', 'Stormy'), true);
  assert.equal(matchesArtistName('Stormy, Draganov', 'Stormy'), true);
  assert.equal(matchesArtistName('Stormy, Draganov', 'Draganov'), true);
  assert.equal(matchesArtistName('Stormy (feat. Tagne)', 'Tagne'), true);
  assert.equal(matchesArtistName('The Weeknd - Topic', 'The Weeknd'), true);
});

test('parseArtistCreditParts splits collaborators cleanly while protecting compound artist names', () => {
  const collab = parseArtistCreditParts('Stormy, Draganov');
  assert.equal(collab.length, 2);
  assert.equal(collab[0].name, 'Stormy');
  assert.equal(collab[0].separator, ', ');
  assert.equal(collab[0].clickable, true);
  assert.equal(collab[1].name, 'Draganov');
  assert.equal(collab[1].clickable, true);

  const ewf = parseArtistCreditParts('Earth, Wind & Fire');
  assert.deepEqual(ewf.map((p) => p.name), ['Earth, Wind & Fire']);

  const tyler = parseArtistCreditParts('Tyler, The Creator');
  assert.deepEqual(tyler.map((p) => p.name), ['Tyler, The Creator']);

  const duoWithGuest = parseArtistCreditParts('Earth, Wind & Fire feat. The Emotions');
  assert.deepEqual(splitArtistCredits('Earth, Wind & Fire feat. The Emotions'), [
    'Earth, Wind & Fire',
    'The Emotions',
  ]);
  assert.equal(duoWithGuest[0].clickable, true);

  const nonArtist = parseArtistCreditParts('Various Artists');
  assert.equal(nonArtist[0].clickable, false);
});

test('dedupeAndRankArtistTracks excludes unrelated tracks and merges official cover + max plays across providers', () => {
  const input: Track[] = [
    makeTrack({
      id: 'yt-snk',
      title: 'Stormy Saxphone (Iori Yagami)',
      artist: 'SNK SOUND TEAM',
      source: 'youtube',
      youtubeVideoId: 'snk123',
      plays: 900000,
    }),
    makeTrack({
      id: 'yt-elvis',
      title: 'ELVIS',
      artist: 'Stormy, Draganov',
      source: 'youtube',
      youtubeVideoId: 'elv123',
      plays: 0,
      artwork: {
        imageUrl: 'https://i.ytimg.com/vi/elv123/hqdefault.jpg',
        palette: ['#070709', '#242428', '#D01840'],
        motif: 'rings',
      },
    }),
    makeTrack({
      id: 'dz-elvis',
      title: 'ELVIS',
      artist: 'Stormy, Draganov',
      source: 'deezer',
      isPreview: true,
      plays: 540000,
      artwork: {
        imageUrl: 'https://e-cdns-images.dzcdn.net/images/cover/elvis/500x500-000000-80-0-0.jpg',
        palette: ['#070709', '#242428', '#D01840'],
        motif: 'rings',
      },
    }),
    makeTrack({
      id: 'yt-kilowat',
      title: 'KILOWAT',
      artist: 'Stormy',
      source: 'youtube',
      youtubeVideoId: 'kil123',
      plays: 800000,
    }),
  ];

  const ranked = dedupeAndRankArtistTracks(input, 'Stormy');
  assert.equal(ranked.length, 2);
  assert.equal(ranked.some((t) => t.artist === 'SNK SOUND TEAM'), false);
  // KILOWAT (solo primary hit, 800k) then ELVIS (full YT merged with Deezer square cover & 540k plays)
  assert.equal(ranked[0].title, 'KILOWAT');
  assert.equal(ranked[1].title, 'ELVIS');
  assert.equal(ranked[1].source, 'youtube');
  assert.equal(ranked[1].plays, 540000);
  assert.match(ranked[1].artwork.imageUrl ?? '', /dzcdn\.net/);

  const albums = filterAndDedupeArtistAlbums(
    [
      {
        id: 'a1',
        title: 'ICEBERG',
        artist: 'Stormy',
        year: 2024,
        palette: ['#070709', '#242428', '#D01840'],
        motif: 'rings',
        source: 'deezer',
      },
      {
        id: 'a2',
        title: 'The King of Fighters 95',
        artist: 'SNK SOUND TEAM',
        year: 1995,
        palette: ['#070709', '#242428', '#D01840'],
        motif: 'rings',
        source: 'deezer',
      },
    ],
    'Stormy'
  );
  assert.equal(albums.length, 1);
  assert.equal(albums[0].title, 'ICEBERG');
});

test('dedupeAndRankArtistTracks preserves release year and sortArtistTracksByMode orders recent to oldest', () => {
  const merged = dedupeAndRankArtistTracks(
    [
      makeTrack({
        id: 'yt-new',
        title: 'ICEBERG',
        artist: 'Stormy',
        source: 'youtube',
        youtubeVideoId: 'ice123',
        plays: 1000,
      }),
      makeTrack({
        id: 'dz-new',
        title: 'ICEBERG',
        artist: 'Stormy',
        source: 'deezer',
        isPreview: true,
        year: 2024,
        plays: 2500,
      }),
      makeTrack({
        id: 'yt-mid',
        title: 'Track 2021',
        artist: 'Stormy',
        source: 'youtube',
        year: 2021,
        plays: 5000,
      }),
      makeTrack({
        id: 'yt-old',
        title: 'Track 2018',
        artist: 'Stormy',
        source: 'youtube',
        year: 2018,
        plays: 9000,
      }),
      makeTrack({
        id: 'yt-undated',
        title: 'Undated Track',
        artist: 'Stormy',
        source: 'youtube',
        plays: 500,
        addedAt: '2026-01-01',
      }),
    ],
    'Stormy'
  );

  const iceberg = merged.find((t) => t.title === 'ICEBERG');
  assert.equal(iceberg?.year, 2024);

  const recent = sortArtistTracksByMode(merged, 'recent');
  assert.deepEqual(
    recent.map((t) => t.title),
    ['ICEBERG', 'Track 2021', 'Track 2018', 'Undated Track']
  );

  const oldest = sortArtistTracksByMode(merged, 'oldest');
  assert.deepEqual(
    oldest.map((t) => t.title),
    ['Track 2018', 'Track 2021', 'ICEBERG', 'Undated Track']
  );

  // Exact ISO releaseDate sorts within the same year (e.g. DESPERADO 2026-05-22 > PER LA VITA 2026-05-08)
  const sameYearSorted = sortArtistTracksByMode(
    [
      makeTrack({ id: 'a', title: 'PER LA VITA', artist: 'Stormy', year: 2026, releaseDate: '2026-05-08' }),
      makeTrack({ id: 'b', title: 'KILOWAT', artist: 'Stormy', year: 2026, releaseDate: '2026-05-22' }),
      makeTrack({ id: 'c', title: 'Bali maak', artist: 'Stormy', year: 2025, releaseDate: '2025-10-24' }),
    ],
    'recent'
  );
  assert.deepEqual(
    sameYearSorted.map((t) => t.title),
    ['KILOWAT', 'PER LA VITA', 'Bali maak']
  );

  // Homonym overlap scoring favors Moroccan rapper Stormy over unrelated artists
  assert.ok(
    scoreArtistCatalogOverlap(
      [
        { title: 'KILOWAT', album: 'DESPERADO' },
        { title: 'MARADONA', album: 'ICEBERG' },
      ],
      ['KILOWAT', 'SATA 9TTALA', 'ICEBERG']
    ) >
      scoreArtistCatalogOverlap(
        [{ title: 'Stormy Weather', album: 'Classics' }],
        ['KILOWAT', 'SATA 9TTALA', 'ICEBERG']
      )
  );
});

test('pickMatchingAudioDbArtist selects exact match and rejects unrelated homonyms', () => {
  const candidates = [
    { strArtist: 'Stormy Monday', idArtist: '1' },
    { strArtist: 'Stormy', idArtist: '2' },
  ];
  assert.equal(pickMatchingAudioDbArtist(candidates, 'Stormy')?.idArtist, '2');
  assert.equal(pickMatchingAudioDbArtist([{ strArtist: 'SNK SOUND TEAM', idArtist: '3' }], 'Stormy'), null);
  assert.equal(isAudioDbArtistMatch('The Weeknd', 'Weeknd'), true);
  assert.equal(isAudioDbArtistMatch('Stormy Blues', 'Stormy'), false);
});

test('buildLocalArtistMixSeed builds mix tracks and related artists from playlist co-occurrence and genre peers', () => {
  const catalog: Track[] = [
    makeTrack({ id: 'w1', title: 'Last Christmas', artist: 'Wham!', genre: 'Pop' }),
    makeTrack({ id: 'r1', title: 'Habibi', artist: 'Ricky Rich, ARAM Mafia', genre: 'Pop' }),
    makeTrack({ id: 't1', title: 'Habiba', artist: 'Theodora', genre: 'Hip-Hop' }),
    makeTrack({ id: 'm1', title: 'Fallait pas', artist: 'Marwa Loud', genre: 'French Pop' }),
  ];
  const playlists = [
    {
      id: 'pl-deaduo',
      name: 'Deaduo',
      description: 'Spotify link',
      trackIds: ['w1', 'r1', 't1', 'm1'],
      createdAt: '2026-12-20',
      updatedAt: 'Today',
      origin: 'spotify_link' as const,
      artwork: { palette: ['#070709', '#242428', '#D01840'] as [string, string, string], motif: 'rings' as const },
    },
  ];

  const seed = buildLocalArtistMixSeed('Marwa Loud', catalog, playlists);
  assert.ok(seed.tracks.length >= 3);
  assert.ok(seed.relatedArtists.includes('Wham!'));
  assert.ok(seed.relatedArtists.includes('Ricky Rich'));
  assert.match(buildArtistMixSubtitle('Marwa Loud', seed.relatedArtists), /^With /);
});

test('libraryManage normalizes removed Tracks and Albums tabs to Recent while keeping primary tabs', () => {
  assert.deepEqual([...LIBRARY_PRIMARY_TABS], ['recent', 'liked', 'offline', 'unmatched']);
  assert.equal(normalizeLibraryTab(undefined), 'recent');
  assert.equal(normalizeLibraryTab('all'), 'recent');
  assert.equal(normalizeLibraryTab('recent'), 'recent');
  assert.equal(normalizeLibraryTab('liked'), 'liked');
  assert.equal(normalizeLibraryTab('offline'), 'offline');
  assert.equal(normalizeLibraryTab('unmatched'), 'unmatched');
  assert.equal(normalizeLibraryTab('albums'), 'recent');
  assert.equal(isSecondaryLibraryFilter('local'), true);
  assert.equal(isSecondaryLibraryFilter('youtube'), true);
  assert.equal(isSecondaryLibraryFilter('all'), false);
  assert.equal(isSecondaryLibraryFilter('recent'), false);
  assert.equal(isSecondaryLibraryFilter('albums'), false);
});

test('libraryManage removes single ID and cleanly strips & restores unmatched tracks across playlists', () => {
  assert.deepEqual(removeTrackIdFromList(['a', 'b', 'c'], 'b'), ['a', 'c']);
  const tracks: Track[] = [
    makeTrack({ id: 'ok1', title: 'Playable', playable: true, source: 'youtube' }),
    makeTrack({ id: 'um1', title: 'Missing A', playable: false, source: 'imported' }),
    makeTrack({ id: 'um2', title: 'Missing B', playable: false, source: 'imported' }),
  ];
  const playlists = [
    {
      id: 'pl1',
      name: 'Mix',
      description: '',
      trackIds: ['ok1', 'um1', 'um2'],
      createdAt: '2026-12-20',
      updatedAt: 'Today',
      origin: 'spotify_link' as const,
      artwork: { palette: ['#070709', '#242428', '#D01840'] as [string, string, string], motif: 'rings' as const },
    },
  ];
  const removed = removeIdsFromTracksAndPlaylists(tracks, playlists, new Set(['um1', 'um2']));
  assert.deepEqual(removed.tracks.map((t) => t.id), ['ok1']);
  assert.deepEqual(removed.playlists[0].trackIds, ['ok1']);
  assert.equal(removed.removedTracks.length, 2);

  const restored = restoreRemovedTracksAndPlaylists(
    removed.tracks,
    removed.playlists,
    removed.removedTracks,
    removed.removedFromPlaylists
  );
  assert.equal(restored.tracks.length, 3);
  assert.deepEqual(restored.playlists[0].trackIds, ['ok1', 'um1', 'um2']);
});

test('discoveryEngine produces deterministic daily and weekly seed keys and PRNG', () => {
  const dayA = new Date(2026, 11, 21);
  const dayB = new Date(2026, 11, 22);
  assert.equal(getDailySeedKey(dayA), '2026-12-21');
  assert.notEqual(getDailySeedKey(dayA), getDailySeedKey(dayB));
  assert.match(getWeeklySeedKey(dayA), /^\d{4}-W\d{2}$/);
  assert.equal(getWeeklySeedKey(new Date(2026, 11, 21)), getWeeklySeedKey(new Date(2026, 11, 23)));

  const rng1 = createSeededRandom('seed-abc');
  const rng2 = createSeededRandom('seed-abc');
  assert.equal(rng1(), rng2());
  assert.equal(rng1(), rng2());
});

test('enforceDiversityOrder deduplicates tracks and spaces same-artist tracks apart', () => {
  const pool: Track[] = [
    makeTrack({ id: 'a1', title: 'Track 1', artist: 'Alpha', playable: true, source: 'youtube', youtubeVideoId: 'yt1' }),
    makeTrack({ id: 'a1-dup', title: 'Track 1', artist: 'Alpha', playable: true, source: 'youtube', youtubeVideoId: 'yt1d' }),
    makeTrack({ id: 'a2', title: 'Track 2', artist: 'Alpha', playable: true, source: 'youtube', youtubeVideoId: 'yt2' }),
    makeTrack({ id: 'a3', title: 'Track 3', artist: 'Alpha', playable: true, source: 'youtube', youtubeVideoId: 'yt3' }),
    makeTrack({ id: 'b1', title: 'Track B', artist: 'Beta', playable: true, source: 'youtube', youtubeVideoId: 'yt4' }),
    makeTrack({ id: 'c1', title: 'Track C', artist: 'Gamma', playable: true, source: 'youtube', youtubeVideoId: 'yt5' }),
    makeTrack({ id: 'd1', title: 'Track D', artist: 'Delta', playable: true, source: 'youtube', youtubeVideoId: 'yt6' }),
  ];

  const ordered = enforceDiversityOrder(pool, { targetCount: 10, windowSize: 3, maxPerArtist: 1, seedKey: 'gap-test' });
  assert.equal(ordered.filter((t) => t.title === 'Track 1').length, 1);
  // Check adjacent tracks do not share the same primary artist when alternatives exist
  for (let i = 1; i < Math.min(ordered.length, 4); i++) {
    assert.notEqual(ordered[i].artist, ordered[i - 1].artist);
  }
});

test('buildCuratedHomeShelves builds 8 Made For cards (Discover Weekly, Daily Mix 01..06, Release Radar), up to 18 Radio Stations with playlist co-occurrence peers, and 6 Top Mixes', () => {
  const artists = [
    'Stormy',
    'The Weeknd',
    'SZA',
    'Tame Impala',
    'Daft Punk',
    'Frank Ocean',
    'Billie Eilish',
    'Drake',
    'Shaw',
    'ElGrandeToto',
    'LXNGVX',
    'Eternxlkz',
    'Central Cee',
    'Rosalía',
  ];
  const tracks: Track[] = [];
  for (let i = 0; i < 84; i++) {
    const artist = artists[i % artists.length];
    tracks.push(
      makeTrack({
        id: `disc-${i}`,
        title: `Song ${i}`,
        artist,
        genre: i % 2 === 0 ? 'Hip-Hop' : 'Synthwave',
        energy: (i % 10) / 10,
        year: i >= 70 ? 2026 : 2021 + (i % 4),
        playable: true,
        source: 'youtube',
        youtubeVideoId: `vid-${i}`,
        durationSec: 190 + (i % 40),
      })
    );
  }
  const playlists = [
    {
      id: 'pl-casa',
      name: 'Casa Nights',
      description: '',
      trackIds: ['disc-0', 'disc-8', 'disc-9'], // Stormy, Shaw, ElGrandeToto
      createdAt: '2026-12-20',
      updatedAt: 'Today',
      origin: 'user' as const,
      artwork: { palette: ['#070709', '#242428', '#D01840'] as [string, string, string], motif: 'rings' as const },
    },
    {
      id: 'pl-phonk',
      name: 'Phonk Drive',
      description: '',
      trackIds: ['disc-10', 'disc-11'], // LXNGVX, Eternxlkz
      createdAt: '2026-12-20',
      updatedAt: 'Today',
      origin: 'user' as const,
      artwork: { palette: ['#070709', '#242428', '#D01840'] as [string, string, string], motif: 'rings' as const },
    },
  ];
  const likedIds = new Set(['disc-0', 'disc-1', 'disc-2']);
  const recentIds = ['disc-3', 'disc-4'];
  const playCounts: Record<string, number> = { 'disc-5': 8 };

  const shelves = buildCuratedHomeShelves({
    tracks,
    playlists,
    likedTrackIds: likedIds,
    recentIds,
    followedArtists: ['Stormy', 'The Weeknd'],
    playCounts,
    personalizedArtists: artists.slice(0, 6),
    dateKey: '2026-12-21',
    weekKey: '2026-W52',
  });

  // 8 Made For cards: Discover Weekly + Daily Mix 01..06 + Release Radar
  assert.equal(shelves.madeFor.length, 8);
  assert.equal(shelves.madeFor[0].kind, 'discover-weekly');
  assert.equal(shelves.madeFor[0].title, 'Discover Weekly');
  assert.deepEqual(
    shelves.madeFor.slice(1, 7).map((m) => m.shortNumber),
    ['01', '02', '03', '04', '05', '06']
  );
  const releaseRadar = shelves.madeFor[7];
  assert.equal(releaseRadar.kind, 'release-radar');
  assert.equal(releaseRadar.title, 'Release Radar');
  assert.match(releaseRadar.subtitle, /latest music/i);
  assert.ok(releaseRadar.tracks.length > 0);
  // Release Radar should include 2026 releases
  assert.ok(releaseRadar.tracks.some((t) => t.year === 2026));

  // Up to 18 vibrant pastel Radio Stations
  assert.ok(shelves.stations.length >= 12 && shelves.stations.length <= 18);
  assert.ok(shelves.stations.every((s) => s.kind === 'radio-station'));

  // Co-occurrence peers should appear on Stormy & LXNGVX stations (and exclude the lead artist itself)
  const stormyStation = shelves.stations.find((s) => s.title === 'Stormy');
  assert.ok(stormyStation);
  assert.ok(stormyStation.featuredArtists.includes('Shaw') || stormyStation.featuredArtists.includes('ElGrandeToto'));
  assert.equal(stormyStation.featuredArtists.includes('Stormy'), false);

  const lxngvxStation = shelves.stations.find((s) => s.title === 'LXNGVX');
  assert.ok(lxngvxStation);
  assert.ok(lxngvxStation.featuredArtists.includes('Eternxlkz'));
  assert.equal(lxngvxStation.featuredArtists.includes('LXNGVX'), false);

  // Station caption triples must not all be identical
  const distinctTriples = new Set(shelves.stations.map((s) => s.featuredArtists.join('|')));
  assert.ok(distinctTriples.size >= 4);

  assert.equal(shelves.topMixes.length, 6);
  assert.ok(shelves.topMixes.every((m) => m.kind === 'top-mix'));

  // Discover Weekly should exclude liked/recent/heavily played tracks when plenty of unseen tracks exist
  const dwIds = new Set(shelves.madeFor[0].tracks.map((t) => t.id));
  assert.equal(dwIds.has('disc-0'), false);
  assert.equal(dwIds.has('disc-3'), false);
  assert.equal(dwIds.has('disc-5'), false);
  assert.ok(shelves.madeFor[0].tracks.length <= TARGET_MIX_TRACK_COUNT);

  // Curated playlist themes should align with Vesper's crimson/rose/obsidian palette (no Spotify neon lime/cyan/indigo)
  const offBrandColors = new Set(['#45e6dc', '#d9ff54', '#d7f763', '#84f0dc', '#8ec5ff', '#82f2a7', '#5046ff']);
  for (const card of [...shelves.madeFor, ...shelves.stations, ...shelves.topMixes]) {
    assert.equal(offBrandColors.has(card.accentColor.toLowerCase()), false);
    assert.equal(offBrandColors.has(card.surfaceColor.toLowerCase()), false);
  }
});

test('mergeAndDiversifyMixTracks caps at 50 and excludes blocked or excluded tracks', () => {
  const incoming: Track[] = Array.from({ length: 70 }, (_, i) =>
    makeTrack({
      id: `m-${i}`,
      title: `Unique Song ${i}`,
      artist: i === 1 ? 'BlockedArtist' : `Artist ${i % 15}`,
      playable: true,
      source: 'youtube',
      youtubeVideoId: `ytm-${i}`,
    })
  );
  const merged = mergeAndDiversifyMixTracks(incoming.slice(0, 10), incoming.slice(10), {
    targetCount: TARGET_MIX_TRACK_COUNT,
    excludeIds: new Set(['m-0']),
    blockedTrackIds: new Set(['m-2']),
    blockedArtistKeys: new Set(['blockedartist']),
    seedKey: 'merge-50',
  });
  assert.equal(merged.length, TARGET_MIX_TRACK_COUNT);
  assert.equal(merged.some((t) => t.id === 'm-0'), false);
  assert.equal(merged.some((t) => t.id === 'm-1'), false);
  assert.equal(merged.some((t) => t.id === 'm-2'), false);
});

test('isValidAudioContentType and looksLikeNonAudioPayloadStart reject error payloads while allowing audio formats', () => {
  assert.equal(isValidAudioContentType('audio/mpeg'), true);
  assert.equal(isValidAudioContentType('audio/ogg; codecs=opus'), true);
  assert.equal(isValidAudioContentType('application/octet-stream'), true);
  assert.equal(isValidAudioContentType('text/html; charset=utf-8'), false);
  assert.equal(isValidAudioContentType('application/json'), false);

  assert.equal(looksLikeNonAudioPayloadStart('<!DOCTYPE html><html>'), true);
  assert.equal(looksLikeNonAudioPayloadStart('{"error":"not found"}'), true);
  assert.equal(looksLikeNonAudioPayloadStart('ID3\u0003\u0000'), false);
  assert.equal(looksLikeNonAudioPayloadStart('OggS\u0000'), false);
});

test('getOfflineStats, buildOfflineLibraryGroups, and filterAndSortOfflineTracks organize offline music cleanly', () => {
  const fullTrack = makeTrack({
    id: 'off-1',
    title: 'Aurora Waltz',
    artist: 'Nocturne Ensemble',
    album: 'Winter Etudes',
    source: 'audius',
    durationSec: 225,
    offlineCached: true,
    offlineSizeBytes: 5_200_000,
    offlineSavedAt: '2026-12-21T02:00:00.000Z',
  });
  const previewTrack = makeTrack({
    id: 'off-2',
    title: 'Velvet Sketch',
    artist: 'Nocturne Ensemble',
    album: 'Singles',
    source: 'preview',
    isPreview: true,
    offlineCached: true,
    offlineIsPreview: true,
    offlineSizeBytes: 480_000,
    durationSec: 30,
    offlineSavedAt: '2026-12-21T03:00:00.000Z',
  });
  const localTrack = makeTrack({
    id: 'off-3',
    title: 'Tape Loop 04',
    artist: 'Studio Local',
    album: 'Field Recordings',
    source: 'local',
    blobUrl: 'blob:http://localhost:3000/local-04',
    durationSec: 180,
    offlineCached: false,
  });
  const uncachedTrack = makeTrack({
    id: 'online-1',
    title: 'Online Only',
    artist: 'Cloud Band',
    source: 'youtube',
    offlineCached: false,
    blobUrl: undefined,
  });

  const all = [fullTrack, previewTrack, localTrack, uncachedTrack];
  const stats = getOfflineStats(all);
  assert.equal(stats.totalCount, 3);
  assert.equal(stats.fullCount, 1);
  assert.equal(stats.previewCount, 1);
  assert.equal(stats.localCount, 1);
  assert.equal(stats.totalBytes, 5_680_000);

  const playlists = [
    {
      id: 'pl-night',
      name: 'Night Study',
      description: '',
      trackIds: ['off-1', 'online-1'],
      createdAt: '2026-12-20',
      updatedAt: 'Today',
      origin: 'user' as const,
      artwork: { palette: ['#070709', '#242428', '#D01840'] as [string, string, string], motif: 'rings' as const },
    },
  ];
  const groups = buildOfflineLibraryGroups(all, playlists);
  assert.equal(groups.playlists.length, 1);
  assert.equal(groups.playlists[0].savedCount, 1);
  assert.equal(groups.playlists[0].totalCount, 2);
  assert.equal(groups.artists[0].name, 'Nocturne Ensemble');
  assert.equal(groups.artists[0].trackCount, 2);
  assert.equal(groups.albums.length, 3);

  assert.deepEqual(
    filterAndSortOfflineTracks(all, { filter: 'preview' }).map((t) => t.id),
    ['off-2']
  );
  assert.deepEqual(
    filterAndSortOfflineTracks(all, { filter: 'local' }).map((t) => t.id),
    ['off-3']
  );
  assert.deepEqual(
    filterAndSortOfflineTracks(all, { filter: 'all', sortBy: 'size', sortDir: 'desc' }).map((t) => t.id),
    ['off-1', 'off-2', 'off-3']
  );
});

test('isOfflinePlayableTrack and pickAdjacentOfflinePlayableTrack skip uncached online tracks in Offline Mode', () => {
  const cachedA = makeTrack({ id: 'q1', source: 'audius', offlineCached: true, blobUrl: 'blob:a', playable: true });
  const onlineMid = makeTrack({ id: 'q2', source: 'youtube', youtubeVideoId: 'yt2', offlineCached: false, blobUrl: undefined, playable: true });
  const cachedB = makeTrack({ id: 'q3', source: 'local', offlineCached: false, blobUrl: 'blob:b', playable: true });
  const queue = [cachedA, onlineMid, cachedB];

  assert.equal(isOfflinePlayableTrack(onlineMid, false), true);
  assert.equal(isOfflinePlayableTrack(onlineMid, true), false);
  assert.equal(isOfflinePlayableTrack(cachedA, true), true);
  assert.equal(isOfflinePlayableTrack(cachedB, true), true);

  // Online mode advances to q2; Offline mode skips q2 straight to q3
  assert.equal(pickAdjacentOfflinePlayableTrack(queue, 'q1', 'next', false, false)?.id, 'q2');
  assert.equal(pickAdjacentOfflinePlayableTrack(queue, 'q1', 'next', false, true)?.id, 'q3');
  // Offline mode Prev from q3 skips q2 back to q1
  assert.equal(pickAdjacentOfflinePlayableTrack(queue, 'q3', 'prev', true, true)?.id, 'q1');
  // If nothing in queue is cached offline, returns null instead of playing online track
  assert.equal(pickAdjacentOfflinePlayableTrack([onlineMid], 'q2', 'next', true, true), null);
});

test('recentPlaylists records newest-first deduped collections, rejects unsafe URLs, drops deleted playlists, and never backfills random items', () => {
  assert.equal(isSafeRecentCoverUrl('https://cdn.example.com/art.jpg'), true);
  assert.equal(isSafeRecentCoverUrl('/assets/local.png'), true);
  assert.equal(isSafeRecentCoverUrl('data:image/png;base64,abc'), true);
  assert.equal(isSafeRecentCoverUrl('javascript:alert(1)'), false);
  assert.equal(isSafeRecentCoverUrl(''), false);

  assert.equal(getRecentGridLayout(0), 'empty');
  assert.equal(getRecentGridLayout(1), 'single');
  assert.equal(getRecentGridLayout(2), 'pair');
  assert.equal(getRecentGridLayout(3), 'trio');
  assert.equal(getRecentGridLayout(4), 'grid');
  assert.equal(getRecentGridLayout(8), 'grid');

  const baseArt = { palette: ['#111', '#222', '#333'] as [string, string, string], motif: 'waves' as const, monogram: 'PL' };
  let stored = recordRecentCollection([], {
    id: 'pl-1',
    kind: 'playlist',
    title: 'Night Drive',
    coverUrl: 'javascript:alert(1)',
    artwork: baseArt,
    trackCount: 12,
    playedAt: 100,
  });
  assert.equal(stored.length, 1);
  assert.equal(stored[0].coverUrl, undefined);
  assert.equal(stored[0].key, makeRecentCollectionKey('playlist', 'pl-1'));

  stored = recordRecentCollection(stored, {
    id: 'pl-deleted',
    kind: 'playlist',
    title: 'Deleted List',
    artwork: baseArt,
    playedAt: 200,
  });
  stored = recordRecentCollection(stored, {
    id: 'pl-1',
    kind: 'playlist',
    title: 'Night Drive',
    coverUrl: 'https://cdn.example.com/night.jpg',
    artwork: baseArt,
    trackCount: 15,
    playedAt: 300,
  });
  // Deduped and moved to index 0
  assert.equal(stored.length, 2);
  assert.equal(stored[0].id, 'pl-1');
  assert.equal(stored[0].playedAt, 300);

  // Removing an item drops only that key
  const afterRemove = removeRecentCollection(stored, makeRecentCollectionKey('playlist', 'pl-deleted'));
  assert.equal(afterRemove.length, 1);
  assert.equal(afterRemove[0].id, 'pl-1');

  // Fill cap check: recording 20 distinct collections trims to 16
  let capped = stored;
  for (let i = 0; i < 20; i++) {
    capped = recordRecentCollection(capped, {
      id: `mix-cap-${i}`,
      kind: 'mix',
      title: `Mix ${i}`,
      artwork: baseArt,
      playedAt: 400 + i,
    });
  }
  assert.equal(capped.length, 16);

  const playlists = [
    {
      id: 'pl-1',
      name: 'Night Drive Renamed',
      description: '',
      trackIds: ['a', 'b', 'c'],
      createdAt: '2026-01-01',
      updatedAt: 'Today',
      origin: 'user' as const,
      artwork: { ...baseArt, imageUrl: 'https://cdn.example.com/live-night.jpg' },
    },
    {
      id: 'pl-2',
      name: 'Unvisited Playlist',
      description: '',
      trackIds: ['d'],
      createdAt: '2026-01-01',
      updatedAt: 'Today',
      origin: 'user' as const,
      artwork: baseArt,
    },
  ];
  const curatedMixes = Array.from({ length: 8 }, (_, idx) => ({
    id: `daily-${idx}`,
    shelf: 'made-for' as const,
    kind: 'daily-mix' as const,
    title: `Daily Mix 0${idx + 1}`,
    shortNumber: `0${idx + 1}`,
    subtitle: 'Electronic, Chill',
    description: '',
    accentColor: '#f06078',
    accentTextColor: '#fcfcfc',
    surfaceColor: '#220b12',
    seedArtists: [],
    seedQueries: [],
    featuredArtists: [],
    refreshKey: `k-${idx}`,
    updatedLabel: 'Today',
    targetCount: 25,
    artwork: baseArt,
    tracks: [],
  }));

  // Empty history MUST return [] — never add random playlists or mixes
  assert.deepEqual(
    buildHomeRecentShortcuts([], playlists, curatedMixes, (m) => `https://cdn.example.com/${m.id}.jpg`, 8),
    []
  );

  // When only pl-1 (and a deleted playlist) were visited, return ONLY pl-1 (no backfill)
  const shortcuts = buildHomeRecentShortcuts(
    stored,
    playlists,
    curatedMixes,
    (m) => `https://cdn.example.com/${m.id}.jpg`,
    8
  );
  assert.equal(shortcuts.length, 1);
  assert.equal(shortcuts[0].id, 'pl-1');
  assert.equal(shortcuts[0].title, 'Night Drive Renamed');
  assert.equal(shortcuts[0].coverUrl, 'https://cdn.example.com/live-night.jpg');
  assert.equal(shortcuts[0].trackCount, 3);
  assert.equal(shortcuts.some((s) => s.id === 'pl-deleted'), false);
  assert.equal(shortcuts.some((s) => s.id === 'pl-2'), false);
  assert.equal(shortcuts.some((s) => s.id === 'daily-0'), false);

  // Recording a curated mix refreshes rich mixKind / shortNumber / accent metadata
  const withMix = recordRecentCollection(stored, {
    id: 'daily-0',
    kind: 'mix',
    title: 'Daily Mix 01',
    artwork: baseArt,
    playedAt: 500,
  });
  const mixShortcuts = buildHomeRecentShortcuts(
    withMix,
    playlists,
    curatedMixes,
    (m) => `https://cdn.example.com/${m.id}.jpg`,
    8
  );
  assert.equal(mixShortcuts.length, 2);
  assert.equal(mixShortcuts[0].id, 'daily-0');
  assert.equal(mixShortcuts[0].mixKind, 'daily-mix');
  assert.equal(mixShortcuts[0].shortNumber, '01');
  assert.equal(mixShortcuts[0].coverUrl, 'https://cdn.example.com/daily-0.jpg');
  assert.equal(formatRecentCollectionMeta(mixShortcuts[0]), 'Daily Mix · 25 songs');
  assert.equal(formatRecentCollectionMeta(mixShortcuts[1]), 'Playlist · 3 songs');
  assert.equal(
    formatRecentCollectionMeta({
      ...mixShortcuts[0],
      mixKind: 'release-radar',
    }),
    'New Releases'
  );
  assert.equal(
    formatRecentCollectionMeta({
      ...mixShortcuts[0],
      kind: 'album',
      title: 'After Hours',
      subtitle: 'The Weeknd',
    }),
    'Album · The Weeknd'
  );
});

test('buildForwardQueueIds queues strictly forward without wrapping earlier playlist tracks', () => {
  const ctx = [
    makeTrack({ id: 't1', title: 'One' }),
    makeTrack({ id: 't2', title: 'Two' }),
    makeTrack({ id: 't3', title: 'Three' }),
    makeTrack({ id: 't4', title: 'Four' }),
  ];

  // Clicking track 3 queues [t3, t4] — must NOT wrap around to [t1, t2]
  assert.deepEqual(buildForwardQueueIds(ctx, 't3'), ['t3', 't4']);
  // Upgraded replacement track swaps cleanly in-place
  assert.deepEqual(buildForwardQueueIds(ctx, 't2', 't2-full'), ['t2-full', 't3', 't4']);
  // Track outside context stays at head followed by context
  assert.deepEqual(buildForwardQueueIds(ctx, 't99'), ['t99', 't1', 't2', 't3', 't4']);
});

test('buildPlaylistTasteCentroid dampens dominant artists, extracts title vibe tokens, and detects intentional edits', () => {
  const playlistTracks = [
    makeTrack({ id: 's1', title: 'Night Phonk (Slowed + Reverb)', artist: 'Alpha', genre: 'Phonk', energy: 0.9, bpm: 130, year: 2024 }),
    makeTrack({ id: 's2', title: 'Drift Phonk (Slowed)', artist: 'Alpha', genre: 'Phonk', energy: 0.88, bpm: 132, year: 2024 }),
    makeTrack({ id: 's3', title: 'Shadow Run', artist: 'Alpha', genre: 'Phonk', energy: 0.85, bpm: 128, year: 2023 }),
    makeTrack({ id: 's4', title: 'Midnight Highway', artist: 'Beta', genre: 'Synthwave', energy: 0.72, bpm: 118, year: 2022 }),
  ];
  const centroid = buildPlaylistTasteCentroid(playlistTracks, 'Late Night Phonk Drive');

  assert.equal(centroid.allowsEdits, true);
  assert.ok(centroid.topVibeTokens.includes('phonk'));
  assert.ok(centroid.topVibeTokens.includes('late night'));
  assert.ok(centroid.sourceTrackIds.has('s1'));
  // Sub-linear dampening: 3 tracks from Alpha should weigh strictly less than 3× a single track
  const alphaW = centroid.artistWeights.get('alpha') ?? 0;
  const betaW = centroid.artistWeights.get('beta') ?? 0;
  assert.ok(alphaW > betaW);
  assert.ok(alphaW < betaW * 3);
  assert.ok(centroid.avgEnergy !== null && centroid.avgEnergy > 0.75);
});

test('rerankWithMMRAndDiversity excludes source playlist tracks, spaces artists, and adapts to early skips', () => {
  const source = [
    makeTrack({ id: 'src-1', title: 'Midnight Echo', artist: 'Nova', genre: 'Synthwave', energy: 0.7, bpm: 112, source: 'youtube' }),
    makeTrack({ id: 'src-2', title: 'Neon Rain', artist: 'Vex', genre: 'Synthwave', energy: 0.74, bpm: 115, source: 'youtube' }),
  ];
  const centroid = buildPlaylistTasteCentroid(source, 'Late Night Synthwave');

  const candidates = [
    // Duplicate of source by different id (same core key) — must be excluded
    makeTrack({ id: 'dup-src-1', title: 'Midnight Echo (Official Audio)', artist: 'Nova', genre: 'Synthwave', energy: 0.7, bpm: 112, source: 'youtube' }),
    // Same artist burst
    makeTrack({ id: 'c-peer-1', title: 'Starlight', artist: 'Solstice', genre: 'Synthwave', energy: 0.72, bpm: 114, source: 'youtube' }),
    makeTrack({ id: 'c-peer-2', title: 'Chrome Horizon', artist: 'Solstice', genre: 'Synthwave', energy: 0.73, bpm: 113, source: 'youtube' }),
    makeTrack({ id: 'c-peer-3', title: 'Pulse Wave', artist: 'Solstice', genre: 'Synthwave', energy: 0.71, bpm: 112, source: 'youtube' }),
    // Fresh related peer
    makeTrack({ id: 'c-kairo-1', title: 'Velvet Grid', artist: 'Kairo', genre: 'Synthwave', energy: 0.72, bpm: 116, source: 'youtube' }),
    // Unrelated genre preview
    makeTrack({ id: 'c-prev', title: 'Acoustic Porch', artist: 'Oak', genre: 'Folk', energy: 0.25, bpm: 80, source: 'deezer', isPreview: true }),
    // Artist we will early-skip
    makeTrack({ id: 'c-skip-1', title: 'Static Drift', artist: 'SkipMe', genre: 'Synthwave', energy: 0.73, bpm: 114, source: 'youtube' }),
    makeTrack({ id: 'c-skip-2', title: 'Static Drift 2', artist: 'SkipMe', genre: 'Synthwave', energy: 0.73, bpm: 114, source: 'youtube' }),
  ];

  const feedback = recordEarlySkipFeedback(createEmptySkipFeedback(), candidates[6]);
  const picks = rerankWithMMRAndDiversity(candidates, centroid, {
    relatedArtists: ['Solstice', 'Kairo'],
    skipFeedback: feedback,
    maxCount: 4,
    artistCooldown: 2,
    maxPerArtist: 2,
  });

  // Excluded source duplicate and skipped track ID
  assert.equal(picks.some((t) => t.id === 'dup-src-1'), false);
  assert.equal(picks.some((t) => t.id === 'c-skip-1'), false);
  // First two picks should be distinct artists (Solstice & Kairo, never two Solstice back-to-back)
  assert.notEqual(picks[0]?.artist, picks[1]?.artist);
  assert.ok(picks.some((t) => t.id === 'c-kairo-1'));
  // Penalized artist should not outrank matching fresh peer
  assert.notEqual(picks[0]?.artist, 'SkipMe');

  const contQueries = buildContinuationQueries(centroid, source[1], ['Solstice', 'Kairo'], 4);
  assert.ok(contQueries.length >= 2);
  assert.ok(contQueries[0].includes('Solstice'));

  const vibeQueries = buildEnhancedVibeQueries(source[0], ['Kairo'], 3);
  assert.ok(vibeQueries.length >= 2);
  assert.ok(vibeQueries.some((q) => q.includes('Kairo')));
});

test('sanitizeLabState, labStateToEq, and formatCutoffHz clamp safely and match presets', () => {
  const clamped = sanitizeLabState({
    speed: 4.5,
    preservesPitch: false,
    reverbMix: -0.5,
    filterCutoffHz: 100,
    bassDb: 14,
    midDb: -12,
    trebleDb: 9,
    presetId: 'custom-1',
  });
  assert.equal(clamped.speed, 1.5);
  assert.equal(clamped.preservesPitch, false);
  assert.equal(clamped.reverbMix, 0);
  assert.equal(clamped.filterCutoffHz, 800);
  assert.equal(clamped.bassDb, 6);
  assert.equal(clamped.midDb, -6);
  assert.equal(clamped.trebleDb, 6);

  const eq = labStateToEq(clamped);
  assert.deepEqual(eq, { enabled: true, preset: 'Custom', bassDb: 6, midDb: -6, trebleDb: 6 });

  for (const preset of LAB_PRESETS) {
    assert.ok(preset.state.bassDb >= -6 && preset.state.bassDb <= 6);
    assert.ok(preset.state.speed >= 0.65 && preset.state.speed <= 1.5);
  }

  assert.equal(formatCutoffHz(20000), 'Open');
  assert.equal(formatCutoffHz(3200), '3.2 kHz');
  assert.equal(formatCutoffHz(850), '850 Hz');
});

test('buildLabMix blends decks by ratio, removes duplicates, spaces artists, and shapes flow', () => {
  const deckA = [
    makeTrack({ id: 'a1', title: 'Dawn Drift', artist: 'Aria', durationSec: 180, energy: 0.25, bpm: 90 }),
    makeTrack({ id: 'a2', title: 'Solaris', artist: 'Aria', durationSec: 200, energy: 0.55, bpm: 110 }),
    makeTrack({ id: 'a3', title: 'Night Pulse', artist: 'Cinder', durationSec: 210, energy: 0.88, bpm: 128 }),
    makeTrack({ id: 'a4', title: 'Unplayable', artist: 'Ghost', playable: false, durationSec: 150, energy: 0.5 }),
  ];
  const deckB = [
    // Duplicate of a1 by core key — must be removed
    makeTrack({ id: 'b-dup', title: 'Dawn Drift (Official Video)', artist: 'Aria', durationSec: 180, energy: 0.25, bpm: 90 }),
    makeTrack({ id: 'b1', title: 'Velvet Rain', artist: 'Nova', durationSec: 190, energy: 0.35, bpm: 96 }),
    makeTrack({ id: 'b2', title: 'Chrome City', artist: 'Vex', durationSec: 195, energy: 0.72, bpm: 120 }),
    makeTrack({ id: 'b3', title: 'Hyperion', artist: 'Kairo', durationSec: 220, energy: 0.94, bpm: 136 }),
  ];

  // Empty decks
  const empty = buildLabMix([], [], { maxTracks: 10 });
  assert.equal(empty.items.length, 0);
  assert.equal(empty.avgBpm, null);

  // Alternating 50/50 blend without duplicates or unplayable songs
  const alt = buildLabMix(deckA, deckB, { ratioB: 0.5, maxTracks: 6, flowStyle: 'alternating', seed: 7 });
  assert.equal(alt.items.length, 6);
  assert.equal(alt.tracks.some((t) => t.id === 'a4'), false);
  assert.equal(alt.tracks.some((t) => t.id === 'b-dup'), false);
  assert.equal(alt.items.filter((i) => i.deck === 'A').length, 3);
  assert.equal(alt.items.filter((i) => i.deck === 'B').length, 3);
  assert.ok(alt.avgBpm !== null && alt.avgBpm > 90 && alt.avgBpm < 136);
  assert.ok(alt.totalDurationSec > 0);
  // First two items should come from distinct decks
  assert.notEqual(alt.items[0].deck, alt.items[1].deck);

  // Peak-energy rises monotonically
  const ramp = buildLabMix(deckA, deckB, { ratioB: 0.5, maxTracks: 6, flowStyle: 'peak-energy', seed: 3 });
  assert.ok((ramp.tracks[0].energy ?? 0) <= (ramp.tracks[ramp.tracks.length - 1].energy ?? 0));

  // Chill-fade descends
  const chill = buildLabMix(deckA, deckB, { ratioB: 0.5, maxTracks: 6, flowStyle: 'chill-fade', seed: 3 });
  assert.ok((chill.tracks[0].energy ?? 0) >= (chill.tracks[chill.tracks.length - 1].energy ?? 0));

  // Smooth arc and random fusion preserve valid track sets
  const arc = buildLabMix(deckA, deckB, { ratioB: 0.5, maxTracks: 6, flowStyle: 'smooth-arc', seed: 9 });
  assert.equal(arc.items.length, 6);
  const fusion = buildLabMix(deckA, deckB, { ratioB: 0.5, maxTracks: 6, flowStyle: 'random-fusion', seed: 9 });
  assert.equal(fusion.items.length, 6);

  // BPM Bridge maximizes transition smoothness and annotates per-pair transition hints
  const bridged = buildLabMix(deckA, deckB, { ratioB: 0.5, maxTracks: 6, flowStyle: 'bpm-bridge', seed: 5 });
  assert.equal(bridged.items.length, 6);
  assert.ok(bridged.transitionScore !== null && bridged.transitionScore >= 50);
  assert.equal(bridged.items[0].transitionFromPrev, undefined);
  assert.ok(bridged.items[1].transitionFromPrev !== undefined);
});

test('crossfader curves, BPM sync, sweep filter, and transition quality math stay accurate', () => {
  // Equal-power maintains constant total power (~1.0) at center (no -3dB dip)
  const centerEqPow = computeCrossfaderGains(0.5, 'equal-power');
  const power = centerEqPow.gainA ** 2 + centerEqPow.gainB ** 2;
  assert.ok(Math.abs(power - 1) < 0.01);
  assert.deepEqual(computeCrossfaderGains(0, 'equal-power'), { gainA: 1, gainB: 0 });
  assert.deepEqual(computeCrossfaderGains(1, 'equal-power'), { gainA: 0, gainB: 1 });
  assert.deepEqual(computeCrossfaderGains(0.5, 'linear'), { gainA: 0.5, gainB: 0.5 });
  assert.deepEqual(computeCrossfaderGains(0.5, 'sharp-cut'), { gainA: 1, gainB: 1 });

  // BPM sync matches direct & half/double-time relations cleanly
  assert.equal(computeBpmSyncRate(120, 126), 1.05);
  assert.equal(computeBpmSyncRate(70, 140), 1);
  assert.equal(computeBpmSyncRate(140, 72), 1.03);
  assert.equal(computeBpmSyncRate(80, 180), 1.13); // folds to 160 -> 180

  // Bipolar sweep filter maps cleanly
  const lpf = sweepValueToFilter(-1);
  assert.equal(lpf.type, 'lowpass');
  assert.ok(lpf.frequency <= 300);
  const flat = sweepValueToFilter(0);
  assert.equal(flat.frequency, 20000);
  const hpf = sweepValueToFilter(1);
  assert.equal(hpf.type, 'highpass');
  assert.ok(hpf.frequency >= 3000);
  assert.equal(formatSweepLabel(0), 'Flat');
  assert.equal(formatSweepLabel(-0.5), 'LPF 50%');
  assert.equal(formatSweepLabel(0.5), 'HPF 50%');

  // Transition quality favors matching BPM, energy, and genre
  const smoothA = makeTrack({ id: 't1', title: 'One', artist: 'A', bpm: 122, energy: 0.72, genre: 'House' });
  const smoothB = makeTrack({ id: 't2', title: 'Two', artist: 'B', bpm: 124, energy: 0.75, genre: 'House' });
  const clashC = makeTrack({ id: 't3', title: 'Three', artist: 'C', bpm: 84, energy: 0.2, genre: 'Ambient' });
  const qGood = computeTransitionQuality(smoothA, smoothB);
  const qJump = computeTransitionQuality(smoothA, clashC);
  assert.equal(qGood.label, 'Seamless');
  assert.ok(qGood.score > qJump.score);
  assert.equal(computeMixTransitionScore([smoothA, smoothB]), qGood.score);
});

test('Spotify URL parser supports /user/.../playlist/... and spotify.link short links', () => {
  const userPl = parseSpotifyUrl('https://open.spotify.com/user/alice123/playlist/37i9dQZF1DXcBWIGoYBM5M?si=xyz');
  assert.deepEqual(userPl, {
    kind: 'playlist',
    id: '37i9dQZF1DXcBWIGoYBM5M',
    canonicalUrl: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
  });

  const httpPl = parseSpotifyUrl('http://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(httpPl?.canonicalUrl, 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M');

  assert.equal(isSpotifyShortLink('https://spotify.link/abc123XYZ'), true);
  assert.equal(isSpotifyShortLink('spoti.fi/3abcXYZ'), true);
  assert.equal(isSpotifyShortLink('https://evil.example/spotify.link/abc'), false);
});

test('matchRowToCatalog handles stylized names, typos, Unicode scripts, Cover Me titles, and smart fallback', () => {
  assert.equal(foldStylizedText('A$AP Rocky & P!nk'), 'ASAP Rocky and Pink');
  assert.ok(computeDiceSimilarity('Hutari no Kimoti', 'Futari no Kimochi') > 0.65);

  const catalog: Track[] = [
    makeTrack({ id: 'asap', title: 'Praise The Lord', artist: 'ASAP Rocky', durationSec: 205, source: 'youtube', playable: true }),
    makeTrack({ id: 'coverme', title: 'Cover Me', artist: 'Bruce Springsteen', durationSec: 206, source: 'youtube', playable: true }),
    makeTrack({ id: 'jp', title: '夜に駆ける', artist: 'YOASOBI', durationSec: 261, source: 'youtube', playable: true }),
    makeTrack({ id: 'ar', title: 'تملي معاك', artist: 'Amr Diab', durationSec: 249, source: 'youtube', playable: true }),
    makeTrack({ id: 'ost', title: 'Futari no Kimochi', artist: 'Kaoru Wada', durationSec: 175, source: 'youtube', playable: true }),
    makeTrack({ id: 'mv-long', title: 'Long Intro Song', artist: 'Nova', durationSec: 280, source: 'youtube', playable: true }),
    makeTrack({ id: 'junk', title: 'Long Intro Song Piano Tutorial', artist: 'Teacher', durationSec: 280, source: 'youtube', playable: true }),
  ];

  // Stylized artist ($ -> s)
  const hitAsap = matchRowToCatalog(
    { trackName: 'Praise The Lord', artistNames: 'A$AP Rocky', albumName: 'Testing', durationMs: 205000 },
    catalog,
    { includeExtendedSources: true }
  );
  assert.equal(hitAsap.matchedTrack?.id, 'asap');

  // Song actually titled "Cover Me" must NOT be falsely rejected
  const hitCover = matchRowToCatalog(
    { trackName: 'Cover Me', artistNames: 'Bruce Springsteen', albumName: 'Born in the USA', durationMs: 206000 },
    catalog,
    { includeExtendedSources: true }
  );
  assert.equal(hitCover.matchedTrack?.id, 'coverme');

  // Japanese & Arabic titles stay intact
  const hitJp = matchRowToCatalog(
    { trackName: '夜に駆ける', artistNames: 'YOASOBI', albumName: 'The Book', durationMs: 261000 },
    catalog,
    { includeExtendedSources: true }
  );
  assert.equal(hitJp.matchedTrack?.id, 'jp');

  const hitAr = matchRowToCatalog(
    { trackName: 'تملي معاك', artistNames: 'Amr Diab', albumName: 'Tamally Maak', durationMs: 249000 },
    catalog,
    { includeExtendedSources: true }
  );
  assert.equal(hitAr.matchedTrack?.id, 'ar');

  // Romanization typo + misspelled artist resolves via duration + Dice similarity
  const hitOst = matchRowToCatalog(
    { trackName: 'Hutari no Kimoti', artistNames: 'Innuyasha OST', albumName: 'OST', durationMs: 175000 },
    catalog,
    { includeExtendedSources: true }
  );
  assert.equal(hitOst.matchedTrack?.id, 'ost');

  // YouTube music video with +80s intro still matches and never picks piano tutorial
  const hitMv = matchRowToCatalog(
    { trackName: 'Long Intro Song', artistNames: 'Nova', albumName: 'Single', durationMs: 200000 },
    catalog,
    { includeExtendedSources: true, allowBestPlayableFallback: true }
  );
  assert.equal(hitMv.matchedTrack?.id, 'mv-long');

  // Hard noise tutorial never matched even under fallback
  const noJunk = matchRowToCatalog(
    { trackName: 'Completely Unrelated Tune', artistNames: 'Nobody', albumName: 'X', durationMs: 180000 },
    catalog,
    { includeExtendedSources: true, allowBestPlayableFallback: true }
  );
  assert.equal(noJunk.matchedTrack, null);
});

test('computeLoopBounds and computeDeckCompatibility keep Live Decks safe and accurate', () => {
  const loop = computeLoopBounds(198, 8, 200);
  assert.deepEqual(loop, { startSec: 192, endSec: 200, lengthSec: 8 });
  assert.equal(computeLoopBounds(0, 0, 200), null);
  assert.equal(computeLoopBounds(0, 4, 0), null);

  assert.equal(computeDeckCompatibility(120, 1, 120, 1).status, 'locked');
  assert.equal(computeDeckCompatibility(70, 1, 140, 1).status, 'locked'); // half/double-time locked
  assert.equal(computeDeckCompatibility(120, 1, 124, 1).status, 'blend-ready');
  assert.equal(computeDeckCompatibility(100, 1, 128, 1).status, 'sync-needed');
  assert.equal(computeDeckCompatibility(null, 1, 128, 1).status, 'unknown');
});

test('labsMixer stereoWidth clamping and Auto-Mix queue, tempo sync, trigger, and fade curves', () => {
  assert.equal(sanitizeLabState({ stereoWidth: 3.5 }).stereoWidth, 1.5);
  assert.equal(sanitizeLabState({ stereoWidth: -1 }).stereoWidth, 0);
  assert.equal(sanitizeLabState({ stereoWidth: 1.24 }).stereoWidth, 1.24);

  const directStream = makeTrack({
    id: 'dm1',
    title: 'Club Pulse',
    artist: 'DJ Nova',
    playable: true,
    source: 'audius',
    streamUrl: 'https://cdn.example.com/1.mp3',
    bpm: 122,
    durationSec: 210,
  });
  const ytOnly = makeTrack({
    id: 'yt-only',
    title: 'Video Track',
    artist: 'Vid',
    playable: true,
    source: 'youtube',
    youtubeVideoId: 'abc123',
    streamUrl: undefined,
    blobUrl: undefined,
  });
  const nextCompatible = makeTrack({
    id: 'dm2',
    title: 'Afterglow',
    artist: 'Luna',
    playable: true,
    source: 'audius',
    streamUrl: 'https://cdn.example.com/2.mp3',
    bpm: 124,
    durationSec: 200,
  });
  const thirdTrack = makeTrack({
    id: 'dm3',
    title: 'Far Jump',
    artist: 'Orbit',
    playable: true,
    source: 'local',
    blobUrl: 'blob:http://localhost:3000/dm3',
    bpm: 88,
    durationSec: 180,
  });

  assert.equal(isDirectDeckTrack(directStream), true);
  assert.equal(isDirectDeckTrack(ytOnly), false);

  const smartQueue = buildAutoMixQueue([directStream, ytOnly, thirdTrack, nextCompatible], {
    smartOrder: true,
    startTrackId: directStream.id,
  });
  assert.equal(smartQueue.length, 3);
  assert.equal(smartQueue[0].id, 'dm1');
  assert.equal(smartQueue[1].id, 'dm2');

  // Auto-Mix tempo sync clamps safely within [0.92, 1.08]
  assert.equal(computeAutoMixRate(directStream, nextCompatible, 1), 1.02);
  assert.equal(computeAutoMixRate(directStream, thirdTrack, 1), 0.92);

  assert.equal(shouldTriggerAutoMix(200, 210, 12, false), true);
  assert.equal(shouldTriggerAutoMix(180, 210, 12, false), false);
  assert.equal(shouldTriggerAutoMix(200, 210, 12, true), false);

  // Smooth fade curve at start, midpoint, and end from Deck A -> Deck B
  const startFrame = computeAutoMixFrame(0, 'smooth-blend', 'A');
  assert.equal(startFrame.crossfaderPos, 0);
  assert.equal(startFrame.outgoingSweep, 0);

  const midBass = computeAutoMixFrame(0.55, 'bass-swap', 'A');
  assert.ok(midBass.crossfaderPos > 0.5);
  assert.ok(midBass.outgoingLowDb < 0);

  const endEcho = computeAutoMixFrame(1, 'echo-out', 'A');
  assert.equal(endEcho.crossfaderPos, 1);
  assert.ok(endEcho.outgoingEcho > 0);
  assert.ok(endEcho.outgoingReverb > 0);
});

test('single-track sharing builds clean short URLs, supports legacy queries, strips private local audio, and materializes safely', () => {
  const url = buildSharedTrackUrl('https://vesper.app/library?party=ABCD12#frag', 'vt_abcDEF12');
  assert.equal(url, 'https://vesper.app/t/vt_abcDEF12');
  assert.equal(extractSharedTrackIdFromPath('/t/vt_abcDEF12'), 'vt_abcDEF12');
  assert.equal(extractSharedTrackIdFromSearch('?sharedTrack=vt_abcDEF12'), 'vt_abcDEF12');
  assert.equal(extractSharedTrackIdFromLocation({ pathname: '/t/vt_abcDEF12', search: '' }), 'vt_abcDEF12');
  assert.equal(extractSharedTrackIdFromLocation({ pathname: '/', search: '?sharedTrack=vt_abcDEF12' }), 'vt_abcDEF12');
  assert.equal(extractSharedTrackIdFromInput(url), 'vt_abcDEF12');
  assert.equal(extractSharedTrackIdFromInput('https://vesper.app/?sharedTrack=vt_abcDEF12'), 'vt_abcDEF12');
  assert.equal(extractSharedTrackIdFromInput('vt_abcDEF12'), 'vt_abcDEF12');
  assert.equal(extractSharedTrackIdFromInput('bad-id'), null);

  const localTrack = makeTrack({
    id: 'loc-private',
    title: 'Voice Demo',
    artist: 'Studio Me',
    source: 'local',
    playable: true,
    blobUrl: 'blob:http://localhost:3000/secret',
    streamUrl: 'https://private.local/demo.mp3',
    durationSec: 165,
  });
  const localReq = trackToShareRequest(localTrack, 'Alex');
  assert.ok(localReq);
  assert.equal(localReq.sharedBy, 'Alex');
  // Local files must downgrade to metadata-only (never leak private blob/stream URLs)
  assert.equal(localReq.track.playable, false);
  assert.equal(localReq.track.source, 'imported');
  assert.equal(localReq.track.streamUrl, undefined);

  const streamTrack = makeTrack({
    id: 'aud-99',
    title: 'Neon Horizon',
    artist: 'Synth Club',
    source: 'audius',
    playable: true,
    streamUrl: 'https://discovery.audius.co/stream/99',
    durationSec: 214,
  });
  const streamReq = trackToShareRequest(streamTrack, 'Sam');
  assert.ok(streamReq);
  assert.ok(sanitizeSharedTrackInput(streamReq));

  const payload = sanitizeSharedTrackPayload({
    id: 'vt_trackXYZ9',
    createdAt: '2026-12-21T10:00:00.000Z',
    ...streamReq,
  });
  assert.ok(payload);

  const firstMat = materializeSharedTrack(payload, []);
  assert.equal(firstMat.isNew, true);
  assert.equal(firstMat.track.id, 'aud-99');
  assert.equal(firstMat.track.playable, true);

  const secondMat = materializeSharedTrack(payload, [firstMat.track]);
  assert.equal(secondMat.isNew, false);
  assert.equal(secondMat.track.id, 'aud-99');
});

test('resolveWebAudioStreamUrl proxies CORS-restricted CDNs and keeps local/blob/API URLs direct', () => {
  assert.equal(
    resolveWebAudioStreamUrl('blob:http://localhost:3000/abc-123'),
    'blob:http://localhost:3000/abc-123'
  );
  assert.equal(
    resolveWebAudioStreamUrl('/api/jamendo/stream/1932670'),
    '/api/jamendo/stream/1932670'
  );
  assert.equal(
    resolveWebAudioStreamUrl('https://prod-1.storage.jamendo.com/?trackid=1932670&format=mp32'),
    '/api/audio/stream?url=https%3A%2F%2Fprod-1.storage.jamendo.com%2F%3Ftrackid%3D1932670%26format%3Dmp32'
  );
  assert.equal(
    resolveWebAudioStreamUrl('https://audius-nodes.com/v1/tracks/1/stream'),
    'https://audius-nodes.com/v1/tracks/1/stream'
  );
  assert.equal(
    buildProxiedStreamUrl('https://audius-nodes.com/v1/tracks/1/stream'),
    '/api/audio/stream?url=https%3A%2F%2Faudius-nodes.com%2Fv1%2Ftracks%2F1%2Fstream'
  );
});

test('getEffectiveAutoMixFadeSec scales safely on short previews and preserves stereoWidth in custom presets', () => {
  assert.equal(getEffectiveAutoMixFadeSec(210, 12), 12);
  assert.equal(getEffectiveAutoMixFadeSec(30, 16), 10.5);
  assert.equal(getEffectiveAutoMixFadeSec(10, 12), 4);

  const origWindow = (globalThis as { window?: unknown }).window;
  const store = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
    },
  };

  try {
    saveCustomLabPresets([
      {
        id: 'custom-wide',
        name: 'Wide Hall',
        description: 'Custom test preset',
        isCustom: true,
        state: {
          speed: 1.0,
          preservesPitch: true,
          reverbMix: 0.4,
          filterCutoffHz: 20000,
          filterSweep: 0,
          delayMix: 0.1,
          delayTimeMs: 280,
          delayFeedback: 0.35,
          warmth: 0.2,
          stereoWidth: 1.35,
          bassDb: 2,
          midDb: 0,
          trebleDb: 1,
        },
      },
    ]);
    const loaded = loadCustomLabPresets();
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].state.stereoWidth, 1.35);
  } finally {
    (globalThis as { window?: unknown }).window = origWindow;
  }
});

test('artwork candidate chain and proxy URL builder build resilient URLs', () => {
  const proxyUrl = buildArtworkProxyUrl('https://archive.org/download/cover.jpg', 0);
  assert.equal(proxyUrl, '/api/artwork/proxy?url=https%3A%2F%2Farchive.org%2Fdownload%2Fcover.jpg');

  const proxyWithNonce = buildArtworkProxyUrl('https://archive.org/download/cover.jpg', 2);
  assert.equal(
    proxyWithNonce,
    '/api/artwork/proxy?url=https%3A%2F%2Farchive.org%2Fdownload%2Fcover.jpg&_vr=2'
  );

  const chain = buildArtworkCandidateChain(
    'https://i.ytimg.com/vi/abc123XYZ/hqdefault.jpg',
    544,
    'https://coverartarchive.org/release/123/front.jpg',
    0
  );
  assert.ok(chain.length >= 3);
  assert.ok(chain[0].includes('hqdefault.jpg'));
  assert.ok(chain.some((u) => u.includes('maxresdefault.jpg')));
  assert.ok(chain.some((u) => u.includes('coverartarchive.org')));

  const trackNeedingCover = makeTrack({
    id: 't-cover',
    title: 'Habibi',
    artist: 'Ricky Rich',
    source: 'imported',
    artwork: {
      palette: ['#000', '#111', '#222'],
      motif: 'rings',
    },
  });
  assert.equal(trackNeedsOfficialCover(trackNeedingCover), true);
});

test('playbackSession round-trips track, timestamp, queue, strips blobs/offline flags, and keeps Jamendo metadata-only', () => {
  const localWithBlob = makeTrack({
    id: 'loc-session',
    title: 'Midnight Drive',
    artist: 'Vesper Test',
    durationSec: 210,
    source: 'local',
    blobUrl: 'blob:https://example.test/temp-audio',
    offlineCached: true,
    offlineSizeBytes: 5_000_000,
    offlineSavedAt: '2026-01-01T00:00:00.000Z',
    streamUrl: 'javascript:alert(1)',
  });
  const jamendoTrack = makeTrack({
    id: 'jam-session',
    title: 'Open Road',
    artist: 'CC Artist',
    durationSec: 185,
    source: 'jamendo',
    streamUrl: 'https://prod-1.storage.jamendo.com/?trackid=123',
    artwork: {
      palette: ['#101018', '#D01840', '#F06078'],
      motif: 'waves',
      imageUrl: 'https://usercontent.jamendo.com/cover.jpg',
    },
  });
  const ytTrack = makeTrack({
    id: 'yt-session',
    title: 'Neon City',
    artist: 'Synth Wave',
    durationSec: 240,
    source: 'youtube',
    youtubeVideoId: 'dQw4w9WgXcQ',
  });

  const sanitizedLocal = sanitizeSessionTrack(localWithBlob);
  assert.ok(sanitizedLocal);
  assert.equal(sanitizedLocal.blobUrl, undefined);
  assert.equal(sanitizedLocal.offlineCached, undefined);
  assert.equal(sanitizedLocal.offlineSizeBytes, undefined);
  assert.equal(sanitizedLocal.offlineSavedAt, undefined);
  assert.equal(sanitizedLocal.streamUrl, undefined);

  const sanitizedJamendo = sanitizeSessionTrack(jamendoTrack);
  assert.ok(sanitizedJamendo);
  assert.equal(sanitizedJamendo.streamUrl, 'https://prod-1.storage.jamendo.com/?trackid=123');
  assert.equal(sanitizedJamendo.offlineCached, undefined);

  const trackById = new Map<string, Track>([
    [localWithBlob.id, localWithBlob],
    [jamendoTrack.id, jamendoTrack],
    [ytTrack.id, ytTrack],
  ]);

  const snapshot = buildPlaybackSessionSnapshot({
    currentTrackId: ytTrack.id,
    currentTimeSec: 999,
    queueIds: [ytTrack.id, jamendoTrack.id, ytTrack.id, localWithBlob.id],
    queueContextLabel: 'Late Night Mix',
    continuationState: { startTrackId: ytTrack.id, label: 'Autoplay' },
    activeCollectionKey: 'playlist:pl-1',
    trackById,
  });

  assert.ok(snapshot);
  assert.equal(snapshot.currentTrackId, ytTrack.id);
  assert.equal(snapshot.currentTimeSec, 240);
  assert.deepEqual(snapshot.queueIds, [ytTrack.id, jamendoTrack.id, localWithBlob.id]);
  assert.equal(snapshot.queueContextLabel, 'Late Night Mix');
  assert.equal(snapshot.activeCollectionKey, 'playlist:pl-1');
  assert.equal(snapshot.tracks.length, 3);

  const origWindow = (globalThis as { window?: unknown }).window;
  const store = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
  };
  try {
    savePlaybackSession({
      currentTrackId: ytTrack.id,
      currentTimeSec: 84.36,
      queueIds: [ytTrack.id, jamendoTrack.id],
      queueContextLabel: 'Search Results',
      continuationState: { startTrackId: ytTrack.id, label: null },
      activeCollectionKey: null,
      trackById,
    });
    const loaded = loadPlaybackSession();
    assert.ok(loaded);
    assert.equal(loaded.currentTrackId, ytTrack.id);
    assert.equal(loaded.currentTimeSec, 84.4);
    assert.deepEqual(loaded.queueIds, [ytTrack.id, jamendoTrack.id]);
    assert.equal(loaded.queueContextLabel, 'Search Results');
    assert.equal(loaded.tracks.length, 2);
    assert.ok(store.has(PLAYBACK_SESSION_KEY));

    assert.equal(parsePlaybackSession('{bad-json'), null);
    assert.equal(parsePlaybackSession(JSON.stringify({ currentTrackId: null, queueIds: [] })), null);

    clearPlaybackSession();
    assert.equal(loadPlaybackSession(), null);
  } finally {
    (globalThis as { window?: unknown }).window = origWindow;
  }
});

test('artworkCandidates detects YouTube 120x90 placeholders, skips known-bad URLs, prefers hqdefault, and handles Google =sN fallback', () => {
  clearArtworkFailureCache();
  try {
    const maxRes = 'https://i.ytimg.com/vi/xyz987ABC/maxresdefault.jpg';
    const proxiedMaxRes = buildArtworkProxyUrl(maxRes, 0);

    // 120x90 maxresdefault is YouTube's gray placeholder
    assert.equal(isYouTubePlaceholderImage(maxRes, 120, 90), true);
    assert.equal(isYouTubePlaceholderImage(proxiedMaxRes, 120, 90), true);
    assert.equal(isYouTubePlaceholderImage(maxRes, 1280, 720), false);
    assert.equal(
      isYouTubePlaceholderImage('https://i.ytimg.com/vi/xyz987ABC/hqdefault.jpg', 120, 90),
      false
    );

    // Before failure, maxresdefault comes first, then crisp hqdefault before mqdefault
    const initialChain = buildArtworkCandidateChain(maxRes, 544, undefined, 0);
    const maxIdx = initialChain.indexOf(maxRes);
    const hqIdx = initialChain.findIndex((u) => u.includes('/hqdefault.jpg'));
    const mqIdx = initialChain.findIndex((u) => u.includes('/mqdefault.jpg'));
    assert.ok(maxIdx >= 0);
    assert.ok(hqIdx > maxIdx);
    assert.ok(mqIdx > hqIdx);

    // After marking maxresdefault as a broken/placeholder URL, future builds skip it cleanly
    markArtworkUrlFailed(proxiedMaxRes);
    assert.equal(isArtworkUrlKnownBad(maxRes), true);
    const skippedChain = buildArtworkCandidateChain(maxRes, 544, undefined, 0);
    assert.equal(skippedChain.some((u) => u.includes('maxresdefault.jpg')), false);
    assert.ok(skippedChain[0].includes('hqdefault.jpg'));

    // Google CDN =s96 profile/cover URL gets a canonical =s250 fallback (direct + proxied)
    const googleChain = buildArtworkCandidateChain(
      'https://lh3.googleusercontent.com/a/test-photo=s96-c',
      544,
      undefined,
      0
    );
    assert.ok(googleChain.some((u) => u.includes('=s250-c')));
    assert.ok(googleChain.some((u) => u.includes(encodeURIComponent('=s250-c'))));

    // Proxy nonce replacement prevents duplicate _vr= parameters on repeated retries
    const onceNonce = buildArtworkProxyUrl('https://archive.org/download/a.jpg', 1);
    assert.equal(buildArtworkProxyUrl(onceNonce, 2), '/api/artwork/proxy?url=https%3A%2F%2Farchive.org%2Fdownload%2Fa.jpg&_vr=2');

    // reloadNonce > 0 bypasses cached transient failures; reliable CDNs stay direct-first
    // with a cache-busted proxy fallback, while CORS-prone hosts stay proxy-first.
    const flaky = 'https://cdn-images.dzcdn.net/images/cover/abc/500x500-000000-80-0-0.jpg';
    markArtworkUrlFailed(flaky, { permanent: false });
    const reloadedChain = buildArtworkCandidateChain(flaky, 544, undefined, 2);
    assert.equal(reloadedChain[0], flaky);
    assert.ok(reloadedChain.some((u) => u.startsWith('/api/artwork/proxy?') && u.includes('&_vr=2')));

    const corsProneChain = buildArtworkCandidateChain('https://archive.org/download/cover.jpg', 544, undefined, 2);
    assert.ok(corsProneChain[0].startsWith('/api/artwork/proxy?'));
    assert.ok(corsProneChain[0].includes('&_vr=2'));

    // Permanent placeholder flag still marks URL bad immediately
    markArtworkUrlFailed('https://i.ytimg.com/vi/permBad/maxresdefault.jpg', { permanent: true });
    assert.equal(isArtworkUrlKnownBad('https://i.ytimg.com/vi/permBad/maxresdefault.jpg'), true);

    // Canonical 3-bucket sizing (250 / 500 / 1000) maximizes shared HTTP & SW cache hits
    assert.equal(
      upgradeArtworkUrl('https://is1-ssl.mzstatic.com/image/thumb/Music/100x100bb.jpg', 160),
      'https://is1-ssl.mzstatic.com/image/thumb/Music/250x250bb.jpg'
    );
    assert.equal(
      upgradeArtworkUrl('https://is1-ssl.mzstatic.com/image/thumb/Music/100x100bb.jpg', 544),
      'https://is1-ssl.mzstatic.com/image/thumb/Music/500x500bb.jpg'
    );
    assert.equal(
      upgradeArtworkUrl('https://is1-ssl.mzstatic.com/image/thumb/Music/100x100bb.jpg', 1200),
      'https://is1-ssl.mzstatic.com/image/thumb/Music/1000x1000bb.jpg'
    );

    // Shared in-memory loaded URL registry eliminates blank remount flashes
    clearArtworkLoadedCache();
    assert.equal(isArtworkUrlLoaded(flaky), false);
    markArtworkUrlLoaded(flaky);
    assert.equal(isArtworkUrlLoaded(flaky), true);
    clearArtworkLoadedCache();
    assert.equal(isArtworkUrlLoaded(flaky), false);
  } finally {
    clearArtworkFailureCache();
    clearArtworkLoadedCache();
  }
});

test('computeTapTempoBpm calculates steady tempo, discards long gaps, and clamps range', () => {
  assert.equal(computeTapTempoBpm([]), null);
  assert.equal(computeTapTempoBpm([1000]), null);
  // 500ms apart => 120 BPM
  assert.equal(computeTapTempoBpm([0, 500, 1000, 1500, 2000]), 120);
  // Discards >2.5s pause between taps
  assert.equal(computeTapTempoBpm([0, 600, 5000, 5600, 6200]), 100);
  // Clamps very fast / very slow intervals
  assert.equal(computeTapTempoBpm([0, 255, 510]), 220);
  assert.equal(computeTapTempoBpm([0, 2000, 4000]), 50);
});

test('buildCuratedHomeShelves scales More Like Artist shelves from 0 to 3 and upgrades mix constraints', () => {
  const mkTrack = (
    id: string,
    title: string,
    artist: string,
    genre: string,
    year: number,
    overrides: Partial<{ source: 'audius' | 'deezer' | 'local' }> = {}
  ): Parameters<typeof buildCuratedHomeShelves>[0]['tracks'][number] => ({
    id,
    title,
    artist,
    album: `${artist} Tape`,
    genre,
    year,
    durationSec: 180,
    playable: true,
    formatLabel: 'MP3',
    plays: 0,
    addedAt: new Date(Date.now() - 86400_000).toISOString(),
    source: overrides.source ?? 'audius',
    streamUrl: `https://example.com/${id}.mp3`,
    artwork: { motif: 'waves', palette: ['#D01840', '#F06078', '#111116'] },
  });

  const baseTracks = [
    mkTrack('a1', 'Night Run', 'Alpha', 'Hip-Hop', 2025),
    mkTrack('a2', 'Red Lights', 'Alpha', 'Hip-Hop', 2024),
    mkTrack('b1', 'Neon Wave', 'Beta', 'Hip-Hop', 2025),
    mkTrack('b2', 'Deep Echo', 'Beta', 'Hip-Hop', 2023),
    mkTrack('c1', 'Chrome Heart', 'Gamma', 'Hip-Hop', 2026),
    mkTrack('c2', 'Static Sky', 'Gamma', 'Hip-Hop', 2022),
    mkTrack('d1', 'Street Glow', 'Delta', 'Hip-Hop', 2025),
    mkTrack('e1', 'Low Drift', 'Epsilon', 'Hip-Hop', 2024),
    mkTrack('f1', 'Velvet Smoke', 'Zeta', 'Hip-Hop', 2026),
  ];

  // 0 shelves when there is no personal listening history
  const emptyShelves = buildCuratedHomeShelves({
    tracks: baseTracks,
    playlists: [],
    likedTrackIds: new Set(),
    recentIds: [],
    playCounts: {},
    followedArtists: [],
    personalizedArtists: [],
  });
  assert.equal(emptyShelves.moreLikeArtists.length, 0);

  // 1 shelf when only 1 artist has real listening affinity
  const oneShelves = buildCuratedHomeShelves({
    tracks: baseTracks,
    playlists: [],
    likedTrackIds: new Set(['a1', 'a2']),
    recentIds: ['a1'],
    playCounts: { a1: 8, a2: 5 },
    followedArtists: [],
    personalizedArtists: ['Alpha'],
  });
  assert.equal(oneShelves.moreLikeArtists.length, 1);
  assert.equal(oneShelves.moreLikeArtists[0].artistName, 'Alpha');

  // Verify mixed rail item kinds & seed artist excluded from track/artist picks
  const items = oneShelves.moreLikeArtists[0].items;
  assert.ok(items.some((i) => i.kind === 'track'));
  assert.ok(items.some((i) => i.kind === 'radio'));
  assert.ok(items.some((i) => i.kind === 'mix'));
  assert.ok(items.some((i) => i.kind === 'artist'));
  for (const item of items) {
    if (item.kind === 'track') {
      assert.notEqual(item.track.artist.toLowerCase(), 'alpha');
    }
    if (item.kind === 'artist') {
      assert.notEqual(item.artistName.toLowerCase(), 'alpha');
    }
  }

  // 2 shelves when 2 strong artists exist
  const twoShelves = buildCuratedHomeShelves({
    tracks: baseTracks,
    playlists: [],
    likedTrackIds: new Set(['a1', 'b1']),
    recentIds: ['a1', 'b1'],
    playCounts: { a1: 10, b1: 8 },
    followedArtists: [],
    personalizedArtists: ['Alpha', 'Beta'],
  });
  assert.equal(twoShelves.moreLikeArtists.length, 2);

  // 3 shelves when 3+ strong artists exist (capped at 3)
  const threeShelves = buildCuratedHomeShelves({
    tracks: baseTracks,
    playlists: [],
    likedTrackIds: new Set(['a1', 'b1', 'c1', 'd1']),
    recentIds: ['a1', 'b1', 'c1', 'd1'],
    playCounts: { a1: 12, b1: 10, c1: 8, d1: 6 },
    followedArtists: ['Alpha', 'Beta', 'Gamma'],
    personalizedArtists: ['Alpha', 'Beta', 'Gamma', 'Delta'],
  });
  assert.equal(threeShelves.moreLikeArtists.length, 3);

  // Discover Weekly, Release Radar, and Daily Mix constraints
  const discoverWeekly = threeShelves.madeFor.find((m) => m.id === 'discover-weekly');
  const releaseRadar = threeShelves.madeFor.find((m) => m.id === 'release-radar');
  const dailyMixes = threeShelves.madeFor.filter((m) => m.id.startsWith('daily-mix-'));

  assert.ok(discoverWeekly);
  assert.equal(discoverWeekly.maxTotalPerArtist, 2);
  assert.ok(releaseRadar);
  assert.equal(releaseRadar.preserveOrder, true);
  assert.ok(dailyMixes.length >= 1);
  for (const dm of dailyMixes) {
    assert.equal(dm.maxTotalPerArtist, 6);
  }
});

test('pickDiverseAnchorSeeds picks tail plus distinct-artist core centroid track', () => {
  const plTracks = [
    makeTrack({ id: 'p1', title: 'Core One', artist: 'Alpha', genre: 'Synthwave', source: 'youtube', youtubeVideoId: 'vid1', playable: true }),
    makeTrack({ id: 'p2', title: 'Core Two', artist: 'Alpha', genre: 'Synthwave', source: 'youtube', youtubeVideoId: 'vid2', playable: true }),
    makeTrack({ id: 'p3', title: 'Core Peer', artist: 'Beta', genre: 'Synthwave', source: 'youtube', youtubeVideoId: 'vid3', playable: true }),
    makeTrack({ id: 'p4', title: 'Outlier Tail', artist: 'Jazz Trio', genre: 'Jazz', source: 'youtube', youtubeVideoId: 'vid4', playable: true }),
  ];

  const centroid = buildPlaylistTasteCentroid(plTracks, 'Synthwave Night');
  const seeds = pickDiverseAnchorSeeds(plTracks, plTracks[3], centroid, 2);
  assert.equal(seeds.length, 2);
  assert.equal(seeds[0].id, 'p4');
  assert.equal(seeds[1].artist, 'Alpha');
});

test('scoreCandidateForCentroid rewards multi-source consensus and penalizes zero-affinity drift', () => {
  const seed = [
    makeTrack({ id: 's1', title: 'Night Drive', artist: 'Kavinsky', genre: 'Synthwave', bpm: 118, energy: 0.6, source: 'youtube', playable: true }),
    makeTrack({ id: 's2', title: 'Neon Pulse', artist: 'Timecop1983', genre: 'Synthwave', bpm: 116, energy: 0.58, source: 'youtube', playable: true }),
  ];
  const centroid = buildPlaylistTasteCentroid(seed, 'Late Night Synth');

  const aligned = makeTrack({ id: 'c1', title: 'Laser Grid', artist: 'Carpenter Brut', genre: 'Synthwave', bpm: 120, energy: 0.62, source: 'youtube', playable: true });
  const offVibe = makeTrack({ id: 'c2', title: 'Banjo Barn', artist: 'Totally Random', genre: 'Country', bpm: 170, energy: 0.95, source: 'youtube', playable: true });

  const baseAligned = scoreCandidateForCentroid(aligned, centroid);
  const consensusAligned = scoreCandidateForCentroid(aligned, centroid, { consensusCount: 3 });
  const offVibeScore = scoreCandidateForCentroid(offVibe, centroid);

  assert.ok(Math.abs((consensusAligned - baseAligned) - 28) < 1e-9);
  assert.ok(baseAligned > offVibeScore + 40);
  // Off-vibe track with zero similarity hits receives the anti-drift penalty (-22)
  assert.ok(offVibeScore < 26);
});

test('buildPlaylistTasteCentroid and rerankWithMMRAndDiversity adapt on early skips and smooth transitions', () => {
  const sourceTracks = [
    makeTrack({ id: 't1', title: 'Track 1', artist: 'Artist A', genre: 'Electronic', bpm: 120, energy: 0.6, source: 'youtube', playable: true }),
    makeTrack({ id: 't2', title: 'Track 2', artist: 'Artist A', genre: 'Electronic', bpm: 122, energy: 0.62, source: 'youtube', playable: true }),
    makeTrack({ id: 't3', title: 'Track 3', artist: 'Artist B', genre: 'Electronic', bpm: 124, energy: 0.64, source: 'youtube', playable: true }),
    makeTrack({ id: 't4', title: 'Track 4', artist: 'Artist C', genre: 'Rock', bpm: 145, energy: 0.9, source: 'youtube', playable: true }),
  ];

  // Without early skips, recency/anchor gently boosts the closing Rock track
  const normalCentroid = buildPlaylistTasteCentroid(sourceTracks, 'Mix', { anchorTrack: sourceTracks[3] });
  const skipState = recordEarlySkipFeedback(
    createEmptySkipFeedback(),
    makeTrack({ id: 'sk1', title: 'Skipped', artist: 'Artist C', genre: 'Rock', source: 'youtube', playable: true })
  );
  const snappedCentroid = buildPlaylistTasteCentroid(sourceTracks, 'Mix', {
    anchorTrack: sourceTracks[3],
    skipFeedback: skipState,
  });
  assert.ok((snappedCentroid.genreWeights.get('electronic') ?? 0) > (normalCentroid.genreWeights.get('electronic') ?? 0));

  // Artist cooldown enforcement with early skips (widens cooldown to >= 3)
  const anchor = makeTrack({ id: 'anc', title: 'Anchor', artist: 'Seed', genre: 'Electronic', bpm: 120, energy: 0.6, source: 'youtube', playable: true });
  const candidates = [
    makeTrack({ id: 'x1', title: 'Smooth 1', artist: 'Peer 1', genre: 'Electronic', bpm: 122, energy: 0.62, source: 'youtube', playable: true }),
    makeTrack({ id: 'x2', title: 'Smooth 2', artist: 'Peer 1', genre: 'Electronic', bpm: 121, energy: 0.61, source: 'youtube', playable: true }),
    makeTrack({ id: 'x3', title: 'Smooth 3', artist: 'Peer 2', genre: 'Electronic', bpm: 123, energy: 0.63, source: 'youtube', playable: true }),
    makeTrack({ id: 'x4', title: 'Smooth 4', artist: 'Peer 3', genre: 'Electronic', bpm: 119, energy: 0.59, source: 'youtube', playable: true }),
    makeTrack({ id: 'x5', title: 'Jarring', artist: 'Peer 4', genre: 'Electronic', bpm: 175, energy: 0.1, source: 'youtube', playable: true }),
  ];
  const consensus = new Map<string, number>([['x1', 3]]);
  const ranked = rerankWithMMRAndDiversity(candidates, snappedCentroid, {
    anchorTrack: anchor,
    automixConsensusMap: consensus,
    skipFeedback: skipState,
    maxCount: 4,
  });
  assert.equal(ranked[0].id, 'x1');
  // Smooth tracks (x3, x4) rank ahead of jarring x5, and Peer 1 stays in cooldown for 3 steps
  assert.notEqual(ranked[1].artist, 'Peer 1');
  assert.notEqual(ranked[2].artist, 'Peer 1');
  assert.notEqual(ranked[3].artist, 'Peer 1');
  assert.equal(ranked[3].id, 'x5');
});

test('miniPlayer helpers clamp inside viewport, pin opposite edge on resize, and scale lyrics tiers', () => {
  const def = getDefaultMiniPlayerState(1280, 800);
  assert.ok(def.x >= 12);
  assert.ok(def.y >= 12);
  assert.equal(def.tab, 'lyrics');

  // Clamps out-of-bounds positions & extreme sizes safely
  const clamped = clampMiniPlayerRect({ x: -200, y: 9999, width: 9999, height: 100 }, 1280, 800);
  assert.equal(clamped.x, 12);
  assert.equal(clamped.width, MAX_MINI_WIDTH);
  assert.equal(clamped.height, MIN_MINI_HEIGHT);
  assert.equal(clamped.y, 800 - MIN_MINI_HEIGHT - 12);

  // Resizing from West edge pins the East edge firmly
  const start = { x: 400, y: 120, width: 340, height: 500 };
  const resizedW = computeResizedMiniPlayerRect(start, 'w', -60, 0, 1280, 800);
  assert.equal(resizedW.x + resizedW.width, start.x + start.width);
  assert.equal(resizedW.width, 400);

  // Resizing from North-West corner clamps to minimum without pushing past East/South anchor
  const shrunkNW = computeResizedMiniPlayerRect(start, 'nw', 500, 500, 1280, 800);
  assert.equal(shrunkNW.width, MIN_MINI_WIDTH);
  assert.equal(shrunkNW.height, MIN_MINI_HEIGHT);
  assert.equal(shrunkNW.x + shrunkNW.width, start.x + start.width);
  assert.equal(shrunkNW.y + shrunkNW.height, start.y + start.height);

  // Resizing from South-East corner caps cleanly at MAX bounds
  const grownSE = computeResizedMiniPlayerRect({ x: 100, y: 50, width: 340, height: 500 }, 'se', 800, 800, 1440, 1000);
  assert.equal(grownSE.width, MAX_MINI_WIDTH);
  assert.equal(grownSE.height, MAX_MINI_HEIGHT);
  assert.equal(grownSE.x, 100);
  assert.equal(grownSE.y, 50);

  // Adaptive lyrics scaling tiers
  assert.equal(getMiniPlayerLyricScale(280, 400), 'compact');
  assert.equal(getMiniPlayerLyricScale(344, 540), 'regular');
  assert.equal(getMiniPlayerLyricScale(460, 560), 'expanded');
});

test('theme helpers normalize modes and accents, look up palettes, and apply/remove Glassy CSS variables', () => {
  assert.equal(DEFAULT_THEME_MODE, 'obsidian');
  assert.equal(DEFAULT_GLASS_ACCENT, 'ice');

  assert.equal(normalizeThemeMode('glassy'), 'glassy');
  assert.equal(normalizeThemeMode('black'), 'black');
  assert.equal(normalizeThemeMode('obsidian'), 'obsidian');
  assert.equal(normalizeThemeMode('neon'), 'obsidian');
  assert.equal(normalizeThemeMode(undefined), 'obsidian');

  for (const opt of GLASS_ACCENT_OPTIONS) {
    assert.equal(normalizeGlassAccent(opt.id), opt.id);
    assert.equal(getGlassAccentOption(opt.id).label, opt.label);
  }
  assert.equal(normalizeGlassAccent('crimson'), 'ice');
  assert.equal(normalizeGlassAccent(null), 'ice');
  assert.equal(getGlassAccentOption('unknown' as never).id, 'ice');

  const props = new Map<string, string>();
  const dataset: Record<string, string> = {};
  const fakeDoc = {
    documentElement: {
      dataset,
      style: {
        setProperty: (k: string, v: string) => props.set(k, v),
        removeProperty: (k: string) => props.delete(k),
      },
    },
  } as unknown as Document;

  // Applying Glassy sets dataset + all 5 CSS custom properties
  applyThemeToDocument('glassy', 'violet', fakeDoc);
  assert.equal(dataset.theme, 'glassy');
  assert.equal(dataset.glassAccent, 'violet');
  assert.equal(props.get('--vesper-glass-accent'), '#B18CFF');
  assert.equal(props.get('--vesper-glass-accent-soft'), '#D4C2FF');
  assert.equal(props.get('--vesper-glass-accent-deep'), '#6D3CE0');
  assert.equal(props.get('--vesper-glass-rgb'), '177, 140, 255');
  assert.equal(props.get('--vesper-glass-secondary-rgb'), '96, 165, 250');

  // Switching to Pure Black sets dataset=black and removes Glassy custom properties
  applyThemeToDocument('black', 'violet', fakeDoc);
  assert.equal(dataset.theme, 'black');
  assert.equal(props.size, 0);

  // Switching back to Obsidian clears all Glassy CSS custom properties cleanly
  applyThemeToDocument('obsidian', 'emerald', fakeDoc);
  assert.equal(dataset.theme, 'obsidian');
  assert.equal(dataset.glassAccent, 'emerald');
  assert.equal(props.size, 0);

  // Null document is a safe no-op
  applyThemeToDocument('glassy', 'amber', null);

  // Mini Player theme normalization & option lookup
  assert.equal(DEFAULT_MINI_PLAYER_THEME, 'obsidian');
  for (const opt of MINI_PLAYER_THEME_OPTIONS) {
    assert.equal(normalizeMiniPlayerTheme(opt.id), opt.id);
    assert.equal(getMiniPlayerThemeOption(opt.id).label, opt.label);
  }
  assert.equal(normalizeMiniPlayerTheme('opaque'), 'obsidian');
  assert.equal(normalizeMiniPlayerTheme(undefined), 'obsidian');
  assert.equal(getMiniPlayerThemeOption('unknown' as never).id, 'obsidian');
});

test('getActiveLyricProgress and getInstrumentalGapInfo track vocal fill and intro/interlude cues', () => {
  const lines = [
    { timeSec: 8, text: 'First line' },
    { timeSec: 12, text: 'Second line' },
    { timeSec: 26, text: 'After solo break' },
  ];

  // Intro cue before first vocal line
  const intro = getInstrumentalGapInfo(lines, 4);
  assert.ok(intro);
  assert.equal(intro.kind, 'intro');
  assert.equal(intro.remainingSec, 4);
  assert.equal(intro.progress, 0.5);

  // Active lyric progress mid-line
  assert.equal(getActiveLyricProgress(lines, -1, 4, 40), null);
  const mid = getActiveLyricProgress(lines, 0, 10, 40);
  assert.ok(mid);
  assert.equal(mid.lineDurationSec, 4);
  assert.equal(mid.progress, 0.5);

  // No interlude immediately after cue starts, but activates >= 4.2s into a >= 8s gap
  assert.equal(getInstrumentalGapInfo(lines, 14), null);
  const interlude = getInstrumentalGapInfo(lines, 19);
  assert.ok(interlude);
  assert.equal(interlude.kind, 'interlude');
  assert.equal(interlude.nextTimeSec, 26);
  assert.ok(interlude.progress > 0 && interlude.progress < 1);
});

test('parseLrcLyrics respects [offset:+/-ms] tags and preserves centisecond precision', () => {
  const shiftedEarlier = parseLrcLyrics('[offset:500]\n[00:10.75] Shifted early');
  assert.equal(shiftedEarlier.length, 1);
  assert.equal(shiftedEarlier[0].timeSec, 10.25);

  const shiftedLater = parseLrcLyrics('[offset:-1250]\n[00:10.00] Shifted later');
  assert.equal(shiftedLater.length, 1);
  assert.equal(shiftedLater[0].timeSec, 11.25);
});

test('pickBestLrcMatch handles cleaned YouTube titles, slight intro duration drift, and rejects karaoke/covers', () => {
  const candidates = [
    {
      trackName: 'As You Are (Karaoke Version)',
      artistName: 'The Weeknd',
      duration: 340,
      syncedLyrics: '[00:10.00] Karaoke',
    },
    {
      trackName: 'As You Are',
      artistName: 'The Weeknd',
      albumName: 'Beauty Behind The Madness',
      duration: 340,
      plainLyrics: 'Plain only',
    },
    {
      trackName: 'As You Are',
      artistName: 'The Weeknd',
      albumName: 'Beauty Behind The Madness',
      duration: 340,
      syncedLyrics: '[00:15.20] Synced studio vocal',
    },
  ];

  // Track from YouTube has extra video title clutter & 6s longer video outro (346s vs 340s)
  const best = pickBestLrcMatch(candidates, {
    title: 'The Weeknd - As You Are (Official Audio)',
    artist: 'The Weeknd - Topic',
    album: 'Beauty Behind The Madness',
    durationSec: 346,
  });
  assert.ok(best);
  assert.equal(best.syncedLyrics, '[00:15.20] Synced studio vocal');
});

test('artwork recovery builds YouTube fallback URLs, keeps real imports eligible, and prioritizes open playlist tracks', () => {
  assert.equal(
    getTrackFallbackArtworkUrl({ youtubeVideoId: 'sVx1mJDeUjY' }),
    'https://i.ytimg.com/vi/sVx1mJDeUjY/hqdefault.jpg'
  );
  assert.equal(getTrackFallbackArtworkUrl({}), undefined);

  // Demo seed vs timestamped Spotify/CSV import
  const demoSeed = makeTrack({
    id: 'imp-01',
    title: 'Habibi',
    artist: 'Ricky Rich',
    source: 'imported',
    artwork: { palette: ['#000', '#111', '#222'], motif: 'rings' },
  });
  const realImport = makeTrack({
    id: 'imp-1734791000-0',
    title: 'Habibi',
    artist: 'Ricky Rich',
    source: 'imported',
    artwork: { palette: ['#000', '#111', '#222'], motif: 'rings' },
  });
  assert.equal(trackNeedsOfficialCover(demoSeed), false);
  assert.equal(trackNeedsOfficialCover(realImport), true);

  // Broken lh3.googleusercontent.com YouTube Music URL becomes eligible when marked broken
  const brokenYt = makeTrack({
    id: 'yt-broken1',
    title: 'Habibi',
    artist: 'Ricky Rich',
    source: 'youtube',
    youtubeVideoId: 'abc12345',
    artwork: {
      imageUrl: 'https://lh3.googleusercontent.com/expired-art=w544-h544-l90-rj',
      palette: ['#180b12', '#D01840', '#F06078'],
      motif: 'waves',
      monogram: 'R',
    },
  });
  assert.equal(trackNeedsOfficialCover(brokenYt), false);
  assert.equal(trackNeedsOfficialCover(brokenYt, new Set([brokenYt.id])), true);

  // Batch selector prioritizes open playlist/queue tracks ahead of 25 earlier library tracks
  const bgTracks = Array.from({ length: 25 }, (_, i) =>
    makeTrack({
      id: `yt-bg-${i}`,
      title: `Background Song ${i}`,
      artist: `Artist ${i}`,
      source: 'youtube',
      youtubeVideoId: `bgVid000${i}`,
      artwork: {
        imageUrl: `https://i.ytimg.com/vi/bgVid000${i}/hqdefault.jpg`,
        palette: ['#180b12', '#D01840', '#F06078'],
        motif: 'bars',
      },
    })
  );
  const openPlaylistTrack = makeTrack({
    id: 'yt-open-pl',
    title: 'Last Night',
    artist: 'Wham',
    source: 'youtube',
    youtubeVideoId: 'openVid1',
    artwork: { palette: ['#180b12', '#D01840', '#F06078'], motif: 'waves', monogram: 'W' },
  });

  const attemptedIds = new Set<string>();
  const batch1 = selectNextOfficialCoverBatch([...bgTracks, openPlaylistTrack, brokenYt], {
    attemptedIds,
    brokenIds: new Set([brokenYt.id]),
    priorityTrackIds: [openPlaylistTrack.id, brokenYt.id],
    batchSize: 12,
  });

  assert.equal(batch1.length, 12);
  assert.equal(batch1[0].id, openPlaylistTrack.id);
  assert.equal(batch1[1].id, brokenYt.id);

  // Simulate zero-update first batch: subsequent batches must still return tracks 11..24 cleanly
  batch1.forEach((t) => attemptedIds.add(t.id));
  const batch2 = selectNextOfficialCoverBatch([...bgTracks, openPlaylistTrack, brokenYt], {
    attemptedIds,
    batchSize: 12,
  });
  assert.equal(batch2.length, 12);
  batch2.forEach((t) => attemptedIds.add(t.id));
  const batch3 = selectNextOfficialCoverBatch([...bgTracks, openPlaylistTrack, brokenYt], {
    attemptedIds,
    batchSize: 12,
  });
  assert.equal(batch3.length, 3);
});

test('computeQueueTopUpCount keeps 20 upcoming on random tracks and appends continuation after playlists', () => {
  assert.equal(TARGET_QUEUE_UP_NEXT, 20);
  // Single/random track playing (1 track total, index 0) -> fetch 20 tracks
  assert.equal(computeQueueTopUpCount(1, 0, { hasContinuation: false }), 20);
  // Short playlist (6 tracks, playing index 0 -> 5 remaining) -> fetch 15 continuation tracks
  assert.equal(computeQueueTopUpCount(6, 0, { hasContinuation: false }), 15);
  // Medium playlist (14 tracks, playing index 0 -> 13 remaining) -> fetch 7 continuation tracks immediately
  assert.equal(computeQueueTopUpCount(14, 0, { hasContinuation: false }), 7);
  // Large playlist (40 tracks, playing index 0 -> 39 remaining) -> no fetch needed yet
  assert.equal(computeQueueTopUpCount(40, 0, { hasContinuation: false }), 0);
  // Already has continuation queued with 14 remaining (> threshold 10) -> wait before refilling
  assert.equal(computeQueueTopUpCount(15, 0, { hasContinuation: true }), 0);
  // Already has continuation queued and down to 10 remaining (<= threshold 10) -> top up by 10 back to 20
  assert.equal(computeQueueTopUpCount(11, 0, { hasContinuation: true }), 10);
});

test('mobileLayout helpers map bottom nav destinations, swipe gestures, and seek deltas safely', () => {
  assert.deepEqual(
    MOBILE_NAV_DESTINATIONS.map((d) => d.id),
    ['home', 'search', 'explore', 'library', 'labs']
  );

  assert.equal(isMobileNavItemActive('home', { view: 'home' }), true);
  assert.equal(isMobileNavItemActive('home', { view: 'playlist', playlistId: 'pl-1' }), false);
  assert.deepEqual(getRouteForMobileNavItem('search'), { view: 'search', query: '' });
  assert.deepEqual(getRouteForMobileNavItem('library'), { view: 'library', sourceFilter: 'recent' });

  // Swipe-down dismiss rejects upward drag, requires threshold proportional to phone screen height
  assert.deepEqual(computeSwipeDismissState(-24, 844), {
    offsetPx: 0,
    shouldDismiss: false,
    opacity: 1,
  });
  const slightDrag = computeSwipeDismissState(48, 844);
  assert.equal(slightDrag.shouldDismiss, false);
  assert.equal(slightDrag.offsetPx, 48);
  const fullDrag = computeSwipeDismissState(180, 844);
  assert.equal(fullDrag.shouldDismiss, true);
  assert.ok(fullDrag.opacity >= 0.55 && fullDrag.opacity < 1);

  // Horizontal swipe skips only on clear horizontal intent
  assert.equal(detectHorizontalSkipSwipe(-80, 10), 'next');
  assert.equal(detectHorizontalSkipSwipe(80, -12), 'prev');
  assert.equal(detectHorizontalSkipSwipe(70, 90), null);
  assert.equal(detectHorizontalSkipSwipe(-20, 0), null);

  // Seek clamping respects bounds
  assert.equal(clampSeekDeltaSec(5, 200, -15), 0);
  assert.equal(clampSeekDeltaSec(195, 200, 15), 200);
  assert.equal(clampSeekDeltaSec(50, 200, 10), 60);
});

test('backgroundAudio helpers generate silent WAV anchor, detect involuntary background YT pauses, and compute hidden time', () => {
  const wavUri = buildSilentKeepAliveWavDataUri();
  assert.match(wavUri, /^data:audio\/wav;base64,UklGR/);

  // Explicit recent manual pause must NOT trigger background recovery
  assert.equal(
    isYouTubeBackgroundPause({
      isPlaying: true,
      pageHidden: true,
      hasExternalYouTube: true,
      backgroundPlaybackEnabled: true,
      lastUserPauseAtMs: 9500,
      lastHiddenAtMs: 9800,
      nowMs: 10000,
    }),
    false
  );

  // Involuntary pause right after screen lock / tab hide MUST trigger background recovery
  assert.equal(
    isYouTubeBackgroundPause({
      isPlaying: true,
      pageHidden: true,
      hasExternalYouTube: true,
      backgroundPlaybackEnabled: true,
      lastUserPauseAtMs: 0,
      lastHiddenAtMs: 9200,
      nowMs: 10000,
    }),
    true
  );

  // Disabled backgroundPlayback stops recovery
  assert.equal(
    isYouTubeBackgroundPause({
      isPlaying: true,
      pageHidden: true,
      hasExternalYouTube: true,
      backgroundPlaybackEnabled: false,
      lastUserPauseAtMs: 0,
      lastHiddenAtMs: 9200,
      nowMs: 10000,
    }),
    false
  );

  assert.deepEqual(computeTrackProgressAfterHiddenGap(30, 15000, 200, 1), {
    positionSec: 45,
    finishedInBackground: false,
  });
  assert.deepEqual(computeTrackProgressAfterHiddenGap(190, 15000, 200, 1), {
    positionSec: 200,
    finishedInBackground: true,
  });
});

test('desktopUpdater gates update checks to Tauri desktop runtime and compares semver cleanly', () => {
  assert.equal(isTauriRuntime(null), false);
  assert.equal(isTauriRuntime({}), false);
  assert.equal(isTauriRuntime({ __TAURI_INTERNALS__: {} }), true);

  assert.equal(isTauriDesktopRuntime(null), false);
  assert.equal(isTauriDesktopRuntime({}), false);
  assert.equal(isTauriDesktopRuntime({ __TAURI_INTERNALS__: {} }), true);
  assert.equal(
    isTauriDesktopRuntime({ __TAURI_INTERNALS__: {} }, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'),
    true
  );
  assert.equal(
    isTauriDesktopRuntime({ __TAURI_INTERNALS__: {} }, 'Mozilla/5.0 (Linux; Android 14; Pixel 8)'),
    false
  );
  assert.equal(
    isTauriDesktopRuntime({ __TAURI_INTERNALS__: {} }, 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)'),
    false
  );

  assert.equal(isTauriAndroidRuntime({ __TAURI_INTERNALS__: {} }, 'Mozilla/5.0 (Linux; Android 14; Pixel 8)'), true);
  assert.equal(isTauriAndroidRuntime({ __TAURI_INTERNALS__: {} }, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), false);
  assert.equal(isTauriAndroidRuntime({}, 'Mozilla/5.0 (Linux; Android 14; Pixel 8)'), false);

  const baseBackState: MobileBackState = {
    fullscreenLyricsOpen: false,
    mobileSidebarOpen: false,
    partyOpen: false,
    createPlaylistOpen: false,
    importModalOpen: false,
    addLocalOpen: false,
    addAudioUrlOpen: false,
    spotifyModalOpen: false,
    linkTrackOpen: false,
    deletePlaylistOpen: false,
    sharePlaylistOpen: false,
    sharedPlaylistPreviewOpen: false,
    shareTrackOpen: false,
    sharedTrackPreviewOpen: false,
    clearOfflineOpen: false,
    miniPlayerOpen: false,
    historyIndex: 0,
  };
  assert.equal(resolveMobileBackAction(baseBackState), 'allow-exit');
  assert.equal(resolveMobileBackAction({ ...baseBackState, historyIndex: 2 }), 'navigate-back');
  assert.equal(
    resolveMobileBackAction({ ...baseBackState, historyIndex: 2, miniPlayerOpen: true }),
    'close-mini-player'
  );
  assert.equal(
    resolveMobileBackAction({ ...baseBackState, historyIndex: 2, partyOpen: true, mobileSidebarOpen: true }),
    'close-mobile-sidebar'
  );
  assert.equal(
    resolveMobileBackAction({ ...baseBackState, historyIndex: 2, mobileSidebarOpen: true, fullscreenLyricsOpen: true }),
    'close-fullscreen-lyrics'
  );

  assert.equal(isValidSemverVersion('1.2.3'), true);
  assert.equal(isValidSemverVersion('v1.2.3-beta.1'), true);
  assert.equal(isValidSemverVersion('not-a-version'), false);

  assert.equal(compareVersions('1.2.0', '1.1.9'), 1);
  assert.equal(compareVersions('v1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('1.0.0-beta.1', '1.0.0'), -1);

  assert.equal(
    shouldAutoCheckForUpdates({ isDesktop: false, isOnline: true, offlineMode: false, lastCheckedAt: null }),
    false
  );
  assert.equal(
    shouldAutoCheckForUpdates({ isDesktop: true, isOnline: false, offlineMode: false, lastCheckedAt: null }),
    false
  );
  assert.equal(
    shouldAutoCheckForUpdates({ isDesktop: true, isOnline: true, offlineMode: false, lastCheckedAt: 1000, now: 5000 }),
    false
  );
  assert.equal(
    shouldAutoCheckForUpdates({
      isDesktop: true,
      isOnline: true,
      offlineMode: false,
      lastCheckedAt: 0,
      now: 1000,
    }),
    true
  );

  assert.equal(computeDownloadProgressPct(50, 200), 25);
  assert.equal(computeDownloadProgressPct(300, 200), 100);
  assert.equal(computeDownloadProgressPct(50, null), null);

  assert.match(formatUpdateErrorMessage('Invalid signature'), /signature/i);
  assert.match(formatUpdateErrorMessage('404 latest.json not found'), /no signed desktop release/i);
  assert.equal(formatUpdateNotesPreview('## Highlights\n- **Faster** startup'), 'Highlights - Faster startup');
});

test('desktopShell persists close-to-tray preference, validates tray actions, and formats tooltip', () => {
  const mem = new Map<string, string>();
  const store = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };

  assert.equal(loadCloseToTrayPreference(store), DEFAULT_CLOSE_TO_TRAY);
  saveCloseToTrayPreference(false, store);
  assert.equal(loadCloseToTrayPreference(store), false);
  saveCloseToTrayPreference(true, store);
  assert.equal(loadCloseToTrayPreference(store), true);

  assert.equal(isValidTrayAction('show'), true);
  assert.equal(isValidTrayAction('toggle_play'), true);
  assert.equal(isValidTrayAction('next'), true);
  assert.equal(isValidTrayAction('quit_now'), false);

  assert.equal(getTrayPlayPauseLabel(true), 'Pause');
  assert.equal(getTrayPlayPauseLabel(false), 'Play');

  assert.equal(formatTrayTooltip({ isPlaying: false, trackTitle: 'Song', trackArtist: 'Artist' }), 'Vesper');
  assert.equal(
    formatTrayTooltip({ isPlaying: true, trackTitle: 'Midnight', trackArtist: 'Echo' }),
    'Vesper — Midnight · Echo'
  );
  const longTooltip = formatTrayTooltip({
    isPlaying: true,
    trackTitle: 'A'.repeat(120),
    trackArtist: 'B'.repeat(40),
  });
  assert.equal(longTooltip.length <= 120, true);
  assert.equal(longTooltip.endsWith('…'), true);
});

test('desktopShell persists Discord RPC preference, sanitizes artwork URLs, and throttles updates cleanly', () => {
  const map = new Map<string, string>();
  const store = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
  assert.equal(loadDiscordRpcPreference(store), DEFAULT_DISCORD_RPC_ENABLED);
  saveDiscordRpcPreference(false, store);
  assert.equal(loadDiscordRpcPreference(store), false);
  saveDiscordRpcPreference(true, store);
  assert.equal(loadDiscordRpcPreference(store), true);

  assert.equal(sanitizeDiscordArtworkUrl('https://cdn.example.com/cover.jpg'), 'https://cdn.example.com/cover.jpg');
  assert.equal(sanitizeDiscordArtworkUrl('http://cdn.example.com/cover.jpg'), null);
  assert.equal(sanitizeDiscordArtworkUrl('data:image/png;base64,abc'), null);
  assert.equal(sanitizeDiscordArtworkUrl('blob:http://tauri.localhost/123'), null);
  assert.equal(sanitizeDiscordArtworkUrl('https://tauri.localhost/assets/cover.png'), null);
  assert.equal(sanitizeDiscordArtworkUrl('https://localhost:3000/cover.png'), null);
  assert.equal(sanitizeDiscordArtworkUrl('https://127.0.0.1:3000/cover.png'), null);
  assert.equal(sanitizeDiscordArtworkUrl(`https://cdn.example.com/${'a'.repeat(260)}`), null);

  const keyA = buildDiscordPresenceKey({
    isPlaying: true,
    trackId: 't1',
    trackTitle: 'After Dark',
    trackArtist: 'Mr.Kitty',
    trackAlbum: 'Time',
    artworkUrl: 'https://cdn.example.com/cover.jpg',
    durationSec: 259,
  });
  const keyPaused = buildDiscordPresenceKey({
    isPlaying: false,
    trackId: 't1',
    trackTitle: 'After Dark',
    trackArtist: 'Mr.Kitty',
    trackAlbum: 'Time',
    artworkUrl: 'https://cdn.example.com/cover.jpg',
    durationSec: 259,
  });
  const snap = { key: keyA, isPlaying: true, positionSec: 10, sentAtMs: 10_000 };
  assert.equal(
    shouldPushDiscordPresenceUpdate(null, { key: keyA, isPlaying: true, positionSec: 0, nowMs: 10_000 }),
    true
  );
  assert.equal(
    shouldPushDiscordPresenceUpdate(snap, { key: keyA, isPlaying: true, positionSec: 15, nowMs: 15_000 }),
    false
  );
  assert.equal(
    shouldPushDiscordPresenceUpdate(snap, { key: keyA, isPlaying: true, positionSec: 45, nowMs: 15_000 }),
    true
  );
  assert.equal(
    shouldPushDiscordPresenceUpdate(snap, { key: keyPaused, isPlaying: false, positionSec: 15, nowMs: 15_000 }),
    true
  );

  // Clickable button URL validation & builders
  assert.equal(
    sanitizeDiscordButtonUrl('https://vesper.ds-yukas.workers.dev'),
    'https://vesper.ds-yukas.workers.dev'
  );
  assert.equal(
    sanitizeDiscordButtonUrl('https://vesper.ds-yukas.workers.dev/?q=After%20Dark'),
    'https://vesper.ds-yukas.workers.dev/?q=After%20Dark'
  );
  assert.equal(
    sanitizeDiscordButtonUrl('https://vesper.ds-yukas.workers.dev/j/ABCD12'),
    'https://vesper.ds-yukas.workers.dev/j/ABCD12'
  );
  assert.equal(
    sanitizeDiscordButtonUrl('https://vesper.ds-yukas.workers.dev/?party=ABCD12'),
    'https://vesper.ds-yukas.workers.dev/?party=ABCD12'
  );
  assert.equal(sanitizeDiscordButtonUrl('http://vesper.ds-yukas.workers.dev'), null);
  assert.equal(sanitizeDiscordButtonUrl('https://evil.example/?q=song'), null);
  assert.equal(sanitizeDiscordButtonUrl('https://tauri.localhost/?q=song'), null);
  assert.equal(sanitizeDiscordButtonUrl('https://localhost:3000/?q=song'), null);
  assert.equal(sanitizeDiscordButtonUrl('https://127.0.0.1:3000/?q=song'), null);
  assert.equal(sanitizeDiscordButtonUrl('https://vesper.ds-yukas.workers.dev/?q=has space'), null);
  assert.equal(
    sanitizeDiscordButtonUrl(`https://vesper.ds-yukas.workers.dev/?q=${'a'.repeat(500)}`),
    null
  );

  const trackUrl = buildDiscordTrackUrl({ trackTitle: 'After Dark', trackArtist: 'Mr.Kitty' });
  assert.equal(trackUrl, 'https://vesper.ds-yukas.workers.dev/?q=After%20Dark%20Mr.Kitty');
  assert.equal(buildDiscordTrackUrl({ trackTitle: '   ', trackArtist: 'Artist' }), null);

  const partyUrl = buildDiscordPartyUrl('ab-cd12');
  assert.equal(partyUrl, 'https://vesper.ds-yukas.workers.dev/j/ABCD12');
  assert.equal(buildDiscordPartyUrl('ab'), null);
  assert.equal(buildDiscordPartyUrl(null), null);

  const keyWithTrackBtn = buildDiscordPresenceKey({
    isPlaying: true,
    trackId: 't1',
    trackTitle: 'After Dark',
    trackArtist: 'Mr.Kitty',
    trackAlbum: 'Time',
    artworkUrl: 'https://cdn.example.com/cover.jpg',
    trackUrl,
    durationSec: 259,
  });
  const keyWithPartyBtn = buildDiscordPresenceKey({
    isPlaying: true,
    trackId: 't1',
    trackTitle: 'After Dark',
    trackArtist: 'Mr.Kitty',
    trackAlbum: 'Time',
    artworkUrl: 'https://cdn.example.com/cover.jpg',
    trackUrl,
    partyUrl,
    durationSec: 259,
  });
  assert.notEqual(keyA, keyWithTrackBtn);
  assert.notEqual(keyWithTrackBtn, keyWithPartyBtn);

  // Paused seek >= 3s refreshes Discord ?t= link without spamming when paused position is unchanged
  const pausedSnap = { key: keyPaused, isPlaying: false, positionSec: 40, sentAtMs: 10_000 };
  assert.equal(
    shouldPushDiscordPresenceUpdate(pausedSnap, { key: keyPaused, isPlaying: false, positionSec: 41, nowMs: 25_000 }),
    false
  );
  assert.equal(
    shouldPushDiscordPresenceUpdate(pausedSnap, { key: keyPaused, isPlaying: false, positionSec: 65, nowMs: 25_000 }),
    true
  );

  // Deep-link parsing & synced Listen Along seek calculation
  const nowSec = 1_766_522_233;
  const liveLink = parseDiscordDeepLink('?q=Last%20Christmas%20Wham!&at=1766522000&listen=1', nowSec);
  assert.deepEqual(liveLink, {
    query: 'Last Christmas Wham!',
    listenAlong: true,
    autoplay: false,
    startAtSec: 1_766_522_000,
    targetPositionSec: null,
  });
  assert.equal(computeDiscordDeepLinkSeekSec(liveLink!, 263, nowSec), 233);
  // Ended song restarts cleanly from 0:00 instead of seeking into silence
  assert.equal(computeDiscordDeepLinkSeekSec(liveLink!, 200, nowSec), 0);

  const staleLink = parseDiscordDeepLink('?q=Old%20Song&at=1766500000&listen=1', nowSec);
  assert.equal(staleLink?.startAtSec, null);
  assert.equal(computeDiscordDeepLinkSeekSec(staleLink!, 200, nowSec), 0);

  const pausedLink = parseDiscordDeepLink('?q=Paused%20Song&t=95&listen=1', nowSec);
  assert.equal(pausedLink?.targetPositionSec, 95);
  assert.equal(computeDiscordDeepLinkSeekSec(pausedLink!, 200, nowSec), 95);

  const autoplayLink = parseDiscordDeepLink('?q=Solo%20Track&autoplay=1', nowSec);
  assert.equal(autoplayLink?.autoplay, true);
  assert.equal(autoplayLink?.listenAlong, false);
  assert.equal(parseDiscordDeepLink('?at=1766522000&listen=1', nowSec), null);

  assert.equal(formatSyncTimestamp(233), '3:53');
  assert.equal(formatSyncTimestamp(0), '0:00');
  assert.equal(formatSyncTimestamp(-5), '0:00');
});

test('Jamendo remains strictly stream-only and excluded from offline providers and direct downloads', () => {
  assert.equal(
    OFFLINE_PROVIDER_OPTIONS.some((p) => p.id === 'jamendo'),
    false
  );
  assert.equal(
    isDirectDownloadableTrack({
      source: 'jamendo',
      playable: true,
      streamUrl: 'https://prod-1.storage.jamendo.com/?trackid=123',
    }),
    false
  );
  assert.equal(
    isDirectDownloadableTrack({
      source: 'audius',
      playable: true,
      streamUrl: 'https://creatornode.audius.co/tracks/stream/1',
    }),
    true
  );
});

test('serverSecurity blocks private IPv4, IPv6, IPv4-mapped hex IPv6, NAT64, 6to4 private, non-443 ports, and credentials', () => {
  // Literal IP detection vs domains
  assert.equal(isIpLiteralAddress('1.1.1.1'), true);
  assert.equal(isIpLiteralAddress('[2606:4700:4700::1111]'), true);
  assert.equal(isIpLiteralAddress('cdn.example.com'), false);

  // IPv4 private / metadata / CGNAT / multicast
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('100.64.0.1'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('172.16.0.5'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.1'), true);
  assert.equal(isPrivateOrReservedIp('224.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('1.1.1.1'), false);

  // IPv6 loopback, ULA, link-local (with zone), IPv4-mapped hex/dotted, NAT64, 6to4
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('::'), true);
  assert.equal(isPrivateOrReservedIp('fc00::1'), true);
  assert.equal(isPrivateOrReservedIp('fd12:3456:789a::1'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1%eth0'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:7f00:1'), true);
  assert.equal(isPrivateOrReservedIp('0:0:0:0:0:ffff:a9fe:a9fe'), true);
  assert.equal(isPrivateOrReservedIp('64:ff9b::10.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('2002:0a00:0001::1'), true);
  assert.equal(isPrivateOrReservedIp('2606:4700:4700::1111'), false);

  // URL syntax validator
  const ok = validatePublicHttpsUrlSyntax('https://i.ytimg.com/vi/abc/hqdefault.jpg');
  assert.equal(ok.hostname, 'i.ytimg.com');
  assert.equal(validatePublicHttpsUrlSyntax('https://cdn.example.com:443/track.mp3').hostname, 'cdn.example.com');

  const blockedUrls = [
    'http://cdn.example.com/track.mp3',
    'https://user:pass@cdn.example.com/track.mp3',
    'https://cdn.example.com:8443/track.mp3',
    'https://example.com:6379/',
    'https://redis/info',
    'https://metadata.google.internal/computeMetadata/v1/',
    'https://service.local/api',
    'https://[::ffff:7f00:1]/cover.jpg',
    'https://[::ffff:169.254.169.254]/latest/meta-data/',
    'https://[fc00::1]/secret',
    'https://127.0.0.1/admin',
  ];
  for (const candidate of blockedUrls) {
    assert.throws(() => validatePublicHttpsUrlSyntax(candidate), `Expected block for ${candidate}`);
  }
});

test('isSafeWebSocketOrigin, sanitizeMimeHeader, and SlidingWindowRateLimiter enforce strict boundaries', () => {
  // WebSocket origin validation
  assert.equal(isSafeWebSocketOrigin(undefined, 'localhost:3000'), true);
  assert.equal(isSafeWebSocketOrigin('http://localhost:3000', 'localhost:3000'), true);
  assert.equal(isSafeWebSocketOrigin('https://vesper.music', 'vesper.music'), true);
  assert.equal(isSafeWebSocketOrigin('null', 'localhost:3000'), false);
  assert.equal(isSafeWebSocketOrigin('https://evil.example', 'localhost:3000'), false);
  assert.equal(isSafeWebSocketOrigin('javascript:alert(1)', 'localhost:3000'), false);
  assert.equal(isSafeWebSocketOrigin('https://vesper.music', ''), false);

  // MIME header normalization prevents injection & parameter smuggling
  assert.equal(sanitizeMimeHeader('IMAGE/JPEG; charset=utf-8\r\nX-Injected: 1', 'image/png'), 'image/jpeg');
  assert.equal(sanitizeMimeHeader('invalid-mime\r\nBad: 1', 'application/octet-stream'), 'application/octet-stream');

  // Sliding-window rate limiter enforces capacity, computes Retry-After, and resets after window
  const limiter = new SlidingWindowRateLimiter({ windowMs: 10_000, maxRequests: 2, maxKeys: 64 });
  assert.equal(limiter.consume('ip1', 1000).allowed, true);
  const second = limiter.consume('ip1', 2000);
  assert.equal(second.allowed, true);
  assert.equal(second.remaining, 0);
  const blocked = limiter.consume('ip1', 3000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSec, 8);
  assert.equal(limiter.consume('ip1', 12_000).allowed, true);
});

test('sanitizePartyUrl and sanitizeHttpUrlForCloud strip control chars, credentials, traversal, and non-443 ports', () => {
  assert.equal(sanitizePartyUrl('https://cdn.example.com/audio.mp3'), 'https://cdn.example.com/audio.mp3');
  assert.equal(sanitizePartyUrl('/api/jamendo/stream/123'), '/api/jamendo/stream/123');
  assert.equal(sanitizePartyUrl('https://user:pass@cdn.example.com/a.mp3'), undefined);
  assert.equal(sanitizePartyUrl('https://cdn.example.com:8080/a.mp3'), undefined);
  assert.equal(sanitizePartyUrl('/api/%2e%2e/secret'), undefined);
  assert.equal(sanitizePartyUrl('https://[::ffff:127.0.0.1]/a.mp3'), undefined);
  assert.equal(sanitizePartyUrl('https://100.64.0.5/a.mp3'), undefined);
  assert.equal(sanitizePartyUrl('https://service.internal/a.mp3'), undefined);

  assert.equal(sanitizeHttpUrlForCloud('/api/artwork/proxy?url=abc', 500), '/api/artwork/proxy?url=abc');
  assert.equal(sanitizeHttpUrlForCloud('//evil.com/steal', 500), '');
  assert.equal(sanitizeHttpUrlForCloud('/api/%2e%2e/secret', 500), '');
  assert.equal(sanitizeHttpUrlForCloud('https://u:p@example.com/x.png', 500), '');
  assert.equal(sanitizeHttpUrlForCloud('https://example.com/x.png\r\nBad:1', 500), '');
});

test('apiBase resolves desktop URLs, rejects unsafe schemes, detects SPA HTML fallbacks, and formats auth errors', () => {
  assert.equal(normalizeApiBaseUrl('https://vesper.ds-yukas.workers.dev/'), 'https://vesper.ds-yukas.workers.dev');
  assert.equal(normalizeApiBaseUrl('http://localhost:3000/'), 'http://localhost:3000');
  assert.equal(normalizeApiBaseUrl('http://evil.example/api'), '');
  assert.equal(normalizeApiBaseUrl('javascript:alert(1)'), '');

  assert.equal(getApiBaseUrl({ isDesktop: false, configuredBase: '' }), '');
  assert.equal(getApiBaseUrl({ isDesktop: true, configuredBase: '' }), DEFAULT_DESKTOP_API_BASE_URL);
  assert.equal(
    getApiBaseUrl({ isDesktop: true, configuredBase: 'https://api.vesper.example/' }),
    'https://api.vesper.example'
  );

  assert.equal(
    resolveApiUrl('/api/deezer/charts', { isDesktop: true, configuredBase: '' }),
    `${DEFAULT_DESKTOP_API_BASE_URL}/api/deezer/charts`
  );
  assert.equal(
    resolveApiUrl('/api/deezer/charts', { isDesktop: false, configuredBase: '' }),
    '/api/deezer/charts'
  );
  assert.equal(
    resolveApiUrl('https://cdn.example.com/cover.jpg', { isDesktop: true, configuredBase: '' }),
    'https://cdn.example.com/cover.jpg'
  );

  assert.equal(
    resolveWsUrl('/ws/party', { isDesktop: true, configuredBase: 'https://api.vesper.example' }),
    'wss://api.vesper.example/ws/party'
  );
  assert.equal(
    resolveWsUrl('/ws/party', {
      isDesktop: false,
      configuredBase: '',
      locationProtocol: 'http:',
      locationHost: 'localhost:3000',
    }),
    'ws://localhost:3000/ws/party'
  );

  assert.equal(
    isJsonApiResponse({ ok: true, headers: new Headers({ 'content-type': 'application/json; charset=utf-8' }) }),
    true
  );
  assert.equal(
    isJsonApiResponse({ ok: true, headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }) }),
    false
  );
  assert.equal(
    isJsonApiResponse({ ok: false, headers: new Headers({ 'content-type': 'application/json' }) }),
    false
  );

  assert.equal(shouldPreferDirectKeylessApi({ isDesktop: true, configuredBase: '', backendAvailable: null }), true);
  assert.equal(shouldPreferDirectKeylessApi({ isDesktop: true, configuredBase: 'https://api.example.com', backendAvailable: null }), false);
  assert.equal(shouldPreferDirectKeylessApi({ isDesktop: false, configuredBase: '', backendAvailable: false }), true);
  assert.equal(shouldPreferDirectKeylessApi({ isDesktop: true, configuredBase: '', backendAvailable: true }), false);

  assert.match(formatGoogleSignInError('auth/unauthorized-domain', { isDesktop: true }), /tauri\.localhost/);
  assert.doesNotMatch(formatGoogleSignInError('auth/unauthorized-domain', { isDesktop: false }), /tauri\.localhost/);
});

test('desktopMiniPlayer detects detached window route, clamps bounds, and validates IPC actions', () => {
  assert.equal(isDetachedMiniPlayerWindow('?window=miniplayer'), true);
  assert.equal(isDetachedMiniPlayerWindow('?foo=1&window=miniplayer'), true);
  assert.equal(isDetachedMiniPlayerWindow('?window=main'), false);
  assert.equal(isDetachedMiniPlayerWindow(''), false);

  const bounds = computeDetachedMiniPlayerBounds({
    savedWidth: 360,
    savedHeight: 540,
    availWidth: 1920,
    availHeight: 1040,
    availLeft: 0,
    availTop: 0,
  });
  assert.equal(bounds.width, 360);
  assert.equal(bounds.height, 540);
  assert.equal(bounds.x, 1920 - 360 - 28);
  assert.equal(bounds.y, 1040 - 540 - 48);

  const clamped = computeDetachedMiniPlayerBounds({
    savedWidth: 100,
    savedHeight: 9999,
  });
  assert.equal(clamped.width, 264);
  assert.equal(clamped.height, 820);
  assert.equal(clamped.x, undefined);

  assert.equal(isValidMiniPlayerAction({ type: 'toggle_play' }), true);
  assert.equal(isValidMiniPlayerAction({ type: 'seek', sec: 42.5 }), true);
  assert.equal(isValidMiniPlayerAction({ type: 'seek', sec: -1 }), false);
  assert.equal(isValidMiniPlayerAction({ type: 'play_from_queue', trackId: 'trk_1' }), true);
  assert.equal(isValidMiniPlayerAction({ type: 'play_from_queue', trackId: '' }), false);
  assert.equal(isValidMiniPlayerAction({ type: 'set_theme', theme: 'glass' }), true);
  assert.equal(isValidMiniPlayerAction({ type: 'set_theme', theme: 'neon' }), false);
  assert.equal(isValidMiniPlayerAction({ type: 'remove_queue_item', index: 2 }), true);
  assert.equal(isValidMiniPlayerAction({ type: 'remove_queue_item', index: -1 }), false);
  assert.equal(isValidMiniPlayerAction({ type: 'evil_cmd' }), false);
});

test('desktopAuth validates CSRF state, loopback callback URL, bridge session handoff, and credential payloads', () => {
  const state = generateDesktopAuthState();
  assert.equal(isValidDesktopAuthState(state), true);
  assert.equal(isValidDesktopAuthState('short'), false);
  assert.equal(isValidDesktopAuthState(`${state}!bad`), false);

  assert.equal(isValidDesktopAuthPort(54321), true);
  assert.equal(isValidDesktopAuthPort('49152'), true);
  assert.equal(isValidDesktopAuthPort(80), false);
  assert.equal(isValidDesktopAuthPort(70000), false);
  assert.equal(isValidDesktopAuthPort('abc'), false);

  assert.equal(
    resolveDesktopAuthBridgeOrigin('http://tauri.localhost'),
    DEFAULT_DESKTOP_AUTH_BRIDGE_ORIGIN
  );
  assert.equal(
    resolveDesktopAuthBridgeOrigin('https://evil.example.com'),
    DEFAULT_DESKTOP_AUTH_BRIDGE_ORIGIN
  );
  assert.equal(
    resolveDesktopAuthBridgeOrigin('http://localhost:3000'),
    'http://localhost:3000'
  );
  assert.equal(
    resolveDesktopAuthBridgeOrigin('http://127.0.0.1:3000/'),
    'http://127.0.0.1:3000'
  );

  assert.equal(buildDesktopAuthCallbackUrl(51234), 'http://127.0.0.1:51234/auth/callback');
  assert.throws(() => buildDesktopAuthCallbackUrl(80));

  const parsed = parseDesktopAuthBridgeParams(
    `?desktopAuth=1&port=51234&state=${state}&callback=https://evil.example.com/steal`,
    1000
  );
  assert.ok(parsed);
  assert.equal(parsed.port, 51234);
  assert.equal(parsed.state, state);
  assert.equal(parsed.callbackUrl, 'http://127.0.0.1:51234/auth/callback');
  assert.equal(isDesktopAuthBridgeRequest(`?desktopAuth=1&port=51234&state=${state}`), true);
  assert.equal(parseDesktopAuthBridgeParams(`?desktopAuth=1&port=80&state=${state}`), null);
  assert.equal(parseDesktopAuthBridgeParams(`?port=51234&state=${state}`), null);

  const mem = new Map<string, string>();
  const store = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  savePendingDesktopAuthBridge(parsed, store);
  assert.equal(isDesktopAuthBridgeRequest('', store, 2000), true);
  assert.equal(isDesktopAuthBridgeRequest('', store, parsed.expiresAt + 1), false);
  // Expired entry is automatically cleaned up
  assert.equal(mem.size, 0);

  savePendingDesktopAuthBridge(parsed, store);
  const consumed = consumePendingDesktopAuthBridge(store, 2000);
  assert.ok(consumed);
  assert.equal(consumed.callbackUrl, 'http://127.0.0.1:51234/auth/callback');
  assert.equal(mem.size, 0);

  assert.equal(
    isValidDesktopAuthCallbackPayload({ state, idToken: 'eyJ.fake.token', accessToken: null }, state),
    true
  );
  assert.equal(
    isValidDesktopAuthCallbackPayload({ state, idToken: null, accessToken: 'ya29.fake' }, state),
    true
  );
  assert.equal(
    isValidDesktopAuthCallbackPayload({ state: 'wrong_state_value_01234567890123456789', idToken: 'eyJ.a.b' }, state),
    false
  );
  assert.equal(
    isValidDesktopAuthCallbackPayload({ state, idToken: null, accessToken: null }, state),
    false
  );
  assert.equal(
    isValidDesktopAuthCallbackPayload({ state, idToken: 'bad\ntoken' }, state),
    false
  );
  assert.equal(isValidDesktopAuthCancelledPayload({ state, reason: 'timeout' }, state), true);
  assert.equal(isValidDesktopAuthCancelledPayload({ state: 'other', reason: 'timeout' }, state), false);

  assert.match(formatDesktopAuthError('timeout'), /timed out/i);
  assert.match(formatDesktopAuthError('cancelled'), /cancelled/i);
  assert.match(formatDesktopAuthError('auth/popup-blocked'), /blocked/i);

  const pairing = formatDesktopAuthPairingCode(state);
  assert.match(pairing, /^[A-Z0-9]{4} · [A-Z0-9]{4}$/);
  assert.equal(formatDesktopAuthPairingCode('short'), '');

  assert.equal(
    buildDesktopAuthBridgeUrl('https://vesper.ds-yukas.workers.dev', 51234, state),
    `https://vesper.ds-yukas.workers.dev/?desktopAuth=1&port=51234&state=${state}`
  );
  assert.throws(() => buildDesktopAuthBridgeUrl('https://evil.example.com', 51234, state));
  assert.throws(() => buildDesktopAuthBridgeUrl('https://vesper.ds-yukas.workers.dev', 80, state));

  assert.equal(formatDesktopAuthCountdown(180), '3:00');
  assert.equal(formatDesktopAuthCountdown(65), '1:05');
  assert.equal(formatDesktopAuthCountdown(-4), '0:00');
});

test('isCollectionActivelyPlaying matches only the exact active collection key when playing', () => {
  const daily1Key = makeRecentCollectionKey('mix', 'daily-mix-1');
  assert.equal(
    isCollectionActivelyPlaying({
      collectionKind: 'mix',
      collectionId: 'daily-mix-1',
      activeCollectionKey: daily1Key,
      isPlaying: true,
    }),
    true
  );
  // Overlapping track in Daily Mix 02 / Top Mixes must NOT show pause
  assert.equal(
    isCollectionActivelyPlaying({
      collectionKind: 'mix',
      collectionId: 'daily-mix-2',
      activeCollectionKey: daily1Key,
      isPlaying: true,
    }),
    false
  );
  // Same id with a different kind must NOT match
  assert.equal(
    isCollectionActivelyPlaying({
      collectionKind: 'playlist',
      collectionId: 'daily-mix-1',
      activeCollectionKey: daily1Key,
      isPlaying: true,
    }),
    false
  );
  // Paused or cleared activeCollectionKey must return false
  assert.equal(
    isCollectionActivelyPlaying({
      collectionKind: 'mix',
      collectionId: 'daily-mix-1',
      activeCollectionKey: daily1Key,
      isPlaying: false,
    }),
    false
  );
  assert.equal(
    isCollectionActivelyPlaying({
      collectionKind: 'mix',
      collectionId: 'daily-mix-1',
      activeCollectionKey: null,
      isPlaying: true,
    }),
    false
  );
});

test('innertube helpers parse durations, upgrade artwork URLs, and build valid request bodies', () => {
  assert.equal(parseMmSsDuration('7:48'), 468);
  assert.equal(parseMmSsDuration('1:02:03'), 3723);
  assert.equal(parseMmSsDuration('0:30'), 30);
  assert.equal(parseMmSsDuration('not-a-time'), 0);
  assert.equal(parseMmSsDuration(''), 0);

  assert.equal(
    upgradeInnertubeThumbUrl('https://lh3.googleusercontent.com/abc=w120-h120-l90-rj'),
    'https://lh3.googleusercontent.com/abc=w544-h544-l90-rj'
  );
  assert.equal(
    upgradeInnertubeThumbUrl('https://lh3.googleusercontent.com/xyz=s120-c'),
    'https://lh3.googleusercontent.com/xyz=s544-c'
  );
  assert.equal(upgradeInnertubeThumbUrl('http://insecure.example.com/a=w120-h120'), undefined);

  const musicBody = JSON.parse(buildInnertubeMusicSearchBody('  Let It Happen Tame Impala  '));
  assert.equal(musicBody.context.client.clientName, 'WEB_REMIX');
  assert.equal(musicBody.query, 'Let It Happen Tame Impala');
  assert.equal(musicBody.params, 'EgWKAQIIAWoKEAMQBBAJEAoQBQ==');

  const webBody = JSON.parse(buildInnertubeWebSearchBody('Let It Happen'));
  assert.equal(webBody.context.client.clientName, 'WEB');

  const nextBody = JSON.parse(buildInnertubeNextBody('NMRhx71bGo4'));
  assert.equal(nextBody.videoId, 'NMRhx71bGo4');
  assert.equal(nextBody.isAudioOnly, true);
});

test('parseInnertubeMusicSearchTracks extracts official studio ATV tracks and skips short clips', () => {
  const fixture = {
    contents: {
      tabbedSearchResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      musicShelfRenderer: {
                        contents: [
                          {
                            musicResponsiveListItemRenderer: {
                              overlay: {
                                musicItemThumbnailOverlayRenderer: {
                                  content: {
                                    musicPlayButtonRenderer: {
                                      playNavigationEndpoint: {
                                        watchEndpoint: { videoId: 'NMRhx71bGo4' },
                                      },
                                    },
                                  },
                                },
                              },
                              thumbnail: {
                                musicThumbnailRenderer: {
                                  thumbnail: {
                                    thumbnails: [
                                      { url: 'https://lh3.googleusercontent.com/cover=w60-h60-l90-rj', width: 60 },
                                      { url: 'https://lh3.googleusercontent.com/cover=w120-h120-l90-rj', width: 120 },
                                    ],
                                  },
                                },
                              },
                              flexColumns: [
                                {
                                  musicResponsiveListItemFlexColumnRenderer: {
                                    text: { runs: [{ text: 'Let It Happen' }] },
                                  },
                                },
                                {
                                  musicResponsiveListItemFlexColumnRenderer: {
                                    text: {
                                      runs: [
                                        { text: 'Tame Impala' },
                                        { text: ' • ' },
                                        { text: 'Currents' },
                                        { text: ' • ' },
                                        { text: '7:48' },
                                      ],
                                    },
                                  },
                                },
                              ],
                            },
                          },
                          {
                            musicResponsiveListItemRenderer: {
                              playlistItemData: { videoId: 'SHORT12345' },
                              flexColumns: [
                                {
                                  musicResponsiveListItemFlexColumnRenderer: {
                                    text: { runs: [{ text: 'Tiny Snippet' }] },
                                  },
                                },
                                {
                                  musicResponsiveListItemFlexColumnRenderer: {
                                    text: { runs: [{ text: 'Artist' }, { text: ' • ' }, { text: '0:24' }] },
                                  },
                                },
                              ],
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  };

  const tracks = parseInnertubeMusicSearchTracks(fixture, 8);
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].id, 'yt-NMRhx71bGo4');
  assert.equal(tracks[0].youtubeVideoId, 'NMRhx71bGo4');
  assert.equal(tracks[0].title, 'Let It Happen');
  assert.equal(tracks[0].artist, 'Tame Impala');
  assert.equal(tracks[0].album, 'Currents');
  assert.equal(tracks[0].durationSec, 468);
  assert.equal(tracks[0].source, 'youtube');
  assert.equal(tracks[0].artwork.imageUrl, 'https://lh3.googleusercontent.com/cover=w544-h544-l90-rj');
});

test('parseInnertubeWebSearchTracks and parseInnertubeNextTracks filter noise and excluded ids', () => {
  const webFixture = {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [
              {
                itemSectionRenderer: {
                  contents: [
                    {
                      videoRenderer: {
                        videoId: 'odeHP8N4LKc',
                        title: { runs: [{ text: 'Tame Impala - Let It Happen (Official Audio)' }] },
                        ownerText: { runs: [{ text: 'Tame Impala - Topic' }] },
                        lengthText: { simpleText: '7:51' },
                        thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/odeHP8N4LKc/hqdefault.jpg', width: 480 }] },
                      },
                    },
                    {
                      videoRenderer: {
                        videoId: 'TOOSHORT12',
                        title: { runs: [{ text: 'Short clip' }] },
                        lengthText: { simpleText: '0:25' },
                      },
                    },
                    {
                      videoRenderer: {
                        videoId: 'TOOLONG123',
                        title: { runs: [{ text: 'Full Album Mix' }] },
                        lengthText: { simpleText: '52:10' },
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
      },
    },
  };

  const webTracks = parseInnertubeWebSearchTracks(webFixture, 6);
  assert.equal(webTracks.length, 1);
  assert.equal(webTracks[0].id, 'yt-odeHP8N4LKc');
  assert.equal(webTracks[0].artist, 'Tame Impala');
  assert.equal(webTracks[0].title, 'Let It Happen');
  assert.equal(webTracks[0].durationSec, 471);

  const nextFixture = {
    contents: {
      singleColumnMusicWatchNextResultsRenderer: {
        tabbedRenderer: {
          watchNextTabbedResultsRenderer: {
            tabs: [
              {
                tabRenderer: {
                  content: {
                    musicQueueRenderer: {
                      content: {
                        playlistPanelRenderer: {
                          contents: [
                            {
                              playlistPanelVideoRenderer: {
                                videoId: 'NMRhx71bGo4',
                                title: { runs: [{ text: 'Let It Happen' }] },
                                longBylineText: { runs: [{ text: 'Tame Impala' }, { text: ' • ' }, { text: 'Currents' }] },
                                lengthText: { runs: [{ text: '7:48' }] },
                              },
                            },
                            {
                              playlistPanelVideoRenderer: {
                                videoId: 'pFptt7Cargc',
                                title: { runs: [{ text: 'The Less I Know The Better' }] },
                                longBylineText: { runs: [{ text: 'Tame Impala' }, { text: ' • ' }, { text: 'Currents' }] },
                                lengthText: { runs: [{ text: '3:36' }] },
                              },
                            },
                          ],
                        },
                      },
                    },
                  },
                },
              },
            ],
          },
        },
      },
    },
  };

  const similar = parseInnertubeNextTracks(nextFixture, 6, 'NMRhx71bGo4');
  assert.equal(similar.length, 1);
  assert.equal(similar[0].id, 'yt-pFptt7Cargc');
  assert.equal(similar[0].title, 'The Less I Know The Better');
  assert.equal(similar[0].durationSec, 216);
});

test('resolveFullTrack does not permanently cache misses when a provider throws', async () => {
  clearFullTrackResolverCache();
  let calls = 0;
  const target = {
    id: 'dzr-retry-1',
    title: 'Transient Song',
    artist: 'Test Band',
    durationSec: 30,
    fullDurationSec: 210,
    isPreview: true,
  };
  const first = await resolveFullTrack(target, [], {
    searchPrimary: async () => {
      calls += 1;
      throw new Error('network flake');
    },
    searchFallback: async () => [],
  });
  assert.equal(first, null);

  const second = await resolveFullTrack(target, [], {
    searchPrimary: async () => {
      calls += 1;
      return [
        makeTrack({
          id: 'yt-transient-ok',
          title: 'Transient Song',
          artist: 'Test Band',
          source: 'youtube',
          durationSec: 210,
        }),
      ];
    },
    searchFallback: async () => [],
  });
  assert.ok(second);
  assert.equal(second.track.id, 'yt-transient-ok');
  assert.equal(calls, 2);
  clearFullTrackResolverCache();
});

test('playlistBuilder encodes/decodes pinned motifs, validates cover URLs, and derives monograms cleanly', () => {
  assert.equal(deriveAutoMonogram('Late Night Drive'), 'LN');
  assert.equal(deriveAutoMonogram('Pulse'), 'PU');
  assert.equal(deriveAutoMonogram('   '), 'VP');
  assert.equal(sanitizePlaylistMonogram('♪', 'Night'), '♪');
  assert.equal(sanitizePlaylistMonogram('abcd', 'Night'), 'abc');
  assert.equal(sanitizePlaylistMonogram('   ', 'Bass Tape'), 'BT');

  const encodedPinned = encodeArtworkMotifForCloud('horizon', false);
  assert.equal(encodedPinned, 'horizon:pin');
  assert.deepEqual(decodeArtworkMotifFromCloud(encodedPinned), {
    motif: 'horizon',
    useAutoCollage: false,
  });
  assert.deepEqual(decodeArtworkMotifFromCloud('bars'), { motif: 'bars' });
  assert.deepEqual(decodeArtworkMotifFromCloud('invalid:pin'), {
    motif: 'rings',
    useAutoCollage: false,
  });

  // Cloud playlist payload round-trip preserves pinned custom cover mode inside <=24 chars
  const pl = buildPlaylistDraftResult({
    name: '  Midnight Synth  ',
    description: '  Driving beats  ',
    palette: ['#09111c', '#142a44', '#69b8ff'],
    motif: 'waves',
    monogram: 'MS',
    useAutoCollage: false,
    trackIds: ['t-1', 't-2'],
  });
  const cloudPl = buildCloudPlaylistPayload('user-1', {
    id: 'pl-test',
    createdAt: '2026-12-22',
    updatedAt: '2026-12-22',
    origin: 'user',
    ...pl,
  });
  assert.equal(cloudPl.artworkMotif, 'waves:pin');
  assert.equal(cloudPl.artworkMotif.length <= 24, true);
  const restored = cloudPlaylistToPlaylist(cloudPl);
  assert.equal(restored.artwork.motif, 'waves');
  assert.equal(restored.useAutoCollage, false);

  // URL validation: allows HTTPS & safe JPEG data URLs locally, rejects javascript:/credentials
  assert.equal(validateCoverImageUrl('https://example.com/art.jpg').valid, true);
  assert.equal(isCloudSyncableCoverUrl('https://example.com/art.jpg'), true);
  assert.equal(validateCoverImageUrl('javascript:alert(1)').valid, false);
  assert.equal(validateCoverImageUrl('https://user:pass@example.com/art.jpg').valid, false);
  const smallDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
  assert.equal(validateCoverImageUrl(smallDataUrl).valid, true);
  assert.equal(validateCoverImageUrl(smallDataUrl).isLocalDataUrl, true);
  assert.equal(isCloudSyncableCoverUrl(smallDataUrl), false);
});

test('playlistBuilder merges tracks without duplicates, resolves other playlists, and computes smart suggestions', () => {
  const t1 = makeTrack({ id: 't1', title: 'Nightcall', artist: 'Kavinsky', genre: 'Synthwave', bpm: 91, durationSec: 258, plays: 500 });
  const t2 = makeTrack({ id: 't2', title: 'Nightcall (Remastered)', artist: 'Kavinsky', genre: 'Synthwave', bpm: 91, durationSec: 258, source: 'deezer' });
  const t3 = makeTrack({ id: 't3', title: 'Midnight City', artist: 'M83', genre: 'Synthwave', bpm: 105, durationSec: 244, plays: 800 });
  const t4 = makeTrack({ id: 't4', title: 'Resonance', artist: 'HOME', genre: 'Synthwave', bpm: 100, durationSec: 212, plays: 400 });
  const t5 = makeTrack({ id: 't5', title: 'Smooth Jazz', artist: 'Miles', genre: 'Jazz', bpm: 140, durationSec: 300, plays: 10 });
  const map = new Map([t1, t2, t3, t4, t5].map((t) => [t.id, t]));

  // Deduplicates exact ID and same normalized (title, artist) across sources
  const merged = mergeUniqueTrackIds(['t1'], ['t1', 't2', 't3'], map);
  assert.deepEqual(merged.mergedIds, ['t1', 't3']);
  assert.deepEqual(merged.addedIds, ['t3']);
  assert.equal(merged.skippedCount, 2);

  const sources = getOtherPlaylistSources(
    [
      {
        id: 'pl-self',
        name: 'Current',
        description: '',
        trackIds: ['t1'],
        createdAt: '2026-12-22',
        updatedAt: '2026-12-22',
        origin: 'user',
        artwork: { palette: ['#000', '#111', '#222'], motif: 'rings' },
      },
      {
        id: 'pl-other',
        name: 'Night Vibes',
        description: '',
        trackIds: ['t3', 't4'],
        createdAt: '2026-12-22',
        updatedAt: '2026-12-22',
        origin: 'user',
        artwork: { palette: ['#000', '#111', '#222'], motif: 'waves' },
      },
    ],
    'pl-self',
    map,
    new Set(['t4'])
  );
  assert.equal(sources.length, 2);
  assert.equal(sources[0].name, 'Liked Songs');
  assert.equal(sources[1].name, 'Night Vibes');

  const suggestions = getSmartTrackSuggestions({
    selectedIds: ['t1'],
    allTracks: [t1, t2, t3, t4, t5],
    trackById: map,
    likedTrackIds: new Set(['t4']),
    limit: 5,
  });
  assert.ok(!suggestions.some((t) => t.id === 't1'));
  assert.equal(suggestions[0].genre, 'Synthwave');

  const stats = computePlaylistDraftStats(['t1', 't3'], map);
  assert.equal(stats.count, 2);
  assert.equal(stats.totalDurationSec, 502);
  assert.equal(stats.artistCount, 2);
});

test('workspaceState sanitizes panel tabs, safe routes, playlist validation, and window bounds', () => {
  assert.equal(sanitizeRightPanelTab('lyrics'), 'lyrics');
  assert.equal(sanitizeRightPanelTab('queue'), 'queue');
  assert.equal(sanitizeRightPanelTab('unknown'), 'now_playing');

  assert.deepEqual(sanitizeWorkspaceRoute({ view: 'library', sourceFilter: 'offline' }), {
    view: 'library',
    sourceFilter: 'offline',
  });
  assert.deepEqual(sanitizeWorkspaceRoute({ view: 'library', sourceFilter: 'bogus' }), {
    view: 'library',
  });
  assert.equal(sanitizeWorkspaceRoute({ view: 'mix', playlist: {}, tracks: [] }), null);
  assert.equal(sanitizeWorkspaceRoute({ view: 'search', query: 'test' }), null);

  const validIds = new Set(['pl-1']);
  assert.deepEqual(sanitizeWorkspaceRoute({ view: 'playlist', playlistId: 'pl-1' }, validIds), {
    view: 'playlist',
    playlistId: 'pl-1',
  });
  assert.equal(sanitizeWorkspaceRoute({ view: 'playlist', playlistId: 'pl-deleted' }, validIds), null);
  assert.equal(
    resolveRestoredPlaylistRoute({ view: 'playlist', playlistId: 'missing' }, [{ id: 'pl-1' }]),
    null
  );
  assert.deepEqual(
    resolveRestoredPlaylistRoute({ view: 'playlist', playlistId: 'pl-1' }, [{ id: 'pl-1' }]),
    { view: 'playlist', playlistId: 'pl-1' }
  );

  assert.deepEqual(parseWorkspaceState('not json'), DEFAULT_WORKSPACE_STATE);
  assert.deepEqual(
    parseWorkspaceState(
      JSON.stringify({
        rightPanelOpen: true,
        rightPanelTab: 'queue',
        lastRoute: { view: 'labs' },
      })
    ),
    {
      rightPanelOpen: true,
      rightPanelTab: 'queue',
      lastRoute: { view: 'labs' },
    }
  );

  assert.deepEqual(clampWindowBoundsState({ width: 320, height: 99999, x: 100, y: 50, maximized: true }), {
    width: 720,
    height: 4320,
    x: 100,
    y: 50,
    maximized: true,
    fullscreen: false,
  });
  assert.deepEqual(clampWindowBoundsState({ width: 1200, height: 800, x: 999999, y: 20, fullscreen: true }), {
    width: 1200,
    height: 800,
    maximized: false,
    fullscreen: true,
  });
});

test('formatDisplayTitle strips Official Lyric Video and bare Visualizer noise without touching real tags', () => {
  assert.equal(formatDisplayTitle('Wenki (Corazón) - Official Lyric Video', 'Ricky Rich'), 'Wenki (Corazón)');
  assert.equal(formatDisplayTitle('MISS KITOKO VISUALIZER', 'THEODORA'), 'MISS KITOKO');
  assert.equal(formatDisplayTitle('Midnight Official Visualizer', 'Artist'), 'Midnight');
  assert.equal(formatDisplayTitle('MON BÉBÉ (feat. Brazy)', 'Theodora'), 'MON BÉBÉ (feat. Brazy)');
  assert.equal(formatDisplayTitle('Visualizer', 'Artist'), 'Visualizer');
});

test('getSmartTrackSuggestionItems attaches match reasons and supports refresh rotation', () => {
  const seed = makeTrack({ id: 's1', title: 'Alpha', artist: 'Theodora', genre: 'Pop', bpm: 120, playable: true });
  const sameArtist = makeTrack({ id: 's2', title: 'Beta', artist: 'Theodora', genre: 'Pop', bpm: 122, playable: true });
  const sameGenre = makeTrack({ id: 's3', title: 'Gamma', artist: 'Other One', genre: 'Pop', bpm: 95, playable: true });
  const sameTempo = makeTrack({ id: 's4', title: 'Delta', artist: 'Other Two', genre: 'Synth', bpm: 124, playable: true });
  const liked = makeTrack({ id: 's5', title: 'Epsilon', artist: 'Other Three', genre: 'Jazz', bpm: 70, playable: true });
  const popular = makeTrack({ id: 's6', title: 'Zeta', artist: 'Other Four', genre: 'Rock', bpm: 155, plays: 5000, playable: true });
  const all = [seed, sameArtist, sameGenre, sameTempo, liked, popular];
  const byId = new Map(all.map((t) => [t.id, t]));

  const items = getSmartTrackSuggestionItems({
    selectedIds: ['s1'],
    allTracks: all,
    trackById: byId,
    likedTrackIds: new Set(['s5']),
    limit: 5,
  });
  const byTrackId = new Map(items.map((item) => [item.track.id, item.reason]));
  assert.equal(byTrackId.get('s2'), 'Same artist');
  assert.equal(byTrackId.get('s3'), 'Same genre');
  assert.equal(byTrackId.get('s4'), 'Similar tempo');
  assert.equal(byTrackId.get('s5'), 'Liked');
  assert.equal(byTrackId.get('s6'), 'Popular');

  const first = getSmartTrackSuggestionItems({
    selectedIds: ['s1'],
    allTracks: all,
    trackById: byId,
    limit: 2,
    refreshOffset: 0,
  });
  const refreshed = getSmartTrackSuggestionItems({
    selectedIds: ['s1'],
    allTracks: all,
    trackById: byId,
    limit: 2,
    refreshOffset: 1,
  });
  assert.equal(refreshed.length, 2);
  assert.notEqual(first[0].track.id, refreshed[0].track.id);
});

test('isOverlongForVibe, isJunkHomeTrack, and getCoreTrackKey block 12m+ mixes and dedupe mashup uploads', () => {
  const normalSong = makeTrack({ id: 'd1', title: 'Midnight', artist: 'Nova', durationSec: 215, playable: true });
  const twelveMinMix = makeTrack({ id: 'd2', title: 'Midnight Drive Mix', artist: 'DJ Set', durationSec: 720, playable: true });
  const djSetShort = makeTrack({ id: 'd3', title: 'Boiler Room DJ Set', artist: 'Club', durationSec: 320, playable: true });
  const fullAlbum = makeTrack({ id: 'd4', title: 'Night Tapes Full Album', artist: 'Artist', durationSec: 400, playable: true });
  const previewOk = makeTrack({ id: 'd5', title: 'Short Preview', artist: 'Pop', durationSec: 30, fullDurationSec: 210, isPreview: true, playable: true });
  const previewLong = makeTrack({ id: 'd6', title: 'Long Mix Preview', artist: 'DJ', durationSec: 30, fullDurationSec: 780, isPreview: true, playable: true });

  assert.equal(isOverlongForVibe(normalSong), false);
  assert.equal(isOverlongForVibe(twelveMinMix), true);
  assert.equal(isOverlongForVibe(previewOk), false);
  assert.equal(isOverlongForVibe(previewLong), true);
  assert.equal(isJunkHomeTrack(twelveMinMix), true);
  assert.equal(isJunkHomeTrack(djSetShort), true);
  assert.equal(isJunkHomeTrack(fullAlbum), true);
  assert.equal(isJunkHomeTrack(normalSong), false);

  const m1 = makeTrack({ id: 'm1', title: 'Titanium x Please Me (', artist: 'TRUE CHAD', playable: true });
  const m2 = makeTrack({ id: 'm2', title: 'Titanium x Please Me (Official Audio)', artist: 'TRUE CHAD - Topic', playable: true });
  const m3 = makeTrack({ id: 'm3', title: 'Titanium x Please Me (Slowed)', artist: 'TRUE CHAD Official', playable: true });
  assert.equal(getCoreTrackKey(m1), getCoreTrackKey(m2));
  assert.equal(getCoreTrackKey(m2), getCoreTrackKey(m3));
});

test('rerankWithMMRAndDiversity enforces 9m duration cap, drops off-vibe random tracks, and respects era', () => {
  const seed = makeTrack({
    id: 'v-seed',
    title: 'Night Pulse',
    artist: 'Theodora',
    genre: 'Afropop',
    bpm: 118,
    energy: 0.72,
    year: 2025,
    source: 'youtube',
    playable: true,
  });
  const matchingPeer = makeTrack({
    id: 'v-match',
    title: 'Sunlit Groove',
    artist: 'Brazy',
    genre: 'Afropop',
    bpm: 120,
    energy: 0.74,
    year: 2024,
    source: 'deezer',
    isPreview: true,
    fullDurationSec: 200,
    playable: true,
  });
  const overlongTwelveMin = makeTrack({
    id: 'v-long',
    title: 'Night Pulse Extended',
    artist: 'Brazy',
    genre: 'Afropop',
    bpm: 118,
    durationSec: 750,
    year: 2025,
    source: 'youtube',
    playable: true,
  });
  const randomOldYt = makeTrack({
    id: 'v-rand',
    title: 'Totally Unrelated Classic',
    artist: 'Wham!',
    genre: 'Synth-pop',
    bpm: 145,
    energy: 0.3,
    year: 1984,
    source: 'youtube',
    plays: 999999,
    durationSec: 240,
    playable: true,
  });

  const centroid = buildPlaylistTasteCentroid([seed], seed.title);
  const picks = rerankWithMMRAndDiversity([overlongTwelveMin, randomOldYt, matchingPeer], centroid, {
    anchorTrack: seed,
    relatedArtists: ['Brazy'],
    strictVibe: true,
    maxCount: 5,
  });

  assert.deepEqual(
    picks.map((t) => t.id),
    ['v-match']
  );
});

test('prioritizeByExposure and buildCuratedHomeShelves cap cross-mix duplicates and filter junk genres/artists', () => {
  const pool = Array.from({ length: 30 }, (_, i) =>
    makeTrack({
      id: `cx-${i}`,
      title: `Track ${i}`,
      artist: i < 2 ? 'Deep House Chill' : `Artist ${i % 10}`,
      genre: i % 3 === 0 ? 'YouTube Music' : i % 2 === 0 ? 'Hip-Hop' : 'R&B',
      year: i === 29 ? 1984 : 2024,
      durationSec: i === 28 ? 760 : 200,
      source: 'youtube',
      playable: true,
    })
  );

  // prioritizeByExposure prefers 0-use tracks over 1-use and drops 3-use when fresh tracks exist
  const exposure = new Map<string, number>();
  exposure.set(getCoreTrackKey(pool[2]), 3);
  exposure.set(getCoreTrackKey(pool[3]), 1);
  const ranked = prioritizeByExposure(pool.slice(2, 14), exposure, { maxUses: 3, minFallbackCount: 4 });
  assert.equal(ranked.some((t) => t.id === 'cx-2'), false);
  assert.equal(ranked[ranked.length - 1].id, 'cx-3');

  const shelves = buildCuratedHomeShelves({
    tracks: pool,
    playlists: [],
    likedTrackIds: new Set(['cx-3', 'cx-4', 'cx-5', 'cx-6']),
    recentIds: ['cx-3', 'cx-4'],
    playCounts: { 'cx-3': 8, 'cx-4': 6 },
    followedArtists: ['Artist 3', 'Artist 4'],
    personalizedArtists: ['Artist 3', 'Artist 4'],
  });

  // Never surface "YouTube Music" as a mix title or "Deep House Chill" as a radio artist
  for (const station of shelves.stations) {
    assert.equal(/deep house chill/i.test(station.title), false);
  }
  for (const shelf of shelves.moreLikeArtists) {
    for (const item of shelf.items) {
      if (item.kind === 'mix') {
        assert.equal(/youtube music/i.test(item.title), false);
      }
    }
    const trackTitles = shelf.items
      .filter((i): i is Extract<typeof i, { kind: 'track' }> => i.kind === 'track')
      .map((i) => i.title.toLowerCase());
    assert.equal(new Set(trackTitles).size, trackTitles.length);
  }

  // No track should exceed 3 appearances inside the 6 Daily Mixes (when library has variety)
  const dailyCounts = new Map<string, number>();
  for (const dm of shelves.madeFor.filter((m) => m.id.startsWith('daily-mix-'))) {
    for (const tr of dm.tracks) {
      const k = getCoreTrackKey(tr);
      dailyCounts.set(k, (dailyCounts.get(k) ?? 0) + 1);
      assert.equal(isOverlongForVibe(tr), false);
    }
  }
  const overused = Array.from(dailyCounts.values()).filter((c) => c > 3);
  assert.equal(overused.length, 0);
});

test('trackQuality blocks AI slop, SEO spam, and low-trust uploads without false positives on real songs', () => {
  // Explicit slop / AI / spam uploads must be rejected
  assert.equal(
    isLikelyAiOrSlopTrack(makeTrack({ title: 'Neon Rain (Made with Suno AI)', artist: 'CyberDream' })),
    true
  );
  assert.equal(
    isLikelyAiOrSlopTrack(
      makeTrack({
        title: 'O Holy Night 🎄 | Beautiful Irish Celtic Christmas Carol | Gaelic Whispers',
        artist: 'Gaelic Whispers',
      })
    ),
    true
  );
  assert.equal(
    isLikelyAiOrSlopTrack(makeTrack({ title: 'BEYOND BORDERS (FREE AUDIUS EXCLUSIVE)', artist: 'PromoGuy' })),
    true
  );
  assert.equal(
    isLikelyAiOrSlopTrack(makeTrack({ title: 'Deep Sleep 432Hz Healing Frequency', artist: 'Zen Studio' })),
    true
  );
  assert.equal(
    isLikelyAiOrSlopTrack(makeTrack({ title: 'Titanium x Please Me (', artist: 'TRUE CHAD' })),
    true
  );
  assert.equal(
    isLikelyAiOrSlopTrack(makeTrack({ title: "Racin' to the Grave", artist: 'Release' })),
    true
  );
  assert.equal(isSlopArtistName('Deep House Chill'), true);
  assert.equal(isSlopArtistName('Udio AI'), true);

  // Legitimate real songs must pass cleanly
  const legit1 = makeTrack({ title: 'Purple Rain', artist: 'Prince', genre: 'Rock', source: 'youtube', formatLabel: 'YouTube Music · Studio' });
  const legit2 = makeTrack({ title: 'Midnight Rain', artist: 'Taylor Swift', genre: 'Pop', source: 'deezer' });
  const legit3 = makeTrack({ title: 'Last Christmas', artist: 'Wham!', genre: 'Pop', source: 'youtube', formatLabel: 'YouTube Music · Studio' });
  const legit4 = makeTrack({ title: 'All I Want for Christmas Is You', artist: 'Mariah Carey', genre: 'Pop', source: 'youtube' });
  assert.equal(isLikelyAiOrSlopTrack(legit1), false);
  assert.equal(isLikelyAiOrSlopTrack(legit2), false);
  assert.equal(isLikelyAiOrSlopTrack(legit3), false);
  assert.equal(isLikelyAiOrSlopTrack(legit4), false);
  assert.equal(isCleanMusicTrack(legit1, { strictSourceTrust: true }), true);

  // Low-play Audius & unvetted open sources are treated as low-trust for algorithmic vibes
  const bedroomAudius = makeTrack({ id: 'aud-low', title: 'My First Beat', artist: 'BedroomKid', source: 'audius', plays: 18 });
  const popularAudius = makeTrack({ id: 'aud-hi', title: 'Club Anthem', artist: 'Real DJ', source: 'audius', plays: 42000 });
  const jamendoTrack = makeTrack({ id: 'jam-low', title: 'CC Guitar', artist: 'Indie Folk', source: 'jamendo', plays: 50 });
  assert.equal(isLowTrustAlgorithmicTrack(bedroomAudius, { minAudiusPlays: 500 }), true);
  assert.equal(isLowTrustAlgorithmicTrack(popularAudius, { minAudiusPlays: 500 }), false);
  assert.equal(isLowTrustAlgorithmicTrack(jamendoTrack), true);
  assert.ok(getTrackQualityScore(legit1) > getTrackQualityScore(bedroomAudius));
  assert.ok(getTrackQualityScore(popularAudius) > getTrackQualityScore(bedroomAudius));
});

test('buildTasteProfile ignores AI slop tracks and vibe reranker filters slop and low-play Audius spam', () => {
  const realTrack = makeTrack({
    id: 'real-1',
    title: 'After Hours',
    artist: 'The Weeknd',
    genre: 'R&B',
    year: 2020,
    durationSec: 361,
    source: 'youtube',
    formatLabel: 'YouTube Music · Studio',
  });
  const aiSlopTrack = makeTrack({
    id: 'slop-1',
    title: 'Velvet Shadows (AI Generated Song)',
    artist: 'Suno Beats',
    genre: 'Synth',
    source: 'youtube',
    durationSec: 185,
  });
  const lowAudius = makeTrack({
    id: 'aud-spam',
    title: 'Midnight Loop',
    artist: 'TinyUploader',
    genre: 'R&B',
    year: 2024,
    durationSec: 195,
    source: 'audius',
    plays: 12,
  });
  const peerStudio = makeTrack({
    id: 'peer-1',
    title: 'Call Out My Name',
    artist: 'Bryson Tiller',
    genre: 'R&B',
    year: 2021,
    durationSec: 210,
    source: 'youtube',
    formatLabel: 'YouTube Music · Studio',
  });
  const peerStudio2 = makeTrack({
    id: 'peer-2',
    title: 'Die For You',
    artist: 'PARTYNEXTDOOR',
    genre: 'R&B',
    year: 2022,
    durationSec: 205,
    source: 'youtube',
    formatLabel: 'YouTube Music · Studio',
  });

  const profile = buildTasteProfile(
    [realTrack, aiSlopTrack],
    new Set(['real-1', 'slop-1']),
    ['slop-1', 'real-1'],
    ['The Weeknd', 'Suno AI']
  );
  assert.equal(profile.topArtists.includes('Suno Beats'), false);
  assert.equal(profile.topArtists.includes('Suno AI'), false);
  assert.equal(profile.topArtists.includes('The Weeknd'), true);

  const queries = buildTasteDiscoveryQueries({
    ...profile,
    topArtists: ['The Weeknd', 'SZA'],
  });
  assert.equal(queries.some((q) => /\bmix\b/i.test(q)), false);

  const centroid = buildPlaylistTasteCentroid([realTrack], 'Late Night R&B', { anchorTrack: realTrack });
  const picked = rerankWithMMRAndDiversity([aiSlopTrack, lowAudius, peerStudio, peerStudio2], centroid, {
    anchorTrack: realTrack,
    maxCount: 2,
    strictVibe: true,
  });
  assert.equal(picked.some((t) => t.id === 'slop-1'), false);
  assert.equal(picked.some((t) => t.id === 'aud-spam'), false);
  assert.equal(picked.length, 2);
});

test('Innertube parsers drop 12m+ mixes, AI slop titles, and never emit fake YouTube Music genre', () => {
  const nextFixture = {
    contents: {
      singleColumnMusicWatchNextResultsRenderer: {
        tabbedRenderer: {
          watchNextTabbedResultsRenderer: {
            tabs: [
              {
                tabRenderer: {
                  content: {
                    musicQueueRenderer: {
                      content: {
                        playlistPanelRenderer: {
                          contents: [
                            {
                              playlistPanelVideoRenderer: {
                                videoId: 'goodvid1234',
                                title: { runs: [{ text: 'Midnight City' }] },
                                longBylineText: { runs: [{ text: 'M83' }, { text: ' • ' }, { text: 'Hurry Up' }] },
                                lengthText: { runs: [{ text: '4:03' }] },
                              },
                            },
                            {
                              playlistPanelVideoRenderer: {
                                videoId: 'longvid1234',
                                title: { runs: [{ text: 'Deep House Session' }] },
                                longBylineText: { runs: [{ text: 'DJ Test' }] },
                                lengthText: { runs: [{ text: '14:22' }] },
                              },
                            },
                            {
                              playlistPanelVideoRenderer: {
                                videoId: 'slopvid1234',
                                title: { runs: [{ text: 'Cozy Rain 🌧️ | Relaxing Jazz | Cafe AI' }] },
                                longBylineText: { runs: [{ text: 'Suno AI' }] },
                                lengthText: { runs: [{ text: '3:12' }] },
                              },
                            },
                          ],
                        },
                      },
                    },
                  },
                },
              },
            ],
          },
        },
      },
    },
  };

  const parsed = parseInnertubeNextTracks(nextFixture, 10);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].youtubeVideoId, 'goodvid1234');
  assert.equal(parsed[0].genre, '');
  assert.equal(parsed[0].album, 'Hurry Up');
});

test('Spotify-like active collection clearing handles vibe, autoplay, queue picks, and stale session restore', () => {
  // Vibe / autoplay / continuation labels always indicate non-playlist random playback
  assert.equal(isAutoplayOrVibeLabel('More like After Dark x Sweater Weather'), true);
  assert.equal(isAutoplayOrVibeLabel('Continuing from Deaduo'), true);
  assert.equal(isAutoplayOrVibeLabel('Similar to Sweater Weather'), true);
  assert.equal(isAutoplayOrVibeLabel('Autoplay'), true);
  assert.equal(isAutoplayOrVibeLabel('Offline Autoplay'), true);
  assert.equal(isAutoplayOrVibeLabel('Recently played'), true);
  assert.equal(isAutoplayOrVibeLabel('Deaduo'), false);

  // Queue picks: keep playlist active only when playing a non-continuation track inside the playlist context
  assert.equal(
    shouldClearActiveCollectionForQueuePick({
      trackId: 't2',
      isContinuationTrack: false,
      contextTrackIds: ['t1', 't2', 't3'],
    }),
    false
  );
  assert.equal(
    shouldClearActiveCollectionForQueuePick({
      trackId: 't2',
      isContinuationTrack: true,
      contextTrackIds: ['t1', 't2', 't3'],
    }),
    true
  );
  assert.equal(
    shouldClearActiveCollectionForQueuePick({
      trackId: 'after-dark',
      isContinuationTrack: false,
      contextTrackIds: ['t1', 't2', 't3'],
    }),
    true
  );

  // Session restore clears stale playlist active keys that don't match the playing track/context
  const playlists = [{ id: 'deaduo', name: 'Deaduo', trackIds: ['t1', 't2'] }];
  assert.equal(
    sanitizeRestoredActiveCollectionKey({
      activeCollectionKey: 'playlist:deaduo',
      currentTrackId: 't1',
      queueContextLabel: 'Deaduo',
      playlists,
    }),
    'playlist:deaduo'
  );
  assert.equal(
    sanitizeRestoredActiveCollectionKey({
      activeCollectionKey: 'playlist:deaduo',
      currentTrackId: 'after-dark',
      queueContextLabel: 'Deaduo',
      playlists,
    }),
    null
  );
  assert.equal(
    sanitizeRestoredActiveCollectionKey({
      activeCollectionKey: 'playlist:deaduo',
      currentTrackId: 't1',
      queueContextLabel: 'More like After Dark x Sweater Weather',
      playlists,
    }),
    null
  );
  assert.equal(
    sanitizeRestoredActiveCollectionKey({
      activeCollectionKey: 'playlist:deaduo',
      currentTrackId: 't1',
      continuationStartTrackId: 't1',
      continuationLabel: 'Continuing from Deaduo',
      playlists,
    }),
    null
  );
  assert.equal(
    sanitizeRestoredActiveCollectionKey({
      activeCollectionKey: 'playlist:deleted-pl',
      currentTrackId: 't1',
      queueContextLabel: 'Deleted',
      playlists,
    }),
    null
  );
});

test('confirmed AI artists, AI disclosure text, and slop edit variants are detected accurately', () => {
  assert.equal(isConfirmedAiArtist('The Velvet Sundown'), true);
  assert.equal(isConfirmedAiArtist('The Velvet Sundown Band'), true);
  assert.equal(isConfirmedAiArtist('Aventhis Official'), true);
  assert.equal(isConfirmedAiArtist('Aventhis'), true);
  assert.equal(isConfirmedAiArtist('Breaking Rust'), true);
  assert.equal(isConfirmedAiArtist('Xania Monet'), true);
  assert.equal(isConfirmedAiArtist('Enlly Blue'), true);
  assert.equal(isConfirmedAiArtist('Some Producer feat. Breaking Rust'), true);
  assert.equal(isConfirmedAiArtist('The Velvet Underground'), false);
  assert.equal(isConfirmedAiArtist('Daft Punk'), false);
  assert.equal(isConfirmedAiArtist('Tame Impala'), false);

  assert.equal(hasAiDisclosureText('Track made with Suno v4 and mastered at home'), true);
  assert.equal(hasAiDisclosureText('Generated with Udio for late night vibes'), true);
  assert.equal(hasAiDisclosureText('This video contains altered or synthetic content.'), true);
  assert.equal(hasAiDisclosureText('Listen on suno.com/song/123'), true);
  assert.equal(hasAiDisclosureText('Recorded live at Abbey Road Studios, London 2024.'), false);

  assert.equal(isSlopEditVariant('Your Next Opponent is... YOU (Slowed)'), true);
  assert.equal(isSlopEditVariant('MONTAGEM (Ultra Slowed + Reverb)'), true);
  assert.equal(isSlopEditVariant('Night Drive [Sped Up]'), true);
  assert.equal(isSlopEditVariant('Echoes - Nightcore'), true);
  assert.equal(isSlopEditVariant('Bassline (8D Audio)'), true);
  assert.equal(isSlopEditVariant('Pulse (Bass Boosted)'), true);
  assert.equal(isSlopEditVariant('Blinding Lights'), false);
  assert.equal(isSlopEditVariant('Daylight (Acoustic)'), false);
  assert.equal(isSlopEditVariant('Midnight (Radio Edit)'), false);

  assert.equal(isLikelyAiOrSlopTrack(makeTrack({ title: 'Dust on the Road', artist: 'The Velvet Sundown' })), true);
  assert.equal(isLikelyAiOrSlopTrack(makeTrack({ title: 'Neon Sunset', artist: 'Aura Vault' })), true);
  assert.equal(isLikelyAiOrSlopTrack(makeTrack({ title: 'Midnight Drive', artist: 'Slowed Station' })), true);
  assert.equal(isLikelyAiOrSlopTrack(makeTrack({ title: 'Drift Kings', artist: 'Phonk Hub' })), true);
  assert.equal(isLikelyAiOrSlopTrack(makeTrack({ title: 'Aura Farming Beat', artist: 'Independent Kid' })), true);
  assert.equal(isLikelyAiOrSlopTrack(makeTrack({ title: 'Ultra Slowed + Reverb', artist: 'Random' })), true);
  assert.equal(isLikelyAiOrSlopTrack(makeTrack({ title: '10 Hours Rain Study', artist: 'Calm Room' })), true);
  assert.equal(
    isLikelyAiOrSlopTrack(makeTrack({ title: 'Original Track', artist: 'Real Band', subtitle: 'Created with Suno AI' })),
    true
  );
  assert.equal(isLikelyAiOrSlopTrack(makeTrack({ title: 'Instant Crush', artist: 'Daft Punk' })), false);
  assert.ok(
    getTrackQualityScore(makeTrack({ title: 'Song (Slowed)', artist: 'Ryutqc', source: 'youtube' })) <
      getTrackQualityScore(makeTrack({ title: 'Song', artist: 'Ryutqc', source: 'youtube' }))
  );
});

test('parseInnertubeMusicSearchTracks strips bare comma album metadata to Single', () => {
  const fixture = {
    contents: {
      tabbedSearchResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      musicShelfRenderer: {
                        contents: [
                          {
                            musicResponsiveListItemRenderer: {
                              overlay: {
                                musicItemThumbnailOverlayRenderer: {
                                  content: {
                                    musicPlayButtonRenderer: {
                                      playNavigationEndpoint: {
                                        watchEndpoint: { videoId: 'commafix123' },
                                      },
                                    },
                                  },
                                },
                              },
                              thumbnail: {
                                musicThumbnailRenderer: {
                                  thumbnail: {
                                    thumbnails: [{ url: 'https://lh3.googleusercontent.com/cover=w120-h120' }],
                                  },
                                },
                              },
                              flexColumns: [
                                {
                                  musicResponsiveListItemFlexColumnRenderer: {
                                    text: { runs: [{ text: 'Your Next Opponent' }] },
                                  },
                                },
                                {
                                  musicResponsiveListItemFlexColumnRenderer: {
                                    text: {
                                      runs: [
                                        { text: 'Ryutqc' },
                                        { text: ' • ' },
                                        { text: ',' },
                                        { text: ' • ' },
                                        { text: '2:15' },
                                      ],
                                    },
                                  },
                                },
                              ],
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  };

  const parsed = parseInnertubeMusicSearchTracks(fixture, 5);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].artist, 'Ryutqc');
  assert.equal(parsed[0].album, 'Single');
  assert.equal(parsed[0].durationSec, 135);
});

test('extractAmbientPaletteFromPixels captures dual-tone earthy hues and detects monochrome covers', () => {
  const fillRgba = (pixels: Array<[number, number, number, number]>) => {
    const out: number[] = [];
    for (const [r, g, b, a] of pixels) out.push(r, g, b, a);
    return out;
  };

  // Warm terracotta (dominant) + muted dusty teal/slate (secondary)
  const twoTone: Array<[number, number, number, number]> = [];
  for (let i = 0; i < 65; i++) twoTone.push([188, 96, 66, 255]); // warm terracotta
  for (let i = 0; i < 35; i++) twoTone.push([78, 108, 118, 255]); // muted teal/slate
  const palette = extractAmbientPaletteFromPixels(fillRgba(twoTone));
  assert.ok(palette);
  assert.equal(palette.isMonochrome, false);
  const [pR, pG, pB] = palette.primaryRgb.split(',').map((v) => Number(v.trim()));
  const [sR, sG, sB] = palette.secondaryRgb.split(',').map((v) => Number(v.trim()));
  assert.ok(pR > pB, `Expected warm primary RGB, got ${palette.primaryRgb}`);
  assert.ok(sB >= sR, `Expected cool secondary RGB, got ${palette.secondaryRgb}`);
  assert.notEqual(palette.primaryRgb, palette.secondaryRgb);

  // Muted earthy single-hue cover (s ~ 0.14) should NOT be flagged monochrome
  const earthyMuted: Array<[number, number, number, number]> = [];
  for (let i = 0; i < 100; i++) earthyMuted.push([128, 112, 98, 255]);
  const earthyPalette = extractAmbientPaletteFromPixels(fillRgba(earthyMuted));
  assert.ok(earthyPalette);
  assert.equal(earthyPalette.isMonochrome, false);

  // Pure grayscale cover should flag monochrome AND emit neutral silver/slate tones (never red)
  const gray: Array<[number, number, number, number]> = [];
  for (let i = 0; i < 100; i++) gray.push([90, 90, 90, 255]);
  const grayPalette = extractAmbientPaletteFromPixels(fillRgba(gray));
  assert.ok(grayPalette);
  assert.equal(grayPalette.isMonochrome, true);
  const [gR, gG, gB] = grayPalette.primaryRgb.split(',').map((v) => Number(v.trim()));
  assert.ok(
    Math.max(gR, gG, gB) - Math.min(gR, gG, gB) <= 10,
    `Expected neutral silver/slate RGB for gray cover, got ${grayPalette.primaryRgb}`
  );
  assert.notEqual(grayPalette.primaryRgb, '208, 24, 64');

  // harmonizeCoverTone keeps hue while bounding extreme lightness
  const harmonized = harmonizeCoverTone(255, 220, 200);
  const [hR, hG, hB] = harmonized.split(',').map((v) => Number(v.trim()));
  assert.ok(hR >= hG && hG >= hB);
  assert.ok(hR < 255);
});

test('dragLogic serializes/parses payloads safely and rejects malformed input', () => {
  const serialized = serializeTrackDragPayload({
    trackId: 'trk-42',
    source: 'table',
    index: 3,
    playlistId: 'pl-1',
  });
  assert.deepEqual(parseTrackDragPayload(serialized), {
    trackId: 'trk-42',
    source: 'table',
    index: 3,
    playlistId: 'pl-1',
  });
  assert.equal(parseTrackDragPayload(''), null);
  assert.equal(parseTrackDragPayload('{broken'), null);
  assert.equal(parseTrackDragPayload(JSON.stringify({ trackId: '', source: 'table', index: 0 })), null);
  assert.equal(parseTrackDragPayload(JSON.stringify({ trackId: 'x', source: 'other', index: 0 })), null);
  assert.equal(parseTrackDragPayload(JSON.stringify({ trackId: 'x', source: 'queue', index: -1 })), null);
  assert.equal(parseTrackDragPayload(JSON.stringify({ trackId: 'x', source: 'queue', index: 1.5 })), null);
});

test('dragLogic distinguishes external file drops from internal Vesper track drags', () => {
  assert.equal(hasDraggedFiles({ types: ['Files'] }), true);
  assert.equal(hasDraggedFiles({ types: ['Files', VESPER_TRACK_DRAG_MIME] }), false);
  assert.equal(hasDraggedFiles({ types: ['text/plain'] }), false);
  assert.equal(hasDraggedFiles(null), false);

  assert.equal(hasDraggedVesperTrack({ types: [VESPER_TRACK_DRAG_MIME, 'text/plain'] }), true);
  assert.equal(hasDraggedVesperTrack({ types: ['Files'] }), false);
  assert.equal(hasDraggedVesperTrack(undefined), false);
});

test('dragLogic computes exact before/after drop positions and reorder indices', () => {
  assert.equal(computeDropPosition(110, 100, 40), 'before');
  assert.equal(computeDropPosition(120, 100, 40), 'after');
  assert.equal(computeDropPosition(135, 100, 40), 'after');
  assert.equal(computeDropPosition(100, 100, 0), 'before');

  const base = ['A', 'B', 'C', 'D'];
  // Downward drags
  assert.equal(computeReorderedIndex(0, 1, 'before', 4), null); // A before B -> no-op
  const idxAafterB = computeReorderedIndex(0, 1, 'after', 4);
  assert.equal(idxAafterB, 1);
  assert.deepEqual(reorderArrayItems(base, 0, idxAafterB!), ['B', 'A', 'C', 'D']);

  const idxAafterD = computeReorderedIndex(0, 3, 'after', 4);
  assert.equal(idxAafterD, 3);
  assert.deepEqual(reorderArrayItems(base, 0, idxAafterD!), ['B', 'C', 'D', 'A']);

  const idxAbeforeD = computeReorderedIndex(0, 3, 'before', 4);
  assert.equal(idxAbeforeD, 2);
  assert.deepEqual(reorderArrayItems(base, 0, idxAbeforeD!), ['B', 'C', 'A', 'D']);

  // Upward drags
  assert.equal(computeReorderedIndex(2, 1, 'after', 4), null); // C after B -> no-op
  const idxCbeforeB = computeReorderedIndex(2, 1, 'before', 4);
  assert.equal(idxCbeforeB, 1);
  assert.deepEqual(reorderArrayItems(base, 2, idxCbeforeB!), ['A', 'C', 'B', 'D']);

  const idxDbeforeA = computeReorderedIndex(3, 0, 'before', 4);
  assert.equal(idxDbeforeA, 0);
  assert.deepEqual(reorderArrayItems(base, 3, idxDbeforeA!), ['D', 'A', 'B', 'C']);

  // Same item & invalid bounds
  assert.equal(computeReorderedIndex(1, 1, 'before', 4), null);
  assert.equal(computeReorderedIndex(-1, 2, 'before', 4), null);
  assert.equal(computeReorderedIndex(0, 4, 'before', 4), null);
  assert.equal(computeReorderedIndex(0, 0, 'after', 1), null);
});

test('dragLogic computes smooth edge auto-scroll and clamped drag depth', () => {
  assert.ok(computeAutoScrollDelta(10, 0, 500, 56, 14) < 0);
  assert.ok(computeAutoScrollDelta(490, 0, 500, 56, 14) > 0);
  assert.equal(computeAutoScrollDelta(250, 0, 500, 56, 14), 0);

  assert.equal(nextDragDepth(0, 1), 1);
  assert.equal(nextDragDepth(1, -1), 0);
  assert.equal(nextDragDepth(0, -1), 0);
});

test('musicImport detects audio and CSV files accurately', () => {
  assert.equal(isSupportedAudioFile({ name: 'track.mp3', type: 'audio/mpeg', size: 1024 }), true);
  assert.equal(isSupportedAudioFile({ name: 'song.FLAC', type: '', size: 4096 }), true);
  assert.equal(isSupportedAudioFile({ name: 'empty.mp3', type: 'audio/mpeg', size: 0 }), false);
  assert.equal(isSupportedAudioFile({ name: 'cover.png', type: 'image/png', size: 2048 }), false);
  assert.equal(isSupportedAudioFile({ name: 'notes.pdf', type: 'application/pdf', size: 2048 }), false);

  assert.equal(isCsvFile({ name: 'Liked_Songs.csv', type: '' }), true);
  assert.equal(isCsvFile({ name: 'playlist.txt', type: 'text/csv' }), true);
  assert.equal(isCsvFile({ name: 'song.mp3', type: 'audio/mpeg' }), false);
});

test('musicImport parses audio filenames cleanly with smart folder fallback', () => {
  const twoPart = parseAudioFilename('01 - Daft Punk - Instant Crush (Official Audio).flac');
  assert.equal(twoPart.artist, 'Daft Punk');
  assert.equal(twoPart.title, 'Instant Crush');
  assert.equal(twoPart.formatExt, 'FLAC');

  const threePart = parseAudioFilename('Frank Ocean - Blonde - Pink + White.m4a');
  assert.equal(threePart.artist, 'Frank Ocean');
  assert.equal(threePart.album, 'Blonde');
  assert.equal(threePart.title, 'Pink + White');

  const withFolder = parseAudioFilename('02. Midnight_City.mp3', 'M83');
  assert.equal(withFolder.artist, 'M83');
  assert.equal(withFolder.title, 'Midnight City');

  const genericFolder = parseAudioFilename('03_Ocean_Eyes.wav', 'Downloads');
  assert.notEqual(genericFolder.artist, 'Downloads');
  assert.equal(genericFolder.title, 'Ocean Eyes');
});

test('musicImport classifies batches, deduplicates, separates CSV, and enforces limits', () => {
  const mkFile = (name: string, size: number, type: string, relativeFolder?: string) => {
    const f = { name, size, type, relativeFolder } as File & { relativeFolder?: string };
    return f;
  };
  const files = [
    mkFile('Daft Punk - One More Time.mp3', 5000, 'audio/mpeg'),
    mkFile('Daft Punk - One More Time.mp3', 5000, 'audio/mpeg'),
    mkFile('Exportify_Playlist.csv', 1200, 'text/csv'),
    mkFile('poster.jpg', 2000, 'image/jpeg'),
    mkFile('huge.flac', 300 * 1024 * 1024, 'audio/flac'),
    mkFile('Extra 1.mp3', 1000, 'audio/mpeg'),
    mkFile('Extra 2.mp3', 1000, 'audio/mpeg'),
  ];
  const res = classifyImportFiles(
    files,
    [{ title: 'One More Time', artist: 'Daft Punk', filePath: 'Daft Punk - One More Time.mp3', offlineSizeBytes: 5000 }],
    { maxFiles: 3 }
  );
  assert.equal(res.csvFiles.length, 1);
  assert.equal(res.unsupportedCount, 1);
  assert.equal(res.oversizedCount, 1);
  assert.equal(res.duplicateCount, 2);
  assert.equal(res.accepted.length, 3);
  assert.equal(res.truncatedCount, 1);
});

test('musicImport validates direct HTTPS audio URLs strictly', () => {
  const valid = validateDirectAudioUrl('https://cdn.example.com/audio/01%20-%20Artist%20-%20Horizon.mp3');
  assert.equal(valid.valid, true);
  assert.equal(valid.artist, 'Artist');
  assert.equal(valid.title, 'Horizon');
  assert.equal(valid.formatLabel, 'Stream · MP3');

  assert.equal(validateDirectAudioUrl('').valid, false);
  assert.equal(validateDirectAudioUrl('http://cdn.example.com/song.mp3').valid, false);
  assert.equal(validateDirectAudioUrl('javascript:alert(1)').valid, false);
  assert.equal(validateDirectAudioUrl('https://localhost/song.mp3').valid, false);
  assert.equal(validateDirectAudioUrl('https://192.168.1.10/song.mp3').valid, false);
  assert.equal(validateDirectAudioUrl('https://user:pass@cdn.example.com/song.mp3').valid, false);
});

test('desktop offline download URL builder prefers direct HTTPS streams without static proxy paths', () => {
  const httpsStream = 'https://creatornode.audius.co/tracks/cidstream/abc.mp3';
  const directOnly = buildAudioDownloadAttemptUrls(httpsStream, 'Artist - Song.mp3', {
    preferDirect: true,
  });
  assert.deepEqual(directOnly, [httpsStream]);

  const withProxyFallback = buildAudioDownloadAttemptUrls(httpsStream, 'Artist - Song.mp3', {
    preferDirect: false,
  });
  assert.equal(withProxyFallback.length, 2);
  assert.ok(withProxyFallback[0].includes('/api/audio/download?'));
  assert.equal(withProxyFallback[1], httpsStream);

  assert.deepEqual(
    buildAudioDownloadAttemptUrls('/api/ccmixter/stream?id=42', 'a.mp3', { preferDirect: true }),
    []
  );
  assert.deepEqual(
    buildAudioDownloadAttemptUrls('/api/ccmixter/stream?id=42', 'a.mp3', { preferDirect: false }),
    ['/api/ccmixter/stream?id=42']
  );

  assert.deepEqual(
    buildAudioDownloadAttemptUrls('blob:http://tauri.localhost/1234', 'a.mp3', {
      preferDirect: true,
    }),
    ['blob:http://tauri.localhost/1234']
  );
  assert.deepEqual(
    buildAudioDownloadAttemptUrls('http://insecure.example.com/a.mp3', 'a.mp3', {
      preferDirect: true,
    }),
    []
  );
  assert.deepEqual(
    buildAudioDownloadAttemptUrls('javascript:alert(1)', 'a.mp3', { preferDirect: false }),
    []
  );
});

test('resolveWebAudioStreamUrl avoids dead proxy URLs in desktop/static direct mode', () => {
  const archiveUrl = 'https://archive.org/download/sample-item/track.mp3';
  assert.equal(resolveWebAudioStreamUrl(archiveUrl, { preferDirect: true }), archiveUrl);
  assert.ok(
    resolveWebAudioStreamUrl(archiveUrl, { preferDirect: false }).startsWith('/api/audio/stream?url=')
  );
  assert.equal(resolveWebAudioStreamUrl('/api/ccmixter/stream?id=1', { preferDirect: true }), '');
  assert.equal(
    resolveWebAudioStreamUrl('/api/ccmixter/stream?id=1', { preferDirect: false }),
    '/api/ccmixter/stream?id=1'
  );
  assert.equal(
    resolveWebAudioStreamUrl('blob:http://tauri.localhost/xyz', { preferDirect: true }),
    'blob:http://tauri.localhost/xyz'
  );
});

test('isDirectDownloadableTrack accepts HTTPS local URLs and open providers, and inferAudioExtension handles m4p', () => {
  assert.equal(
    isDirectDownloadableTrack({
      source: 'local',
      playable: true,
      streamUrl: 'https://cdn.example.com/audio/track.mp3',
    }),
    true
  );
  assert.equal(
    isDirectDownloadableTrack({
      source: 'local',
      playable: true,
      streamUrl: 'http://cdn.example.com/audio/track.mp3',
    }),
    false
  );
  assert.equal(
    isDirectDownloadableTrack({
      source: 'local',
      playable: true,
      streamUrl: '',
    }),
    false
  );
  assert.equal(
    isDirectDownloadableTrack({
      source: 'jamendo',
      playable: true,
      streamUrl: 'https://mp3l.jamendo.com/track.mp3',
    }),
    false
  );
  for (const src of ['wikimedia', 'phishin', 'itunes'] as const) {
    assert.equal(
      isDirectDownloadableTrack({
        source: src as Track['source'],
        playable: true,
        streamUrl: 'https://cdn.example.com/track.mp3',
      }),
      true
    );
  }
  assert.equal(inferAudioExtension('audio/x-m4p'), 'm4a');
  assert.equal(inferAudioExtension('https://audio-ssl.itunes.apple.com/sample.m4p?x=1'), 'm4a');
});

test('userProfile helpers validate usernames, display names, avatar presets, and local overrides', () => {
  assert.ok(AVATAR_PRESETS.length >= 8);
  assert.equal(toAvatarPresetUrl('vinyl'), 'avatar:vinyl');
  assert.equal(toAvatarPresetUrl('unknown-preset'), '');
  assert.equal(getAvatarPreset('avatar:obsidian')?.id, 'obsidian');
  assert.equal(getAvatarPreset('https://example.com/pic.png'), null);

  assert.equal(normalizeUsername('  @My.User_01!! '), 'my.user_01');
  assert.equal(validateUsername('').valid, true);
  assert.equal(validateUsername('ab').valid, false);
  assert.equal(validateUsername('a'.repeat(25)).valid, false);
  assert.equal(validateUsername('@vesper.fan_1').valid, true);
  assert.equal(validateUsername('@vesper.fan_1').normalized, 'vesper.fan_1');

  assert.equal(validateDisplayName('   ').valid, false);
  assert.equal(validateDisplayName('Alex Rivera').cleaned, 'Alex Rivera');

  assert.equal(sanitizeAvatarChoice('avatar:aurora'), 'avatar:aurora');
  assert.equal(sanitizeAvatarChoice('avatar:not_real'), '');
  assert.equal(sanitizeAvatarChoice('https://cdn.example.com/me.png'), 'https://cdn.example.com/me.png');
  assert.equal(sanitizeAvatarChoice('http://cdn.example.com/me.png'), '');
  assert.equal(sanitizeAvatarChoice('data:image/png;base64,abc'), '');
  assert.equal(formatUserHandle({ username: 'dayukas', displayName: 'Alex' }), '@dayukas');
  assert.equal(formatUserHandle({ username: '', displayName: 'Alex' }), 'Alex');

  const bag = new Map<string, string>();
  const store = {
    getItem: (k: string) => bag.get(k) ?? null,
    setItem: (k: string, v: string) => {
      bag.set(k, v);
    },
    removeItem: (k: string) => {
      bag.delete(k);
    },
  };
  saveLocalProfileOverride(
    { uid: 'u1', displayName: 'Alex', username: 'Alex_99', photoUrl: 'avatar:cobalt' },
    store
  );
  assert.deepEqual(loadLocalProfileOverride('u1', store), {
    uid: 'u1',
    displayName: 'Alex',
    username: 'alex_99',
    photoUrl: 'avatar:cobalt',
  });
  assert.equal(loadLocalProfileOverride('other-uid', store), null);
  clearLocalProfileOverride(store);
  assert.equal(loadLocalProfileOverride('u1', store), null);
});

test('cloudSync preserves avatar presets and optional username cleanly', () => {
  assert.equal(sanitizeAvatarUrlForCloud('avatar:ember', 500), 'avatar:ember');
  assert.equal(sanitizeAvatarUrlForCloud('http://insecure.example/a.png', 500), '');
  assert.equal(sanitizeAvatarUrlForCloud('https://cdn.example.com/a.png', 500), 'https://cdn.example.com/a.png');

  const payload = buildUserPublicProfilePayload({
    uid: 'user_123',
    displayName: 'Alex',
    photoUrl: 'avatar:prism',
    username: '@alex.music',
  });
  assert.equal(payload.photoUrl, 'avatar:prism');
  assert.equal(payload.username, 'alex.music');

  const invalidHandle = buildUserPublicProfilePayload({
    uid: 'user_123',
    displayName: 'Alex',
    photoUrl: '',
    username: 'x',
  });
  assert.equal('username' in invalidHandle, false);
});

test('collabPlaylist helpers generate/parse invite codes, expiry labels, and track attribution', () => {
  const code = generateCollabInviteCode(8);
  assert.match(code, /^[A-Z0-9]{8}$/);
  assert.equal(normalizeCollabInviteCode(`  ${code.toLowerCase()}  `), code);
  assert.equal(normalizeCollabInviteCode('bad'), null);

  const url = buildCollabInviteUrl(code);
  assert.equal(url, `https://vesper.ds-yukas.workers.dev/c/${code}`);
  assert.equal(extractCollabCodeFromPath(`/c/${code}`), code);
  assert.equal(extractCollabCodeFromPath(`/collab/${code}`), code);
  assert.equal(extractCollabCodeFromSearch(`?collab=${code}`), code);
  assert.equal(extractCollabCodeFromLocation({ pathname: `/c/${code}`, search: '' }), code);
  assert.equal(extractCollabCodeFromLocation({ pathname: '/', search: `?collab=${code}` }), code);
  assert.equal(extractCollabCodeFromSearch('?collab=x'), null);

  const now = 1_700_000_000_000;
  assert.equal(isCollabInviteExpired(now - 1000, now), true);
  assert.equal(isCollabInviteExpired(now + 1000, now), false);
  assert.equal(formatCollabExpiryLabel(now - 5000, now), 'Expired');
  assert.equal(formatCollabExpiryLabel(now + 3 * 24 * 60 * 60 * 1000, now), 'Expires in 3 days');

  const plDoc = buildCollabPlaylistPayload({
    collabId: 'collab_roadtrip',
    ownerId: 'uid_owner',
    ownerName: 'Alex',
    name: 'Road Trip',
    description: 'Shared drive mix',
    inviteCode: code,
    memberIds: ['uid_owner', 'uid_friend'],
  });
  assert.equal(plDoc.memberIds.length, 2);
  const plView = collabPlaylistToPlaylist(plDoc, ['trk_1']);
  assert.equal(plView.id, 'collab_roadtrip');
  assert.deepEqual(plView.trackIds, ['trk_1']);

  const trackDoc = buildCollabTrackPayload({
    collabId: 'collab_roadtrip',
    track: {
      id: 'yt_abc123',
      title: 'Midnight City',
      artist: 'M83',
      album: 'Hurry Up',
      durationSec: 243,
      source: 'youtube',
      playable: true,
      youtubeVideoId: 'dX3k_QDnzHE',
      formatLabel: 'YouTube',
      genre: 'Electronic',
      plays: 0,
      addedAt: '2026-12-23',
      artwork: {
        imageUrl: 'https://i.scdn.co/image/cover',
        palette: ['#111', '#222', '#333'],
        motif: 'waves',
        monogram: 'MC',
      },
    },
    addedBy: {
      uid: 'uid_friend',
      displayName: 'Sam',
      username: 'sam.beats',
      photoUrl: 'avatar:sage',
    },
    order: 100,
  });
  assert.equal(trackDoc.addedByUsername, 'sam.beats');
  assert.equal(trackDoc.addedByPhotoUrl, 'avatar:sage');
  const hydrated = collabTrackToTrack(trackDoc);
  assert.equal(hydrated.title, 'Midnight City');
  assert.equal(hydrated.playable, true);
});

test('Discord RPC display mode preference, artist URL, and enriched presence key work cleanly', () => {
  const bag = new Map<string, string>();
  const store = {
    getItem: (k: string) => bag.get(k) ?? null,
    setItem: (k: string, v: string) => {
      bag.set(k, v);
    },
  };
  assert.equal(loadDiscordDisplayModePreference(store), DEFAULT_DISCORD_DISPLAY_MODE);
  saveDiscordDisplayModePreference('artist', store);
  assert.equal(loadDiscordDisplayModePreference(store), 'artist');
  saveDiscordDisplayModePreference('app', store);
  assert.equal(loadDiscordDisplayModePreference(store), 'app');

  assert.equal(
    buildDiscordArtistUrl('Daft Punk, Pharrell Williams'),
    'https://vesper.ds-yukas.workers.dev/?q=Daft%20Punk'
  );
  assert.equal(buildDiscordArtistUrl(''), null);

  const baseKey = buildDiscordPresenceKey({
    isPlaying: true,
    trackId: 't1',
    trackTitle: 'Track',
    trackArtist: 'Artist',
    displayMode: 'track',
    listenerName: '@alex',
    partyId: 'ABCD12',
    partySize: 2,
    partyMax: 25,
  });
  const artistModeKey = buildDiscordPresenceKey({
    isPlaying: true,
    trackId: 't1',
    trackTitle: 'Track',
    trackArtist: 'Artist',
    displayMode: 'artist',
    listenerName: '@alex',
    partyId: 'ABCD12',
    partySize: 2,
    partyMax: 25,
  });
  const biggerPartyKey = buildDiscordPresenceKey({
    isPlaying: true,
    trackId: 't1',
    trackTitle: 'Track',
    trackArtist: 'Artist',
    displayMode: 'track',
    listenerName: '@alex',
    partyId: 'ABCD12',
    partySize: 3,
    partyMax: 25,
  });
  assert.notEqual(baseKey, artistModeKey);
  assert.notEqual(baseKey, biggerPartyKey);
});

test('hide and restore helpers clear track and artist blocks cleanly across variants', () => {
  const trackA = { id: 'yt_1', title: 'Blinding Lights (Official Audio)', artist: 'The Weeknd' };
  const trackADupe = { id: 'dz_1', title: 'Blinding Lights', artist: 'The Weeknd - Topic' };
  const trackOther = { id: 'yt_2', title: 'Starboy', artist: 'Daft Punk' };

  const blockedEntries = [
    { id: 'yt_1', title: trackA.title, artist: trackA.artist, blockedAt: '2026-12-23T00:00:00Z' },
    { id: 'it_1', title: 'Blinding Lights (Radio Edit)', artist: 'The Weeknd', blockedAt: '2026-12-23T00:00:00Z' },
    { id: 'yt_2', title: 'Starboy', artist: 'Daft Punk', blockedAt: '2026-12-23T00:00:00Z' },
  ];

  // Hidden before restore
  const blockedIdsBefore = new Set(blockedEntries.map((e) => e.id));
  const blockedKeysBefore = new Set(
    blockedEntries.map((e) => getNormalizedTrackBlockKey(e)).filter(Boolean)
  );
  assert.equal(isTrackHidden(trackA, blockedIdsBefore, new Set(), blockedKeysBefore), true);
  assert.equal(isTrackHidden(trackADupe, blockedIdsBefore, new Set(), blockedKeysBefore), true);

  // Restore yt_1 -> also removes duplicate normalized entry it_1, keeps yt_2
  const afterTrackRestore = unblockTrackEntries(blockedEntries, 'yt_1');
  assert.deepEqual(afterTrackRestore.map((e) => e.id), ['yt_2']);

  const blockedIdsAfter = new Set(afterTrackRestore.map((e) => e.id));
  const blockedKeysAfter = new Set(
    afterTrackRestore.map((e) => getNormalizedTrackBlockKey(e)).filter(Boolean)
  );
  assert.equal(isTrackHidden(trackA, blockedIdsAfter, new Set(), blockedKeysAfter), false);
  assert.equal(isTrackHidden(trackOther, blockedIdsAfter, new Set(), blockedKeysAfter), true);

  // Artist unblock handles case, accents, feat variants, and leading "The"
  const blockedArtists = ['The Weeknd', 'Weeknd feat. Ari', 'beyoncé', 'Daft Punk'];
  const afterWeekndRestore = unblockArtistEntries(blockedArtists, 'the weeknd');
  assert.deepEqual(afterWeekndRestore, ['beyoncé', 'Daft Punk']);

  const artistKeysAfter = new Set(afterWeekndRestore.map((a) => normalizeArtistKey(a)).filter(Boolean));
  assert.equal(isTrackHidden(trackA, new Set(), artistKeysAfter), false);
  assert.equal(isTrackHidden(trackOther, new Set(), artistKeysAfter), true);
});

test('collabPlaylist code extraction, role permissions, and reorder updates', () => {
  assert.equal(extractCollabCodeFromInput('  ab12-cd34 '), 'AB12CD34');
  assert.equal(
    extractCollabCodeFromInput('https://vesper.ds-yukas.workers.dev/c/XY78ZW90'),
    'XY78ZW90'
  );
  assert.equal(
    extractCollabCodeFromInput('https://vesper.ds-yukas.workers.dev/?collab=xy78zw90'),
    'XY78ZW90'
  );
  assert.equal(extractCollabCodeFromInput('?collab=PQ23RS45'), 'PQ23RS45');
  assert.equal(
    extractCollabCodeFromInput('https://vesper.ds-yukas.workers.dev/collab/MN56KL78'),
    'MN56KL78'
  );
  assert.equal(extractCollabCodeFromInput('bad'), null);
  assert.equal(extractCollabCodeFromInput('   '), null);

  assert.equal(isCollabOwner({ ownerId: 'user_owner' }, 'user_owner'), true);
  assert.equal(isCollabOwner({ ownerId: 'user_owner' }, 'user_friend'), false);
  assert.equal(isCollabOwner(null, 'user_owner'), false);

  assert.equal(
    canMemberRemoveCollabTrack({ ownerId: 'uid_1', addedByUid: 'uid_2', userUid: 'uid_1' }),
    true
  );
  assert.equal(
    canMemberRemoveCollabTrack({ ownerId: 'uid_1', addedByUid: 'uid_2', userUid: 'uid_2' }),
    true
  );
  assert.equal(
    canMemberRemoveCollabTrack({ ownerId: 'uid_1', addedByUid: 'uid_2', userUid: 'uid_3' }),
    false
  );
  assert.equal(
    canMemberRemoveCollabTrack({ ownerId: 'uid_1', addedByUid: 'uid_2', userUid: null }),
    false
  );

  const docs = [
    { trackId: 't1', order: 10 },
    { trackId: 't2', order: 20 },
    { trackId: 't3', order: 30 },
  ];
  const sameIndex = buildCollabReorderUpdates(docs, 1, 1);
  assert.equal(sameIndex.updates.length, 0);

  const outOfBounds = buildCollabReorderUpdates(docs, 0, 9);
  assert.equal(outOfBounds.updates.length, 0);

  const reordered = buildCollabReorderUpdates(docs, 2, 0);
  assert.deepEqual(reordered.nextDocs.map((d) => d.trackId), ['t3', 't1', 't2']);
  assert.deepEqual(docs.map((d) => d.trackId), ['t1', 't2', 't3']);
  assert.ok(reordered.updates[0].order < reordered.updates[1].order);
  assert.ok(reordered.updates[1].order < reordered.updates[2].order);
  assert.deepEqual(reordered.updates.map((u) => u.trackId), ['t3', 't1', 't2']);
});

test('spotifyEmbed extracts playlist metadata from __NEXT_DATA__ and omits audio previews', () => {
  const payload = {
    props: {
      pageProps: {
        state: {
          data: {
            entity: {
              name: 'Late Night Drives',
              subtitle: 'Vesper User',
              coverArt: {
                sources: [
                  { url: 'https://i.scdn.co/image/small', width: 300 },
                  { url: 'https://i.scdn.co/image/large', width: 640 },
                ],
              },
              trackList: [
                {
                  entityType: 'track',
                  uri: 'spotify:track:1234567890abcdefghij',
                  title: 'Midnight City',
                  subtitle: 'M83',
                  duration: 243000,
                  audioPreview: { url: 'https://p.scdn.co/mp3-preview/secret' },
                },
                {
                  entityType: 'episode',
                  uri: 'spotify:episode:1234567890abcdefghij',
                  title: 'Skip Podcast',
                  subtitle: 'Host',
                  duration: 900000,
                },
              ],
            },
          },
        },
      },
    },
  };
  const html = `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(payload)}</script></html>`;
  const entity = extractSpotifyEmbedEntity(html);
  assert.ok(entity);

  const result = buildSpotifyMetadataFromResponses({
    parsed: {
      kind: 'playlist',
      id: '1nrQdIAa3BRRp7woNh4N7z',
      canonicalUrl: 'https://open.spotify.com/playlist/1nrQdIAa3BRRp7woNh4N7z',
    },
    embedHtml: html,
  });

  assert.ok(result);
  assert.equal(result.name, 'Late Night Drives');
  assert.equal(result.coverUrl, 'https://i.scdn.co/image/large');
  assert.equal(result.tracks.length, 1);
  assert.equal(result.tracks[0].trackName, 'Midnight City');
  assert.equal(result.tracks[0].artistNames, 'M83');
  assert.equal(result.tracks[0].durationMs, 243000);
  assert.equal('audioPreview' in (result.tracks[0] as unknown as Record<string, unknown>), false);
});

test('spotifyEmbed falls back gracefully to oEmbed JSON and rejects invalid HTML', () => {
  assert.equal(extractSpotifyEmbedEntity('<html>no data</html>'), null);
  assert.equal(
    extractSpotifyEmbedEntity('<script id="__NEXT_DATA__">{bad json</script>'),
    null
  );

  const oembedOnly = buildSpotifyMetadataFromResponses({
    parsed: {
      kind: 'track',
      id: '1234567890abcdefghij',
      canonicalUrl: 'https://open.spotify.com/track/1234567890abcdefghij',
    },
    embedHtml: '<html>broken</html>',
    oembedJson: JSON.stringify({
      title: 'Let It Happen',
      thumbnail_url: 'https://i.scdn.co/image/cover640',
    }),
  });

  assert.ok(oembedOnly);
  assert.equal(oembedOnly.partial, true);
  assert.equal(oembedOnly.name, 'Let It Happen');
  assert.equal(oembedOnly.coverUrl, 'https://i.scdn.co/image/cover640');
  assert.equal(oembedOnly.tracks.length, 1);

  assert.equal(
    buildSpotifyMetadataFromResponses({
      parsed: {
        kind: 'playlist',
        id: '1nrQdIAa3BRRp7woNh4N7z',
        canonicalUrl: 'https://open.spotify.com/playlist/1nrQdIAa3BRRp7woNh4N7z',
      },
      embedHtml: null,
      oembedJson: 'not json',
    }),
    null
  );
});

test('buildInnertubeNextBody enables RDAMVM radio and parseInnertubeNextTracks preserves release year', () => {
  const nextBody = JSON.parse(buildInnertubeNextBody('hVAFYXNcCRA')) as {
    videoId: string;
    playlistId?: string;
    isAudioOnly?: boolean;
    enablePersistentPlaylistPanel?: boolean;
    racyCheckOk?: boolean;
    contentCheckOk?: boolean;
  };
  assert.equal(nextBody.videoId, 'hVAFYXNcCRA');
  assert.equal(nextBody.playlistId, 'RDAMVMhVAFYXNcCRA');
  assert.equal(nextBody.isAudioOnly, true);
  assert.equal(nextBody.enablePersistentPlaylistPanel, true);
  assert.equal(nextBody.racyCheckOk, true);
  assert.equal(nextBody.contentCheckOk, true);

  const parsed = parseInnertubeNextTracks(
    {
      contents: {
        singleColumnMusicWatchNextResultsRenderer: {
          tabbedRenderer: {
            watchNextTabbedResultsRenderer: {
              tabs: [
                {
                  tabRenderer: {
                    content: {
                      musicQueueRenderer: {
                        content: {
                          playlistPanelRenderer: {
                            contents: [
                              {
                                playlistPanelVideoRenderer: {
                                  videoId: 'hVAFYXNcCRA',
                                  title: { runs: [{ text: 'KILOWAT' }] },
                                  longBylineText: { runs: [{ text: 'Stormy' }, { text: ' • ' }, { text: 'KILOWAT' }, { text: ' • ' }, { text: '2026' }] },
                                  lengthText: { runs: [{ text: '2:44' }] },
                                },
                              },
                              {
                                playlistPanelVideoRenderer: {
                                  videoId: 'nAfLiP6TwHc',
                                  title: { runs: [{ text: 'Mghayer' }] },
                                  longBylineText: { runs: [{ text: 'ElGrandeToto' }, { text: ' • ' }, { text: 'Caméléon' }, { text: ' • ' }, { text: '2021' }] },
                                  lengthText: { runs: [{ text: '3:35' }] },
                                },
                              },
                              {
                                automixPreviewVideoRenderer: {},
                              },
                            ],
                          },
                        },
                      },
                    },
                  },
                },
              ],
            },
          },
        },
      },
    },
    10,
    'hVAFYXNcCRA'
  );

  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].artist, 'ElGrandeToto');
  assert.equal(parsed[0].title, 'Mghayer');
  assert.equal(parsed[0].album, 'Caméléon');
  assert.equal(parsed[0].year, 2021);
  assert.equal(parsed[0].durationSec, 215);
});

test('deezerPublic disambiguates homonyms by trackTitle, parses related artists, and interleaves radio tracks', () => {
  const matchedId = pickBestDeezerArtistId(
    'Stormy',
    'KILOWAT',
    [
      { id: 9999, name: 'Stormy', nb_fan: 999999 },
      { id: 3615211, name: 'Stormy', nb_fan: 176850 },
    ],
    [
      { id: 4020135561, title: 'KILOWAT', title_short: 'KILOWAT', rank: 638394, artist: { id: 3615211, name: 'Stormy' } },
    ]
  );
  assert.equal(matchedId, 3615211);

  const peers = parseDeezerRelatedArtists(
    [
      { id: 3615211, name: 'Stormy', picture_big: 'https://cdn-images.dzcdn.net/images/artist/seed/500x500.jpg' },
      { id: 101, name: 'Draganov', picture_big: 'https://cdn-images.dzcdn.net/images/artist/drag/500x500.jpg' },
      { id: 102, name: 'Shaw', picture_big: 'https://cdn-images.dzcdn.net/images/artist/d41d8cd98f00b204e9800998ecf8427e/500x500.jpg' },
      { id: 103, name: 'Draganov' },
    ],
    'Stormy',
    5
  );
  assert.deepEqual(peers.map((p) => p.name), ['Draganov', 'Shaw']);
  assert.equal(peers[0].pictureUrl, 'https://cdn-images.dzcdn.net/images/artist/drag/500x500.jpg');
  assert.equal(peers[1].pictureUrl, undefined);

  const t1 = mapDeezerApiTrack({
    id: 11,
    title: 'Bidaoui',
    duration: 192,
    rank: 500000,
    preview: 'https://cdnt-preview.dzcdn.net/a.mp3',
    artist: { id: 52463032, name: 'ElGrandeToto' },
    album: { title: 'Caméléon', cover_big: 'https://cdn-images.dzcdn.net/cover1.jpg' },
  });
  const t2 = mapDeezerApiTrack({
    id: 12,
    title: 'Pavarotti',
    duration: 210,
    preview: 'https://cdnt-preview.dzcdn.net/b.mp3',
    artist: { id: 101, name: 'Draganov' },
    album: { title: 'Single' },
  });
  const t3 = mapDeezerApiTrack({
    id: 13,
    title: 'No Preview',
    artist: { id: 102, name: 'Shaw' },
  });
  assert.ok(t1 && t2);
  assert.equal(t3, null);
  assert.equal(t1.isPreview, true);
  assert.equal(t1.fullDurationSec, 192);

  const interleaved = interleaveDeezerRelatedTracks([], [t1], [[t2]], 6);
  assert.deepEqual(interleaved.map((t) => t.artist), ['ElGrandeToto', 'Draganov']);
});

test('rerankWithMMRAndDiversity prefers full-length scene-matched tracks over 30s previews when enough full tracks exist', () => {
  const seed = makeTrack({
    id: 'yt-hVAFYXNcCRA',
    title: 'KILOWAT',
    artist: 'Stormy',
    source: 'youtube',
    youtubeVideoId: 'hVAFYXNcCRA',
    genre: '',
    durationSec: 164,
  });
  const centroid = buildPlaylistTasteCentroid([seed], 'KILOWAT', { anchorTrack: seed });
  const fullTracks = [
    ['yt-t1', 'Mghayer', 'ElGrandeToto'],
    ['yt-t2', 'Couci Couca', 'Draganov'],
    ['yt-t3', 'PILLAVE', 'Shaw'],
    ['yt-t4', 'Nadi Canadi', 'Tagne'],
    ['yt-t5', 'LAMARA', 'Dizzy DROS'],
    ['yt-t6', 'WARDA', 'Inkonnu'],
  ].map(([id, title, artist]) =>
    makeTrack({ id, title, artist, source: 'youtube', youtubeVideoId: id.slice(3), genre: '', durationSec: 200 })
  );
  const previewPeer = makeTrack({
    id: 'dz-999',
    title: 'Bidaoui',
    artist: 'ElGrandeToto',
    source: 'preview',
    isPreview: true,
    durationSec: 30,
    fullDurationSec: 192,
  });
  const unrelatedTrending = makeTrack({
    id: 'yt-generic',
    title: 'Generic Pop Hit',
    artist: 'Random Pop Star',
    source: 'youtube',
    youtubeVideoId: 'generic123',
    genre: 'Pop',
    durationSec: 195,
  });

  const automixRankMap = new Map(fullTracks.map((t, i) => [t.id, i]));
  const picked = rerankWithMMRAndDiversity(
    [previewPeer, unrelatedTrending, ...fullTracks],
    centroid,
    {
      anchorTrack: seed,
      relatedArtists: ['ElGrandeToto', 'Draganov', 'Shaw', 'Dizzy DROS', 'Inkonnu'],
      automixRankMap,
      maxCount: 6,
      strictVibe: true,
    }
  );

  assert.equal(picked.length, 6);
  assert.ok(picked.every((t) => !t.isPreview));
  assert.ok(!picked.some((t) => t.id === 'yt-generic'));
  assert.ok(picked.some((t) => t.artist === 'ElGrandeToto'));
  assert.ok(picked.some((t) => t.artist === 'Draganov'));
});

test('Mini Community builds deterministic safe IDs and filters local or unplayable tracks', () => {
  const pubId = buildPublicPlaylistId('uid_alice_123456', 'pl-late night!');
  assert.match(pubId, /^[a-zA-Z0-9_-]+$/);
  assert.equal(pubId, buildPublicPlaylistId('uid_alice_123456', 'pl-late night!'));

  const localTrack = makeTrack({
    id: 'loc-file-1',
    title: 'Local Demo',
    artist: 'Me',
    source: 'local',
    streamUrl: 'blob:http://localhost/abc',
    playable: true,
  });
  const unmatchedTrack = makeTrack({
    id: 'unmatched-1',
    title: 'Missing',
    artist: 'Nobody',
    source: 'imported',
    playable: false,
    streamUrl: '',
    youtubeVideoId: '',
  });
  const validYt = makeTrack({
    id: 'yt-ok-1',
    title: 'Good Song',
    artist: 'Artist One',
    source: 'youtube',
    youtubeVideoId: 'dQw4w9WgXcQ',
    playable: true,
    artwork: {
      imageUrl: 'https://cdn-images.dzcdn.net/images/cover/a/500x500.jpg',
      palette: ['#101015', '#28101a', '#D01840'],
      motif: 'waves',
      monogram: 'GS',
    },
  });
  const duplicateYt = makeTrack({ ...validYt });

  const filtered = filterPublishableTracks([localTrack, unmatchedTrack, validYt, duplicateYt]);
  assert.equal(filtered.tracks.length, 1);
  assert.equal(filtered.tracks[0].id, 'yt-ok-1');
  assert.equal(filtered.skippedLocal, 1);
  assert.equal(filtered.skippedUnplayable, 1);
  assert.equal(filtered.truncatedCount, 0);

  // Enforce 100-track cap
  const manyTracks = Array.from({ length: 105 }, (_, i) =>
    makeTrack({
      id: `yt-cap-${i}`,
      title: `Track ${i}`,
      artist: 'Artist',
      source: 'youtube',
      youtubeVideoId: `vid${i}`,
      playable: true,
    })
  );
  const capped = filterPublishableTracks(manyTracks);
  assert.equal(capped.tracks.length, COMMUNITY_LIMITS.maxTracks);
  assert.equal(capped.truncatedCount, 5);
});

test('Mini Community enforces HTTPS artwork safety, blueprint bounds, sorting, and round-trip mapping', () => {
  assert.equal(sanitizeHttpsUrlForCommunity('javascript:alert(1)', 600), '');
  assert.equal(sanitizeHttpsUrlForCommunity('http://insecure.example/cover.jpg', 600), '');
  assert.equal(sanitizeHttpsUrlForCommunity('data:image/png;base64,abc', 600), '');
  assert.equal(
    sanitizeHttpsUrlForCommunity('https://cdn.example.com/cover.jpg', 600),
    'https://cdn.example.com/cover.jpg'
  );

  const track = makeTrack({
    id: 'yt-comm-1',
    title: 'Kilowat',
    artist: 'Stormy',
    album: 'Iceberg',
    source: 'youtube',
    youtubeVideoId: 'hVAFYXNcCRA',
    playable: true,
    year: 2024,
    artwork: {
      imageUrl: 'https://cdn-images.dzcdn.net/images/cover/k/500x500.jpg',
      palette: ['#121218', '#2a111a', '#D01840'],
      motif: 'waves',
      monogram: 'KW',
    },
  });

  const covers = extractCommunityCoverUrls([track], 4);
  assert.deepEqual(covers, ['https://cdn-images.dzcdn.net/images/cover/k/500x500.jpg']);

  const payload = buildPublicPlaylistPayload({
    publicId: 'pub_u1_pl1',
    sourcePlaylistId: 'pl1',
    ownerId: 'uid_1',
    ownerName: 'Yukas',
    ownerUsername: 'Yukas_99!',
    ownerPhotoUrl: 'avatar:crimson_pulse',
    name: 'A'.repeat(200),
    description: 'Night drive rap',
    genre: 'Hip-Hop / Rap',
    publishableTracks: [track],
  });
  assert.equal(payload.name.length, COMMUNITY_LIMITS.nameMax);
  assert.equal(payload.isPublic, true);
  assert.equal(payload.ownerUsername, 'yukas_99');
  assert.equal(payload.ownerPhotoUrl, 'avatar:crimson_pulse');
  assert.equal(payload.trackCount, 1);
  assert.equal('email' in payload, false);

  const trackPayload = buildPublicPlaylistTrackPayload({
    publicId: 'pub_u1_pl1',
    track,
    order: 0,
  });
  const mappedTrack = publicPlaylistTrackDocToTrack(trackPayload);
  assert.equal(mappedTrack.id, 'yt-comm-1');
  assert.equal(mappedTrack.youtubeVideoId, 'hVAFYXNcCRA');
  assert.equal(mappedTrack.year, 2024);

  const olderDoc = { ...payload, publicId: 'pub_old', name: 'Older', updatedAt: 1000 };
  const newerDoc = { ...payload, publicId: 'pub_new', name: 'Newer', updatedAt: 5000 };
  const hiddenDoc = { ...payload, publicId: 'pub_hidden', name: 'Hidden', isPublic: false, updatedAt: 9999 };
  const sorted = sortCommunityPlaylists([olderDoc, hiddenDoc, newerDoc]);
  assert.deepEqual(sorted.map((d) => d.publicId), ['pub_new', 'pub_old']);

  assert.equal(isCommunityPlaylistOwner(newerDoc, 'uid_1'), true);
  assert.equal(isCommunityPlaylistOwner(newerDoc, 'uid_2'), false);
  assert.equal(formatCommunityMetaLine(newerDoc), 'Yukas · 1 track');

  const mappedPlaylist = publicPlaylistDocToPlaylist(newerDoc, ['yt-comm-1']);
  assert.equal(mappedPlaylist.id, 'pub_new');
  assert.deepEqual(mappedPlaylist.trackIds, ['yt-comm-1']);
});

test('strict offline candidate matching rejects wrong-length versions and extended edits', () => {
  const lastChristmas = makeTrack({
    id: 'yt-last-xmas',
    title: 'Last Christmas',
    artist: 'Wham!',
    durationSec: 262, // 4:22 studio original
    source: 'youtube',
  });
  const wrong517 = makeTrack({
    id: 'aud-wrong-517',
    title: 'Last Christmas',
    artist: 'Wham!',
    durationSec: 317, // 5:17 wrong version
    source: 'audius',
    streamUrl: 'https://example.com/last-xmas-517.mp3',
  });
  const exact423 = makeTrack({
    id: 'aud-exact-423',
    title: 'Last Christmas',
    artist: 'Wham!',
    durationSec: 263, // 4:23 studio match
    source: 'audius',
    streamUrl: 'https://example.com/last-xmas-423.mp3',
  });
  const evalWrong = evaluateOfflineCandidate(lastChristmas, wrong517, { strictMatch: true });
  assert.equal(evalWrong.accepted, false);
  assert.match(evalWrong.rejectReason ?? '', /Length mismatch/i);

  const evalWrongBalanced = evaluateOfflineCandidate(lastChristmas, wrong517, { strictMatch: false });
  assert.equal(evalWrongBalanced.accepted, false);

  const evalExact = evaluateOfflineCandidate(lastChristmas, exact423, { strictMatch: true });
  assert.equal(evalExact.accepted, true);
  assert.equal(evalExact.matchLabel, 'Exact Match');

  const eyesTarget = makeTrack({
    id: 'yt-eyes',
    title: 'Eyes Without A Face',
    artist: 'Billy Idol',
    durationSec: 298, // 4:58 studio original
    source: 'youtube',
  });
  const eyesExtended = makeTrack({
    id: 'aud-eyes-645',
    title: 'Eyes Without A Face',
    artist: 'Billy Idol',
    durationSec: 405, // 6:45 extended/wrong version
    source: 'audius',
    streamUrl: 'https://example.com/eyes-645.mp3',
  });
  assert.equal(evaluateOfflineCandidate(eyesTarget, eyesExtended, { strictMatch: true }).accepted, false);

  // Variant rejection unless target title requests it
  const variantTitles = [
    'Last Christmas (Extended Mix)',
    'Last Christmas (Club Mix)',
    'Last Christmas (12" Version)',
    'Last Christmas (Lo-Fi Flip)',
    'Last Christmas (Acoustic Version)',
    'Last Christmas (Pudding Mix)',
  ];
  for (const vt of variantTitles) {
    const vCand = makeTrack({
      id: `v-${vt}`,
      title: vt,
      artist: 'Wham!',
      durationSec: 262,
      source: 'audius',
      streamUrl: `https://example.com/${encodeURIComponent(vt)}.mp3`,
    });
    assert.equal(
      evaluateOfflineCandidate(lastChristmas, vCand, { strictMatch: true }).accepted,
      false,
      `Expected variant "${vt}" to be rejected`
    );
  }

  // Allowed when target title explicitly requests the variant
  const acousticTarget = makeTrack({
    id: 'yt-acoustic',
    title: 'Last Christmas (Acoustic)',
    artist: 'Wham!',
    durationSec: 262,
    source: 'youtube',
  });
  const acousticCand = makeTrack({
    id: 'aud-acoustic',
    title: 'Last Christmas (Acoustic)',
    artist: 'Wham!',
    durationSec: 261,
    source: 'audius',
    streamUrl: 'https://example.com/acoustic.mp3',
  });
  assert.equal(evaluateOfflineCandidate(acousticTarget, acousticCand, { strictMatch: true }).accepted, true);

  // Duration helpers & post-download guard
  assert.equal(getAllowedDurationDeltaSec(262, true), 25);
  assert.equal(getAllowedDurationDeltaSec(262, false), 40);
  assert.equal(isAudioDurationAcceptable(30, 262, { isPreview: false, strictMatch: true }).ok, false);
  assert.equal(isAudioDurationAcceptable(317, 262, { isPreview: false, strictMatch: true }).ok, false);
  assert.equal(isAudioDurationAcceptable(263, 262, { isPreview: false, strictMatch: true }).ok, true);
  assert.equal(isAudioDurationAcceptable(30, 262, { isPreview: true, strictMatch: true }).ok, true);

  // Saved track mismatch flag catches previously cached wrong-length copies
  const savedWrong = makeTrack({
    id: 'saved-wrong',
    title: 'Last Christmas',
    artist: 'Wham!',
    durationSec: 317,
    fullDurationSec: 262,
    offlineCached: true,
    offlineIsPreview: false,
  });
  const savedCheck = isSavedTrackDurationMismatch(savedWrong);
  assert.equal(savedCheck.mismatch, true);
  assert.equal(savedCheck.deltaSec, 55);
});

test('recheck fixes: word-boundary variant rejection and replaced offline track metadata sync', () => {
  // Substring false-negative guard: "Discover" must not bypass "(Cover)" rejection
  const discoverTarget = makeTrack({
    id: 'yt-discover',
    title: 'Discover',
    artist: 'Artist One',
    durationSec: 210,
    source: 'youtube',
  });
  const discoverCover = makeTrack({
    id: 'aud-discover-cover',
    title: 'Discover (Cover)',
    artist: 'Artist One',
    durationSec: 210,
    source: 'audius',
    streamUrl: 'https://example.com/discover-cover.mp3',
  });
  assert.equal(
    evaluateOfflineCandidate(discoverTarget, discoverCover, { strictMatch: true }).accepted,
    false
  );

  // Replacing a saved full wrong-length copy refreshes source, formatLabel, and durationSec
  const existingWrong = makeTrack({
    id: 't-last-xmas',
    title: 'Last Christmas',
    artist: 'Wham!',
    durationSec: 317,
    fullDurationSec: 262,
    source: 'archive',
    formatLabel: 'Archive · FLAC',
    offlineCached: true,
    offlineIsPreview: false,
    offlineSizeBytes: 12_100_000,
    offlineSavedAt: '2026-12-20T10:00:00.000Z',
  });
  const savedFixed = makeTrack({
    id: 't-last-xmas',
    title: 'Last Christmas',
    artist: 'Wham!',
    durationSec: 262,
    fullDurationSec: 262,
    source: 'audius',
    formatLabel: 'Audius · MP3',
    blobUrl: 'blob:http://localhost/fixed',
    offlineCached: true,
    offlineIsPreview: false,
    offlineSizeBytes: 6_200_000,
    offlineSavedAt: '2026-12-24T12:00:00.000Z',
  });
  const merged = buildMergedOfflineTrack(existingWrong, savedFixed);
  assert.equal(merged.durationSec, 262);
  assert.equal(merged.source, 'audius');
  assert.equal(merged.formatLabel, 'Audius · MP3');
  assert.equal(merged.offlineSizeBytes, 6_200_000);
  assert.equal(isSavedTrackDurationMismatch(merged).mismatch, false);
});

test('officialArtwork matching handles Cyrillic titles, multi-artist tracks, case-insensitive portraits, and rejects placeholders', () => {
  // Multi-artist track matching ("Ricky Rich, ARAM Mafia" -> "Habibi")
  const coverMulti = matchOfficialCoverCandidate(
    [
      {
        title: 'Habibi',
        artist: 'Ricky Rich',
        imageUrl: 'https://is1-ssl.mzstatic.com/image/thumb/habibi/600x600bb.jpg',
      },
      {
        title: 'Other Song',
        artist: 'Ricky Rich',
        imageUrl: 'https://is1-ssl.mzstatic.com/image/thumb/other/600x600bb.jpg',
      },
    ],
    'Habibi',
    'Ricky Rich, ARAM Mafia'
  );
  assert.equal(coverMulti, 'https://is1-ssl.mzstatic.com/image/thumb/habibi/600x600bb.jpg');

  // Cyrillic Unicode title matching
  const coverCyrillic = matchOfficialCoverCandidate(
    [
      {
        title: 'Любовь в ресторане',
        artist: 'Isko',
        imageUrl: 'https://is1-ssl.mzstatic.com/image/thumb/isko/600x600bb.jpg',
      },
    ],
    'Любовь в ресторане',
    'Isko'
  );
  assert.equal(coverCyrillic, 'https://is1-ssl.mzstatic.com/image/thumb/isko/600x600bb.jpg');

  // Rejects empty Deezer placeholder paths and http:// links
  const coverPlaceholder = matchOfficialCoverCandidate(
    [
      {
        title: 'BADDIES IN BELGICA',
        artist: 'Issah',
        imageUrl: 'https://e-cdns-images.dzcdn.net/images/cover//500x500-000000-80-0-0.jpg',
      },
      {
        title: 'BADDIES IN BELGICA',
        artist: 'Issah',
        imageUrl: 'http://insecure.example.com/cover.jpg',
      },
    ],
    'BADDIES IN BELGICA',
    'Issah'
  );
  assert.equal(coverPlaceholder, null);

  // Artist portrait matching: case-insensitive exact match + optional leading "The " + avoids homonym leaks
  const issahPortrait = matchArtistPortraitCandidate(
    [
      {
        name: 'ISSAH',
        pictureUrl: 'https://e-cdns-images.dzcdn.net/images/artist/33d1947/500x500.jpg',
      },
    ],
    'Issah'
  );
  assert.equal(issahPortrait, 'https://e-cdns-images.dzcdn.net/images/artist/33d1947/500x500.jpg');

  const leadingThePortrait = matchArtistPortraitCandidate(
    [
      {
        name: 'The Weeknd',
        pictureUrl: 'https://e-cdns-images.dzcdn.net/images/artist/weeknd/500x500.jpg',
      },
    ],
    'Weeknd'
  );
  assert.equal(leadingThePortrait, 'https://e-cdns-images.dzcdn.net/images/artist/weeknd/500x500.jpg');

  const noHomonymLeak = matchArtistPortraitCandidate(
    [
      {
        name: 'Isko Official Remix Band',
        pictureUrl: 'https://e-cdns-images.dzcdn.net/images/artist/wrong/500x500.jpg',
      },
      {
        name: 'Isko',
        pictureUrl: 'https://e-cdns-images.dzcdn.net/images/artist//500x500.jpg',
      },
    ],
    'Isko'
  );
  assert.equal(noHomonymLeak, null);
});

test('local avatar helpers persist validated device-only photos while cloud sanitization stays strict', () => {
  const validWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
  const validPng = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(isValidLocalAvatarDataUrl(validWebp), true);
  assert.equal(isValidLocalAvatarDataUrl(validPng), true);
  assert.equal(isValidLocalAvatarDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isValidLocalAvatarDataUrl('javascript:alert(1)'), false);
  assert.equal(isValidLocalAvatarDataUrl(`data:image/png;base64,${'A'.repeat(185_000)}`), false);

  // Cloud validator MUST continue rejecting data: and blob: URLs
  assert.equal(sanitizeAvatarChoice(validWebp), '');
  assert.equal(sanitizeAvatarChoice('blob:https://example.com/123'), '');

  const map = new Map<string, string>();
  const store = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };

  assert.equal(saveLocalAvatarDataUrl('uid_alice', validWebp, store), true);
  assert.equal(loadLocalAvatarDataUrl('uid_alice', store), validWebp);
  assert.equal(loadLocalAvatarDataUrl('uid_bob', store), null);
  assert.equal(saveLocalAvatarDataUrl('uid_alice', 'data:image/svg+xml;base64,abc', store), false);
  clearLocalAvatarDataUrl('uid_alice', store);
  assert.equal(loadLocalAvatarDataUrl('uid_alice', store), null);
});

test('Mini Community helpers extract genres, format freshness, and rank by listener taste', () => {
  const nowMs = Date.UTC(2026, 11, 24, 12, 0, 0);
  const docs = [
    {
      publicId: 'pub_pop',
      sourcePlaylistId: 'p1',
      ownerId: 'u1',
      ownerName: 'Lina',
      ownerUsername: 'lina',
      ownerPhotoUrl: '',
      name: 'Fresh Pop Hits',
      description: 'Upbeat radio tracks for the weekend.',
      genre: 'Pop',
      artworkImageUrl: '',
      coverUrls: ['https://cdn.example.com/a.jpg', 'https://cdn.example.com/b.jpg'],
      artworkPalette: ['#101015', '#202030', '#D01840'] as [string, string, string],
      artworkMotif: 'waves',
      artworkMonogram: 'FP',
      trackCount: 10,
      isPublic: true,
      updatedAt: nowMs - 2 * 3_600_000,
    },
    {
      publicId: 'pub_rnb',
      sourcePlaylistId: 'p2',
      ownerId: 'u2',
      ownerName: 'Youssef',
      ownerUsername: 'youssef',
      ownerPhotoUrl: '',
      name: 'Midnight Najm Mix',
      description: 'Smooth late night R&B grooves.',
      genre: 'R&B',
      artworkImageUrl: 'https://cdn.example.com/rnb.jpg',
      coverUrls: ['https://cdn.example.com/rnb.jpg'],
      artworkPalette: ['#101015', '#202030', '#D01840'] as [string, string, string],
      artworkMotif: 'waves',
      artworkMonogram: 'MN',
      trackCount: 12,
      isPublic: true,
      updatedAt: nowMs - 3 * 86_400_000,
    },
    {
      publicId: 'pub_mine',
      sourcePlaylistId: 'p3',
      ownerId: 'me',
      ownerName: 'Me',
      ownerUsername: 'me',
      ownerPhotoUrl: '',
      name: 'Road Trip',
      description: '',
      genre: 'Rock',
      artworkImageUrl: '',
      coverUrls: [],
      artworkPalette: ['#101015', '#202030', '#D01840'] as [string, string, string],
      artworkMotif: 'waves',
      artworkMonogram: 'RT',
      trackCount: 5,
      isPublic: true,
      updatedAt: nowMs - 10 * 86_400_000,
    },
  ];

  assert.deepEqual(extractCommunityGenres(docs), ['Pop', 'R&B', 'Rock']);
  assert.equal(formatCommunityFreshness(nowMs - 600_000, undefined, nowMs), 'New');
  assert.equal(formatCommunityFreshness(nowMs - 5 * 3_600_000, undefined, nowMs), '5h ago');
  assert.equal(formatCommunityFreshness(nowMs - 3 * 86_400_000, undefined, nowMs), '3d ago');

  const rankedForYou = rankCommunityPlaylistsForTaste(
    docs,
    { hasSignal: true, topGenres: ['R&B'], topTags: ['midnight'], topArtists: ['Najm'] },
    { sort: 'for_you', ownerUid: 'me', nowMs }
  );
  assert.equal(rankedForYou[0].doc.publicId, 'pub_rnb');
  assert.equal(rankedForYou[0].reason, 'Matches R&B');
  assert.equal(rankedForYou.find((r) => r.doc.publicId === 'pub_mine')?.reason, 'Your playlist');

  const rankedNewest = rankCommunityPlaylistsForTaste(docs, null, { sort: 'newest', nowMs });
  assert.equal(rankedNewest[0].doc.publicId, 'pub_pop');

  const filteredRnb = rankCommunityPlaylistsForTaste(docs, null, { genreFilter: 'r&b', nowMs });
  assert.equal(filteredRnb.length, 1);
  assert.equal(filteredRnb[0].doc.publicId, 'pub_rnb');
});

test('DiscordPauseBehavior defaults to clear-on-pause, persists cleanly, and invalidates presence key', () => {
  assert.equal(DEFAULT_DISCORD_PAUSE_BEHAVIOR, 'clear');
  assert.equal(isValidDiscordPauseBehavior('clear'), true);
  assert.equal(isValidDiscordPauseBehavior('show_paused'), true);
  assert.equal(isValidDiscordPauseBehavior('invalid'), false);

  const map = new Map<string, string>();
  const store = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };

  assert.equal(loadDiscordPauseBehaviorPreference(store), 'clear');
  saveDiscordPauseBehaviorPreference('show_paused', store);
  assert.equal(loadDiscordPauseBehaviorPreference(store), 'show_paused');

  const clearKey = buildDiscordPresenceKey({
    isPlaying: false,
    trackId: 't1',
    trackTitle: 'Song',
    pauseBehavior: 'clear',
  });
  const pausedCardKey = buildDiscordPresenceKey({
    isPlaying: false,
    trackId: 't1',
    trackTitle: 'Song',
    pauseBehavior: 'show_paused',
  });
  assert.notEqual(clearKey, pausedCardKey);
});

test('getTasteMatchReason surfaces tag and artist affinity after genre match', () => {
  const mkTrack = (id: string, artist: string, genre: string, tags: string[] = []) => ({
    id,
    title: `Track ${id}`,
    artist,
    album: '',
    durationSec: 180,
    source: 'audius' as const,
    playable: true,
    formatLabel: 'FLAC',
    genre,
    tags,
    plays: 100,
    addedAt: '2026-01-01',
    artwork: {
      palette: ['#101015', '#202030', '#D01840'] as [string, string, string],
      motif: 'waves' as const,
      monogram: 'TR',
    },
  });

  const t1 = mkTrack('1', 'Najm', 'Music', ['maghreb']);
  const t2 = mkTrack('2', 'Najm', 'Music', ['maghreb']);
  const profile = buildTasteProfile([t1, t2], new Set(['1', '2']), ['1', '2'], ['Najm']);

  // Matching tag explains reason when genre is generic
  assert.equal(getTasteMatchReason(mkTrack('3', 'Other Artist', 'Music', ['maghreb']), profile), 'Maghreb');
  // Strong followed/liked artist affinity explains reason when neither genre nor tag matches
  assert.equal(getTasteMatchReason(mkTrack('4', 'Najm', 'Music', []), profile), 'More Najm');
});

test('Ghost click-through lyrics overlay windowing, IPC validation, and tray label helpers', () => {
  const lines = [
    { timeSec: 5, text: 'Line one' },
    { timeSec: 10, text: 'Line two' },
    { timeSec: 15, text: 'Line three' },
    { timeSec: 20, text: 'Line four' },
    { timeSec: 25, text: 'Line five' },
  ];

  // Empty track
  assert.deepEqual(getGhostLyricWindow([], 0), []);

  // Intro before first cue shows upcoming lines only
  const intro = getGhostLyricWindow(lines, -1, 2);
  assert.equal(intro.length, 2);
  assert.equal(intro[0].role, 'next');
  assert.equal(intro[0].text, 'Line one');

  // Middle active line includes 1 past, active, and 2 upcoming
  const mid = getGhostLyricWindow(lines, 2, 2);
  assert.deepEqual(
    mid.map((e) => [e.role, e.text]),
    [
      ['past', 'Line two'],
      ['active', 'Line three'],
      ['next', 'Line four'],
      ['next', 'Line five'],
    ]
  );

  // Last line includes past + active with no out-of-bounds entries
  const tail = getGhostLyricWindow(lines, 4, 2);
  assert.deepEqual(
    tail.map((e) => [e.role, e.text]),
    [
      ['past', 'Line four'],
      ['active', 'Line five'],
    ]
  );

  // High-contrast shadow present for game overlay readability
  assert.ok(GHOST_LYRIC_TEXT_SHADOW.includes('rgba(0, 0, 0'));

  // IPC action validation rejects malformed non-boolean click-through payloads
  assert.equal(isValidMiniPlayerAction({ type: 'set_click_through', enabled: true }), true);
  assert.equal(isValidMiniPlayerAction({ type: 'set_click_through', enabled: false }), true);
  assert.equal(isValidMiniPlayerAction({ type: 'set_click_through', enabled: 'yes' }), false);
  assert.equal(isValidMiniPlayerAction({ type: 'set_click_through' }), false);

  // Tray action & label helpers
  assert.equal(isValidTrayAction('toggle_mini_click_through'), true);
  assert.match(getTrayMiniClickThroughLabel(true), /Unlock/i);
  assert.match(getTrayMiniClickThroughLabel(false), /Lock/i);
});

test('getPublishAuthStatus requires an active verified user before publishing playlists', () => {
  assert.deepEqual(getPublishAuthStatus(null, null), {
    allowed: false,
    reason: 'sign_in_required',
    message: 'Sign in with Google to publish a playlist to Darbe.',
  });

  assert.equal(getPublishAuthStatus({ uid: 'u1', emailVerified: true }, null).reason, 'sign_in_required');
  assert.equal(getPublishAuthStatus({ uid: 'u1', emailVerified: true }, 'u2').reason, 'sign_in_required');
  assert.equal(
    getPublishAuthStatus({ uid: 'u1', emailVerified: false }, 'u1').reason,
    'email_verification_required'
  );
  assert.deepEqual(getPublishAuthStatus({ uid: 'u1', emailVerified: true }, 'u1'), {
    allowed: true,
    reason: null,
    message: '',
  });
});

test('customization normalization clamps bounds and validates enums & hex accents', () => {
  const normalized = normalizeCustomization({
    accentMode: 'custom',
    customAccentHex: '#38bdf8',
    fontPreset: 'editorial',
    fontScale: 240,
    sidebarWidth: 90,
    rightPanelWidth: 999,
    playerBarPosition: 'top',
    playerBarLayout: 'track-center',
    playerBarProgressPlacement: 'edge',
    homeShelfColumns: '5',
    miniPlayer: {
      opacity: 5,
      blurPx: 80,
      lyricScale: 400,
      lyricAlign: 'left',
      showAmbientGlow: false,
    },
  });

  assert.equal(normalized.accentMode, 'custom');
  assert.equal(normalized.customAccentHex, '#38BDF8');
  assert.equal(normalized.fontPreset, 'editorial');
  assert.equal(normalized.fontScale, 115);
  assert.equal(normalized.sidebarWidth, 224);
  assert.equal(normalized.rightPanelWidth, 440);
  assert.equal(normalized.playerBarPosition, 'top');
  assert.equal(normalized.playerBarLayout, 'track-center');
  assert.equal(normalized.playerBarProgressPlacement, 'edge');
  assert.equal(normalized.homeShelfColumns, '5');
  assert.equal(normalized.miniPlayer.opacity, 30);
  assert.equal(normalized.miniPlayer.blurPx, 28);
  assert.equal(normalized.miniPlayer.lyricScale, 130);
  assert.equal(normalized.miniPlayer.lyricAlign, 'left');
  assert.equal(normalized.miniPlayer.showAmbientGlow, false);

  const fallback = normalizeCustomization({ customAccentHex: 'not-a-color', fontPreset: 'bogus' });
  assert.equal(fallback.customAccentHex, DEFAULT_CUSTOMIZATION.customAccentHex);
  assert.equal(fallback.fontPreset, DEFAULT_CUSTOMIZATION.fontPreset);
});

test('home shelf helpers reorder, toggle, move, and reset shelves reliably', () => {
  const initial = resetHomeShelves();
  assert.equal(initial[0].id, 'spotlight');
  assert.equal(initial.every((s) => s.visible), true);

  const moved = moveHomeShelf(initial, 'artists', 'up');
  assert.equal(moved[moved.length - 2].id, 'artists');

  const reordered = reorderHomeShelf(initial, 'artists', 'recent');
  assert.equal(reordered[1].id, 'artists');
  assert.equal(reordered[2].id, 'recent');

  const toggled = toggleHomeShelf(reordered, 'artists');
  assert.equal(toggled[1].visible, false);

  const restored = resetHomeShelves();
  assert.equal(restored[0].id, 'spotlight');
  assert.equal(restored.every((s) => s.visible), true);
});

test('applyCustomizationToDocument sets dataset attributes and cleanly reverts Glassy custom accents back to glassAccent', () => {
  const props = new Map<string, string>();
  const dataset: Record<string, string | undefined> = {};
  const fakeDoc = {
    documentElement: {
      dataset,
      style: {
        setProperty(k: string, v: string) {
          props.set(k, v);
        },
        removeProperty(k: string) {
          props.delete(k);
        },
      },
    },
  } as unknown as Document;

  // Apply glassy + custom accent
  applyCustomizationToDocument(
    {
      ...DEFAULT_CUSTOMIZATION,
      accentMode: 'custom',
      customAccentHex: '#34D399',
      homeShelfColumns: '4',
      playerBarPosition: 'top',
    },
    'glassy',
    'ice',
    undefined,
    fakeDoc
  );

  assert.equal(dataset.accentOverride, 'true');
  assert.equal(dataset.homeColumns, '4');
  assert.equal(dataset.playerBarPosition, 'top');
  assert.equal(props.get('--vesper-accent'), '#34D399');
  assert.equal(props.get('--vesper-glass-accent'), '#34D399');

  // Switch accentMode back to 'theme' while staying on 'glassy' -> must restore ice glass palette and remove override!
  applyCustomizationToDocument(
    {
      ...DEFAULT_CUSTOMIZATION,
      accentMode: 'theme',
      customAccentHex: '#34D399',
    },
    'glassy',
    'ice',
    undefined,
    fakeDoc
  );

  assert.equal(dataset.accentOverride, undefined);
  assert.equal(props.has('--vesper-accent'), false);
  assert.equal(props.get('--vesper-glass-accent'), getGlassAccentOption('ice').accent);
});

test('saved user versions support create, match/dirty detection, update, rename, duplicate, delete, and 12-item cap', () => {
  const baseState = {
    theme: 'midnight' as const,
    glassAccent: 'rose' as const,
    miniPlayerTheme: 'frosted' as const,
    customization: {
      ...DEFAULT_CUSTOMIZATION,
      playerBarPosition: 'top' as const,
      homeShelfColumns: '4' as const,
    },
  };

  const created = createSavedPreset('  Late Night Vinyl  ', baseState);
  assert.equal(created.name, 'Late Night Vinyl');
  assert.equal(created.theme, 'midnight');
  assert.equal(created.miniPlayerTheme, 'frosted');
  assert.equal(doesPresetMatchState(created, baseState), true);

  // Changing theme or customization marks preset as modified
  assert.equal(
    doesPresetMatchState(created, {
      ...baseState,
      theme: 'black',
    }),
    false
  );
  assert.equal(
    doesPresetMatchState(created, {
      ...baseState,
      customization: { ...baseState.customization, showSidebar: false },
    }),
    false
  );

  // Update overwrites snapshot cleanly
  const updatedState = {
    ...baseState,
    theme: 'black' as const,
    customization: { ...baseState.customization, showSidebar: false },
  };
  const updatedList = updateSavedPreset([created], created.id, updatedState);
  assert.equal(updatedList[0].theme, 'black');
  assert.equal(doesPresetMatchState(updatedList[0], updatedState), true);

  // Rename
  const renamedList = renameSavedPreset(updatedList, created.id, 'OLED Studio');
  assert.equal(renamedList[0].name, 'OLED Studio');
  assert.equal(renameSavedPreset(renamedList, created.id, '   ')[0].name, 'OLED Studio');

  // Duplicate
  const { presets: dupList, created: dup } = duplicateSavedPreset(renamedList, created.id);
  assert.ok(dup);
  assert.equal(dupList.length, 2);
  assert.equal(dup.name, 'OLED Studio Copy');
  assert.equal(dup.theme, 'black');

  // Delete
  const deletedList = deleteSavedPreset(dupList, created.id);
  assert.equal(deletedList.length, 1);
  assert.equal(deletedList[0].id, dup.id);

  // Normalize enforces 12-preset limit
  const oversized = Array.from({ length: 15 }, (_, idx) =>
    createSavedPreset(`Version ${idx + 1}`, baseState)
  );
  assert.equal(normalizeSavedPresets(oversized).length, 12);
});

test('exportCustomizationJson and importCustomizationJson round-trip and reject invalid payloads', () => {
  const json = exportCustomizationJson({
    theme: 'sunset',
    glassAccent: 'amber',
    miniPlayerTheme: 'tinted',
    customization: {
      ...DEFAULT_CUSTOMIZATION,
      playerBarPosition: 'floating',
      sidebarSide: 'right',
    },
  });
  const parsed = importCustomizationJson(json);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.theme, 'sunset');
    assert.equal(parsed.glassAccent, 'amber');
    assert.equal(parsed.miniPlayerTheme, 'tinted');
    assert.equal(parsed.customization.playerBarPosition, 'floating');
    assert.equal(parsed.customization.sidebarSide, 'right');
  }

  assert.equal(importCustomizationJson('').ok, false);
  assert.equal(importCustomizationJson('{not json').ok, false);
  assert.equal(importCustomizationJson('{"app":"other"}').ok, false);
});

test('layout helpers resolve accent hex, right panel side, and adaptation suggestions', () => {
  assert.equal(
    getResolvedAccentHex(
      { ...DEFAULT_CUSTOMIZATION, accentMode: 'custom', customAccentHex: '#38BDF8' },
      'obsidian',
      'ice'
    ),
    '#38BDF8'
  );
  assert.equal(
    getResolvedAccentHex(DEFAULT_CUSTOMIZATION, 'glassy', 'emerald'),
    getGlassAccentOption('emerald').accent
  );
  assert.equal(resolveEffectiveRightPanelSide('left', 'opposite'), 'right');
  assert.equal(resolveEffectiveRightPanelSide('right', 'opposite'), 'left');

  const topSuggest = getLayoutAdaptationSuggestion({
    ...DEFAULT_CUSTOMIZATION,
    playerBarPosition: 'top',
    playerBarLayout: 'standard',
  });
  assert.equal(topSuggest?.id, 'top-apple-style');
});

test('settingsSearch tokenizes, matches multi-word queries, and summarizes ordered categories', () => {
  assert.deepEqual(tokenizeSettingsQuery('  Mini   Player  Theme '), ['mini', 'player', 'theme']);
  assert.equal(
    matchesSettingsQuery('top bar', 'Move the Player Bar to Top or Bottom'),
    true
  );
  assert.equal(matchesSettingsQuery('top xyz', 'Move the Player Bar to Top'), false);

  const summary = summarizeSettingsSearchCategories([
    { id: 'c1', category: 'sources', visible: true },
    { id: 'c2', category: 'appearance', visible: true },
    { id: 'c3', category: 'appearance', visible: true },
    { id: 'c4', category: 'playback', visible: false },
    { id: 'c5', category: 'general', visible: true },
  ]);
  assert.deepEqual(
    summary.map((s) => [s.id, s.count]),
    [
      ['general', 1],
      ['appearance', 2],
      ['sources', 1],
    ]
  );
});

test('inline self-contained share links round-trip UTF-8 tracks and playlists without a server', () => {
  const track = makeTrack({
    id: 'yt-7liwa-douwi',
    title: 'Douwi Douwi',
    artist: '7liwa',
    album: 'Single',
    durationSec: 182,
    source: 'youtube',
    playable: true,
    youtubeVideoId: 'abc123XYZ99',
    artwork: {
      imageUrl: 'https://i.ytimg.com/vi/abc123XYZ99/hqdefault.jpg',
      palette: ['#18080e', '#3c1423', '#D01840'],
      motif: 'rings',
    },
  });
  const req = trackToShareRequest(track, 'Yukas');
  assert.ok(req);
  const inlineTrackUrl = buildInlineSharedTrackUrl('https://vesper.ds-yukas.workers.dev/', req);
  assert.ok(inlineTrackUrl);
  assert.match(inlineTrackUrl, /^https:\/\/vesper\.ds-yukas\.workers\.dev\/#st=/);

  const parsedHash = new URL(inlineTrackUrl).hash;
  const decodedTrack = extractSharedTrackPayloadFromHash(parsedHash);
  assert.ok(decodedTrack);
  assert.equal(decodedTrack.sharedBy, 'Yukas');
  assert.equal(decodedTrack.track.title, 'Douwi Douwi');
  assert.equal(decodedTrack.track.artist, '7liwa');
  assert.equal(decodedTrack.track.youtubeVideoId, 'abc123XYZ99');
  assert.equal(decodedTrack.track.playable, true);
  assert.equal(extractInlineSharedTrackFromInput(inlineTrackUrl)?.track.title, 'Douwi Douwi');
  assert.equal(stripShareParamsFromHash(`${parsedHash}&keep=1`, ['st']), '#keep=1');

  // Playlist round-trip with Unicode characters
  const pl = {
    id: 'pl-casa',
    name: 'Casablanca Nights — 🇲🇦',
    description: 'Moroccan rap essentials',
    trackIds: ['yt-7liwa-douwi'],
    createdAt: '2026-12-24',
    updatedAt: '2026-12-24',
    origin: 'user' as const,
    artwork: { palette: ['#101018', '#301020', '#D01840'] as [string, string, string], motif: 'waves' as const },
  };
  const plReq = playlistToShareRequest(pl, [track], 'Yukas');
  const inlinePl = buildInlineSharedPlaylistUrl('https://vesper.ds-yukas.workers.dev/', plReq);
  assert.equal(inlinePl.tooLarge, false);
  assert.ok(inlinePl.url);
  const decodedPl = extractSharedPlaylistPayloadFromHash(new URL(inlinePl.url).hash);
  assert.ok(decodedPl);
  assert.equal(decodedPl.name, 'Casablanca Nights — 🇲🇦');
  assert.equal(decodedPl.tracks.length, 1);
  assert.equal(decodedPl.tracks[0].title, 'Douwi Douwi');
  assert.equal(extractInlineSharedPlaylistFromInput(inlinePl.url)?.name, 'Casablanca Nights — 🇲🇦');

  // Malformed hash returns null safely & raw fetch error is humanized
  assert.equal(extractSharedTrackPayloadFromHash('#st=!!!invalid!!!'), null);
  assert.doesNotMatch(
    formatShareErrorMessage(new TypeError('Failed to fetch'), 'track'),
    /failed to fetch/i
  );
});

test('Discord direct Play Track and Listen Along URLs stay under 512 bytes and round-trip cleanly', () => {
  // Hash fragment URLs on the official Vesper origin are accepted; third-party origins are still rejected
  assert.equal(
    sanitizeDiscordButtonUrl('https://vesper.ds-yukas.workers.dev/#st=abc123'),
    'https://vesper.ds-yukas.workers.dev/#st=abc123'
  );
  assert.equal(sanitizeDiscordButtonUrl('https://evil.example/#st=abc123'), null);

  // Direct YouTube Play Track URL includes videoId + compact metadata and stays <= 480 bytes base (room for params)
  const ytUrl = buildDiscordTrackUrl({
    trackTitle: 'Khssara',
    trackArtist: 'Duke',
    source: 'youtube',
    youtubeVideoId: 'dQw4w9WgXcQ',
    durationSec: 153,
    artworkUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
  });
  assert.ok(ytUrl);
  assert.ok(ytUrl.length <= 480);
  const ytParsed = new URL(ytUrl);
  assert.equal(ytParsed.searchParams.get('v'), 'dQw4w9WgXcQ');
  assert.equal(ytParsed.searchParams.get('ti'), 'Khssara');
  assert.equal(ytParsed.searchParams.get('ar'), 'Duke');
  assert.equal(ytParsed.searchParams.get('du'), '153');

  // Very long artwork URL is dropped cleanly so base URL still fits under 480 bytes
  const longArtUrl = buildDiscordTrackUrl({
    trackTitle: 'Khssara',
    trackArtist: 'Duke',
    source: 'youtube',
    youtubeVideoId: 'dQw4w9WgXcQ',
    durationSec: 153,
    artworkUrl: `https://cdn.example.com/${'x'.repeat(500)}.jpg`,
  });
  assert.ok(longArtUrl);
  assert.ok(longArtUrl.length <= 480);
  assert.equal(new URL(longArtUrl).searchParams.get('im'), null);
  assert.equal(new URL(longArtUrl).searchParams.get('v'), 'dQw4w9WgXcQ');

  // Non-YouTube direct HTTPS stream URL works; http:// or overly long stream URL falls back to legacy ?q=
  const directStreamUrl = buildDiscordTrackUrl({
    trackTitle: 'Midnight City',
    trackArtist: 'M83',
    source: 'audius',
    streamUrl: 'https://creatornode.audius.co/tracks/stream/42',
    durationSec: 244,
  });
  assert.ok(directStreamUrl);
  const directStreamParsed = new URL(directStreamUrl);
  assert.equal(directStreamParsed.searchParams.get('s'), 'au');
  assert.equal(directStreamParsed.searchParams.get('su'), 'https://creatornode.audius.co/tracks/stream/42');

  const insecureFallback = buildDiscordTrackUrl({
    trackTitle: 'Midnight City',
    trackArtist: 'M83',
    source: 'audius',
    streamUrl: 'http://insecure.example.com/song.mp3',
    durationSec: 244,
  });
  assert.equal(insecureFallback, 'https://vesper.ds-yukas.workers.dev/?q=Midnight%20City%20M83');

  const longStreamFallback = buildDiscordTrackUrl({
    trackTitle: 'Midnight City',
    trackArtist: 'M83',
    source: 'audius',
    streamUrl: `https://creatornode.audius.co/tracks/stream/${'9'.repeat(500)}`,
    durationSec: 244,
  });
  assert.equal(longStreamFallback, 'https://vesper.ds-yukas.workers.dev/?q=Midnight%20City%20M83');

  // Live Listen Along URL includes la=, listen=1, v=, and at= when playing (or t= when paused), <= 512 bytes
  const nowSec = 1_766_522_200;
  const laPlayingUrl = buildDiscordListenAlongUrl({
    listenSessionId: 'ab-cd1234',
    trackTitle: 'Khssara',
    trackArtist: 'Duke',
    source: 'youtube',
    youtubeVideoId: 'dQw4w9WgXcQ',
    durationSec: 153,
    isPlaying: true,
    positionSec: 40,
    nowSec,
  });
  assert.ok(laPlayingUrl);
  assert.ok(laPlayingUrl.length <= 512);
  const laPlayingParsed = new URL(laPlayingUrl);
  assert.equal(laPlayingParsed.searchParams.get('la'), 'ABCD1234');
  assert.equal(laPlayingParsed.searchParams.get('listen'), '1');
  assert.equal(laPlayingParsed.searchParams.get('v'), 'dQw4w9WgXcQ');
  assert.equal(laPlayingParsed.searchParams.get('at'), String(nowSec - 40));

  const laPausedUrl = buildDiscordListenAlongUrl({
    listenSessionId: 'ABCD1234',
    trackTitle: 'Khssara',
    trackArtist: 'Duke',
    youtubeVideoId: 'dQw4w9WgXcQ',
    durationSec: 153,
    isPlaying: false,
    positionSec: 55,
    nowSec,
  });
  assert.ok(laPausedUrl);
  assert.equal(new URL(laPausedUrl).searchParams.get('t'), '55');
  assert.equal(new URL(laPausedUrl).searchParams.get('at'), null);
  assert.equal(buildDiscordListenAlongUrl({ listenSessionId: 'bad' }), null);

  // parseDiscordDeepLink decodes direct YouTube, direct HTTPS stream, la= live session, and legacy ?q=
  const decodedYt = parseDiscordDeepLink(ytParsed.search + '&autoplay=1', nowSec);
  assert.ok(decodedYt);
  assert.equal(decodedYt.autoplay, true);
  assert.equal(decodedYt.listenAlong, false);
  assert.equal(decodedYt.directTrack?.youtubeVideoId, 'dQw4w9WgXcQ');
  assert.equal(decodedYt.directTrack?.title, 'Khssara');
  assert.equal(decodedYt.directTrack?.artist, 'Duke');
  assert.equal(decodedYt.directTrack?.durationSec, 153);

  const decodedStream = parseDiscordDeepLink(directStreamParsed.search, nowSec);
  assert.ok(decodedStream);
  assert.equal(decodedStream.autoplay, true);
  assert.equal(decodedStream.directTrack?.source, 'audius');
  assert.equal(decodedStream.directTrack?.streamUrl, 'https://creatornode.audius.co/tracks/stream/42');

  const decodedLa = parseDiscordDeepLink(laPlayingParsed.search, nowSec);
  assert.ok(decodedLa);
  assert.equal(decodedLa.listenSessionId, 'ABCD1234');
  assert.equal(decodedLa.listenAlong, true);
  assert.equal(decodedLa.directTrack?.youtubeVideoId, 'dQw4w9WgXcQ');
  assert.equal(computeDiscordDeepLinkSeekSec(decodedLa, 153, nowSec), 40);
});

test('listenAlong session helpers validate IDs, sanitize tracks, compute drift, and build invite links', () => {
  const generated = generateListenSessionId();
  assert.equal(isValidListenSessionId(generated), true);
  assert.equal(normalizeListenSessionId('ab-cd 12!'), 'ABCD12');
  assert.equal(isValidListenSessionId('AB'), false);
  assert.equal(extractListenSessionIdFromSearch('?la=ab-cd1234&listen=1'), 'ABCD1234');
  assert.equal(extractListenSessionIdFromSearch('?la=x'), null);

  // Track conversion rejects local tracks and YouTube tracks missing videoId
  const localTrack = makeTrack({ id: 'loc-1', source: 'local', playable: true, streamUrl: 'blob:local' });
  assert.equal(trackToListenSessionTrack(localTrack), null);
  const brokenYt = makeTrack({ id: 'yt-missing', source: 'youtube', playable: true, youtubeVideoId: undefined });
  assert.equal(trackToListenSessionTrack(brokenYt), null);

  const validYt = makeTrack({
    id: 'yt-khssara',
    title: 'Khssara',
    artist: 'Duke',
    album: 'Single',
    durationSec: 153,
    source: 'youtube',
    playable: true,
    youtubeVideoId: 'dQw4w9WgXcQ',
    artwork: {
      imageUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      palette: ['#101018', '#3a0d1c', '#D01840'],
      motif: 'waves',
    },
  });
  const st = trackToListenSessionTrack(validYt);
  assert.ok(st);
  const roundTripped = listenSessionTrackToTrack(st);
  assert.equal(roundTripped.youtubeVideoId, 'dQw4w9WgXcQ');
  assert.equal(roundTripped.title, 'Khssara');
  assert.equal(roundTripped.playable, true);

  const payload = buildListenSessionHostPayload({
    sessionId: generated,
    user: {
      uid: 'uid_host',
      displayName: 'Yukas',
      username: 'yukas',
      email: 'y@example.com',
      emailVerified: true,
      photoUrl: 'avatar:crimson',
    },
    track: st,
    isPlaying: true,
    positionSec: 40,
    playbackRate: 1.25,
    nowMs: 1_000_000,
  });
  assert.equal(payload.hostName, 'Yukas');
  assert.equal(payload.active, true);
  assert.equal(payload.playbackRate, 1.25);

  // Position calculation honors playback rate and clamps near duration end; paused stays fixed
  assert.equal(computeListenSessionPosition(payload, 1_016_000), 60);
  assert.equal(computeListenSessionPosition(payload, 1_999_000), 152);
  assert.equal(computeListenSessionPosition({ ...payload, isPlaying: false }, 1_099_000), 40);

  // Drift seek thresholds (default 2.4s, forced 0.8s)
  assert.equal(shouldSeekForListenSync(40, 42.0), false);
  assert.equal(shouldSeekForListenSync(40, 42.6), true);
  assert.equal(shouldSeekForListenSync(40, 41.0, { force: true }), true);
  assert.equal(shouldSeekForListenSync(40, 40.5, { force: true }), false);

  // Staleness check
  assert.equal(isListenSessionStale(payload, 1_000_000 + LISTEN_SESSION_MAX_AGE_MS - 1000), false);
  assert.equal(isListenSessionStale(payload, 1_000_000 + LISTEN_SESSION_MAX_AGE_MS + 1000), true);
  assert.equal(isListenSessionStale({ ...payload, active: false }, 1_000_000), true);

  // Incoming session sanitizer rejects invalid sessionId or missing track videoId
  assert.ok(sanitizeIncomingListenSession(payload));
  assert.equal(sanitizeIncomingListenSession({ ...payload, sessionId: 'no' }), null);
  assert.equal(sanitizeIncomingListenSession({ ...payload, track: { ...st, youtubeVideoId: '' } }), null);

  // Clean short Listen Along invite URL & backward-compatible path/query extraction
  const invite = buildListenAlongInviteUrl(generated, validYt, { isPlaying: true, positionSec: 40, nowSec: 1_766_522_200 });
  assert.equal(invite, `https://vesper.ds-yukas.workers.dev/l/${generated}`);
  assert.ok(invite && invite.length <= 512);
  assert.equal(extractListenSessionIdFromPath(`/l/${generated}`), generated);
  assert.equal(extractListenSessionIdFromPath(`/listen/${generated}`), generated);
  assert.equal(extractListenSessionIdFromLocation({ pathname: `/l/${generated}`, search: '' }), generated);
  assert.equal(extractListenSessionIdFromLocation({ pathname: '/', search: `?la=${generated}&listen=1` }), generated);
});

test('Discord presence formatting removes duplicate Vesper/album lines and uses live HTTPS logo URL', () => {
  assert.equal(VESPER_DISCORD_LOGO_URL, 'https://vesper.ds-yukas.workers.dev/pwa-512x512.png');

  // Platform names, Single, Vesper, and title/artist duplicates are stripped
  assert.equal(sanitizeDiscordAlbumForPresence('Single', 'DIPLOMATICO', 'ElGrandeToto'), null);
  assert.equal(sanitizeDiscordAlbumForPresence('DIPLOMATICO - Single', 'DIPLOMATICO', 'ElGrandeToto'), null);
  assert.equal(sanitizeDiscordAlbumForPresence('YouTube Music', 'Khssara', 'Duke'), null);
  assert.equal(sanitizeDiscordAlbumForPresence('Vesper', 'Khssara', 'Duke'), null);
  assert.equal(sanitizeDiscordAlbumForPresence('DIPLOMATICO', 'DIPLOMATICO', 'ElGrandeToto'), null);
  assert.equal(sanitizeDiscordAlbumForPresence('ElGrandeToto', 'DIPLOMATICO', 'ElGrandeToto'), null);
  assert.equal(sanitizeDiscordAlbumForPresence('ARABIA / BLUE LOVE', 'BLUE LOVE', 'ElGrandeToto'), 'ARABIA / BLUE LOVE');
  assert.equal(sanitizeDiscordAlbumForPresence('BLÉDARD', 'DAZOU LYAM', 'Shaw'), 'BLÉDARD');

  // Single matches Spotify's clean 2-line look (no "Vesper" on line 3)
  assert.deepEqual(
    buildDiscordPresenceText({
      isPlaying: true,
      trackTitle: 'DIPLOMATICO',
      trackArtist: 'ElGrandeToto',
      trackAlbum: 'Single',
    }),
    { details: 'DIPLOMATICO', state: 'ElGrandeToto', largeText: null }
  );

  // Real album prints artist once on line 2 and album once on line 3
  assert.deepEqual(
    buildDiscordPresenceText({
      isPlaying: true,
      trackTitle: 'BLUE LOVE',
      trackArtist: 'ElGrandeToto',
      trackAlbum: 'ARABIA / BLUE LOVE',
    }),
    { details: 'BLUE LOVE', state: 'ElGrandeToto', largeText: 'ARABIA / BLUE LOVE' }
  );

  // Paused state keeps artist + paused timestamp on line 2 and album once on line 3
  assert.deepEqual(
    buildDiscordPresenceText({
      isPlaying: false,
      trackTitle: 'BLUE LOVE',
      trackArtist: 'ElGrandeToto',
      trackAlbum: 'ARABIA / BLUE LOVE',
      positionSec: 4,
    }),
    { details: 'BLUE LOVE', state: 'ElGrandeToto · Paused at 0:04', largeText: 'ARABIA / BLUE LOVE' }
  );

  // When artist is missing, album appears in state ONLY (never duplicated in largeText)
  assert.deepEqual(
    buildDiscordPresenceText({
      isPlaying: true,
      trackTitle: 'DAZOU LYAM',
      trackArtist: '',
      trackAlbum: 'BLÉDARD',
    }),
    { details: 'DAZOU LYAM', state: 'BLÉDARD', largeText: null }
  );

  // Idle state never repeats "Vesper"
  assert.deepEqual(
    buildDiscordPresenceText({ isPlaying: false, trackTitle: null, listenerName: '@yukas' }),
    { details: 'Browsing library', state: '@yukas', largeText: null }
  );
  assert.deepEqual(
    buildDiscordPresenceText({ isPlaying: false, trackTitle: null }),
    { details: 'Browsing library', state: 'Picking the next track', largeText: null }
  );
});

test('cloud sync rejects non-timestamp createdAt cache values and formats honest Firestore errors', () => {
  // Never allow boolean `true` (previous bug) to poison Firestore `createdAt is timestamp`
  assert.equal(isTimestampLike(true), false);
  assert.equal(isTimestampLike(false), false);
  assert.equal(isTimestampLike(null), false);
  assert.equal(isTimestampLike(undefined), false);
  assert.equal(isTimestampLike('2026-12-24T00:00:00Z'), false);
  assert.equal(isTimestampLike({}), false);

  assert.equal(isTimestampLike(new Date()), true);
  assert.equal(isTimestampLike({ toMillis: () => 1700000000000 }), true);
  assert.equal(isTimestampLike({ seconds: 1700000000, nanoseconds: 0 }), true);

  // Unwrap JSON FirestoreErrorInfo payloads from handleFirestoreError
  const permWrapped = new Error(
    JSON.stringify({
      error: 'Missing or insufficient permissions.',
      operationType: 'write',
      path: 'users/abc/library/state',
    })
  );
  assert.equal(extractFirestoreErrorMessage(permWrapped), 'Missing or insufficient permissions.');
  assert.equal(
    formatCloudSyncError(permWrapped),
    'Cloud sync blocked by Firestore permissions. Ensure your account is verified and latest rules are deployed.'
  );

  assert.equal(
    formatCloudSyncError(new Error('Failed to get document because the client is offline.')),
    'Cloud sync failed. Check your connection.'
  );
  assert.equal(
    formatCloudSyncError(new Error('unauthenticated: token expired')),
    'Cloud sync paused — sign in with Google again to reconnect.'
  );
  assert.equal(
    formatCloudSyncError(new Error('resource-exhausted: Quota exceeded')),
    'Cloud sync hit the Firebase quota limit. Local changes stay saved on this device.'
  );
  assert.equal(
    formatCloudSyncError(new Error('invalid-argument: field createdAt expected timestamp')),
    'Cloud sync rejected invalid library data. Local changes stay saved on this device.'
  );
});

test('Spotify playlist sync recognizes all playlist URLs, diffs collaborative tracks cleanly, and applies open cooldown + backoff', () => {
  assert.equal(isSpotifyPlaylistSourceUrl('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M'), true);
  assert.equal(isSpotifyPlaylistSourceUrl('https://open.spotify.com/intl-fr/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc'), true);
  assert.equal(isSpotifyPlaylistSourceUrl('https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M'), true);
  assert.equal(isSpotifyPlaylistSourceUrl('https://open.spotify.com/user/yukas/playlist/37i9dQZF1DXcBWIGoYBM5M'), true);
  assert.equal(isSpotifyPlaylistSourceUrl('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M'), true);

  assert.equal(isSpotifyPlaylistSourceUrl('https://open.spotify.com/track/37i9dQZF1DXcBWIGoYBM5M'), false);
  assert.equal(isSpotifyPlaylistSourceUrl('https://open.spotify.com/album/37i9dQZF1DXcBWIGoYBM5M'), false);
  assert.equal(isSpotifyPlaylistSourceUrl('https://evil.example/playlist/37i9dQZF1DXcBWIGoYBM5M'), false);
  assert.equal(isSpotifyPlaylistSourceUrl(undefined), false);

  // Deaduo-style collaborative playlist diff: resolved YT titles + accents + variants
  const existingTracks = [
    makeTrack({ id: 'e1', title: 'Last Christmas (Official Video)', artist: 'Wham! - Topic' }),
    makeTrack({ id: 'e2', title: 'Habibi', artist: 'Ricky Rich' }),
    makeTrack({ id: 'e3', title: 'Doue', artist: 'kulturr' }),
  ];
  const remoteRows = [
    { trackName: 'IMITADORA FUNK - Slowed', artistNames: 'wither, zhyar', albumName: 'IMITADORA FUNK', durationMs: 89000 },
    { trackName: 'Whisper My Name', artistNames: 'Drake', albumName: 'ICEMAN', durationMs: 223000 },
    { trackName: 'Doué', artistNames: 'kulturr', albumName: 'Doué', durationMs: 214000 },
    { trackName: 'Last Christmas', artistNames: 'Wham!', albumName: 'Last Christmas', durationMs: 317000 },
    { trackName: 'Habibi', artistNames: 'Ricky Rich, ARAM Mafia', albumName: 'Habibi', durationMs: 179000 },
  ];
  const diff = diffImportedPlaylistRows(remoteRows, existingTracks);
  assert.deepEqual(
    diff.map((r) => r.trackName),
    ['IMITADORA FUNK - Slowed', 'Whisper My Name']
  );

  // Variant suffix ("- Slowed") must remain distinct from base track
  const baseOnly = [makeTrack({ id: 'v1', title: 'IMITADORA FUNK', artist: 'wither' })];
  const slowedDiff = diffImportedPlaylistRows(
    [{ trackName: 'IMITADORA FUNK - Slowed', artistNames: 'wither, zhyar', albumName: 'Single', durationMs: 89000 }],
    baseOnly
  );
  assert.equal(slowedDiff.length, 1);

  // Open recheck cooldown (2 min) & failure backoff (5 min)
  const now = Date.parse('2026-12-24T12:00:00.000Z');
  assert.equal(
    isPlaylistDueForOpenRecheck(
      {
        origin: 'spotify_link',
        sourceUrl: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
        autoSync: true,
        lastSyncedAt: '2026-12-24T11:57:00.000Z',
      },
      now
    ),
    true
  );
  assert.equal(
    isPlaylistDueForOpenRecheck(
      {
        origin: 'spotify_link',
        sourceUrl: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
        autoSync: true,
        lastSyncedAt: '2026-12-24T11:59:30.000Z',
      },
      now
    ),
    false
  );
  assert.equal(
    isPlaylistDueForOpenRecheck(
      {
        origin: 'user',
        sourceUrl: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
        autoSync: true,
      },
      now
    ),
    false
  );
  assert.equal(shouldBackoffPlaylistSync(now - 60_000, now), true);
  assert.equal(shouldBackoffPlaylistSync(now - 6 * 60_000, now), false);
  assert.equal(shouldBackoffPlaylistSync(undefined, now), false);
});

test('spotifyEmbed never fabricates a bogus playlist-title track when only oEmbed responds', () => {
  const playlistOembedOnly = buildSpotifyMetadataFromResponses({
    parsed: {
      kind: 'playlist',
      id: '1nrQdIAa3BRRp7woNh4N7z',
      canonicalUrl: 'https://open.spotify.com/playlist/1nrQdIAa3BRRp7woNh4N7z',
    },
    embedHtml: '<html>no next data</html>',
    oembedJson: JSON.stringify({
      title: 'Deaduo',
      thumbnail_url: 'https://i.scdn.co/image/deaduo640',
    }),
  });
  assert.ok(playlistOembedOnly);
  assert.equal(playlistOembedOnly.partial, true);
  assert.equal(playlistOembedOnly.tracks.length, 0);
  assert.equal(playlistOembedOnly.name, 'Deaduo');
});

test('needsFullTrackUpgrade, mergeResolvedFullTrack, and filterFullLengthFallbackCandidates block 30s preview hijacks', () => {
  const previewAilleurs = makeTrack({
    id: 'dzr-1244241932',
    title: 'Ailleurs (feat. Lefa)',
    artist: 'ElGrandeToto',
    album: 'Caméléon',
    year: 2021,
    durationSec: 30,
    fullDurationSec: 214,
    source: 'deezer',
    isPreview: true,
    playable: true,
    streamUrl: 'https://cdns-preview.dzcdn.net/stream.mp3',
    artwork: {
      imageUrl: 'https://cdn-images.dzcdn.net/images/cover/cameleon/500x500.jpg',
      palette: ['#180b12', '#4a1023', '#f06078'],
      motif: 'waves',
    },
  });
  const ytFullAilleurs = makeTrack({
    id: 'yt-abc12345',
    title: 'Ailleurs (feat. Lefa)',
    artist: 'ElGrandeToto',
    album: 'YouTube Music',
    durationSec: 214,
    source: 'youtube',
    youtubeVideoId: 'abc12345',
    isPreview: false,
    playable: true,
  });
  const audiusFull = makeTrack({
    id: 'aud-999',
    title: 'Ailleurs',
    artist: 'ElGrandeToto',
    durationSec: 215,
    source: 'audius',
    isPreview: false,
    playable: true,
    streamUrl: 'https://discovery.audius.co/v1/tracks/999/stream',
  });
  const shortClip = makeTrack({
    id: 'aud-short',
    title: 'Short Teaser',
    artist: 'ElGrandeToto',
    durationSec: 28,
    source: 'audius',
    isPreview: false,
    playable: true,
    streamUrl: 'https://discovery.audius.co/v1/tracks/short/stream',
  });

  assert.equal(needsFullTrackUpgrade(previewAilleurs), true);
  assert.equal(needsFullTrackUpgrade(ytFullAilleurs), false);
  assert.equal(needsFullTrackUpgrade(audiusFull), false);
  assert.equal(
    needsFullTrackUpgrade(makeTrack({ source: 'deezer', isPreview: false, durationSec: 30, playable: true })),
    true
  );

  const merged = mergeResolvedFullTrack(previewAilleurs, ytFullAilleurs);
  assert.equal(merged.id, 'yt-abc12345');
  assert.equal(merged.durationSec, 214);
  assert.equal(merged.isPreview, false);
  assert.equal(merged.album, 'Caméléon');
  assert.equal(merged.year, 2021);
  assert.equal(merged.artwork.imageUrl, 'https://cdn-images.dzcdn.net/images/cover/cameleon/500x500.jpg');

  const archiveStarboy = makeTrack({
    id: 'arc-starboy-1',
    title: 'Starboy',
    artist: 'Internet Archive',
    album: 'Internet Archive',
    durationSec: 232,
    source: 'archive',
    isPreview: false,
    playable: true,
    streamUrl: 'https://archive.org/download/starboy/starboy.mp3',
  });
  const previewStarboy = makeTrack({
    ...previewAilleurs,
    id: 'dzr-starboy',
    title: 'Starboy (feat. Daft Punk)',
    artist: 'The Weeknd',
    album: 'Starboy',
    spotifyUri: 'spotify:track:7MXVkk9YMctZqd1Srtv4MB',
  });
  const mergedArchive = mergeResolvedFullTrack(previewStarboy, archiveStarboy);
  assert.equal(mergedArchive.id, 'arc-starboy-1');
  assert.equal(mergedArchive.title, 'Starboy (feat. Daft Punk)');
  assert.equal(mergedArchive.artist, 'The Weeknd');
  assert.equal(mergedArchive.album, 'Starboy');
  assert.equal(mergedArchive.spotifyUri, 'spotify:track:7MXVkk9YMctZqd1Srtv4MB');

  // Background-pause fallback filter must NEVER select Deezer 30s previews, YouTube tracks, or <45s clips
  const fallbackPool = filterFullLengthFallbackCandidates(
    [previewAilleurs, ytFullAilleurs, shortClip, audiusFull],
    'yt-paused'
  );
  assert.deepEqual(fallbackPool.map((t) => t.id), ['aud-999']);
  assert.equal(pickBestFullTrackMatch(previewAilleurs, [previewAilleurs, shortClip]), null);
});

test('rerankWithMMRAndDiversity and enforceDiversityOrder always place full tracks ahead of 30s previews', () => {
  const seed = makeTrack({
    id: 'yt-seed-elg',
    title: 'DIPLOMATICO',
    artist: 'ElGrandeToto',
    source: 'youtube',
    youtubeVideoId: 'seed123',
    genre: 'Hip-Hop',
    durationSec: 197,
  });
  const centroid = buildPlaylistTasteCentroid([seed], 'ElGrandeToto', { anchorTrack: seed });
  const twoFull = [
    makeTrack({ id: 'yt-full-1', title: 'Track One', artist: 'ElGrandeToto', genre: 'Hip-Hop', source: 'youtube', youtubeVideoId: 'f1', durationSec: 205 }),
    makeTrack({ id: 'yt-full-2', title: 'Track Two', artist: 'Draganov', genre: 'Hip-Hop', source: 'youtube', youtubeVideoId: 'f2', durationSec: 198 }),
  ];
  const fourPreviews = [1, 2, 3, 4].map((n) =>
    makeTrack({
      id: `dz-prev-${n}`,
      title: `Preview ${n}`,
      artist: 'ElGrandeToto',
      genre: 'Hip-Hop',
      source: 'deezer',
      isPreview: true,
      durationSec: 30,
      fullDurationSec: 200,
      streamUrl: `https://cdns-preview.dzcdn.net/${n}.mp3`,
    })
  );

  const ranked = rerankWithMMRAndDiversity([...fourPreviews, ...twoFull], centroid, {
    anchorTrack: seed,
    relatedArtists: ['ElGrandeToto', 'Draganov'],
    maxCount: 6,
    strictVibe: true,
  });
  assert.equal(ranked.slice(0, 2).every((t) => !t.isPreview), true);

  const mixOrdered = enforceDiversityOrder([...fourPreviews, ...twoFull], {
    targetCount: 6,
    windowSize: 2,
    maxPerArtist: 2,
    maxTotalPerArtist: 6,
    seedKey: 'daily-preview-order-check',
  });
  assert.equal(mixOrdered.slice(0, 2).every((t) => !t.isPreview), true);
});

test('isJamendoHostedUrl blocks Jamendo CDN links even when returned by Openverse', () => {
  assert.equal(isJamendoHostedUrl('https://prod-1.storage.jamendo.com/?trackid=1121470&format=mp32'), true);
  assert.equal(isJamendoHostedUrl('https://jamendo.com/track/123'), true);
  assert.equal(isJamendoHostedUrl('https://archive.org/download/item/song.mp3'), false);
  assert.equal(
    isDirectDownloadableTrack({
      source: 'openverse',
      playable: true,
      streamUrl: 'https://prod-1.storage.jamendo.com/?trackid=1121470&format=mp32',
    }),
    false
  );
  assert.equal(
    isDirectDownloadableTrack({
      source: 'openverse',
      playable: true,
      streamUrl: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/piece.ogg',
    }),
    true
  );
});

test('OFFLINE_PROVIDER_OPTIONS includes Open Archive and marks desktop-direct CORS providers', () => {
  const netlabels = OFFLINE_PROVIDER_OPTIONS.find((p) => p.id === 'netlabels');
  assert.ok(netlabels);
  assert.equal(netlabels.kind, 'full');
  assert.equal(netlabels.directDesktop, true);

  const ccm = OFFLINE_PROVIDER_OPTIONS.find((p) => p.id === 'ccmixter');
  assert.ok(ccm);
  assert.equal(ccm.directDesktop, false);

  assert.equal(getTrackProviderKey({ id: 'nl-abc-1234', source: 'archive' }), 'netlabels');
  assert.equal(getTrackProviderKey({ id: 'fma-abc-1234', source: 'fma' }), 'fma');
  assert.equal(getTrackProviderKey({ id: 'arc-phish-123', source: 'archive' }), 'phishin');
});

test('pickBestArchiveAudioFileClient selects the matching song inside multi-track Archive items', () => {
  const picked = pickBestArchiveAudioFileClient(
    [
      { name: '01_intro_sample.mp3', title: 'Intro', length: '15' },
      { name: '02_other_track.mp3', title: 'Other Track', length: '215' },
      { name: '03_midnight_rain.mp3', title: 'Midnight Rain', length: '242', format: 'VBR MP3' },
      { name: 'full_album_mix.mp3', title: 'Full Album', length: '3900' },
      { name: '03_midnight_rain_64kb.mp3', title: 'Midnight Rain', length: '242' },
    ],
    'midnight rain'
  );
  assert.ok(picked);
  assert.equal(picked.file.name, '03_midnight_rain.mp3');
  assert.equal(picked.durationSec, 242);
  assert.equal(picked.ext, 'MP3');
});

test('countCustomTracksPreserved accurately counts manually added songs kept during playlist sync', () => {
  const existing: Track[] = [
    makeTrack({ id: 'sp-1', title: 'Last Christmas', artist: 'Wham!', spotifyUri: 'spotify:track:aaa' }),
    makeTrack({ id: 'sp-2', title: 'Habibi', artist: 'Ricky Rich', isrc: 'SE1234567890' }),
    makeTrack({ id: 'custom-1', title: 'My Custom Song', artist: 'Local Artist' }),
    makeTrack({ id: 'custom-2', title: 'Late Night Drive', artist: 'Indie Band' }),
  ];
  const remoteRows = [
    { trackName: 'Last Christmas', artistNames: 'Wham!', albumName: 'Single', durationMs: 263000, trackUri: 'spotify:track:aaa' },
    { trackName: 'Habibi (Extended)', artistNames: 'Ricky Rich', albumName: 'Single', durationMs: 180000, isrc: 'SE1234567890' },
    { trackName: 'Brand New Track', artistNames: 'New Artist', albumName: 'New Album', durationMs: 200000, trackUri: 'spotify:track:bbb' },
  ];
  assert.equal(countCustomTracksPreserved(existing, remoteRows), 2);
  assert.deepEqual(mergeSyncedPlaylistTracks(existing.map((t) => t.id), ['sp-new']), [
    'sp-1',
    'sp-2',
    'custom-1',
    'custom-2',
    'sp-new',
  ]);
});

test('reconcileLibraryOrder preserves custom order across Liked Songs, Offline, and playlists', () => {
  const reconciled = reconcileLibraryOrder(
    ['pl:deaduo', OFFLINE_LIBRARY_KEY, 'pl:deleted', LIKED_LIBRARY_KEY, 'pl:deaduo'],
    ['deaduo', 'gym']
  );
  assert.deepEqual(reconciled, [
    'pl:deaduo',
    OFFLINE_LIBRARY_KEY,
    LIKED_LIBRARY_KEY,
    toPlaylistLibraryKey('gym'),
  ]);

  // Empty saved order defaults to Liked Songs, Offline, then playlists
  assert.deepEqual(reconcileLibraryOrder([], ['p1', 'p2']), [
    LIKED_LIBRARY_KEY,
    OFFLINE_LIBRARY_KEY,
    'pl:p1',
    'pl:p2',
  ]);
});

test('reorderLibraryOrder moves playlists, Liked Songs, and Offline into any slot', () => {
  const base = [LIKED_LIBRARY_KEY, OFFLINE_LIBRARY_KEY, 'pl:deaduo', 'pl:gym'];
  assert.deepEqual(reorderLibraryOrder(base, 'pl:deaduo', LIKED_LIBRARY_KEY, 'before'), [
    'pl:deaduo',
    LIKED_LIBRARY_KEY,
    OFFLINE_LIBRARY_KEY,
    'pl:gym',
  ]);
  assert.deepEqual(reorderLibraryOrder(base, OFFLINE_LIBRARY_KEY, 'pl:gym', 'after'), [
    LIKED_LIBRARY_KEY,
    'pl:deaduo',
    'pl:gym',
    OFFLINE_LIBRARY_KEY,
  ]);
  // No-op moves return null
  assert.equal(reorderLibraryOrder(base, LIKED_LIBRARY_KEY, OFFLINE_LIBRARY_KEY, 'before'), null);
  assert.equal(reorderLibraryOrder(base, 'pl:deaduo', 'pl:deaduo', 'after'), null);
});

test('hasCrossedDragThreshold keeps short clicks from triggering drags', () => {
  assert.equal(hasCrossedDragThreshold(100, 100, 102, 103), false);
  assert.equal(hasCrossedDragThreshold(100, 100, 106, 100), true);
  assert.equal(hasCrossedDragThreshold(100, 100, 100, 105), true);
});

test('isCollabShareableTrack excludes local, blob, data, and unplayable tracks', () => {
  assert.equal(
    isCollabShareableTrack(makeTrack({ id: 'yt-1', source: 'youtube', playable: true, youtubeVideoId: 'abc12345678' })),
    true
  );
  assert.equal(
    isCollabShareableTrack(makeTrack({ id: 'au-1', source: 'audius', playable: true, streamUrl: 'https://cdn.example.com/song.mp3' })),
    true
  );
  assert.equal(
    isCollabShareableTrack(makeTrack({ id: 'loc-1', source: 'local', playable: true, streamUrl: 'blob:http://localhost:3000/123' })),
    false
  );
  assert.equal(
    isCollabShareableTrack(makeTrack({ id: 'blob-1', source: 'audius', playable: true, streamUrl: 'blob:https://vesper.app/xyz' })),
    false
  );
  assert.equal(
    isCollabShareableTrack(makeTrack({ id: 'unm-1', source: 'youtube', playable: false, youtubeVideoId: 'abc12345678' })),
    false
  );
});

test('published playlist auto-sync fingerprint skips baseline/no-op writes and catches track or metadata changes', () => {
  const trackA = makeTrack({ id: 'yt-a', title: 'Track A', artist: 'Artist 1', source: 'youtube', playable: true, youtubeVideoId: 'vidA1234567', durationSec: 180 });
  const trackB = makeTrack({ id: 'yt-b', title: 'Track B', artist: 'Artist 2', source: 'youtube', playable: true, youtubeVideoId: 'vidB1234567', durationSec: 200 });
  const basePl = {
    name: 'Deaduo',
    description: 'Night vibes',
    artwork: { imageUrl: 'https://example.com/cover.jpg', palette: ['#111', '#222', '#333'] as [string, string, string], motif: 'waves' as const, monogram: 'DD' },
  };
  const fpAB = buildPublishedSyncFingerprint(basePl, [trackA, trackB]);
  const fpBA = buildPublishedSyncFingerprint(basePl, [trackB, trackA]);
  const fpRenamed = buildPublishedSyncFingerprint({ ...basePl, name: 'Deaduo v2' }, [trackA, trackB]);
  const fpEmpty = buildPublishedSyncFingerprint(basePl, []);

  assert.notEqual(fpAB, fpBA);
  assert.notEqual(fpAB, fpRenamed);
  assert.deepEqual(
    shouldAutoSyncPublishedPlaylist({ lastSyncedFingerprint: undefined, nextFingerprint: fpAB, publishableTrackCount: 2 }),
    { shouldSync: false, reason: 'baseline' }
  );
  assert.deepEqual(
    shouldAutoSyncPublishedPlaylist({ lastSyncedFingerprint: fpAB, nextFingerprint: fpAB, publishableTrackCount: 2 }),
    { shouldSync: false, reason: 'unchanged' }
  );
  assert.deepEqual(
    shouldAutoSyncPublishedPlaylist({ lastSyncedFingerprint: fpAB, nextFingerprint: fpBA, publishableTrackCount: 2 }),
    { shouldSync: true, reason: 'sync' }
  );
  assert.deepEqual(
    shouldAutoSyncPublishedPlaylist({ lastSyncedFingerprint: fpAB, nextFingerprint: fpEmpty, publishableTrackCount: 0 }),
    { shouldSync: false, reason: 'no_tracks' }
  );
});

test('computeKaraokeSweepMask keeps 0% unlit, feathers mid-line, and leaves 100% crisp white', () => {
  assert.equal(
    computeKaraokeSweepMask(0),
    'linear-gradient(to right, transparent 0%, transparent 100%)'
  );
  assert.equal(
    computeKaraokeSweepMask(0.05),
    'linear-gradient(to right, transparent 0%, transparent 100%)'
  );
  assert.equal(
    computeKaraokeSweepMask(-12),
    'linear-gradient(to right, transparent 0%, transparent 100%)'
  );
  assert.equal(
    computeKaraokeSweepMask(Number.NaN),
    'linear-gradient(to right, transparent 0%, transparent 100%)'
  );
  assert.equal(
    computeKaraokeSweepMask(50),
    'linear-gradient(to right, #000 47%, transparent 53%)'
  );
  assert.equal(
    computeKaraokeSweepMask(1.5),
    'linear-gradient(to right, #000 0%, transparent 4.5%)'
  );
  assert.equal(computeKaraokeSweepMask(99.5), 'none');
  assert.equal(computeKaraokeSweepMask(100), 'none');
  assert.equal(computeKaraokeSweepMask(140), 'none');
});

test('MiniPlayer Compact HUD switches tabs while preserving preferred tall height, formats remaining time, and validates like/volume actions', () => {
  assert.equal(normalizeMiniPlayerTab('player'), 'player');
  assert.equal(normalizeMiniPlayerTab('lyrics'), 'lyrics');
  assert.equal(normalizeMiniPlayerTab('queue'), 'queue');
  assert.equal(normalizeMiniPlayerTab('other'), 'lyrics');

  assert.equal(formatRemainingTime(159, 195), '-0:36');
  assert.equal(formatRemainingTime(210, 195), '-0:00');
  assert.equal(formatRemainingTime(10, 0), '-0:00');
  assert.equal(formatRemainingTime(Number.NaN, 120), '-2:00');

  // Lyrics (480px) -> Compact HUD (176px) -> Queue (restores 480px)
  const initial = { x: 900, y: 120, width: 344, height: 480, tab: 'lyrics' as const };
  const compact = switchMiniPlayerTabWithResize(initial, 'player', 1440, 900);
  assert.equal(compact.tab, 'player');
  assert.equal(compact.height, COMPACT_MINI_HEIGHT);
  assert.equal(compact.savedHeight, 480);

  // Switching to same tab is a no-op
  assert.equal(switchMiniPlayerTabWithResize(compact, 'player', 1440, 900), compact);

  // Switching back to Queue restores saved 480px height and keeps position inside viewport
  const restoredQueue = switchMiniPlayerTabWithResize(compact, 'queue', 1440, 900);
  assert.equal(restoredQueue.tab, 'queue');
  assert.equal(restoredQueue.height, 480);
  assert.equal(restoredQueue.savedHeight, 480);

  // Clamp when restoring in a tight viewport
  const nearBottomCompact = {
    x: 900,
    y: 480,
    width: 344,
    height: COMPACT_MINI_HEIGHT,
    tab: 'player' as const,
    savedHeight: 540,
  };
  const restoredLyrics = switchMiniPlayerTabWithResize(nearBottomCompact, 'lyrics', 1440, 700);
  assert.equal(restoredLyrics.tab, 'lyrics');
  assert.equal(restoredLyrics.height, 540);
  assert.ok(restoredLyrics.y + restoredLyrics.height <= 700 - 12);

  // Like, Mute, and Volume IPC action validation
  assert.equal(isValidMiniPlayerAction({ type: 'toggle_like' }), true);
  assert.equal(isValidMiniPlayerAction({ type: 'toggle_mute' }), true);
  assert.equal(isValidMiniPlayerAction({ type: 'set_volume', volume: 0 }), true);
  assert.equal(isValidMiniPlayerAction({ type: 'set_volume', volume: 0.65 }), true);
  assert.equal(isValidMiniPlayerAction({ type: 'set_volume', volume: 1 }), true);
  assert.equal(isValidMiniPlayerAction({ type: 'set_volume', volume: -0.1 }), false);
  assert.equal(isValidMiniPlayerAction({ type: 'set_volume', volume: 1.25 }), false);
  assert.equal(isValidMiniPlayerAction({ type: 'set_volume', volume: Number.NaN }), false);
});

import {
  ALLOWED_AMBIENT_LOOP_FILES,
  buildCanvasVideoQuery,
  buildMoodLoopQuery,
  buildYouTubeCanvasPlayerVars,
  clampCanvasClipDuration,
  cleanAppleSearchTitle,
  computeCanvasLoopWindow,
  decodeSpotifyCanvasResponse,
  encodeSpotifyCanvasRequest,
  extractAppleMotionFromEditorialVideo,
  extractAppleAlbumIdAndCountry,
  extractAppleMotionFromHtml,
  extractAppleMusicVideoPageUrlsFromSearchHtml,
  extractAppleMusicVideoPreviewFromHtml,
  extractSpotifyTrackUri,
  extractYouTubeIdFromPipedUrl,
  generateSpotifyTotp,
  getCanvasLookupCacheKey,
  getCanvasMotionVariant,
  getTrackCanvasKey,
  isAllowedAmbientLoopProxyUrl,
  isAllowedAppleMotionUrl,
  isAllowedAppleVideoUrl,
  isAllowedDailymotionHostUrl,
  isAllowedDailymotionProxyUrl,
  isAllowedSpotifyCanvasUrl,
  isLowQualityCachedCanvasLookup,
  isSafeCanvasVideoUrl,
  isValidYouTubeVideoId,
  matchSpotifyCanvasArchive,
  normalizeCanvasPreferences,
  parsePipedCanvasCandidates,
  parseSpotifyCanvasArchive,
  pickAppleMusicVideoPreview,
  pickDailymotionVideoId,
  pickDirectArchiveAmbientLoop,
  pickKeylessMoodLoopClip,
  pickMatchingSpotifyTrackUris,
  rankAppleAlbumUrls,
  rankAppleMusicVideoPageUrls,
  resolveActiveCanvasSource,
  rewriteHlsPlaylistUrls,
  scoreCanvasVideoCandidate,
  shouldCacheCanvasLookup,
  validateCachedCanvasLookup,
} from './canvasClip';
import { lookupTrackCanvasClips, peekCachedCanvasLookup } from '../services/canvasClipService';

test('canvasClip clamps duration strictly into Spotify Canvas 3-8s spec', () => {
  assert.equal(clampCanvasClipDuration(1.2), 3);
  assert.equal(clampCanvasClipDuration(7.8), 7.8);
  assert.equal(clampCanvasClipDuration(15), 8);
  assert.equal(clampCanvasClipDuration(Number.NaN), 7.8);
  assert.deepEqual(normalizeCanvasPreferences({ defaultMode: 'weird', clipDurationSec: 40 }), {
    defaultMode: 'clip',
    clipDurationSec: 8,
    pauseWhenTrackPaused: false,
  });
});

test('canvasClip validates video URLs and YouTube IDs safely', () => {
  assert.equal(isSafeCanvasVideoUrl('https://cdn.example.com/loop.mp4'), true);
  assert.equal(isSafeCanvasVideoUrl('http://localhost:8080/clip.webm'), true);
  assert.equal(isSafeCanvasVideoUrl('blob:http://localhost:3000/abc-123'), true);
  assert.equal(isSafeCanvasVideoUrl('javascript:alert(1)'), false);
  assert.equal(isSafeCanvasVideoUrl('data:video/mp4;base64,AAAA'), false);
  assert.equal(isSafeCanvasVideoUrl(''), false);

  assert.equal(isValidYouTubeVideoId('dQw4w9WgXcQ'), true);
  assert.equal(isValidYouTubeVideoId('short'), false);
  assert.equal(isValidYouTubeVideoId('bad<script>id'), false);
});

test('computeCanvasLoopWindow picks clean 3-8s segments and avoids intros/outros', () => {
  const hook = computeCanvasLoopWindow(210, { preset: 'hook', clipDurationSec: 7.8 });
  assert.equal(hook.durationSec, 7.8);
  assert.ok(hook.startSec >= 24 && hook.endSec < 210);

  const intro = computeCanvasLoopWindow(180, { preset: 'intro', clipDurationSec: 6 });
  assert.equal(intro.startSec, 10);
  assert.equal(intro.endSec, 16);

  const chorus = computeCanvasLoopWindow(200, { preset: 'chorus', clipDurationSec: 8 });
  assert.equal(chorus.startSec, 72);
  assert.equal(chorus.endSec, 80);

  const bridge = computeCanvasLoopWindow(200, { preset: 'bridge', clipDurationSec: 5 });
  assert.equal(bridge.startSec, 132);
  assert.equal(bridge.endSec, 137);

  // Custom start clamped away from video end
  const customClamped = computeCanvasLoopWindow(100, {
    preset: 'custom',
    customStartSec: 99,
    clipDurationSec: 7,
  });
  assert.ok(customClamped.endSec <= 100);
  assert.equal(customClamped.durationSec, 7);

  // Tiny video gracefully clamps to >= 3s
  const tiny = computeCanvasLoopWindow(2.5);
  assert.equal(tiny.startSec, 0);
  assert.ok(tiny.endSec >= 3);
});

test('scoreCanvasVideoCandidate prefers official MVs and visualizers over Topic stills and slop', () => {
  const track = { title: 'Starboy', artist: 'The Weeknd', durationSec: 230 };
  const mv = scoreCanvasVideoCandidate(track, {
    videoId: '34Na4j8AVgA',
    title: 'The Weeknd - Starboy ft. Daft Punk (Official Video)',
    channel: 'TheWeekndVEVO',
    durationSec: 273,
  });
  const vis = scoreCanvasVideoCandidate(track, {
    videoId: 'abc123XYZ99',
    title: 'The Weeknd - Starboy (Official Visualizer)',
    channel: 'The Weeknd Official',
    durationSec: 231,
  });
  const topic = scoreCanvasVideoCandidate(track, {
    videoId: 'topic123456',
    title: 'Starboy',
    channel: 'The Weeknd - Topic',
    durationSec: 230,
  });
  const lyric = scoreCanvasVideoCandidate(track, {
    videoId: 'lyric123456',
    title: 'The Weeknd - Starboy (Lyrics Video)',
    channel: 'Lyrics Hub',
    durationSec: 230,
  });
  const subEspanol = scoreCanvasVideoCandidate(track, {
    videoId: 'subesp12345',
    title: 'The Weeknd - Starboy sub español',
    channel: 'Subs',
    durationSec: 230,
  });
  const onScreenLyrics = scoreCanvasVideoCandidate(track, {
    videoId: 'screen12345',
    title: 'The Weeknd Starboy with lyrics on screen',
    channel: 'Lyrics Fan',
    durationSec: 230,
  });
  const hourMix = scoreCanvasVideoCandidate(track, {
    videoId: 'mix12345678',
    title: 'The Weeknd - Starboy 1 Hour Loop',
    channel: 'Chill Channel',
    durationSec: 3600,
  });

  assert.equal(mv.kind, 'music_video');
  assert.equal(vis.kind, 'visualizer');
  assert.ok(mv.score > topic.score + 50);
  assert.ok(vis.score > lyric.score + 50);
  assert.ok(vis.score > subEspanol.score + 50);
  assert.ok(vis.score > onScreenLyrics.score + 50);
  assert.equal(hourMix.score, -500);
});

test('canvasClip builds queries, embed vars, deterministic motion variants, and resolves source priority', () => {
  assert.equal(
    buildCanvasVideoQuery({ title: 'Blinding Lights (Official Audio)', artist: 'The Weeknd, Metro' }),
    'The Weeknd Blinding Lights official video'
  );
  assert.ok(buildMoodLoopQuery({ genre: 'Drift Phonk', energy: 0.9 }).includes('neon'));
  assert.equal(getTrackCanvasKey({ id: 'tr-1', title: 'Song', artist: 'Artist' }), 'tr-1');

  const vars = buildYouTubeCanvasPlayerVars({ startSec: 42.6, endSec: 50.4, durationSec: 7.8, preset: 'hook' });
  assert.equal(vars.mute, 1);
  assert.equal(vars.controls, 0);
  assert.equal(vars.start, 42);
  assert.equal(vars.loop, 0);

  const v1 = getCanvasMotionVariant('track-alpha');
  assert.equal(v1, getCanvasMotionVariant('track-alpha'));
  assert.ok(['drift', 'zoom', 'pan'].includes(v1));

  // Source precedence: local blob > custom URL > override videoId > ranked lookup MV > stock MP4 > track YT ID > artwork
  const baseTrack = { id: 'yt-1', youtubeVideoId: 'orig1234567', isLive: false };
  const lookup = {
    trackKey: 'yt-1',
    youtubeCandidates: [
      { videoId: 'mv987654321', title: 'Official Video', channel: 'ArtistVEVO', durationSec: 200, score: 95, kind: 'music_video' as const },
    ],
    stockMp4Url: 'https://videos.pexels.com/loop.mp4',
    stockProvider: 'pexels' as const,
    fetchedAt: Date.now(),
  };

  assert.equal(
    resolveActiveCanvasSource({ mode: 'motion', reduceMotion: false, track: baseTrack, override: null, lookup }).sourceKind,
    'artwork'
  );
  assert.equal(
    resolveActiveCanvasSource({ mode: 'clip', reduceMotion: true, track: baseTrack, override: null, lookup }).sourceKind,
    'artwork'
  );
  assert.equal(
    resolveActiveCanvasSource({ mode: 'clip', reduceMotion: false, track: { ...baseTrack, isLive: true }, override: null, lookup }).sourceKind,
    'artwork'
  );
  assert.equal(
    resolveActiveCanvasSource({
      mode: 'clip',
      reduceMotion: false,
      track: baseTrack,
      override: { customVideoUrl: 'https://example.com/a.mp4' },
      localBlobUrl: 'blob:http://localhost:3000/local-1',
      lookup,
    }).sourceKind,
    'local_file'
  );
  assert.equal(
    resolveActiveCanvasSource({
      mode: 'clip',
      reduceMotion: false,
      track: baseTrack,
      override: { customVideoUrl: 'https://example.com/a.mp4', videoId: 'ovr12345678' },
      lookup,
    }).sourceKind,
    'custom_url'
  );
  assert.equal(
    resolveActiveCanvasSource({
      mode: 'clip',
      reduceMotion: false,
      track: baseTrack,
      override: { videoId: 'ovr12345678' },
      lookup,
    }).youtubeVideoId,
    'ovr12345678'
  );
  assert.equal(
    resolveActiveCanvasSource({ mode: 'clip', reduceMotion: false, track: baseTrack, override: null, lookup }).youtubeVideoId,
    'mv987654321'
  );
  assert.equal(
    resolveActiveCanvasSource({
      mode: 'clip',
      reduceMotion: false,
      track: { id: 'dz-1', isLive: false },
      override: null,
      lookup: { ...lookup, youtubeCandidates: [] },
    }).sourceKind,
    'stock_mp4'
  );
});

test('canvasClip validates and extracts Apple Music Motion Artwork preferring tall portrait', () => {
  const tallUrl = 'https://mvod.itunes.apple.com/itunes-assets/HLSMusic122/v4/aa/bb/cc/abc-123/P111_default.m3u8';
  const sqUrl = 'https://mvod.itunes.apple.com/itunes-assets/HLSMusic112/v4/dd/ee/ff/def-456/P222_default.m3u8';

  assert.equal(isAllowedAppleMotionUrl(tallUrl), true);
  assert.equal(isAllowedAppleMotionUrl('https://evil.example.com/fake.m3u8'), false);
  assert.equal(isAllowedAppleMotionUrl('http://mvod.itunes.apple.com/itunes-assets/a.m3u8'), false);

  const htmlBoth = `{"motionDetailSquare":{"previewFrame":{"url":"https://is1-ssl.mzstatic.com/image/thumb/Video1/a/{w}x{h}bb.{f}"},"video":"${sqUrl}"},"motionDetailTall":{"previewFrame":{"url":"https://is1-ssl.mzstatic.com/image/thumb/Video2/b/{w}x{h}bb.{f}"},"video":"${tallUrl}"}}`;
  const extracted = extractAppleMotionFromHtml(htmlBoth);
  assert.deepEqual(extracted, {
    url: tallUrl,
    aspect: 'tall',
    posterUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Video2/b/720x960bb.jpg',
  });

  const htmlSquareOnly = `{"motionDetailSquare":{"previewFrame":{"url":"https://is1-ssl.mzstatic.com/image/thumb/Video1/a/{w}x{h}bb.{f}"},"video":"${sqUrl}"}}`;
  assert.equal(extractAppleMotionFromHtml(htmlSquareOnly)?.aspect, 'square');
  assert.equal(extractAppleMotionFromHtml('<html>no motion</html>'), null);

  // Precedence: Apple Motion beats YouTube MV automatically, unless user picks Music video
  const baseTrack = { id: 'am-1', youtubeVideoId: 'orig1234567', isLive: false };
  const lookupBoth = {
    trackKey: 'am-1',
    appleMotionUrl: tallUrl,
    appleMotionAspect: 'tall' as const,
    youtubeCandidates: [
      { videoId: 'mv987654321', title: 'Official Video', channel: 'ArtistVEVO', durationSec: 200, score: 110, kind: 'music_video' as const },
    ],
    fetchedAt: Date.now(),
  };
  assert.equal(
    resolveActiveCanvasSource({ mode: 'clip', reduceMotion: false, track: baseTrack, override: null, lookup: lookupBoth }).sourceKind,
    'apple_motion'
  );
  assert.equal(
    resolveActiveCanvasSource({
      mode: 'clip',
      reduceMotion: false,
      track: baseTrack,
      override: { preferSource: 'youtube_clip' },
      lookup: lookupBoth,
    }).sourceKind,
    'youtube_clip'
  );
});

test('canvasClip ranks parent albums above singles, gates degraded caches, and validates cached entries', () => {
  const ranked = rankAppleAlbumUrls(
    [
      {
        collectionViewUrl: 'https://music.apple.com/us/album/blinding-lights-single/111?uo=4',
        artistName: 'The Weeknd',
        trackName: 'Blinding Lights',
        collectionName: 'Blinding Lights - Single',
      },
      {
        collectionViewUrl: 'https://music.apple.com/us/album/after-hours/222?uo=4',
        artistName: 'The Weeknd',
        trackName: 'Blinding Lights',
        collectionName: 'After Hours',
      },
      {
        collectionViewUrl: 'https://evil.example.com/album/333',
        artistName: 'The Weeknd',
        trackName: 'Blinding Lights',
        collectionName: 'After Hours',
      },
      {
        collectionViewUrl: 'https://music.apple.com/us/album/blinding-lights-karaoke/444',
        artistName: 'The Weeknd',
        trackName: 'Blinding Lights (Karaoke)',
        collectionName: 'Karaoke Hits',
      },
    ],
    'The Weeknd',
    'Blinding Lights',
    false,
    3
  );
  assert.deepEqual(ranked, [
    'https://music.apple.com/us/album/after-hours/222',
    'https://music.apple.com/us/album/blinding-lights-single/111',
  ]);

  const goodAppleUrl =
    'https://mvod.itunes.apple.com/itunes-assets/HLSMusic122/v4/aa/bb/cc/abc-123/P111_default.m3u8';
  assert.equal(shouldCacheCanvasLookup({ degraded: true, candidates: [{ videoId: 'abc12345' }] }), false);
  assert.equal(shouldCacheCanvasLookup({ degraded: true, appleMotionUrl: goodAppleUrl }), true);
  assert.equal(shouldCacheCanvasLookup({ candidates: [] }), false);
  assert.equal(shouldCacheCanvasLookup({ candidates: [{ videoId: 'abc12345' }] }), true);

  const now = Date.now();
  const sanitized = validateCachedCanvasLookup(
    {
      trackKey: 'wk-1',
      appleMotionUrl: 'https://evil.example.com/fake.m3u8',
      youtubeCandidates: [
        { videoId: 'bad', title: 'x', channel: 'y', durationSec: 100, score: 50, kind: 'music_video' },
        { videoId: 'valid123456', title: 'MV', channel: 'VEVO', durationSec: 200, score: 90, kind: 'music_video' },
      ],
      stockMp4Url: 'javascript:alert(1)',
      fetchedAt: now - 1000,
    },
    1000 * 60 * 60
  );
  assert.ok(sanitized);
  assert.equal(sanitized.appleMotionUrl, undefined);
  assert.equal(sanitized.stockMp4Url, undefined);
  assert.equal(sanitized.youtubeCandidates.length, 1);
  assert.equal(sanitized.youtubeCandidates[0].videoId, 'valid123456');

  assert.equal(
    validateCachedCanvasLookup({ trackKey: 'wk-2', degraded: true, appleMotionUrl: goodAppleUrl, fetchedAt: now }, 60_000),
    null
  );
  assert.equal(
    validateCachedCanvasLookup({ trackKey: 'wk-3', appleMotionUrl: goodAppleUrl, fetchedAt: now - 120_000 }, 60_000),
    null
  );

  assert.equal(cleanAppleSearchTitle('Starboy ft. Daft Punk'), 'Starboy');
  assert.equal(cleanAppleSearchTitle('Save Your Tears (Official Video)'), 'Save Your Tears');
  assert.equal(cleanAppleSearchTitle('After Hours - Radio Edit'), 'After Hours');
  assert.equal(cleanAppleSearchTitle('Blinding Lights feat. Rosalía'), 'Blinding Lights');
});

test('canvasClip blocks wrong-artist/wrong-album matches and selects official iTunes music video previews', () => {
  // Wrong artist with identical title must NEVER pass
  assert.deepEqual(
    rankAppleAlbumUrls(
      [
        {
          collectionViewUrl: 'https://music.apple.com/us/album/come-through/1669338729',
          artistName: 'Fridayy',
          trackName: 'Come Through',
          collectionName: 'Lost In Melody',
        },
      ],
      'Voluptuöus',
      'Come Through',
      false,
      3
    ),
    []
  );

  // Same artist with wrong song title must NEVER pass (e.g. The Town vs Call Out My Name)
  assert.deepEqual(
    rankAppleAlbumUrls(
      [
        {
          collectionViewUrl: 'https://music.apple.com/us/album/call-out-my-name/1363309866',
          artistName: 'The Weeknd',
          trackName: 'Call Out My Name',
          collectionName: 'My Dear Melancholy,',
        },
        {
          collectionViewUrl: 'https://music.apple.com/us/album/the-town/1444221395',
          artistName: 'The Weeknd',
          trackName: 'The Town',
          collectionName: 'Kiss Land',
        },
      ],
      'The Weeknd',
      'The Town',
      false,
      3
    ),
    ['https://music.apple.com/us/album/the-town/1444221395']
  );

  // Album search strictly requires matching album tokens
  assert.deepEqual(
    rankAppleAlbumUrls(
      [
        {
          collectionViewUrl: 'https://music.apple.com/us/album/awaken-my-love/1771719334',
          artistName: 'Childish Gambino',
          collectionName: '"Awaken, My Love!"',
        },
        {
          collectionViewUrl: 'https://music.apple.com/us/album/camp/1771705793',
          artistName: 'Childish Gambino',
          collectionName: 'Camp',
        },
      ],
      'Childish Gambino',
      'Les',
      true,
      2,
      'Camp'
    ),
    ['https://music.apple.com/us/album/camp/1771705793']
  );

  const mvUrl =
    'https://video-ssl.itunes.apple.com/itunes-assets/Video115/v4/22/30/43/223043a0-c469-ad47-b83d-bb93389be497/mzvf_8096871557793256750.1920w.h264lc.U.p.m4v';
  assert.equal(isAllowedAppleVideoUrl(mvUrl), true);
  assert.equal(isAllowedAppleVideoUrl('https://evil.example.com/video.m4v'), false);

  const picked = pickAppleMusicVideoPreview(
    [
      {
        artistName: 'Other Artist',
        trackName: 'Starboy',
        previewUrl:
          'https://video-ssl.itunes.apple.com/itunes-assets/Video1/v4/aa/bb/cc/other.1920w.h264lc.U.p.m4v',
      },
      {
        artistName: 'The Weeknd',
        trackName: 'Blinding Lights',
        previewUrl:
          'https://video-ssl.itunes.apple.com/itunes-assets/Video1/v4/aa/bb/cc/blinding.1920w.h264lc.U.p.m4v',
      },
      {
        artistName: 'The Weeknd',
        trackName: 'Starboy (feat. Daft Punk)',
        previewUrl: mvUrl,
        artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Video1/a/100x100bb.jpg',
      },
    ],
    'The Weeknd',
    'Starboy'
  );
  assert.deepEqual(picked, {
    url: mvUrl,
    posterUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Video1/a/600x600bb.jpg',
  });

  // Caching & precedence for apple_video
  assert.equal(shouldCacheCanvasLookup({ appleVideoUrl: mvUrl, degraded: true }), true);
  const now = Date.now();
  const cached = validateCachedCanvasLookup(
    {
      trackKey: 'sb-1',
      appleVideoUrl: mvUrl,
      youtubeCandidates: [],
      fetchedAt: now - 500,
    },
    60_000
  );
  assert.equal(cached?.appleVideoUrl, mvUrl);

  const resolvedFallback = resolveActiveCanvasSource({
    mode: 'clip',
    reduceMotion: false,
    track: { id: 'sb-1', isLive: false },
    override: null,
    lookup: { trackKey: 'sb-1', appleVideoUrl: mvUrl, youtubeCandidates: [], fetchedAt: now },
  });
  assert.equal(resolvedFallback.sourceKind, 'apple_video');
  assert.equal(resolvedFallback.videoUrl, mvUrl);
});

test('canvasClip supports Spotify Canvas URL/URI validation, Apple MV HTML scraping, and multilingual scoring', () => {
  const spUrl =
    'https://canvaz.scdn.co/upload/artist/6i1GVNJCyyssRwXmnaeEFH/video/ef3bc2ac86ba4a39b2cddff19dca884a.cnvs.mp4';
  assert.equal(isAllowedSpotifyCanvasUrl(spUrl), true);
  assert.equal(isAllowedSpotifyCanvasUrl('https://evil.example.com/fake.cnvs.mp4'), false);
  assert.equal(extractSpotifyTrackUri('spotify:track:0VjIjW4GlUZAMYd2vXMi3b'), 'spotify:track:0VjIjW4GlUZAMYd2vXMi3b');
  assert.equal(
    extractSpotifyTrackUri('https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b?si=abc'),
    'spotify:track:0VjIjW4GlUZAMYd2vXMi3b'
  );
  assert.equal(extractSpotifyTrackUri('spotify:playlist:0VjIjW4GlUZAMYd2vXMi3b'), null);

  assert.equal(shouldCacheCanvasLookup({ spotifyCanvasUrl: spUrl }), true);
  const resolvedSp = resolveActiveCanvasSource({
    mode: 'clip',
    reduceMotion: false,
    track: { id: 'sp-1', isLive: false },
    override: null,
    lookup: {
      trackKey: 'sp-1',
      spotifyCanvasUrl: spUrl,
      appleMotionUrl: 'https://mvod.itunes.apple.com/itunes-assets/Video1/v4/aa/bb/cc/a.m3u8',
      youtubeCandidates: [],
      fetchedAt: Date.now(),
    },
  });
  assert.equal(resolvedSp.sourceKind, 'spotify_canvas');
  assert.equal(resolvedSp.videoUrl, spUrl);

  const mvPageHtml =
    '<html><script>{"video":"https://video-ssl.itunes.apple.com/itunes-assets/Video116/v4/9d/77/c2/9d77c213-bc09-33c6-7430-497e203aac04/mzvf_7412274508606535675.720w.h264lc.U.p.m4v","url":"https://is1-ssl.mzstatic.com/image/thumb/Video1/a/{w}x{h}bb.{f}"}</script></html>';
  assert.deepEqual(extractAppleMusicVideoPreviewFromHtml(mvPageHtml), {
    url: 'https://video-ssl.itunes.apple.com/itunes-assets/Video116/v4/9d/77/c2/9d77c213-bc09-33c6-7430-497e203aac04/mzvf_7412274508606535675.720w.h264lc.U.p.m4v',
    posterUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Video1/a/600x600bb.jpg',
  });

  const searchHtml =
    '<a href="https://music.apple.com/us/music-video/starboy-feat-daft-punk-live-from-the-victorias-secret/1444603294">Live</a>' +
    '<a href="https://music.apple.com/us/music-video/starboy-feat-daft-punk/1677049834">Official</a>' +
    '<a href="https://music.apple.com/us/music-video/unrelated-song/999999999">Other</a>';
  assert.deepEqual(extractAppleMusicVideoPageUrlsFromSearchHtml(searchHtml, 'Starboy', 2), [
    'https://music.apple.com/us/music-video/starboy-feat-daft-punk/1677049834',
  ]);

  assert.deepEqual(
    rankAppleMusicVideoPageUrls(
      [
        {
          artistName: 'The Weeknd',
          trackName: 'Starboy (feat. Daft Punk)',
          previewUrl: 'https://video-ssl.itunes.apple.com/itunes-assets/Video1/v4/aa/bb/live.m4v',
          trackViewUrl: 'https://music.apple.com/us/music-video/starboy-feat-daft-punk-live-from-the-victorias-secret/1444603294?uo=4',
        },
        {
          artistName: 'The Weeknd',
          trackName: 'Starboy (feat. Daft Punk)',
          trackViewUrl: 'https://music.apple.com/us/music-video/starboy-feat-daft-punk/1677049834?uo=4',
        },
      ],
      'The Weeknd',
      'Starboy'
    ),
    [
      'https://music.apple.com/us/music-video/starboy-feat-daft-punk/1677049834',
    ]
  );
  assert.equal(
    pickAppleMusicVideoPreview(
      [
        {
          artistName: 'The Weeknd',
          trackName: 'Starboy (feat. Daft Punk)',
          previewUrl: 'https://video-ssl.itunes.apple.com/itunes-assets/Video1/v4/aa/bb/live.m4v',
          trackViewUrl: 'https://music.apple.com/us/music-video/starboy-feat-daft-punk-live-from-the-victorias-secret/1444603294?uo=4',
        },
      ],
      'The Weeknd',
      'Starboy'
    ),
    null
  );

  // Multilingual official video beats lyrics / paroles uploads
  const clipOfficiel = scoreCanvasVideoCandidate(
    { title: 'Habiba', artist: 'Theodora', durationSec: 187 },
    { videoId: 'I-wKFa1XUVI', title: 'Theodora - Habiba (Clip Officiel)', channel: 'Theodora', durationSec: 185 }
  );
  const lyricsUpload = scoreCanvasVideoCandidate(
    { title: 'Habiba', artist: 'Theodora', durationSec: 187 },
    { videoId: 'tF7NZUqoGMs', title: 'Theodora - Habiba (Lyrics)', channel: 'Matt P', durationSec: 194 }
  );
  const parolesUpload = scoreCanvasVideoCandidate(
    { title: 'Habiba', artist: 'Theodora', durationSec: 187 },
    { videoId: 'u4Q4z_y2HCc', title: 'Theodora - Habiba (Paroles)', channel: 'Fan', durationSec: 194 }
  );
  assert.equal(clipOfficiel.kind, 'music_video');
  assert.ok(clipOfficiel.score > lyricsUpload.score);
  assert.ok(clipOfficiel.score > parolesUpload.score);

  const vars = buildYouTubeCanvasPlayerVars({ startSec: 25, endSec: 32.8, durationSec: 7.8, preset: 'hook' });
  assert.equal(vars.enablejsapi, 1);
  assert.equal(vars.mute, 1);
});

test('canvasClip extracts Apple editorialVideo, parses Spotify Canvas archive & protobuf/TOTP, gates Dailymotion HLS, and picks keyless ambient loops', () => {
  const sqUrl = 'https://mvod.itunes.apple.com/itunes-assets/HLSMusic122/v4/aa/bb/cc/afterhours/P1_default.m3u8';
  const tallUrl = 'https://mvod.itunes.apple.com/itunes-assets/HLSMusic122/v4/aa/bb/cc/afterhours/P2_tall.m3u8';
  assert.deepEqual(
    extractAppleMotionFromEditorialVideo({
      motionSquareVideo1x1: {
        video: sqUrl,
        previewFrame: { url: 'https://is1-ssl.mzstatic.com/image/thumb/Video1/a/{w}x{h}bb.{f}' },
      },
      motionDetailTall: {
        video: tallUrl,
        previewFrame: { url: 'https://is1-ssl.mzstatic.com/image/thumb/Video2/b/{w}x{h}bb.{f}' },
      },
    }),
    {
      url: tallUrl,
      aspect: 'tall',
      posterUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Video2/b/720x960bb.jpg',
    }
  );
  assert.equal(extractAppleMotionFromEditorialVideo({ motionDetailSquare: { video: 'https://evil.example.com/bad.m3u8' } }), null);

  // Spotify Canvas community archive parsing + URI/artist-title lookup
  const cnvsUrl = 'https://canvaz.scdn.co/upload/artist/2kxP07DLgs4xlWz8YHlvfh/video/930c89682c2a42d78221286170462a20.cnvs.mp4';
  const archive = parseSpotifyCanvasArchive({
    canvases: [
      { title: 'Wide Open (Foreword)', artist: 'NIKI', uri: 'spotify:track:0WQ3Tia6vwHjbWuMGTsQU4', canvas: cnvsUrl },
      { title: 'Bad', artist: 'Bad', uri: 'spotify:track:123', canvas: 'https://evil.example.com/bad.mp4' },
    ],
  });
  assert.equal(
    matchSpotifyCanvasArchive(archive, { spotifyUri: 'spotify:track:0WQ3Tia6vwHjbWuMGTsQU4', title: 'X', artist: 'Y' })?.url,
    cnvsUrl
  );
  assert.equal(
    matchSpotifyCanvasArchive(archive, { title: 'Wide Open', artist: 'NIKI' })?.url,
    cnvsUrl
  );

  // Spotify TOTP deterministic output + EntityCanvases protobuf request/response roundtrip
  const totp = generateSpotifyTotp([12, 34, 56, 78, 90, 11], 1_750_000_000_000);
  assert.match(totp, /^\d{6}$/);
  assert.equal(totp, generateSpotifyTotp([12, 34, 56, 78, 90, 11], 1_750_000_000_000));

  const reqBytes = encodeSpotifyCanvasRequest(['spotify:track:0WQ3Tia6vwHjbWuMGTsQU4']);
  assert.ok(Buffer.from(reqBytes).toString('utf8').includes('spotify:track:0WQ3Tia6vwHjbWuMGTsQU4'));
  const encodePbField = (fieldNum: number, payload: Buffer) => {
    const out: number[] = [(fieldNum << 3) | 2];
    let v = payload.length;
    while (v >= 0x80) {
      out.push((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    out.push(v);
    return Buffer.concat([Buffer.from(out), payload]);
  };
  const innerMsg = Buffer.concat([
    encodePbField(2, Buffer.from(cnvsUrl, 'utf8')),
    encodePbField(1, Buffer.from('spotify:canvas:abc123456', 'utf8')),
  ]);
  const outerResp = encodePbField(1, innerMsg);
  assert.deepEqual(decodeSpotifyCanvasResponse(outerResp), {
    url: cnvsUrl,
    uri: 'spotify:canvas:abc123456',
  });

  // Dailymotion SSRF allowlist + strict artist/title matcher + M3U8 playlist rewriter
  const dmMaster = 'https://cdndirector.dailymotion.com/cdn/manifest/video/x7xvpl9.m3u8?sec=abc';
  assert.equal(isAllowedDailymotionHostUrl(dmMaster), true);
  assert.equal(isAllowedDailymotionHostUrl('https://vod2.cf.dmcdn.net/sec2/test/seg.m3u8'), true);
  assert.equal(isAllowedDailymotionHostUrl('https://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isAllowedDailymotionHostUrl('http://cdndirector.dailymotion.com/a.m3u8'), false);

  const proxyUrl = `/api/canvas/hls-proxy?url=${encodeURIComponent(dmMaster)}`;
  assert.equal(isAllowedDailymotionProxyUrl(proxyUrl), true);
  assert.equal(isAllowedDailymotionProxyUrl('/api/canvas/hls-proxy?url=https%3A%2F%2Fevil.example.com%2Fa.m3u8'), false);
  assert.equal(shouldCacheCanvasLookup({ dailymotionHlsUrl: proxyUrl, degraded: true }), true);

  const rawManifest = [
    '#EXTM3U',
    '#EXT-X-MEDIA:TYPE=AUDIO,URI="audio.m3u8"',
    'https://vod2.cf.dmcdn.net/sec2/abc/video.m3u8#cell=cf2',
    'seg-1.ts',
    'https://evil.example.com/blocked.ts',
  ].join('\n');
  const rewritten = rewriteHlsPlaylistUrls(
    rawManifest,
    'https://vod2.cf.dmcdn.net/sec2/abc/master.m3u8'
  );
  assert.ok(rewritten.includes('URI="/api/canvas/hls-proxy?url=https%3A%2F%2Fvod2.cf.dmcdn.net%2Fsec2%2Fabc%2Faudio.m3u8"'));
  assert.ok(rewritten.includes('/api/canvas/hls-proxy?url=https%3A%2F%2Fvod2.cf.dmcdn.net%2Fsec2%2Fabc%2Fseg-1.ts'));
  assert.ok(rewritten.includes('https://evil.example.com/blocked.ts')); // un-allowlisted host is never proxied

  assert.equal(
    pickDailymotionVideoId(
      [
        { id: 'x111111', title: 'Blinding Lights Karaoke Piano', duration: 200, verified: true, 'owner.screenname': 'Karaoke' },
        { id: 'x222222', title: 'NAPS - Blinding Lights', duration: 200, verified: true, 'owner.screenname': 'Naps' },
        { id: 'x7xvpl9', title: 'The Weeknd - Blinding Lights (Clip)', duration: 263, verified: true, 'owner.screenname': 'Purecharts' },
      ],
      'The Weeknd',
      'Blinding Lights',
      200
    ),
    'x7xvpl9'
  );

  // Precedence: Apple Video beats Dailymotion HLS, Dailymotion HLS beats YouTube & archive fallback
  const dmResolved = resolveActiveCanvasSource({
    mode: 'clip',
    reduceMotion: false,
    track: { id: 'dm-1', youtubeVideoId: 'orig123', isLive: false },
    override: null,
    lookup: {
      trackKey: 'dm-1',
      dailymotionHlsUrl: proxyUrl,
      youtubeCandidates: [{ videoId: 'yt999999', title: 'YT', channel: 'V', durationSec: 200, score: 80, kind: 'music_video' }],
      stockMp4Url: 'https://archive.org/download/4_SLOWBEATS/001_512kb.mp4',
      stockProvider: 'archive',
      fetchedAt: Date.now(),
    },
  });
  assert.equal(dmResolved.sourceKind, 'dailymotion_hls');
  assert.equal(dmResolved.videoUrl, proxyUrl);

  // Keyless ambient loop picker is deterministic and uses allowlisted same-origin proxy paths
  const loopA = pickKeylessMoodLoopClip('hinatax::n#22', 'dark neon car night city');
  const loopB = pickKeylessMoodLoopClip('hinatax::n#22', 'dark neon car night city');
  assert.deepEqual(loopA, loopB);
  assert.match(loopA.url, /^\/api\/canvas\/ambient-loop\/\d{3}_512kb\.mp4$/);
  assert.equal(isAllowedAmbientLoopProxyUrl(loopA.url), true);
  assert.equal(isAllowedAmbientLoopProxyUrl('/api/canvas/ambient-loop/../../etc/passwd'), false);
  assert.equal(isAllowedAmbientLoopProxyUrl('/api/canvas/ambient-loop/999_evil.mp4'), false);
  assert.equal(shouldCacheCanvasLookup({ stockMp4Url: loopA.url, degraded: true }), false);
  assert.equal(shouldCacheCanvasLookup({ stockMp4Url: loopA.url, degraded: false }), true);
  const cachedLoop = validateCachedCanvasLookup(
    {
      trackKey: 'loop-1',
      youtubeCandidates: [],
      stockMp4Url: loopA.url,
      stockProvider: 'archive',
      fetchedAt: Date.now(),
    },
    60_000
  );
  assert.equal(cachedLoop?.stockMp4Url, loopA.url);
  assert.equal(
    resolveActiveCanvasSource({
      mode: 'clip',
      reduceMotion: false,
      track: { id: 'loop-1', isLive: false },
      override: null,
      lookup: cachedLoop,
    }).sourceKind,
    'stock_mp4'
  );

  // Spotify Pathfinder searchTracks URI matching prefers exact studio tracks over unrequested remixes/wrong artists
  const pfItems = [
    {
      item: {
        data: {
          uri: 'spotify:track:2sHYMLUd4nVLxHPKY05Ein',
          name: 'Habibi - Albanian Remix',
          artists: { items: [{ profile: { name: 'Ricky Rich' } }] },
        },
      },
    },
    {
      item: {
        data: {
          uri: 'spotify:track:9aAbCdEfGhIjKlMnOpQrSt',
          name: 'Habibi',
          artists: { items: [{ profile: { name: 'Other Singer' } }] },
        },
      },
    },
    {
      item: {
        data: {
          uri: 'spotify:track:1xYzAbCdEfGhIjKlMnOpQr',
          name: 'Habibi',
          artists: { items: [{ profile: { name: 'Ricky Rich' } }, { profile: { name: 'ARAM Mafia' } }] },
        },
      },
    },
  ];
  assert.deepEqual(pickMatchingSpotifyTrackUris(pfItems, 'Ricky Rich, ARAM Mafia', 'Habibi'), [
    'spotify:track:1xYzAbCdEfGhIjKlMnOpQr',
  ]);
  assert.deepEqual(
    pickMatchingSpotifyTrackUris(
      [
        {
          item: {
            data: {
              uri: 'spotify:track:2MSj7Gd561Ja8Bb6tumTAk',
              name: 'IMITADORA FUNK - Slowed',
              artists: { items: [{ profile: { name: 'wither' } }, { profile: { name: 'zhyar' } }] },
            },
          },
        },
      ],
      'wither',
      'IMITADORA FUNK (Slowed)'
    ),
    ['spotify:track:2MSj7Gd561Ja8Bb6tumTAk']
  );
});

test('canvasClip pairs multi-entry Spotify protobuf records by track URI, scopes lookup cache keys, and honors preferSource', () => {
  const encodePbField = (fieldNum: number, payload: Buffer) => {
    const out: number[] = [(fieldNum << 3) | 2];
    let v = payload.length;
    while (v >= 0x80) {
      out.push((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    out.push(v);
    return Buffer.concat([Buffer.from(out), payload]);
  };
  const uri1 = 'spotify:track:0WQ3Tia6vwHjbWuMGTsQU4';
  const uri2 = 'spotify:track:7b6z03ctOD39o4Cez0wr0X';
  const url1 = 'https://canvaz.scdn.co/upload/artist/2kxP07DLgs4xlWz8YHlvfh/video/firstcanvas00001.cnvs.mp4';
  const url2 = 'https://canvaz.scdn.co/upload/artist/2kxP07DLgs4xlWz8YHlvfh/video/secondcanvas0002.cnvs.mp4';
  const rec1 = Buffer.concat([
    encodePbField(2, Buffer.from(url1, 'utf8')),
    encodePbField(5, Buffer.from(uri1, 'utf8')),
    encodePbField(9, Buffer.from('spotify:canvas:first001', 'utf8')),
  ]);
  const rec2 = Buffer.concat([
    encodePbField(2, Buffer.from(url2, 'utf8')),
    encodePbField(5, Buffer.from(uri2, 'utf8')),
  ]);
  const multiResp = Buffer.concat([encodePbField(1, rec1), encodePbField(1, rec2)]);

  // Matches requested first track without mixing fields from second record
  assert.deepEqual(decodeSpotifyCanvasResponse(multiResp, uri1), {
    url: url1,
    uri: 'spotify:canvas:first001',
  });
  // Matches requested second track and leaves uri undefined (never bleeds rec1's uri)
  assert.deepEqual(decodeSpotifyCanvasResponse(multiResp, uri2), {
    url: url2,
    uri: undefined,
  });

  // Lookup cache key incorporates valid spotify:track URI only
  assert.equal(getCanvasLookupCacheKey('track-1', uri1), `track-1::${uri1}`);
  assert.equal(getCanvasLookupCacheKey('track-1', 'https://evil.example.com/nope'), 'track-1');
  assert.equal(getCanvasLookupCacheKey('track-1', undefined), 'track-1');

  // Explicit preferSource overrides Spotify Canvas priority cleanly
  const appleUrl = 'https://mvod.itunes.apple.com/itunes-assets/HLSMusic122/v4/aa/bb/cc/afterhours/P2_tall.m3u8';
  const baseLookup = {
    trackKey: 'track-1',
    spotifyCanvasUrl: url1,
    appleMotionUrl: appleUrl,
    youtubeCandidates: [],
    fetchedAt: Date.now(),
  };
  assert.equal(
    resolveActiveCanvasSource({
      mode: 'clip',
      reduceMotion: false,
      track: { id: 'track-1' },
      override: { preferSource: 'apple_motion' },
      lookup: baseLookup,
    }).sourceKind,
    'apple_motion'
  );
  assert.equal(
    resolveActiveCanvasSource({
      mode: 'clip',
      reduceMotion: false,
      track: { id: 'track-1' },
      override: { preferSource: 'spotify_canvas' },
      lookup: baseLookup,
    }).sourceKind,
    'spotify_canvas'
  );
});

test('canvasClip direct web/desktop helpers extract Apple album IDs, parse Piped MVs, and fall back when backend returns SPA HTML', async () => {
  // Apple album URL country + ID parser
  assert.deepEqual(
    extractAppleAlbumIdAndCountry('https://music.apple.com/se/album/habibi/1550987704?i=1550987736&uo=4'),
    { country: 'se', albumId: '1550987704' }
  );
  assert.deepEqual(
    extractAppleAlbumIdAndCountry('https://music.apple.com/us/album/1499378108'),
    { country: 'us', albumId: '1499378108' }
  );
  assert.equal(extractAppleAlbumIdAndCountry('https://evil.example.com/us/album/habibi/1550987704'), null);

  // Piped URL extractor + candidate scorer
  assert.equal(extractYouTubeIdFromPipedUrl('/watch?v=OU8ISPw-0Ig'), 'OU8ISPw-0Ig');
  assert.equal(extractYouTubeIdFromPipedUrl('/watch?v=bad'), null);
  const pipedCands = parsePipedCanvasCandidates(
    { title: 'Habibi', artist: 'Ricky Rich, ARAM Mafia', durationSec: 179 },
    [
      {
        url: '/watch?v=tMUHWqyCfrQ',
        title: 'Ricky Rich & ARAM Mafia - Habibi (Lyrics)',
        uploaderName: 'Spicy Tutorials',
        duration: 179,
      },
      {
        url: '/watch?v=qcVt9-LqpJI',
        title: 'DJ Gimi-O x Ricky Rich x Dardan - Habibi [Albanian Remix]',
        uploaderName: 'DJ Gimi-O',
        duration: 138,
      },
      {
        url: '/watch?v=OU8ISPw-0Ig',
        title: 'Ricky Rich & ARAM Mafia - Habibi (Official Video)',
        uploaderName: 'Ricky Rich',
        duration: 193,
        thumbnail: 'https://i.ytimg.com/vi/OU8ISPw-0Ig/hqdefault.jpg',
      },
    ]
  );
  assert.equal(pipedCands[0]?.videoId, 'OU8ISPw-0Ig');
  assert.equal(pipedCands[0]?.kind, 'music_video');
  assert.ok(!pipedCands.some((c) => c.videoId === 'qcVt9-LqpJI'));

  // Direct archive.org ambient loop is deterministic & allowlisted
  const dLoopA = pickDirectArchiveAmbientLoop('habibi-key', 'night city');
  const dLoopB = pickDirectArchiveAmbientLoop('habibi-key', 'night city');
  assert.deepEqual(dLoopA, dLoopB);
  assert.match(dLoopA.url, /^https:\/\/archive\.org\/download\/4_SLOWBEATS\/\d{3}_512kb\.mp4$/);

  // Static SPA host fallback: /api/canvas/lookup returns 200 text/html -> falls through directly to CORS APIs
  const origFetch = globalThis.fetch;
  const origBackend = isBackendApiAvailable();
  setBackendApiAvailable(null);
  const sampleM4v =
    'https://video-ssl.itunes.apple.com/itunes-assets/Video124/v4/d5/2a/f5/d52af56b-8e49-8899-0876-babdd87b5423/mzvf_5945094199544540809.720w.h264lc.U.p.m4v';
  globalThis.fetch = (async (input: URL | RequestInfo) => {
    const u = String(input);
    if (u.includes('/api/canvas/lookup')) {
      return new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }
    if (u.includes('raw.githubusercontent.com/kywagaha/spotify-canvases')) {
      return new Response(JSON.stringify({ canvases: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (u.includes('itunes.apple.com/search') && u.includes('entity=musicVideo') && u.includes('country=US')) {
      return new Response(JSON.stringify({ resultCount: 0, results: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (u.includes('itunes.apple.com/search') && u.includes('entity=musicVideo') && u.includes('country=GB')) {
      return new Response(
        JSON.stringify({
          resultCount: 1,
          results: [
            {
              artistName: 'Ricky Rich & ARAM Mafia',
              trackName: 'Habibi',
              previewUrl: sampleM4v,
              artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Video114/v4/a/b/100x100bb.jpg',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (u.includes('api.piped.private.coffee/search')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              url: '/watch?v=OU8ISPw-0Ig',
              title: 'Ricky Rich & ARAM Mafia - Habibi (Official Video)',
              uploaderName: 'Ricky Rich',
              duration: 193,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  try {
    const result = await lookupTrackCanvasClips(
      makeTrack({
        id: 'spa-fallback-habibi',
        title: 'Habibi',
        artist: 'Ricky Rich, ARAM Mafia',
        durationSec: 179,
      }),
      undefined,
      { forceRefresh: true }
    );
    assert.equal(isBackendApiAvailable(), false);
    assert.equal(result?.appleVideoUrl, sampleM4v);
    assert.equal(result?.youtubeCandidates[0]?.videoId, 'OU8ISPw-0Ig');
    assert.equal(
      resolveActiveCanvasSource({
        mode: 'clip',
        reduceMotion: false,
        track: { id: 'spa-fallback-habibi', isLive: false },
        override: null,
        lookup: result,
      }).sourceKind,
      'apple_video'
    );
  } finally {
    globalThis.fetch = origFetch;
    setBackendApiAvailable(origBackend);
  }
});

test('canvasClipService streams progressive onPartial hits to concurrent callers and recovers backend availability', async () => {
  const origFetch = globalThis.fetch;
  const origBackend = isBackendApiAvailable();
  const sampleCanvas =
    'https://canvaz.scdn.co/upload/licensor/7JGwF0zhX9oItt9901OvB5/video/80837d5e8e364513ad82eb3eb0458707.cnvs.mp4';
  const sampleM4v =
    'https://video-ssl.itunes.apple.com/itunes-assets/Video221/v4/89/fe/ad/89fead15-8e64-81ce-280a-d3b0589d57af/mzvf_7147164497642008513.720w.h264lc.U.p.m4v';

  setBackendApiAvailable(false);
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const u = String(input);
    if (u.includes('raw.githubusercontent.com/kywagaha/spotify-canvases')) {
      return new Response(
        JSON.stringify({
          canvases: [
            {
              title: 'Whisper My Name',
              artist: 'Drake',
              canvas: sampleCanvas,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (u.includes('itunes.apple.com/search')) {
      await new Promise((r) => setTimeout(r, 120));
      return new Response(
        JSON.stringify({
          results: [
            {
              artistName: 'Drake',
              trackName: 'Whisper My Name',
              previewUrl: sampleM4v,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (u.includes('api.piped.private.coffee/search')) {
      await new Promise((r) => setTimeout(r, 140));
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (u.includes('/api/canvas/lookup')) {
      return new Response(
        JSON.stringify({
          spotifyCanvasUrl: sampleCanvas,
          appleVideoUrl: sampleM4v,
          candidates: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  try {
    const partialsA: string[] = [];
    const partialsB: string[] = [];
    const track = makeTrack({
      id: 'partial-whisper-drake',
      title: 'Whisper My Name',
      artist: 'Drake',
      durationSec: 223,
    });
    const acA = new AbortController();
    const pA = lookupTrackCanvasClips(track, acA.signal, {
      forceRefresh: true,
      onPartial: (p) => {
        if (p.spotifyCanvasUrl) partialsA.push(p.spotifyCanvasUrl);
      },
    });
    // Simulate React StrictMode aborting mount A and immediately mounting B
    const pB = lookupTrackCanvasClips(track, undefined, {
      onPartial: (p) => {
        if (p.spotifyCanvasUrl) partialsB.push(p.spotifyCanvasUrl);
      },
    });
    acA.abort();

    const [resA, resB] = await Promise.all([pA, pB]);
    assert.equal(resA, null);
    assert.equal(partialsA.length, 0);
    assert.equal(partialsB[0], sampleCanvas);
    assert.equal(resB?.spotifyCanvasUrl, sampleCanvas);
    assert.equal(resB?.appleVideoUrl, sampleM4v);

    // Recover backend API availability when JSON endpoint returns 200
    setBackendApiAvailable(true);
    const recovered = await lookupTrackCanvasClips(
      makeTrack({
        id: 'recover-backend-whisper',
        title: 'Whisper My Name',
        artist: 'Drake',
        durationSec: 223,
      }),
      undefined,
      { forceRefresh: true }
    );
    assert.equal(isBackendApiAvailable(), true);
    assert.equal(recovered?.spotifyCanvasUrl, sampleCanvas);
  } finally {
    globalThis.fetch = origFetch;
    setBackendApiAvailable(origBackend);
  }
});

test('canvasClipService hedges slow backend lookups with parallel direct search and supports synchronous cache peek', async () => {
  const origFetch = globalThis.fetch;
  const origBackend = isBackendApiAvailable();
  const sampleM4v =
    'https://video-ssl.itunes.apple.com/itunes-assets/Video221/v4/89/fe/ad/89fead15-8e64-81ce-280a-d3b0589d57af/mzvf_7147164497642008513.720w.h264lc.U.p.m4v';

  setBackendApiAvailable(true);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = String(input);
    if (u.includes('/api/canvas/lookup')) {
      // Simulate a slow/stalled backend that never resolves before timeout
      return await new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      });
    }
    if (u.includes('itunes.apple.com/search')) {
      return new Response(
        JSON.stringify({
          results: [
            {
              artistName: 'Tester',
              trackName: 'Hedged Track',
              previewUrl: sampleM4v,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ results: [], items: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const track = makeTrack({
      id: 'hedged-track-1',
      title: 'Hedged Track',
      artist: 'Tester',
      durationSec: 180,
    });
    const t0 = Date.now();
    let firstPartialMs = -1;
    const partials: string[] = [];
    const result = await lookupTrackCanvasClips(track, undefined, {
      forceRefresh: true,
      onPartial: (p) => {
        if (p.appleVideoUrl) {
          if (firstPartialMs < 0) firstPartialMs = Date.now() - t0;
          partials.push(p.appleVideoUrl);
        }
      },
    });
    assert.equal(partials[0], sampleM4v);
    assert.ok(firstPartialMs >= 900 && firstPartialMs < 2400, `Expected hedged partial ~1.1s, got ${firstPartialMs}ms`);
    assert.equal(result?.appleVideoUrl, sampleM4v);

    // Synchronous cache peek should return the resolved hit immediately
    const peeked = peekCachedCanvasLookup(track);
    assert.equal(peeked?.appleVideoUrl, sampleM4v);
  } finally {
    globalThis.fetch = origFetch;
    setBackendApiAvailable(origBackend);
  }
});test('mergeAndDiversifyMixTracks with lockExisting never reorders already displayed tracks across batches', () => {
  const mk = (id: string, artist: string, title: string, isPreview = false) =>
    makeTrack({
      id,
      artist,
      title,
      album: `${title} Album`,
      source: isPreview ? 'deezer' : 'youtube',
      youtubeVideoId: isPreview ? undefined : `yt_${id}`,
      streamUrl: isPreview ? `https://example.com/${id}.mp3` : undefined,
      isPreview,
      durationSec: isPreview ? 30 : 195,
      playable: true,
    });

  const initial = [
    mk('t1', 'ElGrandeToto', '7elmet Ado'),
    mk('t2', 'Stormy', 'Moon'),
    mk('t3', 'Tagne', 'Nadi Canadi'),
    mk('t4', 'Draganov', 'Tchin Tchin'),
  ];

  // Phase 1 arrives with duplicates of t2 + new tracks (full + preview)
  const batch1 = [
    mk('t2-dup', 'Stormy', 'Moon'),
    mk('t5', 'Inkonnu', 'Arabia'),
    mk('t6', 'ElGrandeToto', 'Salade Coco'),
    mk('t7-prev', 'Madd', 'Ey', true),
    mk('t8', 'Shayfeen', 'OMG'),
  ];

  const afterBatch1 = mergeAndDiversifyMixTracks(initial, batch1, {
    targetCount: 50,
    seedKey: 'station-elgrandetoto-b1',
    maxTotalPerArtist: 7,
    lockExisting: true,
  });

  // First 4 rows must stay 100% locked in exact original order
  assert.deepEqual(
    afterBatch1.slice(0, 4).map((t) => t.id),
    ['t1', 't2', 't3', 't4']
  );
  // Duplicate core track (Stormy - Moon) must not appear twice
  assert.equal(afterBatch1.some((t) => t.id === 't2-dup'), false);
  // Full-length tracks in newly appended tail stay ahead of 30s preview
  const prevIdx = afterBatch1.findIndex((t) => t.id === 't7-prev');
  const fullTailIndices = ['t5', 't6', 't8'].map((id) => afterBatch1.findIndex((t) => t.id === id));
  assert.ok(fullTailIndices.every((idx) => idx >= 4 && idx < prevIdx));

  // Phase 2 arrives: prefix after batch 1 MUST remain identical in order
  const batch2 = [
    mk('t9', 'Dizzy DROS', 'Cazafonia'),
    mk('t10', '7liwa', 'Batal'),
  ];
  const afterBatch2 = mergeAndDiversifyMixTracks(afterBatch1, batch2, {
    targetCount: 50,
    seedKey: 'station-elgrandetoto-b2',
    maxTotalPerArtist: 7,
    lockExisting: true,
  });
  assert.deepEqual(
    afterBatch2.slice(0, afterBatch1.length).map((t) => t.id),
    afterBatch1.map((t) => t.id)
  );
  assert.equal(afterBatch2.length, afterBatch1.length + 2);
});

test('formatReleaseTitle and isSingleOrEpRelease strip distribution suffixes cleanly', () => {
  assert.equal(formatReleaseTitle('Blast Off / Lamb Truck - Single'), 'Blast Off / Lamb Truck');
  assert.equal(formatReleaseTitle('Hardy Boys 2 - EP'), 'Hardy Boys 2');
  assert.equal(formatReleaseTitle('VVV (Single)'), 'VVV');
  assert.equal(formatReleaseTitle('After Dark x Sweater Weather'), 'After Dark x Sweater Weather');

  assert.equal(isSingleOrEpRelease({ title: 'Blast Off / Lamb Truck - Single', trackCount: 2 }), true);
  assert.equal(isSingleOrEpRelease({ title: 'VVV', trackCount: 10 }), false);
});

test('filterAndDedupeArtistAlbums merges "- Single" duplicates preferring dated entries and enrichArtistTrackYearsAndAlbums fills YouTube years', () => {
  const dedupedAlbums = filterAndDedupeArtistAlbums(
    [
      {
        id: 'itunes-1',
        title: 'Blast Off / Lamb Truck - Single',
        artist: 'mikeeysmind',
        year: 2026,
        releaseDate: '2026-10-26',
        coverUrl: 'https://example.com/blast-it.jpg',
        palette: ['#111', '#222', '#333'],
        motif: 'rings',
        monogram: 'BO',
        source: 'itunes',
        trackCount: 2,
      },
      {
        id: 'dz-1',
        title: 'Blast Off / Lamb Truck',
        artist: 'mikeeysmind',
        year: 2026,
        releaseDate: '2026-10-26',
        coverUrl: 'https://example.com/blast-dz.jpg',
        palette: ['#111', '#222', '#333'],
        motif: 'rings',
        monogram: 'BO',
        source: 'deezer',
        trackCount: 2,
      },
      {
        id: 'dz-2',
        title: 'After Dark x Sweater Weather',
        artist: 'mikeeysmind',
        year: 2022,
        releaseDate: '2022-06-15',
        coverUrl: 'https://example.com/afterdark.jpg',
        palette: ['#111', '#222', '#333'],
        motif: 'rings',
        monogram: 'AD',
        source: 'deezer',
        trackCount: 1,
      },
    ],
    'mikeeysmind'
  );

  assert.equal(dedupedAlbums.length, 2);
  assert.equal(formatReleaseTitle(dedupedAlbums[0].title), 'Blast Off / Lamb Truck');

  // Simulate YouTube winning track dedupe without year or real album name
  const ytWinner = makeTrack({
    id: 'yt-ad',
    title: 'After Dark x Sweater Weather',
    artist: 'mikeeysmind',
    album: 'YouTube Music',
    source: 'youtube',
    youtubeVideoId: 'yt_ad_123',
    year: undefined,
    releaseDate: undefined,
    durationSec: 289,
    playable: true,
  });

  const enriched = enrichArtistTrackYearsAndAlbums([ytWinner], dedupedAlbums, []);
  assert.equal(enriched[0].year, 2022);
  assert.equal(enriched[0].releaseDate, '2022-06-15');
  assert.equal(enriched[0].album, 'After Dark x Sweater Weather');
});

test('230: computeResponsiveWorkspaceLayout handles 390px mobile viewport with zero side flow columns', () => {
  const closed = computeResponsiveWorkspaceLayout({
    windowWidth: 390,
    showSidebar: true,
    preferredSidebarCompact: false,
    preferredSidebarWidth: 264,
    rightPanelOpen: false,
    preferredRightPanelWidth: 360,
  });
  assert.equal(closed.isMobile, true);
  assert.equal(closed.sidebarFlowWidth, 0);
  assert.equal(closed.rightPanelMode, 'closed');
  assert.equal(closed.rightPanelFlowWidth, 0);
  assert.equal(closed.estimatedMainWidth, 390);

  const open = computeResponsiveWorkspaceLayout({
    windowWidth: 390,
    showSidebar: true,
    preferredSidebarCompact: false,
    preferredSidebarWidth: 264,
    rightPanelOpen: true,
    preferredRightPanelWidth: 360,
  });
  assert.equal(open.isMobile, true);
  assert.equal(open.rightPanelMode, 'overlay');
  assert.equal(open.rightPanelFlowWidth, 0);
  assert.equal(open.effectiveRightPanelWidth, 390);
});

test('231: computeResponsiveWorkspaceLayout protects main content >= 440px at 780px narrow desktop', () => {
  const closed = computeResponsiveWorkspaceLayout({
    windowWidth: 780,
    showSidebar: true,
    preferredSidebarCompact: false,
    preferredSidebarWidth: 280,
    rightPanelOpen: false,
    preferredRightPanelWidth: 360,
  });
  assert.equal(closed.isMobile, false);
  assert.equal(closed.rightPanelMode, 'edge');
  assert.equal(closed.rightPanelFlowWidth, WORKSPACE_EDGE_HANDLE_WIDTH);
  assert.ok(
    closed.estimatedMainWidth >= WORKSPACE_MIN_MAIN_WIDTH,
    `Expected main width >= ${WORKSPACE_MIN_MAIN_WIDTH}, got ${closed.estimatedMainWidth}`
  );
  assert.equal(
    closed.sidebarFlowWidth + closed.estimatedMainWidth + closed.rightPanelFlowWidth,
    780
  );

  // When RightPanel opens at 780px, it must auto-compact sidebar and switch to overlay drawer so main never gets crushed
  const open = computeResponsiveWorkspaceLayout({
    windowWidth: 780,
    showSidebar: true,
    preferredSidebarCompact: false,
    preferredSidebarWidth: 280,
    rightPanelOpen: true,
    preferredRightPanelWidth: 360,
  });
  assert.equal(open.isMobile, false);
  assert.equal(open.effectiveSidebarCompact, true);
  assert.equal(open.sidebarFlowWidth, WORKSPACE_COMPACT_RAIL_WIDTH);
  assert.equal(open.rightPanelMode, 'overlay');
  assert.equal(open.rightPanelFlowWidth, 0);
  assert.ok(open.estimatedMainWidth >= WORKSPACE_MIN_MAIN_WIDTH);
});

test('232: computeResponsiveWorkspaceLayout compacts sidebar to keep RightPanel docked cleanly at 960px', () => {
  const medium = computeResponsiveWorkspaceLayout({
    windowWidth: 960,
    showSidebar: true,
    preferredSidebarCompact: false,
    preferredSidebarWidth: 280,
    rightPanelOpen: true,
    preferredRightPanelWidth: 360,
  });
  assert.equal(medium.isMobile, false);
  assert.equal(medium.effectiveSidebarCompact, true);
  assert.equal(medium.sidebarFlowWidth, WORKSPACE_COMPACT_RAIL_WIDTH);
  assert.equal(medium.rightPanelMode, 'docked');
  assert.ok(medium.effectiveRightPanelWidth >= 280);
  assert.ok(medium.estimatedMainWidth >= WORKSPACE_MIN_MAIN_WIDTH);
  assert.equal(
    medium.sidebarFlowWidth + medium.estimatedMainWidth + medium.rightPanelFlowWidth,
    960
  );
});

test('233: computeResponsiveWorkspaceLayout preserves expanded docked layout at 1440px and hidden sidebar widths', () => {
  const wide = computeResponsiveWorkspaceLayout({
    windowWidth: 1440,
    showSidebar: true,
    preferredSidebarCompact: false,
    preferredSidebarWidth: 264,
    rightPanelOpen: true,
    preferredRightPanelWidth: 360,
  });
  assert.equal(wide.isMobile, false);
  assert.equal(wide.effectiveSidebarCompact, false);
  assert.equal(wide.effectiveSidebarWidth, 264);
  assert.equal(wide.rightPanelMode, 'docked');
  assert.equal(wide.effectiveRightPanelWidth, 360);
  assert.equal(wide.estimatedMainWidth, 1440 - 264 - 360);

  const noSidebar = computeResponsiveWorkspaceLayout({
    windowWidth: 800,
    showSidebar: false,
    preferredSidebarCompact: false,
    preferredSidebarWidth: 264,
    rightPanelOpen: true,
    preferredRightPanelWidth: 360,
  });
  assert.equal(noSidebar.sidebarFlowWidth, 0);
  assert.equal(noSidebar.rightPanelMode, 'docked');
  assert.equal(noSidebar.effectiveRightPanelWidth, 360);
  assert.equal(noSidebar.estimatedMainWidth, 440);
});

test('234: canvasClip allows canvaz.spotifycdn.com, normalizes literal Apple poster extensions, and excludes watermarked 013_512kb.mp4', () => {
  assert.equal(
    isAllowedSpotifyCanvasUrl(
      'https://canvaz.spotifycdn.com/upload/artist/6qqNVTkY8uBg9cP3Jd7DAH/video/b8802fce1e864996a64d6759cfc0d57c.cnvs.mp4'
    ),
    true
  );
  assert.equal(isAllowedSpotifyCanvasUrl('https://evil.example.com/clip.cnvs.mp4'), false);
  assert.equal(ALLOWED_AMBIENT_LOOP_FILES.has('013_512kb.mp4'), false);
  assert.equal(isAllowedAmbientLoopProxyUrl('/api/canvas/ambient-loop/013_512kb.mp4'), false);

  const editorial = extractAppleMotionFromEditorialVideo({
    motionDetailTall: {
      video: 'https://mvod.itunes.apple.com/itunes-assets/HLSMusic126/v4/27/ba/32/27ba3284-7c11-0f1d-15ee-f09ec183a09e/P359475901_default.m3u8',
      previewFrame: {
        url: 'https://is1-ssl.mzstatic.com/image/thumb/Video125/v4/4e/c1/ed/frame/{w}x{h}bb.jpg',
      },
    },
  });
  assert.equal(editorial?.aspect, 'tall');
  assert.equal(
    editorial?.posterUrl,
    'https://is1-ssl.mzstatic.com/image/thumb/Video125/v4/4e/c1/ed/frame/720x960bb.jpg'
  );
});

test('235: validateCachedCanvasLookup preserves spotifyAuthActive and isLowQualityCachedCanvasLookup flags ambient-only hits', () => {
  const now = Date.now();
  const ambientOnly = validateCachedCanvasLookup(
    {
      trackKey: 'amb-1',
      youtubeCandidates: [],
      stockMp4Url: '/api/canvas/ambient-loop/015_512kb.mp4',
      stockProvider: 'archive',
      spotifyAuthActive: true,
      fetchedAt: now - 1000,
    },
    60_000
  );
  assert.equal(ambientOnly?.spotifyAuthActive, true);
  assert.equal(isLowQualityCachedCanvasLookup(ambientOnly), true);

  const withSpotify = validateCachedCanvasLookup(
    {
      trackKey: 'sp-9',
      spotifyCanvasUrl:
        'https://canvaz.scdn.co/upload/artist/6qqNVTkY8uBg9cP3Jd7DAH/video/b8802fce1e864996a64d6759cfc0d57c.cnvs.mp4',
      youtubeCandidates: [],
      spotifyAuthActive: true,
      fetchedAt: now - 1000,
    },
    60_000
  );
  assert.equal(isLowQualityCachedCanvasLookup(withSpotify), false);

  const withAppleMotion = validateCachedCanvasLookup(
    {
      trackKey: 'am-1',
      appleMotionUrl:
        'https://mvod.itunes.apple.com/itunes-assets/HLSMusic126/v4/27/ba/32/27ba3284-7c11-0f1d-15ee-f09ec183a09e/P359475901_default.m3u8',
      youtubeCandidates: [],
      fetchedAt: now - 1000,
    },
    60_000
  );
  assert.equal(isLowQualityCachedCanvasLookup(withAppleMotion), false);
});

test('236: decodeSpotifyCanvasResponse respects priority-ordered candidate track URIs for batched spclient responses', () => {
  const enc = new TextEncoder();
  const varint = (v: number): number[] => {
    const out: number[] = [];
    let n = v >>> 0;
    while (n >= 0x80) {
      out.push((n & 0x7f) | 0x80);
      n >>>= 7;
    }
    out.push(n);
    return out;
  };
  const fieldBytes = (num: number, str: string): number[] => {
    const b = enc.encode(str);
    return [...varint((num << 3) | 2), ...varint(b.length), ...b];
  };
  const canvasMsg = (canvasUri: string, url: string, trackUri: string): number[] => {
    const inner = [
      ...fieldBytes(1, canvasUri),
      ...fieldBytes(2, url),
      ...fieldBytes(5, trackUri),
    ];
    return [...varint((1 << 3) | 2), ...varint(inner.length), ...inner];
  };

  const trackA = 'spotify:track:1111111111111111111111';
  const trackB = 'spotify:track:2222222222222222222222';
  const trackMissing = 'spotify:track:3333333333333333333333';
  const urlA = 'https://canvaz.scdn.co/upload/artist/abc/video/aaa.cnvs.mp4';
  const urlB = 'https://canvaz.spotifycdn.com/upload/artist/def/video/bbb.cnvs.mp4';
  const cUriA = 'spotify:canvas:aaaaaaaaaaaaaaaaaaaaaa';
  const cUriB = 'spotify:canvas:bbbbbbbbbbbbbbbbbbbbbb';

  const payload = new Uint8Array([
    ...canvasMsg(cUriA, urlA, trackA),
    ...canvasMsg(cUriB, urlB, trackB),
  ]);

  // Prefers trackB when listed before trackA even though trackA came first on the wire
  assert.deepEqual(decodeSpotifyCanvasResponse(payload, [trackB, trackA]), { url: urlB, uri: cUriB });
  // Falls back to trackB when trackMissing has no Canvas record
  assert.deepEqual(decodeSpotifyCanvasResponse(payload, [trackMissing, trackB]), { url: urlB, uri: cUriB });
  // Falls back to first valid record when none of the requested URIs appear in trackUri
  assert.deepEqual(decodeSpotifyCanvasResponse(payload, [trackMissing]), { url: urlA, uri: cUriA });
});

test('237: rankAppleAlbumUrls rejects single-word substring false positives and lookupTrackCanvasClips recovers quickly from static SPA HTML', async () => {
  const rankedAngel = rankAppleAlbumUrls(
    [
      {
        artistName: 'The Weeknd',
        trackName: 'Every Angel Is Terrifying',
        collectionName: 'Dawn FM',
        collectionViewUrl: 'https://music.apple.com/us/album/every-angel-is-terrifying/1603171516?i=1603171842',
      },
      {
        artistName: 'The Weeknd',
        trackName: 'Angel',
        collectionName: 'Beauty Behind The Madness',
        collectionViewUrl: 'https://music.apple.com/us/album/angel/1440858094?i=1440858700',
      },
    ],
    'The Weeknd',
    'Angel',
    false,
    3,
    'Beauty Behind The Madness'
  );
  assert.deepEqual(rankedAngel, [
    'https://music.apple.com/us/album/angel/1440858094',
  ]);

  const rankedBlinding = rankAppleAlbumUrls(
    [
      {
        artistName: 'The Weeknd',
        trackName: 'Blinding Lights',
        collectionName: 'After Hours',
        collectionViewUrl: 'https://music.apple.com/us/album/blinding-lights/1499385848?i=1499385865',
      },
    ],
    'The Weeknd',
    'Blinding Lights',
    false,
    3,
    'After Hours'
  );
  assert.deepEqual(rankedBlinding, [
    'https://music.apple.com/us/album/blinding-lights/1499385848',
  ]);

  const origFetch = globalThis.fetch;
  const origBackend = isBackendApiAvailable();
  setBackendApiAvailable(null);
  const sampleM4v =
    'https://video-ssl.itunes.apple.com/itunes-assets/Video124/v4/11/22/33/11223344-8e49-8899-0876-babdd87b5423/mzvf_1234567890.720w.h264lc.U.p.m4v';

  globalThis.fetch = (async (input: URL | RequestInfo) => {
    const u = String(input);
    if (u.includes('/api/canvas/lookup')) {
      return new Response('<!doctype html><html><body>Static SPA</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }
    if (u.includes('raw.githubusercontent.com/kywagaha/spotify-canvases')) {
      return new Response(JSON.stringify({ canvases: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (u.includes('itunes.apple.com/search') && u.includes('entity=musicVideo')) {
      return new Response(
        JSON.stringify({
          resultCount: 1,
          results: [
            {
              artistName: 'The Weeknd',
              trackName: "Can't Feel My Face",
              previewUrl: sampleM4v,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (u.includes('api.piped.private.coffee/search')) {
      return new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  try {
    const start = Date.now();
    const res = await lookupTrackCanvasClips(
      makeTrack({
        id: 'spa-test-weeknd',
        title: "Can't Feel My Face",
        artist: 'The Weeknd',
        album: 'Beauty Behind The Madness',
        durationSec: 213,
      }),
      undefined,
      { forceRefresh: true }
    );
    const elapsedMs = Date.now() - start;
    assert.ok(elapsedMs < 1500, `expected fast static SPA fallback, got ${elapsedMs}ms`);
    assert.equal(isBackendApiAvailable(), false);
    assert.equal(res?.appleVideoUrl, sampleM4v);
  } finally {
    globalThis.fetch = origFetch;
    setBackendApiAvailable(origBackend);
  }
});

test('ownerAccess allows strictly verified fykemy7685 and kariboroto338 accounts and enforces blueprint bounds', () => {
  assert.equal(
    isVerifiedAppOwner({ email: 'fykemy7685@gmail.com', emailVerified: true }),
    true
  );
  assert.equal(
    isVerifiedAppOwner({ email: 'KARIBOROTO338@gmail.com ', emailVerified: true }),
    true
  );
  // Reject unverified emails even if matching allowlist
  assert.equal(
    isVerifiedAppOwner({ email: 'fykemy7685@gmail.com', emailVerified: false }),
    false
  );
  // Reject any other email or guest
  assert.equal(
    isVerifiedAppOwner({ email: 'emmaemail99op@gmail.com', emailVerified: true }),
    false
  );
  assert.equal(
    isVerifiedAppOwner({ email: 'random@example.com', emailVerified: true }),
    false
  );
  assert.equal(isVerifiedAppOwner(null), false);

  const sanitized = sanitizeGlobalAppConfig(
    {
      announcementEnabled: true,
      announcementText: 'x'.repeat(400),
      announcementLevel: 'warn',
      communityPublishEnabled: false,
      listenAlongEnabled: true,
      canvasClipsDefault: false,
    },
    'ownerUid_1'
  );
  assert.equal(sanitized.configId, 'global');
  assert.equal(sanitized.announcementText.length, OWNER_CONFIG_LIMITS.announcementTextMax);
  assert.equal(sanitized.announcementLevel, 'warn');
  assert.equal(sanitized.communityPublishEnabled, false);
  assert.equal(sanitized.updatedByUid, 'ownerUid_1');

  // Blank text forces announcementEnabled to false
  const emptyBanner = sanitizeGlobalAppConfig({
    announcementEnabled: true,
    announcementText: '   ',
  });
  assert.equal(emptyBanner.announcementEnabled, false);

  // Audit log strictly rejects non-owners and sanitizes target IDs
  assert.equal(
    buildOwnerAuditLogPayload({
      actor: { uid: 'u1', email: 'other@example.com', emailVerified: true },
      action: 'playlist_hide',
      targetType: 'public_playlist',
      targetId: 'pub_1',
      summary: 'Attempt',
    }),
    null
  );
  const validLog = buildOwnerAuditLogPayload({
    actor: { uid: 'owner_1', email: 'Fykemy7685@gmail.com', emailVerified: true },
    action: 'playlist_hide',
    targetType: 'public_playlist',
    targetId: 'pub:1/test',
    summary: '  Hidden   playlist  ',
  });
  assert.ok(validLog);
  assert.equal(validLog.actorEmail, 'fykemy7685@gmail.com');
  assert.equal(validLog.targetId, 'pub_1_test');
  assert.equal(validLog.summary, 'Hidden playlist');
});

test('playlistLogic handles collision-safe IDs, dedupe, health scoring, repair, sorting, duplication, and exact-index Undo', () => {
  const idA = createSafePlaylistId('pl', new Set(['pl-1']));
  const idB = createSafePlaylistId('pl', new Set(['pl-1', idA]));
  assert.notEqual(idA, idB);
  assert.match(idA, /^[a-zA-Z0-9_-]+$/);

  const t1 = makeTrack({ id: 't1', title: 'Alpha', artist: 'Zed', durationSec: 220, year: 2022, plays: 5 });
  const t1Dup = makeTrack({ id: 't1-copy', title: 'Alpha', artist: 'Zed', durationSec: 220, year: 2022, plays: 2 });
  const t2 = makeTrack({ id: 't2', title: 'Beta', artist: 'Amy', durationSec: 150, year: 2024, plays: 20, isPreview: true });
  const t3 = makeTrack({ id: 't3', title: 'Gamma', artist: 'Moe', durationSec: 180, year: 2020, plays: 1, playable: false });
  const map = new Map<string, Track>([
    [t1.id, t1],
    [t1Dup.id, t1Dup],
    [t2.id, t2],
    [t3.id, t3],
  ]);

  const deduped = dedupePlaylistTrackIds(['t1', 't1', 't1-copy', 't2'], map);
  assert.deepEqual(deduped.trackIds, ['t1', 't2']);
  assert.equal(deduped.removedDuplicates, 2);

  const dirtyPl: Playlist = {
    id: 'pl-dirty',
    name: '  Mix Tape  ',
    description: '  Desc  ',
    trackIds: ['t1', 't1-copy', 'missing-id', 't2', 't3'],
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    origin: 'user',
    artwork: { palette: ['#070709', '#16161b', '#D01840'], motif: 'rings', monogram: 'MT' },
  };

  const health = computePlaylistHealth(dirtyPl, map);
  assert.equal(health.danglingCount, 1);
  assert.equal(health.duplicateCount, 1);
  assert.equal(health.previewOnlyCount, 1);
  assert.equal(health.unplayableCount, 1);
  assert.equal(health.needsRepair, true);
  assert.equal(health.status, 'broken');

  const repaired = sanitizeAndRepairPlaylist(dirtyPl, map, '2026-12-25');
  assert.equal(repaired.changed, true);
  assert.equal(repaired.removedDangling, 1);
  assert.equal(repaired.removedDuplicates, 1);
  assert.equal(repaired.playlist.name, 'Mix Tape');
  assert.equal(repaired.playlist.description, 'Desc');
  assert.deepEqual(repaired.playlist.trackIds, ['t1', 't2', 't3']);

  assert.deepEqual(sortPlaylistTrackIds(['t1', 't2', 't3'], map, 'artist', 'asc'), ['t2', 't3', 't1']);
  assert.deepEqual(sortPlaylistTrackIds(['t1', 't2', 't3'], map, 'duration', 'asc'), ['t2', 't3', 't1']);
  assert.deepEqual(sortPlaylistTrackIds(['t1', 't2', 't3'], map, 'year', 'desc'), ['t2', 't1', 't3']);
  assert.deepEqual(sortPlaylistTrackIds(['t1', 't2', 't3'], map, 'plays', 'desc'), ['t2', 't1', 't3']);

  assert.equal(createDuplicatePlaylistName('Night', ['Night', 'Night (Copy)']), 'Night (Copy 2)');
  const dup = duplicatePlaylistRecord(repaired.playlist, [repaired.playlist], map, '2026-12-25');
  assert.notEqual(dup.id, repaired.playlist.id);
  assert.equal(dup.name, 'Mix Tape (Copy)');
  assert.deepEqual(dup.trackIds, ['t1', 't2', 't3']);

  const removed = removeTrackAtIndex(['t1', 't2', 't3'], 't2');
  assert.deepEqual(removed.nextTrackIds, ['t1', 't3']);
  assert.equal(removed.removedIndex, 1);
  assert.deepEqual(restoreTrackAtIndex(removed.nextTrackIds, 't2', removed.removedIndex), ['t1', 't2', 't3']);
  // Restoring an already-present track does not duplicate
  assert.deepEqual(restoreTrackAtIndex(['t1', 't2', 't3'], 't2', 1), ['t1', 't2', 't3']);
});

test('community playlist ownerBadge sets "owner" only for verified app owners without PII and inline hash share resets stale paths', () => {
  const track = makeTrack({
    id: 'yt-badge-test',
    title: 'Night Ride',
    artist: 'Daft Punk',
    source: 'youtube',
    playable: true,
    youtubeVideoId: 'dX3k_QDnzHE',
  });

  const ownerDoc = buildPublicPlaylistPayload({
    publicId: 'pub_owner_1',
    sourcePlaylistId: 'pl_1',
    ownerId: 'uid_owner',
    ownerName: 'Yukas',
    ownerUsername: 'yukas',
    isAppOwner: true,
    name: 'Curated Classics',
    publishableTracks: [track],
  });
  assert.equal(ownerDoc.ownerBadge, 'owner');
  assert.equal(isOfficialOwnerCommunityDoc(ownerDoc), true);

  const regularDoc = buildPublicPlaylistPayload({
    publicId: 'pub_user_1',
    sourcePlaylistId: 'pl_2',
    ownerId: 'uid_user',
    ownerName: 'Listener',
    isAppOwner: false,
    name: 'User Mix',
    publishableTracks: [track],
  });
  assert.equal(regularDoc.ownerBadge, '');
  assert.equal(isOfficialOwnerCommunityDoc(regularDoc), false);
  assert.equal(isOfficialOwnerCommunityDoc(null), false);

  const req = trackToShareRequest(track, 'Yukas');
  assert.ok(req);
  const cleanInline = buildInlineSharedTrackUrl('https://vesper.ds-yukas.workers.dev/t/old_id?party=ABCD12', req);
  assert.ok(cleanInline);
  assert.match(cleanInline, /^https:\/\/vesper\.ds-yukas\.workers\.dev\/#st=/);
});

test('deriveCoverControlsPalette adapts bar and Play/Pause button gradients for chromatic & monochrome covers with WCAG-safe ink', () => {
  assert.equal(deriveCoverControlsPalette(null), null);

  // Monochrome/greyscale cover (e.g. Beauty Behind The Madness) derives sleek silver/platinum controls + dark ink
  const mono = deriveCoverControlsPalette({
    primaryRgb: '126, 130, 136',
    secondaryRgb: '74, 78, 84',
    glowRgb: '176, 180, 188',
    isMonochrome: true,
  });
  assert.ok(mono);
  assert.equal(mono.playButtonFg, '#070709');
  const monoRgb = parseRgbTriplet(mono.accentRgb);
  assert.ok(monoRgb && Math.max(...monoRgb) - Math.min(...monoRgb) <= 18);

  // Warm gold/olive cover (e.g. Black Panther / All The Stars) picks golden tones + dark obsidian ink
  const gold = deriveCoverControlsPalette({
    primaryRgb: '164, 140, 36',
    secondaryRgb: '108, 92, 24',
    glowRgb: '204, 178, 52',
    isMonochrome: false,
  });
  assert.ok(gold);
  assert.equal(gold.playButtonFg, '#070709');
  assert.match(gold.barGradient, /^linear-gradient\(90deg, rgb\(/);
  assert.match(gold.playButtonBg, /^linear-gradient\(145deg, rgb\(/);
  assert.match(gold.playButtonHoverBg, /^linear-gradient\(145deg, rgb\(/);
  const goldRgb = parseRgbTriplet(gold.accentRgb);
  assert.ok(goldRgb && goldRgb[0] > goldRgb[2] && goldRgb[1] > goldRgb[2]);

  // Deep royal blue cover picks blue tones + crisp white ink
  const blue = deriveCoverControlsPalette({
    primaryRgb: '34, 66, 168',
    secondaryRgb: '22, 40, 122',
    glowRgb: '48, 86, 206',
    isMonochrome: false,
  });
  assert.ok(blue);
  assert.equal(blue.playButtonFg, '#FCFCFC');
  const blueRgb = parseRgbTriplet(blue.accentRgb);
  assert.ok(blueRgb && blueRgb[2] > blueRgb[0] && blueRgb[2] > blueRgb[1]);

  assert.equal(getContrastInkHexFromRgb(230, 200, 60), '#070709');
  assert.equal(getContrastInkHexFromRgb(36, 56, 168), '#FCFCFC');
});



