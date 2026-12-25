import type {
  AlbumSummary,
  AppSettings,
  CacheStats,
  EQSettings,
  ImportPreview,
  LoudnessMode,
  LyricLine,
  PersistedLibraryState,
  Playlist,
  RepeatMode,
  SearchResults,
  Track,
  UnmatchedLinkPayload,
} from '../types/music';
import { parseExportifyCsv, serializeTracksToCsv } from '../utils/exportifyParser';
import { buildImportPreview } from '../utils/trackMatcher';
import { normalizeText } from '../utils/formatters';
import { DEMO_SEED_PLAYLIST_IDS, DEMO_SEED_TRACK_IDS, isDemoSeedTrack } from '../utils/officialArtwork';
import { sanitizeLyricsForDuration } from '../utils/lyrics';
import { computeLocalCacheStats } from '../utils/cacheSharding';
import {
  normalizeMiniPlayerCorner,
  normalizeYouTubeMiniPlayerMode,
} from '../utils/miniPlayer';
import { normalizePlaylistSyncInterval } from '../utils/playlistSync';
import {
  DEFAULT_GLASS_ACCENT,
  DEFAULT_MINI_PLAYER_THEME,
  DEFAULT_THEME_MODE,
  normalizeGlassAccent,
  normalizeMiniPlayerTheme,
  normalizeThemeMode,
} from '../utils/theme';
import { musicBrainzService } from './musicBrainzService';
import { onlineStreamingService } from './onlineStreamingService';
import { catalogSearchService } from './catalogSearchService';
import { lyricsService } from './lyricsService';
import { youtubeService } from './youtubeService';
import { deezerService } from './deezerService';
import { spotifyImportService } from './spotifyImportService';
import { theAudioDbService } from './theAudioDbService';
import { internetArchiveService } from './internetArchiveService';

const STORAGE_KEY = 'vesper_library_state_v1';

export const DEFAULT_EQ: EQSettings = {
  enabled: true,
  preset: 'Warm',
  bassDb: 2,
  midDb: 0,
  trebleDb: 1.5,
};

export const AUDIO_OUTPUT_DEVICES = [
  'System Default Output',
  'Speakers (Realtek High Definition Audio)',
  'USB DAC / Studio Interface (24-bit)',
  'Headphones (Balanced Output)',
] as const;

export const DEFAULT_SETTINGS: AppSettings = {
  localFolders: ['~/Music/FLAC', '~/Music/WAV'],
  diskCacheLimitMb: 1024,
  audioOutputDevice: AUDIO_OUTPUT_DEVICES[0],
  wasapiExclusive: false,
  loudnessMode: 'normal',
  crossfadeSec: 3,
  fewerRepeats: true,
  autoplay: true,
  youtubeMiniPlayerMode: 'audio',
  youtubeMiniPlayerCorner: 'bottom-right',
  offlineMode: false,
  playlistSyncIntervalMin: 30,
  offlineAllowPreviewFallback: true,
  offlineQuality: 'best',
  offlineDisabledProviders: [],
  offlineSourceMode: 'auto',
  offlineStrictMatch: true,
  theme: DEFAULT_THEME_MODE,
  glassAccent: DEFAULT_GLASS_ACCENT,
  miniPlayerTheme: DEFAULT_MINI_PLAYER_THEME,
  backgroundPlayback: true,
  canvasClipsEnabled: true,
};

/**
 * Clean service contract designed to swap 1:1 with Tauri v2 `invoke(...)` commands
 * backed by a Rust library indexer, SQLite cache, and HTTP proxy clients.
 */
export interface MusicService {
  loadInitialState(): Promise<{
    tracks: Track[];
    playlists: Playlist[];
    likedTrackIds: string[];
    recentlyPlayedIds: string[];
    eq: EQSettings;
    volume: number;
    smartShuffle: boolean;
    repeatMode: RepeatMode;
    settings: AppSettings;
  }>;
  saveState(state: PersistedLibraryState): void;
  search(query: string, tracks: Track[], playlists: Playlist[]): SearchResults;
  getLyrics(trackId: string, durationSec?: number): LyricLine[];
  previewExportifyImport(playlistName: string, csvText: string, catalog: Track[]): {
    preview: ImportPreview | null;
    error?: string;
  };
  materializeImport(
    preview: ImportPreview,
    existingTracks: Track[]
  ): { playlist: Playlist; newTracks: Track[] };
  exportPlaylistCsv(playlist: Playlist, tracks: Track[]): string;
  findAudiusCandidates(track: Track, catalog: Track[], filterQuery?: string): Track[];
  linkUnmatchedTrack(track: Track, payload: UnmatchedLinkPayload): Track;
  scanLocalFolder(folderPath: string): Promise<Track[]>;
  reorderQueue(queueIds: string[], fromIndex: number, toIndex: number): string[];
  getCacheStats(): CacheStats;
  clearDiskCache(): Promise<{ freedBytes: number; freedMb: number }>;
}

