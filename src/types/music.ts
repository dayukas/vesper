export type AudioSourceType =
  | 'local'
  | 'youtube'
  | 'audius'
  | 'hearthis'
  | 'radio'
  | 'jamendo'
  | 'openverse'
  | 'ccmixter'
  | 'archive'
  | 'fma'
  | 'deezer'
  | 'preview'
  | 'imported';

export type RepeatMode = 'off' | 'all' | 'one';

export interface ProviderStatus {
  youtube: boolean;
  jamendo: boolean;
  audius: boolean;
  hearthis?: boolean;
  internetArchive?: boolean;
  fma?: boolean;
  deezer: boolean;
  itunes?: boolean;
  musicBrainz?: boolean;
  coverArtArchive?: boolean;
  theAudioDb?: boolean;
  lrclib?: boolean;
  openverse?: boolean;
  ccmixter?: boolean;
  wikimedia?: boolean;
  phishin?: boolean;
  listenBrainz?: boolean;
}

export interface ArtistProfile {
  id?: string;
  name: string;
  thumbUrl?: string;
  bannerUrl?: string;
  fanartUrl?: string;
  logoUrl?: string;
  bio?: string;
  genre?: string;
  style?: string;
  mood?: string;
  country?: string;
  formedYear?: number;
  website?: string;
}

export interface AlbumSummary {
  id: string;
  title: string;
  artist: string;
  year?: number;
  releaseDate?: string;
  coverUrl?: string;
  palette: [string, string, string];
  motif: ArtworkVariant['motif'];
  monogram?: string;
  source: 'local' | 'audius' | 'jamendo' | 'deezer' | 'itunes' | 'musicbrainz';
  trackCount?: number;
  releaseGroupId?: string;
  releaseId?: string;
  genre?: string;
  trackIds?: string[];
}

export interface AlbumTrackItem {
  position: number;
  title: string;
  artist: string;
  durationSec: number;
  track?: Track;
}

export type NavRoute =
  | { view: 'home' }
  | { view: 'explore' }
  | { view: 'library'; sourceFilter?: LibrarySourceFilter }
  | { view: 'playlist'; playlistId: string }
  | { view: 'mix'; playlist: Playlist; tracks: Track[] }
  | { view: 'artist'; artistName: string }
  | { view: 'labs' }
  | { view: 'search'; query: string }
  | { view: 'settings' }
  | { view: 'owner' };

export type DiskCacheLimitMb = 500 | 1024 | 2048;

export type YouTubeMiniPlayerMode = 'audio' | 'compact' | 'expanded';

export type MiniPlayerCorner = 'bottom-right' | 'bottom-left';

export type LoudnessMode = 'off' | 'quiet' | 'normal' | 'loud';

export type OfflineQualityPreference = 'best' | 'standard';

export type OfflineSourceSelectionMode = 'auto' | 'manual';

export type ThemeMode =
  | 'obsidian'
  | 'black'
  | 'glassy'
  | 'midnight'
  | 'forest'
  | 'sunset'
  | 'graphite';

export type GlassAccentId = 'ice' | 'rose' | 'violet' | 'emerald' | 'amber';

export type MiniPlayerThemeId =
  | 'clear'
  | 'glass'
  | 'frosted'
  | 'tinted'
  | 'ambient'
  | 'minimal'
  | 'obsidian';

export interface AppSettings {
  localFolders: string[];
  diskCacheLimitMb: DiskCacheLimitMb;
  audioOutputDevice: string;
  wasapiExclusive: boolean;
  loudnessMode: LoudnessMode;
  crossfadeSec: number;
  fewerRepeats: boolean;
  autoplay: boolean;
  youtubeMiniPlayerMode: YouTubeMiniPlayerMode;
  youtubeMiniPlayerCorner: MiniPlayerCorner;
  offlineMode: boolean;
  playlistSyncIntervalMin: 0 | 15 | 30 | 60;
  offlineAllowPreviewFallback?: boolean;
  offlineQuality?: OfflineQualityPreference;
  offlineDisabledProviders?: string[];
  offlineSourceMode?: OfflineSourceSelectionMode;
  offlineStrictMatch?: boolean;
  theme?: ThemeMode;
  glassAccent?: GlassAccentId;
  miniPlayerTheme?: MiniPlayerThemeId;
  backgroundPlayback?: boolean;
  canvasClipsEnabled?: boolean;
}

