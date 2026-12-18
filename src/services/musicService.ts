import type {
  EQSettings,
  ImportPreview,
  LyricLine,
  PersistedLibraryState,
  Playlist,
  RepeatMode,
  SearchResults,
  Track,
} from '../types/music';
import { SEED_LIKED_IDS, SEED_LYRICS, SEED_PLAYLISTS, SEED_RECENT_IDS, SEED_TRACKS } from '../data/mockCatalog';
import { parseExportifyCsv } from '../utils/exportifyParser';
import { buildImportPreview } from '../utils/trackMatcher';
import { normalizeText } from '../utils/formatters';

const STORAGE_KEY = 'vesper_library_state_v1';

export const DEFAULT_EQ: EQSettings = {
  enabled: true,
  preset: 'Warm',
  bassDb: 2,
  midDb: 0,
  trebleDb: 1.5,
};

/**
 * Clean service contract designed to swap 1:1 with Tauri v2 `invoke(...)` commands
 * backed by a Rust library indexer, SQLite cache, and Audius/radio HTTP client.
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
  }>;
  saveState(state: PersistedLibraryState): void;
  search(query: string, tracks: Track[], playlists: Playlist[]): SearchResults;
  getLyrics(trackId: string): LyricLine[];
  previewExportifyImport(playlistName: string, csvText: string, catalog: Track[]): {
    preview: ImportPreview | null;
    error?: string;
  };
  materializeImport(
    preview: ImportPreview,
    existingTracks: Track[]
  ): { playlist: Playlist; newTracks: Track[] };
  exportPlaylistCsv(playlist: Playlist, tracks: Track[]): string;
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

export function createMockMusicService(): MusicService {
  return {
    async loadInitialState() {
      const saved = readPersistedState();
      const customTracks = Array.isArray(saved?.customTracks)
        ? saved.customTracks.map((t) => ({
            ...t,
            // Blob URLs never survive page reloads
            blobUrl: undefined,
          }))
        : [];

      const seedIds = new Set(SEED_TRACKS.map((t) => t.id));
      const mergedTracks = [
        ...SEED_TRACKS,
        ...customTracks.filter((t) => t && t.id && !seedIds.has(t.id)),
      ];

      const playlists = Array.isArray(saved?.playlists) && saved.playlists.length > 0
        ? saved.playlists
        : SEED_PLAYLISTS;

      const likedTrackIds = Array.isArray(saved?.likedTrackIds)
        ? saved.likedTrackIds
        : SEED_LIKED_IDS;

      const recentlyPlayedIds = Array.isArray(saved?.recentlyPlayedIds)
        ? saved.recentlyPlayedIds
        : SEED_RECENT_IDS;

      return {
        tracks: mergedTracks,
        playlists,
        likedTrackIds,
        recentlyPlayedIds,
        eq: saved?.eq ?? DEFAULT_EQ,
        volume: typeof saved?.volume === 'number' ? Math.max(0, Math.min(1, saved.volume)) : 0.72,
        smartShuffle: typeof saved?.smartShuffle === 'boolean' ? saved.smartShuffle : true,
        repeatMode: saved?.repeatMode ?? 'off',
      };
    },

    saveState(state: PersistedLibraryState) {
      try {
        const sanitizedCustom = state.customTracks.map(({ blobUrl: _omit, ...rest }) => rest);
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

    getLyrics(trackId: string): LyricLine[] {
      return SEED_LYRICS[trackId] ?? [];
    },

    previewExportifyImport(playlistName: string, csvText: string, catalog: Track[]) {
      const parsed = parseExportifyCsv(csvText);
      if (parsed.error) {
        return { preview: null, error: parsed.error };
      }
      if (parsed.rows.length === 0) {
        return { preview: null, error: 'No valid tracks found in this CSV.' };
      }
      const preview = buildImportPreview(playlistName, parsed.rows, parsed.skippedRows, catalog);
      return { preview };
    },

    materializeImport(preview: ImportPreview, existingTracks: Track[]) {
      const now = new Date().toISOString().slice(0, 10);
      const stamp = Date.now().toString(36);
      const newTracks: Track[] = [];
      const trackIds: string[] = [];
      const existingById = new Set(existingTracks.map((t) => t.id));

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
          formatLabel: 'Exportify CSV',
          genre: result.row.genres?.split(',')[0]?.trim() || 'Imported',
          year: yearMatch ? Number(yearMatch[0]) : undefined,
          plays: 0,
          addedAt: now,
          artwork: {
            palette: ['#18181c', '#26262c', '#707070'],
            motif: (['grid', 'bars', 'prism', 'waves'] as const)[idx % 4],
            monogram: result.row.trackName.slice(0, 2).toUpperCase(),
          },
        };
        newTracks.push(unmatchedTrack);
        trackIds.push(newId);
      });

      const playlist: Playlist = {
        id: `pl-imp-${stamp}`,
        name: preview.playlistName,
        description: `Imported from Exportify CSV on ${now} (${preview.matchedCount} matched, ${preview.unmatchedCount} unmatched).`,
        trackIds,
        createdAt: now,
        updatedAt: now,
        origin: 'exportify',
        artwork: {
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

      const escape = (val: string) => `"${val.replace(/"/g, '""')}"`;
      const header = 'Track URI,Track Name,Artist Name(s),Album Name,Duration (ms),Release Date,Genres';
      const rows = items.map((t) =>
        [
          escape(t.spotifyUri ?? ''),
          escape(t.title),
          escape(t.artist),
          escape(t.album),
          String(Math.round((t.durationSec || 0) * 1000)),
          escape(t.year ? String(t.year) : ''),
          escape(t.genre),
        ].join(',')
      );
      return [header, ...rows].join('\n');
    },
  };
}