function readPersistedState(): Partial<PersistedLibraryState> | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedLibraryState>;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function mergeSettings(saved?: Partial<AppSettings>): AppSettings {
  const validLimits = new Set([500, 1024, 2048]);
  const limit = saved?.diskCacheLimitMb && validLimits.has(saved.diskCacheLimitMb)
    ? saved.diskCacheLimitMb
    : DEFAULT_SETTINGS.diskCacheLimitMb;

  const validLoudness = new Set<LoudnessMode>(['off', 'quiet', 'normal', 'loud']);
  const loudnessMode: LoudnessMode =
    saved?.loudnessMode && validLoudness.has(saved.loudnessMode)
      ? saved.loudnessMode
      : DEFAULT_SETTINGS.loudnessMode;

  return {
    localFolders:
      Array.isArray(saved?.localFolders) && saved.localFolders.every((f) => typeof f === 'string')
        ? saved.localFolders
        : DEFAULT_SETTINGS.localFolders,
    diskCacheLimitMb: limit,
    audioOutputDevice:
      typeof saved?.audioOutputDevice === 'string' && saved.audioOutputDevice.trim()
        ? saved.audioOutputDevice
        : DEFAULT_SETTINGS.audioOutputDevice,
    wasapiExclusive:
      typeof saved?.wasapiExclusive === 'boolean'
        ? saved.wasapiExclusive
        : DEFAULT_SETTINGS.wasapiExclusive,
    loudnessMode,
    crossfadeSec:
      typeof saved?.crossfadeSec === 'number' && Number.isFinite(saved.crossfadeSec)
        ? Math.max(0, Math.min(12, saved.crossfadeSec))
        : DEFAULT_SETTINGS.crossfadeSec,
    fewerRepeats:
      typeof saved?.fewerRepeats === 'boolean'
        ? saved.fewerRepeats
        : DEFAULT_SETTINGS.fewerRepeats,
    autoplay:
      typeof saved?.autoplay === 'boolean'
        ? saved.autoplay
        : DEFAULT_SETTINGS.autoplay,
    youtubeMiniPlayerMode: normalizeYouTubeMiniPlayerMode(saved?.youtubeMiniPlayerMode),
    youtubeMiniPlayerCorner: normalizeMiniPlayerCorner(saved?.youtubeMiniPlayerCorner),
    offlineMode:
      typeof saved?.offlineMode === 'boolean'
        ? saved.offlineMode
        : DEFAULT_SETTINGS.offlineMode,
    playlistSyncIntervalMin: normalizePlaylistSyncInterval(saved?.playlistSyncIntervalMin),
    offlineAllowPreviewFallback:
      typeof saved?.offlineAllowPreviewFallback === 'boolean'
        ? saved.offlineAllowPreviewFallback
        : DEFAULT_SETTINGS.offlineAllowPreviewFallback,
    offlineQuality: saved?.offlineQuality === 'standard' ? 'standard' : 'best',
    offlineDisabledProviders:
      Array.isArray(saved?.offlineDisabledProviders)
        ? saved.offlineDisabledProviders.filter((p): p is string => typeof p === 'string').slice(0, 16)
        : [],
    offlineSourceMode: saved?.offlineSourceMode === 'manual' ? 'manual' : 'auto',
    offlineStrictMatch:
      typeof saved?.offlineStrictMatch === 'boolean'
        ? saved.offlineStrictMatch
        : DEFAULT_SETTINGS.offlineStrictMatch,
    theme: normalizeThemeMode(saved?.theme),
    glassAccent: normalizeGlassAccent(saved?.glassAccent),
    miniPlayerTheme: normalizeMiniPlayerTheme(saved?.miniPlayerTheme),
    backgroundPlayback:
      typeof saved?.backgroundPlayback === 'boolean'
        ? saved.backgroundPlayback
        : DEFAULT_SETTINGS.backgroundPlayback,
    canvasClipsEnabled:
      typeof saved?.canvasClipsEnabled === 'boolean'
        ? saved.canvasClipsEnabled
        : DEFAULT_SETTINGS.canvasClipsEnabled,
  };
}