export type UnmatchedLinkPayload =
  | {
      mode: 'local';
      filePath: string;
      formatLabel: string;
      blobUrl?: string;
      matchedTrackId?: string;
    }
  | {
      mode: 'audius';
      matchedTrack: Track;
    };

export type LibrarySourceFilter =
  | 'all'
  | 'recent'
  | 'youtube'
  | 'audius'
  | 'hearthis'
  | 'jamendo'
  | 'openverse'
  | 'ccmixter'
  | 'archive'
  | 'fma'
  | 'deezer'
  | 'preview'
  | 'local'
  | 'imported'
  | 'unmatched'
  | 'liked'
  | 'offline';

export type SortField = 'title' | 'artist' | 'duration' | 'source' | 'plays';

export type SortDirection = 'asc' | 'desc';

export type RightPanelTab = 'now_playing' | 'lyrics' | 'queue';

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
  /** True when the track is playable natively in Vesper (local, youtube, audius, jamendo, deezer preview, live radio, or matched import) */
  playable: boolean;
  /** Official YouTube video ID when streamed via the YouTube IFrame Player API */
  youtubeVideoId?: string;
  /** For imported tracks that matched a local, YouTube, Audius, or Jamendo track */
  matchedTrackId?: string;
  /** Optional Spotify track URI or ID from Exportify CSV */
  spotifyUri?: string;
  /** Optional International Standard Recording Code (ISRC) for exact cross-source matching */
  isrc?: string;
  /** Optional file path or stream descriptor (ready for Tauri v2 backend) */
  filePath?: string;
  /** Direct HTTP(S) audio stream URL (Audius, Jamendo proxy, Deezer preview, Radio Browser) */
  streamUrl?: string;
  /** Browser object URL when a user loads a local audio file directly */
  blobUrl?: string;
  formatLabel: string;
  genre: string;
  country?: string;
  tags?: string[];
  year?: number;
  releaseDate?: string;
  bpm?: number;
  energy?: number; // 0..1 used by smart shuffle
  plays: number;
  addedAt: string;
  artwork: ArtworkVariant;
  isLive?: boolean;
  /** True when audio stream is an official 30-second song preview */
  isPreview?: boolean;
  /** Original full song duration in seconds when durationSec reflects a 30s preview */
  fullDurationSec?: number;
  listeners?: number;
  streamFrequency?: string;
  /** Base synth frequency (Hz) used by the Web Audio preview engine when no real audio blob or stream is present */
  synthRootHz?: number;
  featuredTag?: 'Trending' | 'Premiere' | 'Lossless' | 'Staff Pick';
  liked?: boolean;
  lyricsAvailable?: boolean;
  /** Optional custom description for radio stations or hero tracks */
  subtitle?: string;
  /** Optional MusicBrainz IDs for album metadata linking */
  releaseGroupId?: string;
  mbid?: string;
  /** True when the track audio is cached locally in IndexedDB for offline playback */
  offlineCached?: boolean;
  /** Size in bytes of the offline cached audio asset */
  offlineSizeBytes?: number;
  /** True when the cached offline audio is a 30s official preview fallback while the primary track is full length */
  offlineIsPreview?: boolean;
  /** ISO timestamp when the track was saved to offline storage */
  offlineSavedAt?: string;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  trackIds: string[];
  createdAt: string;
  updatedAt: string;
  origin: 'curated' | 'user' | 'exportify' | 'spotify_link';
  artwork: ArtworkVariant;
  useAutoCollage?: boolean;
  pinned?: boolean;
  sourceUrl?: string;
  autoSync?: boolean;
  lastSyncedAt?: string;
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
  isrc?: string;
  trackName: string;
  artistNames: string;
  albumName: string;
  durationMs: number;
  releaseDate?: string;
  genres?: string;
  coverUrl?: string;
}

export interface MatchCandidateResult {
  row: ExportifyRow;
  matchedTrack: Track | null;
  confidence: number; // 0..1
  matchReason: 'isrc' | 'exact' | 'normalized' | 'fuzzy' | 'unmatched';
}

export interface CacheStats {
  entries: number;
  usedBytes: number;
  usedMb: number;
  activeBuckets: number;
  totalBuckets: number;
}

export interface ImportPreview {
  playlistName: string;
  totalRows: number;
  matchedCount: number;
  unmatchedCount: number;
  skippedRows: number;
  results: MatchCandidateResult[];
  origin?: 'exportify' | 'spotify_link';
  coverUrl?: string;
  sourceUrl?: string;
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
  settings: AppSettings;
}
