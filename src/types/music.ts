export type AudioSourceType = 'local' | 'audius' | 'radio' | 'imported';

export type RepeatMode = 'off' | 'all' | 'one';

export type NavRoute =
  | { view: 'home' }
  | { view: 'explore' }
  | { view: 'library'; sourceFilter?: LibrarySourceFilter }
  | { view: 'radio' }
  | { view: 'playlist'; playlistId: string }
  | { view: 'search'; query: string };

export type LibrarySourceFilter = 'all' | 'local' | 'audius' | 'radio' | 'imported' | 'unmatched' | 'liked';

export type SortField = 'title' | 'artist' | 'album' | 'duration' | 'source' | 'plays';

export type SortDirection = 'asc' | 'desc';

export type RightPanelTab = 'lyrics' | 'queue';

export interface ArtworkVariant {
  /** Image URL when backed by a generated or user image asset */
  imageUrl?: string;
  /** Deterministic fallback palette & geometric motif for custom SVG covers */
  palette: [string, string, string];
  motif: 'rings' | 'waves' | 'grid' | 'horizon' | 'bars' | 'prism';
  monogram?: string;
}

export interface LyricLine {
  timeSec: number;
  text: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  source: AudioSourceType;
  /** True when the track is playable natively in Vesper (local, audius, live radio, or matched import) */
  playable: boolean;
  /** For imported tracks that matched a local or Audius track */
  matchedTrackId?: string;
  /** Optional Spotify track URI or ID from Exportify CSV */
  spotifyUri?: string;
  /** Optional file path or stream descriptor (ready for Tauri v2 backend) */
  filePath?: string;
  /** Browser object URL when a user loads a local audio file directly */
  blobUrl?: string;
  formatLabel: string;
  genre: string;
  year?: number;
  bpm?: number;
  energy?: number; // 0..1 used by smart shuffle
  plays: number;
  addedAt: string;
  artwork: ArtworkVariant;
  isLive?: boolean;
  listeners?: number;
  streamFrequency?: string;
  /** Base synth frequency (Hz) used by the Web Audio preview engine when no real audio blob is present */
  synthRootHz?: number;
  featuredTag?: 'Trending' | 'Premiere' | 'Lossless' | 'Staff Pick';
  liked?: boolean;
  lyricsAvailable?: boolean;
  /** Optional custom description for radio stations or hero tracks */
  subtitle?: string;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  trackIds: string[];
  createdAt: string;
  updatedAt: string;
  origin: 'curated' | 'user' | 'exportify';
  artwork: ArtworkVariant;
  pinned?: boolean;
}

export interface EQSettings {
  enabled: boolean;
  preset: 'Flat' | 'Warm' | 'Bass Boost' | 'Vocal' | 'Late Night' | 'Custom';
  bassDb: number;   // -6 to +6
  midDb: number;    // -6 to +6
  trebleDb: number; // -6 to +6
}

export interface ExportifyRow {
  trackUri?: string;
  trackName: string;
  artistNames: string;
  albumName: string;
  durationMs: number;
  releaseDate?: string;
  genres?: string;
}

export interface MatchCandidateResult {
  row: ExportifyRow;
  matchedTrack: Track | null;
  confidence: number; // 0..1
  matchReason: 'exact' | 'normalized' | 'fuzzy' | 'unmatched';
}

export interface ImportPreview {
  playlistName: string;
  totalRows: number;
  matchedCount: number;
  unmatchedCount: number;
  skippedRows: number;
  results: MatchCandidateResult[];
}

export interface SearchResults {
  query: string;
  tracks: Track[];
  playlists: Playlist[];
  stations: Track[];
}

export interface SmartShuffleSummary {
  active: boolean;
  orderedTrackIds: string[];
  note: string;
}

export interface PersistedLibraryState {
  customTracks: Track[];
  playlists: Playlist[];
  likedTrackIds: string[];
  recentlyPlayedIds: string[];
  eq: EQSettings;
  volume: number;
  smartShuffle: boolean;
  repeatMode: RepeatMode;
}