export function createMockMusicService(): MusicService {
  return {
    async loadInitialState() {
      const saved = readPersistedState();
      const isLegacyTestTrack = (t: Track) =>
        !t ||
        !t.id ||
        t.source === 'radio' ||
        t.id.startsWith('rad-') ||
        t.id.startsWith('scan-') ||
        DEMO_SEED_TRACK_IDS.has(t.id) ||
        isDemoSeedTrack(t);

      const customTracks = Array.isArray(saved?.customTracks)
        ? saved.customTracks
            .filter((t) => !isLegacyTestTrack(t))
            .map((t) => ({
              ...t,
              // Blob URLs never survive page reloads; IndexedDB offlineCacheService re-hydrates cached entries
              blobUrl: undefined,
              offlineCached: false,
              offlineSizeBytes: undefined,
            }))
        : [];

      const mergedTracks = customTracks;

      const rawPlaylists = Array.isArray(saved?.playlists) ? saved.playlists : [];
      const playlists = rawPlaylists
        .filter((p) => p && p.id && !DEMO_SEED_PLAYLIST_IDS.has(p.id))
        .map((p) => ({
          ...p,
          trackIds: (p.trackIds ?? []).filter(
            (id) => !id.startsWith('rad-') && !id.startsWith('scan-') && !DEMO_SEED_TRACK_IDS.has(id)
          ),
        }));

      const isValidTrackId = (id: string) =>
        Boolean(id) && !id.startsWith('rad-') && !id.startsWith('scan-') && !DEMO_SEED_TRACK_IDS.has(id);

      const likedTrackIds = (Array.isArray(saved?.likedTrackIds) ? saved.likedTrackIds : []).filter(isValidTrackId);
      const recentlyPlayedIds = (Array.isArray(saved?.recentlyPlayedIds) ? saved.recentlyPlayedIds : []).filter(isValidTrackId);

      const settings = mergeSettings(saved?.settings);

      return {
        tracks: mergedTracks,
        playlists,
        likedTrackIds,
        recentlyPlayedIds,
        eq: saved?.eq ?? DEFAULT_EQ,
        volume: typeof saved?.volume === 'number' ? Math.max(0, Math.min(1, saved.volume)) : 0.72,
        smartShuffle: typeof saved?.smartShuffle === 'boolean' ? saved.smartShuffle : settings.fewerRepeats,
        repeatMode: saved?.repeatMode ?? 'off',
        settings,
      };
    },

    saveState(state: PersistedLibraryState) {
      try {
        const sanitizedCustom = state.customTracks.map(
          ({ blobUrl: _omitBlob, offlineCached: _omitOffline, offlineSizeBytes: _omitSize, ...rest }) => rest
        );
        const payload: PersistedLibraryState = {
          ...state,
          customTracks: sanitizedCustom,
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore storage quota errors in restricted sandboxes
      }
    },

    search(query: string, tracks: Track[], playlists: Playlist[]): SearchResults {
      const q = normalizeText(query);
      if (!q) {
        return { query, tracks: [], playlists: [], stations: [] };
      }

      const matchesTrack = (t: Track) =>
        normalizeText(`${t.title} ${t.artist} ${t.album} ${t.genre} ${t.source}`).includes(q);

      const matchedTracks = tracks.filter((t) => t.source !== 'radio' && matchesTrack(t));
      const matchedStations = tracks.filter((t) => t.source === 'radio' && matchesTrack(t));
      const matchedPlaylists = playlists.filter((p) =>
        normalizeText(`${p.name} ${p.description} ${p.origin}`).includes(q)
      );

      return {
        query,
        tracks: matchedTracks,
        playlists: matchedPlaylists,
        stations: matchedStations,
      };
    },

    getLyrics(_trackId: string, durationSec?: number): LyricLine[] {
      return sanitizeLyricsForDuration([], durationSec);
    },

    previewExportifyImport(playlistName: string, csvText: string, catalog: Track[]) {
      const parsed = parseExportifyCsv(csvText);
      if (parsed.error) {
        return { preview: null, error: parsed.error };
      }
      if (parsed.rows.length === 0) {
        return { preview: null, error: 'No valid tracks found in this CSV.' };
      }
      const preview = buildImportPreview(playlistName, parsed.rows, parsed.skippedRows, catalog, {
        includeExtendedSources: true,
      });
      return { preview };
    },

    materializeImport(preview: ImportPreview, existingTracks: Track[]) {
      const now = new Date().toISOString().slice(0, 10);
      const stamp = Date.now().toString(36);
      const newTracks: Track[] = [];
      const trackIds: string[] = [];
      const existingById = new Set(existingTracks.map((t) => t.id));

      const isSpotifyLink = preview.origin === 'spotify_link';

      preview.results.forEach((result, idx) => {
        if (result.matchedTrack && existingById.has(result.matchedTrack.id)) {
          trackIds.push(result.matchedTrack.id);
          return;
        }

        const newId = `imp-${stamp}-${idx}`;
        const yearMatch = result.row.releaseDate?.match(/\d{4}/);
        const unmatchedTrack: Track = {
          id: newId,
          title: result.row.trackName,
          artist: result.row.artistNames,
          album: result.row.albumName,
          durationSec: Math.round(result.row.durationMs / 1000) || 210,
          source: 'imported',
          playable: false,
          spotifyUri: result.row.trackUri,
          isrc: result.row.isrc,
          formatLabel: isSpotifyLink ? 'Spotify Link' : 'Exportify CSV',
          genre: result.row.genres?.split(',')[0]?.trim() || 'Imported',
          year: yearMatch ? Number(yearMatch[0]) : undefined,
          plays: 0,
          addedAt: now,
          artwork: {
            imageUrl: result.row.coverUrl,
            palette: ['#18181c', '#26262c', '#707070'],
            motif: (['grid', 'bars', 'prism', 'waves'] as const)[idx % 4],
            monogram: result.row.trackName.slice(0, 2).toUpperCase(),
          },
        };
        newTracks.push(unmatchedTrack);
        trackIds.push(newId);
      });

      const syncedNow = new Date().toISOString();
      const playlist: Playlist = {
        id: `pl-imp-${stamp}`,
        name: preview.playlistName,
        description: isSpotifyLink
          ? 'Imported from Spotify link'
          : 'Imported from Exportify CSV',
        trackIds,
        createdAt: now,
        updatedAt: now,
        origin: isSpotifyLink ? 'spotify_link' : 'exportify',
        sourceUrl: isSpotifyLink && preview.sourceUrl ? preview.sourceUrl : undefined,
        autoSync: Boolean(
          isSpotifyLink &&
            preview.sourceUrl &&
            (preview.sourceUrl.includes('/playlist/') || preview.sourceUrl.startsWith('spotify:playlist:'))
        ),
        lastSyncedAt: isSpotifyLink && preview.sourceUrl ? syncedNow : undefined,
        artwork: {
          imageUrl: preview.coverUrl,
          palette: ['#18080e', '#3c1423', '#d01840'],
          motif: 'rings',
          monogram: preview.playlistName.slice(0, 2).toUpperCase(),
        },
      };

      return { playlist, newTracks };
    },

    exportPlaylistCsv(playlist: Playlist, tracks: Track[]): string {
      const byId = new Map(tracks.map((t) => [t.id, t]));
      const items = playlist.trackIds
        .map((id) => byId.get(id))
        .filter((t): t is Track => Boolean(t));
      return serializeTracksToCsv(items);
    },

    findAudiusCandidates(track: Track, catalog: Track[], filterQuery = ''): Track[] {
      const streamTracks = catalog.filter(
        (t) =>
          (t.source === 'audius' ||
            t.source === 'hearthis' ||
            t.source === 'jamendo' ||
            t.source === 'archive' ||
            t.source === 'fma') &&
          t.playable
      );
      const q = normalizeText(filterQuery);
      const targetGenre = normalizeText(track.genre);
      const targetTokens = new Set(normalizeText(`${track.title} ${track.artist}`).split(' ').filter(Boolean));

      const scored = streamTracks
        .filter((candidate) => {
          if (!q) return true;
          return normalizeText(`${candidate.title} ${candidate.artist} ${candidate.album} ${candidate.genre}`).includes(q);
        })
        .map((candidate) => {
          const candTokens = normalizeText(`${candidate.title} ${candidate.artist} ${candidate.genre}`).split(' ');
          let score = 0;
          for (const tok of candTokens) {
            if (targetTokens.has(tok)) score += 3;
          }
          if (targetGenre && normalizeText(candidate.genre) === targetGenre) score += 2;
          const durDiff = Math.abs(candidate.durationSec - track.durationSec);
          if (durDiff <= 30) score += 1.5;
          else if (durDiff <= 60) score += 0.75;
          return { candidate, score };
        });

      return scored.sort((a, b) => b.score - a.score).map((item) => item.candidate);
    },

    linkUnmatchedTrack(track: Track, payload: UnmatchedLinkPayload): Track {
      if (payload.mode === 'audius') {
        const m = payload.matchedTrack;
        return {
          ...track,
          source: m.source,
          playable: true,
          matchedTrackId: m.id,
          streamUrl: m.streamUrl,
          blobUrl: m.blobUrl,
          filePath: m.filePath,
          youtubeVideoId: m.youtubeVideoId,
          isPreview: m.isPreview,
          durationSec: track.durationSec || m.durationSec,
          formatLabel: m.formatLabel,
          synthRootHz: m.synthRootHz ?? 146.83,
          artwork: m.artwork.imageUrl ? m.artwork : track.artwork.imageUrl ? track.artwork : m.artwork,
        };
      }

      return {
        ...track,
        source: 'local',
        playable: true,
        matchedTrackId: payload.matchedTrackId,
        filePath: payload.filePath,
        blobUrl: payload.blobUrl,
        formatLabel: payload.formatLabel,
        synthRootHz: track.synthRootHz ?? 138.59,
        artwork:
          track.artwork.imageUrl
            ? track.artwork
            : {
                ...track.artwork,
                palette: ['#180a10', '#3c1624', '#f06078'],
              },
      };
    },

    async scanLocalFolder(_folderPath: string): Promise<Track[]> {
      return [];
    },

    reorderQueue(queueIds: string[], fromIndex: number, toIndex: number): string[] {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= queueIds.length ||
        toIndex >= queueIds.length
      ) {
        return queueIds;
      }
      const next = [...queueIds];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    },

    getCacheStats(): CacheStats {
      return computeLocalCacheStats();
    },

    async clearDiskCache(): Promise<{ freedBytes: number; freedMb: number }> {
      const before = computeLocalCacheStats();
      musicBrainzService.clearCache();
      onlineStreamingService.clearCache();
      catalogSearchService.clearCache();
      lyricsService.clearCache();
      youtubeService.clearCache();
      deezerService.clearCache();
      spotifyImportService.clearCache();
      theAudioDbService.clearCache();
      internetArchiveService.clearCache();
      return { freedBytes: before.usedBytes, freedMb: before.usedMb };
    },
  };
}

/** Group playable non-radio catalog tracks into clean AlbumSummary cards. */
export function buildLibraryAlbums(tracks: Track[]): AlbumSummary[] {
  const map = new Map<string, AlbumSummary>();
  for (const t of tracks) {
    if (
      t.source === 'radio' ||
      t.source === 'imported' ||
      t.source === 'preview' ||
      t.source === 'deezer' ||
      t.source === 'youtube'
    ) {
      continue;
    }
    const key = `${normalizeText(t.album)}::${normalizeText(t.artist)}`;
    const existing = map.get(key);
    if (existing) {
      existing.trackCount = (existing.trackCount ?? 0) + 1;
      existing.trackIds = [...(existing.trackIds ?? []), t.id];
      if (!existing.coverUrl && t.artwork.imageUrl) existing.coverUrl = t.artwork.imageUrl;
      if (!existing.year && t.year) existing.year = t.year;
    } else {
      map.set(key, {
        id: `alb-${t.id}`,
        title: t.album,
        artist: t.artist,
        year: t.year,
        coverUrl: t.artwork.imageUrl,
        palette: t.artwork.palette,
        motif: t.artwork.motif,
        monogram: t.artwork.monogram ?? t.album.slice(0, 2).toUpperCase(),
        source: t.source === 'audius' ? 'audius' : t.source === 'jamendo' ? 'jamendo' : 'local',
        trackCount: 1,
        genre: t.genre,
        trackIds: [t.id],
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => a.title.localeCompare(b.title));
}
