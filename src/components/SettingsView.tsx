import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowDownToLine,
  Ban,
  Check,
  Download,
  Folder,
  FolderPlus,
  Globe,
  LayoutTemplate,
  Loader2,
  LogIn,
  LogOut,
  Maximize2,
  Palette,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Sliders,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  CacheStats,
  DiskCacheLimitMb,
  GlassAccentId,
  MiniPlayerCorner,
  MiniPlayerThemeId,
  ProviderStatus,
  ThemeMode,
  Track,
  YouTubeMiniPlayerMode,
} from '../types/music';
import { AUDIO_OUTPUT_DEVICES } from '../services/musicService';
import { formatCacheSize } from '../utils/cacheSharding';
import type { CloudUserInfo } from '../utils/cloudSync';
import { formatBytes, OFFLINE_PROVIDER_OPTIONS } from '../utils/offline';
import type {
  DiscordDisplayMode,
  DiscordPauseBehavior,
} from '../utils/desktopShell';
import type { DesktopUpdateState } from '../utils/desktopUpdater';
import type { BlockedTrackEntry, ShuffleMode, StartScreen } from '../utils/playbackTools';
import { formatUserHandle } from '../utils/userProfile';
import { PWAInstallButton } from './PWAInstallButton';
import { UserAvatar } from './UserAvatar';
import {
  DEFAULT_GLASS_ACCENT,
  DEFAULT_MINI_PLAYER_THEME,
  DEFAULT_THEME_MODE,
} from '../utils/theme';
import {
  createSavedPreset,
  DEFAULT_CUSTOMIZATION,
  deleteSavedPreset,
  duplicateSavedPreset,
  loadActivePresetId,
  loadSavedPresets,
  renameSavedPreset,
  saveActivePresetId,
  saveUserPresets,
  updateSavedPreset,
  type SavedUserPreset,
  type UiCustomization,
  type WorkspacePreset,
} from '../utils/customization';
import { AppearanceSettings } from './AppearanceSettings';
import { AdvancedLayoutEditor } from './AdvancedLayoutEditor';
import { VersionSwitcherBar } from './VersionSwitcherBar';
import {
  matchesSettingsQuery,
  SETTINGS_QUICK_SEARCH_SUGGESTIONS,
  summarizeSettingsSearchCategories,
  type SettingsSearchCategoryId,
} from '../utils/settingsSearch';

export type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'advanced'
  | 'library'
  | 'playback'
  | 'sources'
  | 'privacy';

type PrimarySectionId = Exclude<SettingsSectionId, 'advanced'>;
type AppearanceSubTab = 'look' | 'layout';

interface SettingsViewProps {
  settings: AppSettings;
  cacheStats: CacheStats;
  providerStatus: ProviderStatus;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenAddLocal?: () => void;
  onScanFolder: (folderPath: string) => void;
  onClearCache: () => void;
  onExportBackup?: () => void;
  onImportBackup?: (jsonText: string) => void;
  shuffleMode?: ShuffleMode;
  onSetShuffleMode?: (mode: ShuffleMode) => void;
  startScreen?: StartScreen;
  onSetStartScreen?: (screen: StartScreen) => void;
  blockedTracks?: BlockedTrackEntry[];
  onUnblockTrack?: (trackId: string) => void;
  onClearBlockedTracks?: () => void;
  blockedArtists?: string[];
  onUnblockArtist?: (artist: string) => void;
  onClearBlockedArtists?: () => void;
  user?: CloudUserInfo | null;
  authBusy?: boolean;
  cloudSyncing?: boolean;
  lastCloudSyncedAt?: string | null;
  onSignIn?: () => void;
  onSignOut?: () => void;
  onSyncNow?: () => void;
  isOnline?: boolean;
  offlineTracks?: Track[];
  offlineTotalBytes?: number;
  onDownloadTrackFile?: (track: Track) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onClearOfflineTracks?: () => void;
  isDesktopRuntime?: boolean;
  closeToTray?: boolean;
  onToggleCloseToTray?: (enabled: boolean) => void;
  discordRpcEnabled?: boolean;
  onToggleDiscordRpc?: (enabled: boolean) => void;
  discordDisplayMode?: DiscordDisplayMode;
  onChangeDiscordDisplayMode?: (mode: DiscordDisplayMode) => void;
  discordPauseBehavior?: DiscordPauseBehavior;
  onChangeDiscordPauseBehavior?: (behavior: DiscordPauseBehavior) => void;
  listenAlongHosting?: {
    sessionId: string;
    listenerCount: number;
    inviteUrl: string;
  } | null;
  listenAlongStatusMessage?: string | null;
  listenAlongBusy?: boolean;
  onStartListenAlongHost?: () => void;
  onStopListenAlongHost?: () => void;
  onCopyListenAlongLink?: () => void;
  onEditProfile?: () => void;
  desktopUpdateState?: DesktopUpdateState;
  onCheckForDesktopUpdates?: () => void;
  onInstallDesktopUpdate?: () => void;
  requestedSection?: { section: SettingsSectionId; nonce: number } | null;
  customization?: UiCustomization;
  ambientRgb?: string;
  currentTrack?: Track | null;
  isPlaying?: boolean;
  onClose?: () => void;
  onUpdateCustomization?: (patch: Partial<UiCustomization>) => void;
  onUpdateMiniPlayerStyle?: (patch: Partial<UiCustomization['miniPlayer']>) => void;
  onApplyPreset?: (preset: WorkspacePreset) => void;
  onImportPreset?: (payload: {
    theme?: ThemeMode;
    glassAccent?: GlassAccentId;
    miniPlayerTheme?: MiniPlayerThemeId;
    customization: UiCustomization;
    label?: string;
  }) => void;
  onResetAppearance?: () => void;
  onResetAllCustomization?: () => void;
}

const CACHE_LIMIT_OPTIONS: Array<{ value: DiskCacheLimitMb; label: string }> = [
  { value: 500, label: '500 MB' },
  { value: 1024, label: '1 GB' },
  { value: 2048, label: '2 GB' },
];

const MINI_PLAYER_MODE_OPTIONS: Array<{ value: YouTubeMiniPlayerMode; label: string }> = [
  { value: 'audio', label: 'Audio Only' },
  { value: 'compact', label: 'Compact' },
  { value: 'expanded', label: 'Expanded' },
];

const MINI_PLAYER_CORNER_OPTIONS: Array<{ value: MiniPlayerCorner; label: string }> = [
  { value: 'bottom-left', label: 'Bottom Left' },
  { value: 'bottom-right', label: 'Bottom Right' },
];

const SHORTCUTS: Array<{ keys: string; label: string }> = [
  { keys: 'Space', label: 'Play / Pause' },
  { keys: '← / →', label: 'Seek 5s' },
  { keys: 'Shift + ← / →', label: 'Previous / Next' },
  { keys: 'M', label: 'Mute' },
  { keys: 'L', label: 'Lyrics' },
  { keys: 'Q', label: 'Queue' },
  { keys: '⌘K', label: 'Search' },
];

const NAV_GROUPS: Array<{
  heading: string;
  items: Array<{
    id: PrimarySectionId;
    label: string;
    icon: typeof Palette;
  }>;
}> = [
  {
    heading: 'Preferences',
    items: [
      { id: 'general', label: 'General', icon: Sliders },
      { id: 'appearance', label: 'Appearance', icon: Palette },
    ],
  },
  {
    heading: 'Library & Audio',
    items: [
      { id: 'library', label: 'Library & Storage', icon: Folder },
      { id: 'playback', label: 'Playback', icon: Volume2 },
    ],
  },
  {
    heading: 'System',
    items: [
      { id: 'sources', label: 'Sources', icon: Globe },
      { id: 'privacy', label: 'Hidden & Blocked', icon: Ban },
    ],
  },
];

const SECTION_META: Record<PrimarySectionId, { title: string; subtitle: string }> = {
  general: {
    title: 'General',
    subtitle: 'Configure your interface layout, account sync, and desktop behavior.',
  },
  appearance: {
    title: 'Appearance',
    subtitle: 'Customize themes, mini player styling, layout placement, and workspace presets.',
  },
  library: {
    title: 'Library & Storage',
    subtitle: 'Manage local audio files, offline downloads, disk cache, and backups.',
  },
  playback: {
    title: 'Playback',
    subtitle: 'Tune audio output, crossfade transitions, smart shuffle, and video playback.',
  },
  sources: {
    title: 'Sources',
    subtitle: 'Review built-in music catalogs, metadata providers, and keyboard shortcuts.',
  },
  privacy: {
    title: 'Hidden & Blocked',
    subtitle: 'Manage songs and artists hidden from recommendations and autoplay.',
  },
};

function ToggleSwitch({
  checked,
  onChange,
  ariaLabel,
  testId,
}: {
  checked: boolean;
  onChange: () => void;
  ariaLabel: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      data-testid={testId}
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F06078]/60 ${
        checked ? 'bg-[#D01840]' : 'bg-white/[0.14]'
      }`}
    >
      <span
        className={`inline-block h-4.5 w-4.5 transform rounded-full bg-[#FCFCFC] transition-transform duration-150 ${
          checked ? 'translate-x-[22px]' : 'translate-x-[3px]'
        }`}
      />
    </button>
  );
}

function SegmentedRadio<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  mono = false,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (next: T) => void;
  ariaLabel: string;
  mono?: boolean;
}) {
  return (
    <div
      className="inline-flex shrink-0 flex-wrap items-center rounded-full border border-white/[0.08] bg-white/[0.03] p-0.5"
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={`cursor-pointer rounded-full px-3 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
              mono ? 'font-mono tabular-nums' : ''
            } ${
              active
                ? 'bg-white/[0.14] text-[#FCFCFC]'
                : 'text-[#9696a4] hover:text-[#FCFCFC]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function SectionGroup({
  id,
  headingId,
  title,
  headerAction,
  children,
}: {
  id?: string;
  headingId: string;
  title: string;
  headerAction?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={headingId}>
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <h2
          id={headingId}
          className="text-[13.5px] font-semibold tracking-tight text-[#FCFCFC]"
        >
          {title}
        </h2>
        {headerAction && <div className="shrink-0">{headerAction}</div>}
      </div>
      <div className="vesper-settings-card overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d0d11]/90 divide-y divide-white/[0.06]">
        {children}
      </div>
    </section>
  );
}

function SettingRow({
  title,
  description,
  control,
  align = 'center',
}: {
  title: string;
  description?: string;
  control: ReactNode;
  align?: 'center' | 'start';
}) {
  return (
    <div
      className={`flex flex-wrap justify-between gap-x-6 gap-y-3 px-4 py-3.5 sm:flex-nowrap ${
        align === 'center' ? 'items-center' : 'items-start'
      }`}
    >
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-medium text-[#FCFCFC]">{title}</p>
        {description && (
          <p className="mt-0.5 text-[12px] leading-relaxed text-[#9696a4]">{description}</p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">{control}</div>
    </div>
  );
}

export function SettingsView({
  settings,
  cacheStats,
  providerStatus,
  onUpdateSettings,
  onOpenAddLocal,
  onScanFolder,
  onClearCache,
  onExportBackup,
  onImportBackup,
  shuffleMode = 'smart',
  onSetShuffleMode,
  startScreen = 'home',
  onSetStartScreen,
  blockedTracks = [],
  onUnblockTrack,
  onClearBlockedTracks,
  blockedArtists = [],
  onUnblockArtist,
  onClearBlockedArtists,
  user = null,
  authBusy = false,
  cloudSyncing = false,
  lastCloudSyncedAt = null,
  onSignIn,
  onSignOut,
  onSyncNow,
  isOnline = true,
  offlineTracks = [],
  offlineTotalBytes = 0,
  onDownloadTrackFile,
  onRemoveOfflineTrack,
  onClearOfflineTracks,
  isDesktopRuntime = false,
  closeToTray = true,
  onToggleCloseToTray,
  discordRpcEnabled = true,
  onToggleDiscordRpc,
  discordDisplayMode = 'track',
  onChangeDiscordDisplayMode,
  discordPauseBehavior = 'clear',
  onChangeDiscordPauseBehavior,
  listenAlongHosting = null,
  listenAlongStatusMessage = null,
  listenAlongBusy = false,
  onStartListenAlongHost,
  onStopListenAlongHost,
  onCopyListenAlongLink,
  onEditProfile,
  desktopUpdateState,
  onCheckForDesktopUpdates,
  onInstallDesktopUpdate,
  requestedSection = null,
  customization = DEFAULT_CUSTOMIZATION,
  ambientRgb,
  currentTrack = null,
  isPlaying = false,
  onClose,
  onUpdateCustomization,
  onUpdateMiniPlayerStyle,
  onApplyPreset,
  onImportPreset,
  onResetAppearance,
  onResetAllCustomization,
}: SettingsViewProps) {
  const [activeSection, setActiveSection] = useState<PrimarySectionId>(() =>
    requestedSection?.section === 'advanced' ? 'appearance' : requestedSection?.section ?? 'general'
  );
  const [appearanceSubTab, setAppearanceSubTab] = useState<AppearanceSubTab>(() =>
    requestedSection?.section === 'advanced' ? 'layout' : 'look'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCategoryFilter, setSearchCategoryFilter] = useState<
    'all' | SettingsSearchCategoryId
  >('all');
  const [newFolderPath, setNewFolderPath] = useState('');
  const [folderError, setFolderError] = useState<string | null>(null);
  const backupFileRef = useRef<HTMLInputElement>(null);
  const [savedPresets, setSavedPresets] = useState<SavedUserPreset[]>(() => loadSavedPresets());
  const [activePresetId, setActivePresetId] = useState<string | null>(() => {
    const presets = loadSavedPresets();
    const rawId = loadActivePresetId();
    return rawId && presets.some((p) => p.id === rawId) ? rawId : null;
  });

  useEffect(() => {
    setSearchCategoryFilter('all');
  }, [searchQuery]);

  const activeThemeForVersions = settings.theme ?? DEFAULT_THEME_MODE;
  const activeGlassForVersions = settings.glassAccent ?? DEFAULT_GLASS_ACCENT;
  const activeMiniForVersions = settings.miniPlayerTheme ?? DEFAULT_MINI_PLAYER_THEME;

  const clearActivePresetSelection = () => {
    setActivePresetId(null);
    saveActivePresetId(null);
  };

  const handleSaveNewVersion = (name: string) => {
    const created = createSavedPreset(name, {
      theme: activeThemeForVersions,
      glassAccent: activeGlassForVersions,
      miniPlayerTheme: activeMiniForVersions,
      customization,
    });
    const nextList = [created, ...savedPresets].slice(0, 12);
    setSavedPresets(nextList);
    setActivePresetId(created.id);
    saveUserPresets(nextList);
    saveActivePresetId(created.id);
  };

  const handleUpdateActiveVersion = (id?: string) => {
    const targetId = id ?? activePresetId;
    if (!targetId) return;
    const nextList = updateSavedPreset(savedPresets, targetId, {
      theme: activeThemeForVersions,
      glassAccent: activeGlassForVersions,
      miniPlayerTheme: activeMiniForVersions,
      customization,
    });
    setSavedPresets(nextList);
    saveUserPresets(nextList);
  };

  const handleApplyVersion = (preset: SavedUserPreset) => {
    setActivePresetId(preset.id);
    saveActivePresetId(preset.id);
    onImportPreset?.({
      theme: preset.theme,
      glassAccent: preset.glassAccent,
      miniPlayerTheme: preset.miniPlayerTheme,
      customization: preset.customization,
      label: preset.name,
    });
  };

  const handleRenameVersion = (id: string, nextName: string) => {
    const nextList = renameSavedPreset(savedPresets, id, nextName);
    setSavedPresets(nextList);
    saveUserPresets(nextList);
  };

  const handleDuplicateVersion = (id: string) => {
    const { presets: nextList, created } = duplicateSavedPreset(savedPresets, id);
    setSavedPresets(nextList);
    saveUserPresets(nextList);
    if (created) {
      setActivePresetId(created.id);
      saveActivePresetId(created.id);
    }
  };

  const handleDeleteVersion = (id: string) => {
    const nextList = deleteSavedPreset(savedPresets, id);
    setSavedPresets(nextList);
    saveUserPresets(nextList);
    if (activePresetId === id) {
      clearActivePresetSelection();
    }
  };

  useEffect(() => {
    if (!requestedSection) return;
    if (requestedSection.section === 'advanced') {
      setActiveSection('appearance');
      setAppearanceSubTab('layout');
    } else {
      setActiveSection(requestedSection.section);
      if (requestedSection.section === 'appearance') {
        setAppearanceSubTab('look');
      }
    }
    setSearchQuery('');
  }, [requestedSection?.nonce, requestedSection?.section]);

  const query = searchQuery.trim();
  const isSearching = query.length > 0;

  const visibleNavGroups = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) => !(item.id === 'privacy' && !onUnblockTrack)),
      })).filter((group) => group.items.length > 0),
    [onUnblockTrack]
  );

  const flatVisibleItems = useMemo(
    () => visibleNavGroups.flatMap((g) => g.items),
    [visibleNavGroups]
  );

  useEffect(() => {
    if (!flatVisibleItems.some((item) => item.id === activeSection)) {
      setActiveSection('general');
    }
  }, [activeSection, flatVisibleItems]);

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportBackup) return;
    const text = await file.text();
    onImportBackup(text);
  };

  const handleAddFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderPath.trim();
    if (!trimmed) {
      setFolderError('Enter a folder path to watch (e.g., ~/Music/HiRes).');
      return;
    }
    if (settings.localFolders.includes(trimmed)) {
      setFolderError('That folder is already in your watch list.');
      return;
    }
    setFolderError(null);
    onUpdateSettings({ localFolders: [...settings.localFolders, trimmed] });
    setNewFolderPath('');
  };

  const handleRemoveFolder = (folder: string) => {
    onUpdateSettings({
      localFolders: settings.localFolders.filter((f) => f !== folder),
    });
  };

  const cachePct = Math.min(
    100,
    cacheStats.usedBytes === 0
      ? 0
      : Math.max(1, Math.round((cacheStats.usedMb / settings.diskCacheLimitMb) * 100))
  );

  const activeTheme = settings.theme ?? DEFAULT_THEME_MODE;
  const activeGlassAccent = settings.glassAccent ?? DEFAULT_GLASS_ACCENT;
  const activeMiniPlayerTheme = settings.miniPlayerTheme ?? DEFAULT_MINI_PLAYER_THEME;
  const blockedCount = blockedTracks.length + blockedArtists.length;

  const providers = useMemo(
    () => [
      {
        name: 'YouTube Music',
        role: 'Main · Full',
        desc: 'Official mainstream full-song streaming via the YouTube IFrame Player API.',
        active: providerStatus.youtube,
        status: providerStatus.youtube ? 'Active' : 'Server key pending',
      },
      {
        name: 'Audius v1',
        role: 'Free · Full',
        desc: 'Keyless direct 320 kbps independent streams, search, and trending playlists.',
        active: providerStatus.audius,
        status: 'Ready',
      },
      {
        name: 'Jamendo v3',
        role: 'Fallback 1 · Full',
        desc: 'Creative Commons MP3 catalog via server proxy — live stream only, no disk cache.',
        active: providerStatus.jamendo,
        status: providerStatus.jamendo ? 'Active' : 'Server key pending',
      },
      {
        name: 'Internet Archive',
        role: 'Fallback 2 · Full',
        desc: 'Free public concerts and audio archives (MP3 / OGG / FLAC).',
        active: providerStatus.internetArchive !== false,
        status: 'Ready',
      },
      {
        name: 'Deezer Public',
        role: 'Fallback 3 · 30s',
        desc: 'Server-proxied charts, 1000px covers, and 30s previews.',
        active: providerStatus.deezer,
        status: 'Ready',
      },
      {
        name: 'iTunes Search',
        role: 'Fallback 4 · 30s',
        desc: 'Fast studio artwork lookup and 30s official track previews.',
        active: providerStatus.itunes !== false,
        status: 'Ready',
      },
      {
        name: 'MusicBrainz & Cover Art',
        role: 'Catalog & Covers',
        desc: 'Canonical release metadata and high-res Cover Art Archive lookups.',
        active: providerStatus.musicBrainz !== false && providerStatus.coverArtArchive !== false,
        status: 'Ready',
      },
      {
        name: 'TheAudioDB v1',
        role: 'Artist Bio & Art',
        desc: 'Artist photos, banners, logos, genres, and biographies (cached 24h).',
        active: providerStatus.theAudioDb !== false,
        status: 'Ready',
      },
      {
        name: 'Openverse Audio',
        role: 'CC Music · Full',
        desc: 'Keyless search across 5.2M+ Creative Commons and public-domain tracks.',
        active: providerStatus.openverse !== false,
        status: 'Ready',
      },
      {
        name: 'ccMixter',
        role: 'CC MP3s · Full',
        desc: 'Full-length Creative Commons songs, remixes, and instrumentals.',
        active: providerStatus.ccmixter !== false,
        status: 'Ready',
      },
      {
        name: 'ListenBrainz',
        role: 'Fresh Releases',
        desc: 'Keyless discovery feed of fresh releases paired with Cover Art Archive.',
        active: providerStatus.listenBrainz !== false,
        status: 'Ready',
      },
      {
        name: 'LRCLIB',
        role: 'Synced Lyrics',
        desc: 'Exact timestamped lyrics lookup with validated search fallback.',
        active: providerStatus.lrclib !== false,
        status: 'Ready',
      },
    ],
    [providerStatus]
  );

  // Match visibility helpers (when searching, show matching sections across all tabs)
  const rawMatchCard = (section: PrimarySectionId, keywords: string) =>
    isSearching ? matchesSettingsQuery(query, keywords) : activeSection === section;

  const rawGeneralLayoutCard = isSearching
    ? Boolean(onUpdateCustomization) &&
      matchesSettingsQuery(
        query,
        'interface layout standard studio focus listening sidebar distraction free workspace style'
      )
    : activeSection === 'general' && Boolean(onUpdateCustomization);
  const rawAccountCard = rawMatchCard(
    'general',
    'account cloud sync google sign in sign out firebase profile pwa install backup cross device'
  );
  const rawDesktopTrayCard =
    isDesktopRuntime &&
    (Boolean(onToggleCloseToTray) || Boolean(onToggleDiscordRpc)) &&
    rawMatchCard(
      'general',
      'desktop close system tray background windows quit discord rich presence activity status profile listening paused timer logo'
    );
  const rawDesktopUpdatesCard =
    isDesktopRuntime &&
    Boolean(desktopUpdateState) &&
    rawMatchCard('general', 'desktop updates version release github check install');

  const rawVersionsSearchBar =
    isSearching &&
    matchesSettingsQuery(
      query,
      'version versions save my version preset custom look switch update revert'
    );
  const rawAppearanceThemesCard = isSearching
    ? matchesSettingsQuery(
        query,
        'appearance theme obsidian pure black oled amoled glassy liquid glass midnight forest velvet pine sunset ember dusk graphite accent color custom hex match cover artwork'
      )
    : activeSection === 'appearance' && appearanceSubTab === 'look';
  const rawAppearanceMiniCard = isSearching
    ? matchesSettingsQuery(
        query,
        'mini player studio theme clear glass frosted tinted ambient minimal obsidian opacity blur lyrics text size alignment glow border'
      )
    : activeSection === 'appearance' && appearanceSubTab === 'look';
  const rawAppearanceSurfaceCard = isSearching
    ? matchesSettingsQuery(
        query,
        'typography font size scale modern editorial system mono corner radius sharp rounded soft pill surface depth flat layered elevated album artwork blur glow reduce animations motion canvas clips video looping now playing'
      )
    : activeSection === 'appearance' && appearanceSubTab === 'look';

  const rawAdvancedLayoutCard = isSearching
    ? matchesSettingsQuery(
        query,
        'advanced layout editor drag drop move place blueprint inspector home canvas cards per row columns grid sidebar left right icon rail width player bar bottom floating top compact full track center deck right edge progress inline top bar search align below hidden right panel queue spacing density comfortable spacious content width focus classic undo redo'
      )
    : activeSection === 'appearance' && appearanceSubTab === 'layout';
  const rawAdvancedHomeCard = isSearching
    ? matchesSettingsQuery(
        query,
        'home page builder sections drag reorder hide show shelves spotlight recent made for community mixes stations trending moods artists'
      )
    : activeSection === 'appearance' && appearanceSubTab === 'layout';
  const rawAdvancedElementsCard = isSearching
    ? matchesSettingsQuery(
        query,
        'interface elements hide show sidebar playlists history arrows party button offline album cover like share shuffle repeat lyrics queue mini player tools equalizer eq volume'
      )
    : activeSection === 'appearance' && appearanceSubTab === 'layout';
  const rawAdvancedPresetsCard = isSearching
    ? matchesSettingsQuery(
        query,
        'workspace presets saved layouts version versions my version save duplicate rename overwrite custom minimal focus studio console wide cinema oled stealth export import json backup share reset'
      )
    : activeSection === 'appearance' && appearanceSubTab === 'layout';

  const rawLocalFilesCard = rawMatchCard(
    'library',
    'add local audio files import mp3 flac wav m4a alac ogg folders watch directory scan path'
  );
  const rawOfflineCard = rawMatchCard(
    'library',
    'offline mode saved downloaded music airplane storage bytes clear remove save file quality strict match preview providers source picker'
  );
  const rawCacheCard = rawMatchCard(
    'library',
    'disk cache limit 500 mb 1 gb 2 gb storage shards clear cache library backup json export import restore'
  );

  const rawAudioCard = rawMatchCard(
    'playback',
    'audio output device routing wasapi exclusive lossless dac windows mixer bit perfect'
  );
  const rawPlaybackCard = rawMatchCard(
    'playback',
    'playback background screen lock crossfade gapless fewer repeats smart shuffle true random start screen home explore library favorites infinite autoplay playlist sync auto recheck spotify interval youtube video mini player corner audio only compact expanded'
  );

  const rawSourcesCard = rawMatchCard(
    'sources',
    `online streaming sources providers built in api ${providers.map((p) => `${p.name} ${p.role} ${p.desc}`).join(' ')}`
  );
  const rawShortcutsCard = rawMatchCard(
    'sources',
    `keyboard shortcuts hotkeys ${SHORTCUTS.map((s) => `${s.keys} ${s.label}`).join(' ')}`
  );

  const rawHiddenCard =
    Boolean(onUnblockTrack) &&
    rawMatchCard(
      'privacy',
      `hidden blocked tracks artists never play again restore unblock mute ${blockedArtists.join(' ')} ${blockedTracks
        .map((t) => `${t.title} ${t.artist}`)
        .join(' ')}`
    );

  const searchCategorySummaries = useMemo(
    () =>
      isSearching
        ? summarizeSettingsSearchCategories([
            { id: 'general', category: 'general', visible: rawGeneralLayoutCard },
            { id: 'account', category: 'general', visible: rawAccountCard },
            { id: 'desktopTray', category: 'general', visible: rawDesktopTrayCard },
            { id: 'desktopUpdates', category: 'general', visible: rawDesktopUpdatesCard },
            { id: 'versions', category: 'appearance', visible: rawVersionsSearchBar },
            { id: 'themes', category: 'appearance', visible: rawAppearanceThemesCard },
            { id: 'mini', category: 'appearance', visible: rawAppearanceMiniCard },
            { id: 'surface', category: 'appearance', visible: rawAppearanceSurfaceCard },
            { id: 'advLayout', category: 'layout', visible: rawAdvancedLayoutCard },
            { id: 'advHome', category: 'layout', visible: rawAdvancedHomeCard },
            { id: 'advElements', category: 'layout', visible: rawAdvancedElementsCard },
            { id: 'advPresets', category: 'layout', visible: rawAdvancedPresetsCard },
            { id: 'localFiles', category: 'library', visible: rawLocalFilesCard },
            { id: 'offline', category: 'library', visible: rawOfflineCard },
            { id: 'cache', category: 'library', visible: rawCacheCard },
            { id: 'audio', category: 'playback', visible: rawAudioCard },
            { id: 'playback', category: 'playback', visible: rawPlaybackCard },
            { id: 'sources', category: 'sources', visible: rawSourcesCard },
            { id: 'shortcuts', category: 'sources', visible: rawShortcutsCard },
            { id: 'hidden', category: 'privacy', visible: rawHiddenCard },
          ])
        : [],
    [
      isSearching,
      rawGeneralLayoutCard,
      rawAccountCard,
      rawDesktopTrayCard,
      rawDesktopUpdatesCard,
      rawVersionsSearchBar,
      rawAppearanceThemesCard,
      rawAppearanceMiniCard,
      rawAppearanceSurfaceCard,
      rawAdvancedLayoutCard,
      rawAdvancedHomeCard,
      rawAdvancedElementsCard,
      rawAdvancedPresetsCard,
      rawLocalFilesCard,
      rawOfflineCard,
      rawCacheCard,
      rawAudioCard,
      rawPlaybackCard,
      rawSourcesCard,
      rawShortcutsCard,
      rawHiddenCard,
    ]
  );

  const effectiveSearchCategory =
    !isSearching ||
    searchCategoryFilter === 'all' ||
    !searchCategorySummaries.some((s) => s.id === searchCategoryFilter)
      ? 'all'
      : searchCategoryFilter;

  const allowSearchCategory = (cat: SettingsSearchCategoryId) =>
    !isSearching || effectiveSearchCategory === 'all' || effectiveSearchCategory === cat;

  const showGeneralLayoutCard = rawGeneralLayoutCard && allowSearchCategory('general');
  const showAccountCard = rawAccountCard && allowSearchCategory('general');
  const showDesktopTrayCard = rawDesktopTrayCard && allowSearchCategory('general');
  const showDesktopUpdatesCard = rawDesktopUpdatesCard && allowSearchCategory('general');

  const showVersionsSearchBar = rawVersionsSearchBar && allowSearchCategory('appearance');
  const showAppearanceThemesCard = rawAppearanceThemesCard && allowSearchCategory('appearance');
  const showAppearanceMiniCard = rawAppearanceMiniCard && allowSearchCategory('appearance');
  const showAppearanceSurfaceCard = rawAppearanceSurfaceCard && allowSearchCategory('appearance');
  const showAppearanceCard =
    showAppearanceThemesCard || showAppearanceMiniCard || showAppearanceSurfaceCard;

  const showAdvancedLayoutCard = rawAdvancedLayoutCard && allowSearchCategory('layout');
  const showAdvancedHomeCard = rawAdvancedHomeCard && allowSearchCategory('layout');
  const showAdvancedElementsCard = rawAdvancedElementsCard && allowSearchCategory('layout');
  const showAdvancedPresetsCard = rawAdvancedPresetsCard && allowSearchCategory('layout');
  const showAdvancedCard =
    showAdvancedLayoutCard ||
    showAdvancedHomeCard ||
    showAdvancedElementsCard ||
    showAdvancedPresetsCard;

  const showLocalFilesCard = rawLocalFilesCard && allowSearchCategory('library');
  const showOfflineCard = rawOfflineCard && allowSearchCategory('library');
  const showCacheCard = rawCacheCard && allowSearchCategory('library');

  const showAudioCard = rawAudioCard && allowSearchCategory('playback');
  const showPlaybackCard = rawPlaybackCard && allowSearchCategory('playback');

  const showSourcesCard = rawSourcesCard && allowSearchCategory('sources');
  const showShortcutsCard = rawShortcutsCard && allowSearchCategory('sources');

  const showHiddenCard = rawHiddenCard && allowSearchCategory('privacy');

  const totalMatchingCards = searchCategorySummaries.reduce((acc, s) => acc + s.count, 0);

  const hasAnyVisibleCard =
    showGeneralLayoutCard ||
    showAccountCard ||
    showVersionsSearchBar ||
    showAppearanceCard ||
    showAdvancedCard ||
    showDesktopTrayCard ||
    showDesktopUpdatesCard ||
    showLocalFilesCard ||
    showOfflineCard ||
    showCacheCard ||
    showAudioCard ||
    showPlaybackCard ||
    showSourcesCard ||
    showShortcutsCard ||
    showHiddenCard;

  const sectionHeader = isSearching
    ? {
        title: 'Search Settings',
        subtitle:
          totalMatchingCards > 0
            ? `${totalMatchingCards} matching ${totalMatchingCards === 1 ? 'section' : 'sections'} for “${query}”.`
            : `No settings found matching “${query}”.`,
      }
    : SECTION_META[activeSection];

  const isFocusLayout = !customization.showSidebar;

  const selectSection = (id: PrimarySectionId) => {
    setSearchQuery('');
    setActiveSection(id);
  };

  return (
    <div className="flex min-h-full flex-col lg:flex-row">
      {/* ───────────── Desktop Left Navigation Rail ───────────── */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:max-h-screen lg:w-[204px] lg:shrink-0 lg:flex-col lg:border-r lg:border-white/[0.06] lg:bg-[#09090d]/70 xl:w-[232px]">
        <div className="px-3.5 pt-4 pb-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#80808f]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && searchQuery) {
                  e.stopPropagation();
                  setSearchQuery('');
                }
              }}
              placeholder="Search settings"
              aria-label="Search settings"
              data-testid="settings-search-input"
              className="h-9 w-full rounded-full border border-white/[0.08] bg-white/[0.04] pr-7 pl-8.5 text-[12.5px] text-[#FCFCFC] placeholder-[#80808f] transition-colors focus:border-white/[0.22] focus:bg-white/[0.06] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear settings search"
                className="absolute top-1/2 right-2 flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[#9696a4] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC]"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <nav
          aria-label="Settings categories"
          className="flex-1 space-y-5 overflow-y-auto px-3 pb-4"
        >
          {visibleNavGroups.map((group) => (
            <div key={group.heading}>
              <p className="mb-1.5 px-2.5 text-[11.5px] font-medium text-[#7e7e8e]">
                {group.heading}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = !isSearching && activeSection === item.id;
                  const count =
                    item.id === 'library'
                      ? offlineTracks.length
                      : item.id === 'privacy'
                      ? blockedCount
                      : 0;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectSection(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`group flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13.5px] font-medium transition-colors ${
                        active
                          ? 'bg-white/[0.08] text-[#FCFCFC]'
                          : 'text-[#a0a0af] hover:bg-white/[0.04] hover:text-[#FCFCFC]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 transition-colors ${
                            active ? 'text-[#FCFCFC]' : 'text-[#80808f] group-hover:text-[#d4d4de]'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {count > 0 && (
                        <span className="shrink-0 font-mono text-[11px] text-[#9696a4] tabular-nums">
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Pinned Account Footer */}
        <div className="border-t border-white/[0.06] p-3">
          {user ? (
            <button
              type="button"
              onClick={() => {
                if (onEditProfile) onEditProfile();
                else selectSection('general');
              }}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/[0.05]"
            >
              <UserAvatar
                photoUrl={user.photoUrl}
                displayName={user.displayName}
                sizeClass="h-8 w-8"
                textClass="text-[12px]"
                iconClass="h-4 w-4"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12.5px] font-medium text-[#FCFCFC]">
                  {user.displayName}
                </p>
                <p className="truncate text-[11px] text-[#80808f]">
                  {user.email || formatUserHandle(user)}
                </p>
              </div>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (onSignIn && isOnline && !settings.offlineMode) onSignIn();
                else selectSection('general');
              }}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/[0.05]"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[#B8B8C0]">
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12.5px] font-medium text-[#FCFCFC]">Guest session</p>
                <p className="truncate text-[11px] text-[#80808f]">Sign in to sync</p>
              </div>
            </button>
          )}
        </div>
      </aside>

      {/* ───────────── Mobile Top Search & Horizontal Tabs ───────────── */}
      <div className="space-y-3 border-b border-white/[0.06] px-4 pt-4 pb-3 sm:px-6 lg:hidden">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#80808f]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && searchQuery) {
                  e.stopPropagation();
                  setSearchQuery('');
                }
              }}
              placeholder="Search settings"
              aria-label="Search settings"
              className="h-9.5 w-full rounded-full border border-white/[0.08] bg-white/[0.04] pr-8 pl-8.5 text-[13px] text-[#FCFCFC] placeholder-[#80808f] focus:border-white/[0.22] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear settings search"
                className="absolute top-1/2 right-2 flex h-5.5 w-5.5 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-[#9696a4] hover:bg-white/[0.1] hover:text-[#FCFCFC]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="flex h-9.5 w-9.5 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#9696a4] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
            >
              <X className="h-4.5 w-4.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {!isSearching && (
          <nav aria-label="Settings categories" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            {flatVisibleItems.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectSection(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-white/[0.12] text-[#FCFCFC]'
                      : 'bg-white/[0.03] text-[#9696a4] hover:bg-white/[0.07] hover:text-[#FCFCFC]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>

      {/* ───────────── Right Main Content Pane ───────────── */}
      <div className="min-w-0 flex-1 px-4 py-6 pb-16 sm:px-7 lg:px-7 lg:py-8 xl:px-12">
        <div className="mx-auto max-w-[760px]">
          {/* Section Title + Optional Close Button */}
          <div className="mb-6 flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="font-display text-[24px] font-semibold tracking-tight text-[#FCFCFC]">
                {sectionHeader.title}
              </h1>
              <p className="mt-1 text-[13px] leading-relaxed text-[#9696a4]">
                {sectionHeader.subtitle}
              </p>
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close settings"
                title="Close settings"
                className="hidden h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#9696a4] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC] lg:flex"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Merged Appearance Sub-Tab Switcher + Quick Versions Bar */}
          {!isSearching && activeSection === 'appearance' && (
            <>
              <div
                role="tablist"
                aria-label="Appearance sections"
                className="mb-4 inline-flex items-center rounded-full border border-white/[0.08] bg-white/[0.03] p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  data-testid="appearance-tab-look"
                  aria-selected={appearanceSubTab === 'look'}
                  onClick={() => setAppearanceSubTab('look')}
                  className={`cursor-pointer rounded-full px-4 py-1.5 text-[12.5px] font-medium whitespace-nowrap transition-colors ${
                    appearanceSubTab === 'look'
                      ? 'bg-white/[0.14] text-[#FCFCFC]'
                      : 'text-[#9696a4] hover:text-[#FCFCFC]'
                  }`}
                >
                  Look &amp; Theme
                </button>
                <button
                  type="button"
                  role="tab"
                  data-testid="appearance-tab-layout"
                  aria-selected={appearanceSubTab === 'layout'}
                  onClick={() => setAppearanceSubTab('layout')}
                  className={`cursor-pointer rounded-full px-4 py-1.5 text-[12.5px] font-medium whitespace-nowrap transition-colors ${
                    appearanceSubTab === 'layout'
                      ? 'bg-white/[0.14] text-[#FCFCFC]'
                      : 'text-[#9696a4] hover:text-[#FCFCFC]'
                  }`}
                >
                  Layout &amp; Advanced
                </button>
              </div>
              <VersionSwitcherBar
                activeTheme={activeTheme}
                activeGlassAccent={activeGlassAccent}
                activeMiniPlayerTheme={activeMiniPlayerTheme}
                customization={customization}
                savedPresets={savedPresets}
                activePresetId={activePresetId}
                onSaveNewVersion={handleSaveNewVersion}
                onUpdateActiveVersion={() => handleUpdateActiveVersion()}
                onApplyVersion={handleApplyVersion}
              />
            </>
          )}

          {isSearching && totalMatchingCards > 0 && (
            <div
              data-testid="settings-search-filters"
              className="mb-5 flex flex-wrap items-center justify-between gap-2.5 border-b border-white/[0.06] pb-3.5"
            >
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="tablist"
                aria-label="Filter matching settings by category"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveSearchCategory === 'all'}
                  onClick={() => setSearchCategoryFilter('all')}
                  className={`cursor-pointer rounded-full px-3 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
                    effectiveSearchCategory === 'all'
                      ? 'bg-white/[0.14] text-[#FCFCFC]'
                      : 'bg-white/[0.03] text-[#9696a4] hover:bg-white/[0.07] hover:text-[#FCFCFC]'
                  }`}
                >
                  All <span className="ml-1 font-mono text-[11px] opacity-75 tabular-nums">{totalMatchingCards}</span>
                </button>
                {searchCategorySummaries.map((cat) => {
                  const selected = effectiveSearchCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      data-testid={`search-cat-${cat.id}`}
                      onClick={() => setSearchCategoryFilter(cat.id)}
                      className={`cursor-pointer rounded-full px-3 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
                        selected
                          ? 'bg-white/[0.14] text-[#FCFCFC]'
                          : 'bg-white/[0.03] text-[#9696a4] hover:bg-white/[0.07] hover:text-[#FCFCFC]'
                      }`}
                    >
                      {cat.label}{' '}
                      <span className="ml-1 font-mono text-[11px] opacity-75 tabular-nums">
                        {cat.count}
                      </span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                data-testid="settings-search-clear-btn"
                onClick={() => setSearchQuery('')}
                className="cursor-pointer text-[12px] font-medium whitespace-nowrap text-[#F06078] transition-colors hover:text-[#FCFCFC]"
              >
                Clear search
              </button>
            </div>
          )}

          {showVersionsSearchBar && (
            <VersionSwitcherBar
              activeTheme={activeTheme}
              activeGlassAccent={activeGlassAccent}
              activeMiniPlayerTheme={activeMiniPlayerTheme}
              customization={customization}
              savedPresets={savedPresets}
              activePresetId={activePresetId}
              onSaveNewVersion={handleSaveNewVersion}
              onUpdateActiveVersion={() => handleUpdateActiveVersion()}
              onApplyVersion={handleApplyVersion}
            />
          )}

          {!hasAnyVisibleCard && (
            <div
              data-testid="settings-search-empty"
              className="flex flex-col items-center justify-center rounded-xl border border-white/[0.08] bg-[#0d0d11]/90 px-6 py-10 text-center"
            >
              <Search className="h-5 w-5 text-[#9696a4]" aria-hidden="true" />
              <p className="mt-3 text-[14.5px] font-semibold text-[#FCFCFC]">
                No settings match &ldquo;{query}&rdquo;
              </p>
              <p className="mt-1 text-[12.5px] text-[#9696a4]">
                Try a keyword below or clear your search to browse all settings.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                {SETTINGS_QUICK_SEARCH_SUGGESTIONS.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setSearchQuery(term)}
                    className="cursor-pointer rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[12px] font-medium text-[#B8B8C4] transition-colors hover:border-white/[0.2] hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                  >
                    {term}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-5 inline-flex h-8.5 cursor-pointer items-center rounded-lg bg-white/[0.09] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.15]"
              >
                Clear search
              </button>
            </div>
          )}

          <div className="space-y-7">
            {/* ───────────── GENERAL: 2-Up Workspace Style Selector ───────────── */}
            {showGeneralLayoutCard && (
              <section aria-labelledby="settings-workspace-style-heading">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h2
                    id="settings-workspace-style-heading"
                    className="text-[13.5px] font-semibold tracking-tight text-[#FCFCFC]"
                  >
                    Interface Layout
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSection('appearance');
                      setAppearanceSubTab('layout');
                    }}
                    className="cursor-pointer text-[12px] font-medium text-[#9696a4] transition-colors hover:text-[#FCFCFC]"
                  >
                    Customize layout →
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    aria-pressed={!isFocusLayout}
                    onClick={() =>
                      onUpdateCustomization?.({
                        showSidebar: true,
                        playerBarStyle: 'full',
                      })
                    }
                    className={`flex cursor-pointer flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors ${
                      !isFocusLayout
                        ? 'border-[#F06078]/60 bg-[#D01840]/12'
                        : 'border-white/[0.08] bg-[#0d0d11]/90 hover:border-white/[0.18]'
                    }`}
                  >
                    <LayoutTemplate
                      className={`h-4 w-4 ${!isFocusLayout ? 'text-[#FCFCFC]' : 'text-[#9696a4]'}`}
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-[14px] font-semibold text-[#FCFCFC]">Standard Studio</p>
                      <p className="mt-0.5 text-[12px] leading-snug text-[#9696a4]">
                        Full workspace with your navigation rail, playlists, and transport bar.
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    aria-pressed={isFocusLayout}
                    onClick={() =>
                      onUpdateCustomization?.({
                        showSidebar: false,
                        playerBarPosition: 'floating',
                        playerBarStyle: 'compact',
                      })
                    }
                    className={`flex cursor-pointer flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors ${
                      isFocusLayout
                        ? 'border-[#F06078]/60 bg-[#D01840]/12'
                        : 'border-white/[0.08] bg-[#0d0d11]/90 hover:border-white/[0.18]'
                    }`}
                  >
                    <Maximize2
                      className={`h-4 w-4 ${isFocusLayout ? 'text-[#FCFCFC]' : 'text-[#9696a4]'}`}
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-[14px] font-semibold text-[#FCFCFC]">Focus Listening</p>
                      <p className="mt-0.5 text-[12px] leading-snug text-[#9696a4]">
                        Hide the sidebar with a compact floating player for distraction-free browsing.
                      </p>
                    </div>
                  </button>
                </div>
              </section>
            )}

            {/* ───────────── GENERAL: Account & Cloud Sync ───────────── */}
            {showAccountCard && (
              <SectionGroup
                headingId="settings-account-heading"
                title="Account & Sync"
                headerAction={<PWAInstallButton />}
              >
                <div className="px-4 py-4">
                  {user ? (
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex min-w-0 items-center gap-3.5">
                        <UserAvatar
                          photoUrl={user.photoUrl}
                          displayName={user.displayName}
                          sizeClass="h-10 w-10"
                          textClass="text-[14px]"
                          iconClass="h-4.5 w-4.5"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-[13.5px] font-semibold text-[#FCFCFC]">
                            {user.displayName}
                            {user.username ? (
                              <span className="ml-1.5 font-normal text-[#9696a4]">
                                {formatUserHandle(user)}
                              </span>
                            ) : null}
                          </p>
                          <p className="truncate text-[12px] text-[#9696a4]">
                            {user.email} · <span className="text-[#70d69c]">Cloud connected</span>
                          </p>
                          {lastCloudSyncedAt && (
                            <p className="mt-0.5 text-[11px] text-[#9696a4] tabular-nums">
                              Last synced {lastCloudSyncedAt}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {onEditProfile && (
                          <button
                            type="button"
                            onClick={onEditProfile}
                            className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.07] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12]"
                          >
                            <Pencil className="h-3.5 w-3.5 text-[#9696a4]" aria-hidden="true" />
                            <span>Edit profile</span>
                          </button>
                        )}
                        {onSyncNow && (
                          <button
                            type="button"
                            disabled={cloudSyncing || !isOnline || settings.offlineMode}
                            onClick={onSyncNow}
                            className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.07] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            {cloudSyncing ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5 text-[#9696a4]" aria-hidden="true" />
                            )}
                            <span>{cloudSyncing ? 'Syncing…' : 'Sync now'}</span>
                          </button>
                        )}
                        {onSignOut && (
                          <button
                            type="button"
                            onClick={onSignOut}
                            className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 text-[12px] font-medium text-[#B8B8C0] transition-colors hover:border-[#F85038]/50 hover:text-[#F85038]"
                          >
                            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Sign out</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-medium text-[#FCFCFC]">Guest session</p>
                        <p className="mt-0.5 text-[12px] text-[#9696a4]">
                          Your library stays local right now. Sign in with Google to back it up and sync across devices.
                        </p>
                      </div>
                      {onSignIn && (
                        <button
                          type="button"
                          disabled={!isOnline || settings.offlineMode}
                          onClick={onSignIn}
                          data-testid="settings-google-signin-btn"
                          className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          {authBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{authBusy ? 'Waiting for browser…' : 'Sign in with Google'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </SectionGroup>
            )}

            {/* ───────────── GENERAL (Desktop only): Desktop Behavior ───────────── */}
            {showDesktopTrayCard && (
              <SectionGroup headingId="settings-desktop-tray-heading" title="Application">
                {onToggleCloseToTray && (
                  <SettingRow
                    title="Keep in system tray"
                    description="Keep music playing in the background when you close the window."
                    control={
                      <ToggleSwitch
                        checked={closeToTray}
                        onChange={() => onToggleCloseToTray(!closeToTray)}
                        ariaLabel="Keep in system tray"
                      />
                    }
                  />
                )}
                {onToggleDiscordRpc && (
                  <SettingRow
                    title="Show activity on Discord"
                    description="Display Vesper and the song you're listening to on your Discord profile."
                    control={
                      <ToggleSwitch
                        checked={discordRpcEnabled}
                        onChange={() => onToggleDiscordRpc(!discordRpcEnabled)}
                        ariaLabel="Show activity on Discord"
                      />
                    }
                  />
                )}
                {onToggleDiscordRpc && discordRpcEnabled && onChangeDiscordDisplayMode && (
                  <SettingRow
                    title="Discord status label"
                    description="Choose what appears next to your name in Discord server lists."
                    control={
                      <SegmentedRadio<DiscordDisplayMode>
                        value={discordDisplayMode}
                        options={[
                          { value: 'track', label: 'Track' },
                          { value: 'artist', label: 'Artist' },
                          { value: 'app', label: 'Vesper' },
                        ]}
                        onChange={onChangeDiscordDisplayMode}
                        ariaLabel="Discord status display mode"
                      />
                    }
                  />
                )}
                {onToggleDiscordRpc && discordRpcEnabled && onChangeDiscordPauseBehavior && (
                  <SettingRow
                    title="When paused"
                    description="Clear status matches Spotify and keeps Discord from counting upward while paused."
                    control={
                      <SegmentedRadio<DiscordPauseBehavior>
                        value={discordPauseBehavior}
                        options={[
                          { value: 'clear', label: 'Clear' },
                          { value: 'show_paused', label: 'Show paused' },
                        ]}
                        onChange={onChangeDiscordPauseBehavior}
                        ariaLabel="Discord pause behavior"
                      />
                    }
                  />
                )}
                {(onStartListenAlongHost || onStopListenAlongHost) && (
                  <SettingRow
                    title="Live Listen Along"
                    description={
                      listenAlongHosting
                        ? `Live (${listenAlongHosting.sessionId}) · ${listenAlongHosting.listenerCount} listening. Share the link to sync friends live.`
                        : listenAlongStatusMessage ||
                          'Broadcast live play, pause, seek, and skips across Web, Desktop, and Discord.'
                    }
                    control={
                      <div className="flex items-center gap-2">
                        {listenAlongHosting && onCopyListenAlongLink && (
                          <button
                            type="button"
                            onClick={onCopyListenAlongLink}
                            className="inline-flex h-8 cursor-pointer items-center rounded-lg border border-white/[0.12] bg-white/[0.06] px-2.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12]"
                          >
                            Copy Link
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={listenAlongBusy}
                          onClick={
                            listenAlongHosting ? onStopListenAlongHost : onStartListenAlongHost
                          }
                          className={`inline-flex h-8 cursor-pointer items-center rounded-lg px-3 text-[12px] font-semibold transition-colors disabled:opacity-50 ${
                            listenAlongHosting
                              ? 'bg-white/[0.1] text-[#ff9bb0] hover:bg-[#D01840] hover:text-[#FCFCFC]'
                              : 'bg-[#D01840] text-[#FCFCFC] hover:bg-[#e11d48]'
                          }`}
                        >
                          {listenAlongBusy
                            ? 'Starting…'
                            : listenAlongHosting
                            ? 'Stop Live'
                            : 'Go Live'}
                        </button>
                      </div>
                    }
                  />
                )}
              </SectionGroup>
            )}

            {/* ───────────── GENERAL (Desktop only): Updates ───────────── */}
            {showDesktopUpdatesCard && desktopUpdateState && (
              <SectionGroup
                headingId="settings-updates-heading"
                title="Updates"
                headerAction={
                  <div className="flex items-center gap-2">
                    {desktopUpdateState.status === 'available' &&
                      desktopUpdateState.availableUpdate &&
                      onInstallDesktopUpdate && (
                        <button
                          type="button"
                          onClick={onInstallDesktopUpdate}
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#D01840] px-3 text-[12px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e11d48]"
                        >
                          <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Update to v{desktopUpdateState.availableUpdate.version}</span>
                        </button>
                      )}
                    {onCheckForDesktopUpdates && (
                      <button
                        type="button"
                        onClick={onCheckForDesktopUpdates}
                        disabled={
                          desktopUpdateState.status === 'checking' ||
                          desktopUpdateState.status === 'downloading' ||
                          desktopUpdateState.status === 'installing'
                        }
                        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.07] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {desktopUpdateState.status === 'checking' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5 text-[#9696a4]" aria-hidden="true" />
                        )}
                        <span>
                          {desktopUpdateState.status === 'checking'
                            ? 'Checking…'
                            : 'Check for updates'}
                        </span>
                      </button>
                    )}
                  </div>
                }
              >
                <div className="px-4 py-3.5 text-[12.5px]">
                  {desktopUpdateState.status === 'up-to-date' && (
                    <p className="text-[#70d69c]">
                      You&apos;re running the latest version
                      {desktopUpdateState.currentVersion
                        ? ` (v${desktopUpdateState.currentVersion}).`
                        : ' of Vesper.'}
                    </p>
                  )}
                  {desktopUpdateState.status === 'available' && desktopUpdateState.availableUpdate && (
                    <p className="text-[#F06078]">
                      Version {desktopUpdateState.availableUpdate.version} is ready to install.
                    </p>
                  )}
                  {desktopUpdateState.status === 'downloading' && desktopUpdateState.availableUpdate && (
                    <div className="space-y-2">
                      <p className="text-[#FCFCFC] tabular-nums">
                        Downloading v{desktopUpdateState.availableUpdate.version}
                        {desktopUpdateState.progressPct !== null
                          ? ` · ${desktopUpdateState.progressPct}%`
                          : '…'}
                      </p>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#D01840] to-[#F06078] transition-[width] duration-200"
                          style={{ width: `${desktopUpdateState.progressPct ?? 30}%` }}
                        />
                      </div>
                    </div>
                  )}
                  {desktopUpdateState.status === 'installing' && (
                    <p className="text-[#FCFCFC]">Installing update and restarting Vesper…</p>
                  )}
                  {desktopUpdateState.status === 'error' && (
                    <p className="text-[#e0a870]">
                      {desktopUpdateState.errorMessage || 'Could not check for updates right now.'}
                    </p>
                  )}
                  {desktopUpdateState.status === 'checking' && (
                    <p className="text-[#9696a4]">
                      Checking GitHub Releases for a newer signed build…
                    </p>
                  )}
                  {desktopUpdateState.status === 'idle' && (
                    <p className="text-[#9696a4]">
                      {desktopUpdateState.currentVersion
                        ? `Vesper v${desktopUpdateState.currentVersion} · Checks automatically for signed updates while online.`
                        : 'Checks automatically for signed updates while online.'}
                    </p>
                  )}
                </div>
              </SectionGroup>
            )}

            {/* ───────────── APPEARANCE: Look & Theme ───────────── */}
            {showAppearanceCard && (
              <AppearanceSettings
                activeTheme={activeTheme}
                activeGlassAccent={activeGlassAccent}
                activeMiniPlayerTheme={activeMiniPlayerTheme}
                customization={customization}
                ambientRgb={ambientRgb}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                showThemesCard={showAppearanceThemesCard}
                showMiniPlayerCard={showAppearanceMiniCard}
                showSurfaceCard={showAppearanceSurfaceCard}
                onChangeTheme={(theme, glassAccent) =>
                  onUpdateSettings(glassAccent ? { theme, glassAccent } : { theme })
                }
                onChangeMiniPlayerTheme={(miniPlayerTheme) =>
                  onUpdateSettings({ miniPlayerTheme })
                }
                onUpdateCustomization={(patch) => onUpdateCustomization?.(patch)}
                onUpdateMiniPlayerStyle={(patch) => onUpdateMiniPlayerStyle?.(patch)}
                onResetAppearance={() => {
                  clearActivePresetSelection();
                  onResetAppearance?.();
                }}
                canvasClipsEnabled={settings.canvasClipsEnabled !== false}
                onToggleCanvasClips={(canvasClipsEnabled) =>
                  onUpdateSettings({ canvasClipsEnabled })
                }
              />
            )}

            {/* ───────────── APPEARANCE: Layout & Advanced ───────────── */}
            {showAdvancedCard && (
              <AdvancedLayoutEditor
                activeTheme={activeTheme}
                activeGlassAccent={activeGlassAccent}
                activeMiniPlayerTheme={activeMiniPlayerTheme}
                customization={customization}
                showLayoutCard={showAdvancedLayoutCard}
                showHomeBuilderCard={showAdvancedHomeCard}
                showElementsCard={showAdvancedElementsCard}
                showPresetsCard={showAdvancedPresetsCard}
                forceExpandSections={
                  isSearching &&
                  matchesSettingsQuery(
                    query,
                    'home page builder sections drag reorder hide show shelves spotlight recent made for community mixes stations trending moods artists'
                  )
                }
                onUpdateCustomization={(patch) => onUpdateCustomization?.(patch)}
                onApplyPreset={(preset) => {
                  clearActivePresetSelection();
                  onApplyPreset?.(preset);
                }}
                onImportPreset={(payload) => {
                  clearActivePresetSelection();
                  onImportPreset?.(payload);
                }}
                onResetAll={() => {
                  clearActivePresetSelection();
                  onResetAllCustomization?.();
                }}
                savedPresets={savedPresets}
                activePresetId={activePresetId}
                onSaveNewVersion={handleSaveNewVersion}
                onUpdateActiveVersion={handleUpdateActiveVersion}
                onApplyVersion={handleApplyVersion}
                onRenameVersion={handleRenameVersion}
                onDuplicateVersion={handleDuplicateVersion}
                onDeleteVersion={handleDeleteVersion}
              />
            )}

            {/* ───────────── LIBRARY: Local Audio Files & Folders ───────────── */}
            {showLocalFilesCard && (
              <SectionGroup
                headingId="settings-folders-heading"
                title="Local Files & Folders"
              >
                {onOpenAddLocal && (
                  <SettingRow
                    title="Add local audio files"
                    description="Import MP3, FLAC, WAV, ALAC, M4A, or OGG files straight into your library."
                    control={
                      <button
                        type="button"
                        onClick={onOpenAddLocal}
                        data-testid="settings-add-local-files-btn"
                        className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg bg-[#D01840] px-3.5 text-[12px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
                      >
                        <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Add files</span>
                      </button>
                    }
                  />
                )}

                <div className="px-4 py-3.5">
                  <p className="text-[13.5px] font-medium text-[#FCFCFC]">Watched folders</p>
                  <p className="mt-0.5 text-[12px] text-[#9696a4]">
                    Directories scanned for FLAC, WAV, ALAC, MP3, and M4A tracks.
                  </p>

                  {settings.localFolders.length === 0 ? (
                    <p className="mt-2.5 text-[12px] text-[#9696a4]">
                      No folders added yet. Enter a local path below to start watching it.
                    </p>
                  ) : (
                    <div className="mt-3 divide-y divide-white/[0.06] border-y border-white/[0.06]">
                      {settings.localFolders.map((folder) => (
                        <div
                          key={folder}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <p className="min-w-0 flex-1 truncate font-mono text-[12px] text-[#FCFCFC]">
                            {folder}
                          </p>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onScanFolder(folder)}
                              className="inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 text-[11.5px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.11] hover:text-[#FCFCFC]"
                            >
                              <RefreshCw className="h-3 w-3" aria-hidden="true" />
                              <span>Scan</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveFolder(folder)}
                              aria-label={`Remove folder ${folder}`}
                              className="flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-lg text-[#9696a4] transition-colors hover:bg-white/[0.07] hover:text-[#F85038]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <form onSubmit={handleAddFolder} className="mt-3 flex flex-wrap items-center gap-2">
                    <label htmlFor="settings-add-folder" className="sr-only">
                      Add local music folder path
                    </label>
                    <input
                      id="settings-add-folder"
                      type="text"
                      value={newFolderPath}
                      onChange={(e) => {
                        setNewFolderPath(e.target.value);
                        if (folderError) setFolderError(null);
                      }}
                      placeholder="e.g., ~/Music/HiRes or D:\Lossless"
                      className="h-9 min-w-[200px] flex-1 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 font-mono text-[12.5px] text-[#FCFCFC] placeholder-[#80808f] focus:border-white/[0.22] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.08] px-3.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.14]"
                    >
                      <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Add folder</span>
                    </button>
                  </form>
                  {folderError && (
                    <p className="mt-2 text-[12px] text-[#F85038]" role="alert">
                      {folderError}
                    </p>
                  )}
                </div>
              </SectionGroup>
            )}

            {/* ───────────── LIBRARY: Offline Mode & Saved Music ───────────── */}
            {showOfflineCard && (
              <SectionGroup
                headingId="settings-offline-heading"
                title="Offline & Downloads"
                headerAction={
                  onClearOfflineTracks && offlineTracks.length > 0 ? (
                    <button
                      type="button"
                      onClick={onClearOfflineTracks}
                      className="inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F85038]/50 hover:text-[#F85038]"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      <span className="tabular-nums">Clear ({offlineTracks.length})</span>
                    </button>
                  ) : undefined
                }
              >
                <SettingRow
                  title="Offline mode"
                  description={
                    isOnline
                      ? 'Pauses online streaming queries and plays only saved offline and local songs.'
                      : 'You are currently offline — Vesper is running in offline mode automatically.'
                  }
                  control={
                    <ToggleSwitch
                      checked={settings.offlineMode}
                      onChange={() => onUpdateSettings({ offlineMode: !settings.offlineMode })}
                      ariaLabel="Toggle Offline Mode"
                    />
                  }
                />

                <SettingRow
                  title="Strict track matching"
                  description="Rejects remixes, extended mixes, covers, and wrong-length versions."
                  control={
                    <ToggleSwitch
                      checked={settings.offlineStrictMatch !== false}
                      onChange={() =>
                        onUpdateSettings({ offlineStrictMatch: settings.offlineStrictMatch === false })
                      }
                      ariaLabel="Toggle strict track matching for downloads"
                    />
                  }
                />

                <SettingRow
                  title="Allow 30s preview fallback"
                  description="Fall back to official iTunes or Deezer previews if no full open stream matches."
                  control={
                    <ToggleSwitch
                      checked={settings.offlineAllowPreviewFallback !== false}
                      onChange={() =>
                        onUpdateSettings({
                          offlineAllowPreviewFallback: settings.offlineAllowPreviewFallback === false,
                        })
                      }
                      ariaLabel="Toggle 30s preview fallback for downloads"
                    />
                  }
                />

                <SettingRow
                  title="Download quality"
                  description="Prefer highest bitrate sources or smaller standard files to save space."
                  control={
                    <SegmentedRadio
                      value={settings.offlineQuality === 'standard' ? 'standard' : 'best'}
                      options={[
                        { value: 'best', label: 'Best' },
                        { value: 'standard', label: 'Standard' },
                      ]}
                      onChange={(value) => onUpdateSettings({ offlineQuality: value })}
                      ariaLabel="Offline download quality preference"
                    />
                  }
                />

                <SettingRow
                  title="Source selection"
                  description="Pick the best verified match automatically or preview sources yourself."
                  control={
                    <SegmentedRadio
                      value={settings.offlineSourceMode === 'manual' ? 'manual' : 'auto'}
                      options={[
                        { value: 'auto', label: 'Auto-pick' },
                        { value: 'manual', label: 'Ask me' },
                      ]}
                      onChange={(value) => onUpdateSettings({ offlineSourceMode: value })}
                      ariaLabel="Offline source selection mode"
                    />
                  }
                />

                <div className="px-4 py-3.5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[13px] font-medium text-[#FCFCFC]">Download providers</p>
                      <p className="text-[12px] text-[#9696a4]">
                        Choose which sources Vesper checks when downloading tracks.
                      </p>
                    </div>
                    {(settings.offlineDisabledProviders?.length ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => onUpdateSettings({ offlineDisabledProviders: [] })}
                        className="cursor-pointer text-[12px] font-medium whitespace-nowrap text-[#F06078] hover:underline"
                      >
                        Enable all
                      </button>
                    )}
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-2">
                    {OFFLINE_PROVIDER_OPTIONS.map((prov) => {
                      const disabled = (settings.offlineDisabledProviders ?? []).includes(prov.id);
                      return (
                        <label
                          key={prov.id}
                          className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] whitespace-nowrap text-[#c8c8d4]"
                        >
                          <input
                            type="checkbox"
                            checked={!disabled}
                            onChange={() => {
                              const next = new Set(settings.offlineDisabledProviders ?? []);
                              if (next.has(prov.id)) next.delete(prov.id);
                              else next.add(prov.id);
                              onUpdateSettings({ offlineDisabledProviders: Array.from(next) });
                            }}
                            className="h-3.5 w-3.5 accent-[#D01840]"
                          />
                          <span>{prov.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="px-4 py-3.5">
                  <div className="flex items-center justify-between gap-2 text-[12.5px]">
                    <span className="font-medium text-[#FCFCFC] tabular-nums">
                      Saved in app ({offlineTracks.length}{' '}
                      {offlineTracks.length === 1 ? 'track' : 'tracks'})
                    </span>
                    <span className="font-mono text-[#B8B8C0] tabular-nums">
                      {formatBytes(offlineTotalBytes)}
                    </span>
                  </div>

                  {offlineTracks.length === 0 ? (
                    <p className="mt-2 text-[12px] text-[#9696a4]">
                      No downloaded songs yet. Click the download icon on any track to save it offline.
                    </p>
                  ) : (
                    <div className="mt-3 max-h-56 divide-y divide-white/[0.06] overflow-y-auto border-y border-white/[0.06] pr-1">
                      {offlineTracks.map((t) => (
                        <div
                          key={t.id}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13px] font-medium text-[#FCFCFC]">
                              {t.title}
                            </p>
                            <p className="truncate text-[12px] text-[#9696a4] tabular-nums">
                              {t.artist} · {formatBytes(t.offlineSizeBytes ?? 0)}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {onDownloadTrackFile && (
                              <button
                                type="button"
                                onClick={() => onDownloadTrackFile(t)}
                                title="Save file to computer"
                                className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg bg-white/[0.06] px-2.5 text-[11.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12] hover:text-[#70d69c]"
                              >
                                <Download className="h-3 w-3" aria-hidden="true" />
                                <span>Save File</span>
                              </button>
                            )}
                            {onRemoveOfflineTrack && (
                              <button
                                type="button"
                                onClick={() => onRemoveOfflineTrack(t.id)}
                                aria-label={`Remove offline copy of ${t.title}`}
                                className="flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-lg text-[#9696a4] transition-colors hover:bg-white/[0.07] hover:text-[#F85038]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </SectionGroup>
            )}

            {/* ───────────── LIBRARY: Disk Cache & Backup ───────────── */}
            {showCacheCard && (
              <SectionGroup
                headingId="settings-cache-heading"
                title="Cache & Backup"
                headerAction={
                  <SegmentedRadio
                    value={settings.diskCacheLimitMb}
                    options={CACHE_LIMIT_OPTIONS}
                    onChange={(value) => onUpdateSettings({ diskCacheLimitMb: value })}
                    ariaLabel="Disk cache limit"
                    mono
                  />
                }
              >
                <div className="flex flex-wrap items-center gap-4 px-4 py-3.5">
                  <div className="min-w-[200px] flex-1">
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-[12px]">
                      <span className="text-[#9696a4] tabular-nums">
                        {cacheStats.entries} {cacheStats.entries === 1 ? 'entry' : 'entries'} ·{' '}
                        {cacheStats.activeBuckets}/{cacheStats.totalBuckets} shards
                      </span>
                      <span className="font-mono text-[#FCFCFC] tabular-nums">
                        {formatCacheSize(cacheStats)} /{' '}
                        {settings.diskCacheLimitMb === 500
                          ? '500 MB'
                          : `${settings.diskCacheLimitMb / 1024} GB`}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className="h-full rounded-full transition-[width] duration-200"
                        style={{
                          width: `${cachePct}%`,
                          background: 'linear-gradient(90deg, #D01840, #F06078)',
                        }}
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={cacheStats.usedBytes === 0 && cacheStats.entries === 0}
                    onClick={onClearCache}
                    className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F85038]/50 hover:text-[#F85038] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Clear cache</span>
                  </button>
                </div>

                {(onExportBackup || onImportBackup) && (
                  <SettingRow
                    title="Library backup (.json)"
                    description="Export or restore your playlists, likes, listening history, followed artists, and settings."
                    control={
                      <div className="flex items-center gap-2">
                        {onExportBackup && (
                          <button
                            type="button"
                            onClick={onExportBackup}
                            className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.07] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12]"
                          >
                            <Download className="h-3.5 w-3.5 text-[#9696a4]" aria-hidden="true" />
                            <span>Export</span>
                          </button>
                        )}
                        {onImportBackup && (
                          <>
                            <input
                              ref={backupFileRef}
                              type="file"
                              accept="application/json,.json"
                              className="hidden"
                              onChange={handleBackupFileSelected}
                            />
                            <button
                              type="button"
                              onClick={() => backupFileRef.current?.click()}
                              className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.1] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#D01840]"
                            >
                              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Import</span>
                            </button>
                          </>
                        )}
                      </div>
                    }
                  />
                )}
              </SectionGroup>
            )}

            {/* ───────────── PLAYBACK: Audio Output ───────────── */}
            {showAudioCard && (
              <SectionGroup headingId="settings-audio-heading" title="Audio Output">
                <div className="px-4 py-3.5">
                  <label
                    htmlFor="settings-audio-device"
                    className="mb-1.5 block text-[13px] font-medium text-[#FCFCFC]"
                  >
                    Output device
                  </label>
                  <select
                    id="settings-audio-device"
                    value={settings.audioOutputDevice}
                    onChange={(e) => onUpdateSettings({ audioOutputDevice: e.target.value })}
                    className="h-9.5 w-full rounded-lg border border-white/[0.08] bg-[#141419] px-3 text-[13px] text-[#FCFCFC] focus:border-white/[0.22] focus:outline-none"
                  >
                    {AUDIO_OUTPUT_DEVICES.map((device) => (
                      <option key={device} value={device} className="bg-[#141419] text-[#FCFCFC]">
                        {device}
                      </option>
                    ))}
                  </select>
                </div>

                <SettingRow
                  title="WASAPI Exclusive Mode"
                  description="Bypass the Windows mixer for bit-perfect FLAC/WAV output on desktop."
                  control={
                    <ToggleSwitch
                      checked={settings.wasapiExclusive}
                      onChange={() =>
                        onUpdateSettings({ wasapiExclusive: !settings.wasapiExclusive })
                      }
                      ariaLabel="Toggle WASAPI Exclusive Mode"
                    />
                  }
                />
              </SectionGroup>
            )}

            {/* ───────────── PLAYBACK: Controls & Queue ───────────── */}
            {showPlaybackCard && (
              <SectionGroup headingId="settings-playback-heading" title="Playback & Shuffle">
                <SettingRow
                  title="Background playback"
                  description="Keep audio playing with your screen locked or while switching apps."
                  control={
                    <ToggleSwitch
                      checked={settings.backgroundPlayback !== false}
                      onChange={() =>
                        onUpdateSettings({
                          backgroundPlayback: !(settings.backgroundPlayback !== false),
                        })
                      }
                      ariaLabel="Toggle Background Playback"
                      testId="settings-background-playback-switch"
                    />
                  }
                />

                <div className="px-4 py-3.5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <label
                      htmlFor="settings-crossfade-slider"
                      className="text-[13.5px] font-medium text-[#FCFCFC]"
                    >
                      Crossfade duration
                    </label>
                    <span className="font-mono text-[12px] font-medium text-[#B8B8C0] tabular-nums">
                      {settings.crossfadeSec === 0 ? 'Off' : `${settings.crossfadeSec.toFixed(1)}s`}
                    </span>
                  </div>
                  <div className="relative flex h-5 items-center">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.09]">
                      <div
                        className="h-full rounded-full transition-[width] duration-75"
                        style={{
                          width: `${(settings.crossfadeSec / 12) * 100}%`,
                          background: 'linear-gradient(90deg, #D01840, #F06078)',
                        }}
                      />
                    </div>
                    <input
                      id="settings-crossfade-slider"
                      type="range"
                      min={0}
                      max={12}
                      step={0.5}
                      value={settings.crossfadeSec}
                      onChange={(e) => onUpdateSettings({ crossfadeSec: Number(e.target.value) })}
                      aria-label="Crossfade duration in seconds"
                      className="vesper-range absolute inset-0 h-full w-full"
                    />
                  </div>
                  <div className="mt-1 flex justify-between font-mono text-[11px] text-[#9696a4] tabular-nums">
                    <span>0s (Gapless)</span>
                    <span>6s</span>
                    <span>12s</span>
                  </div>
                </div>

                <SettingRow
                  title="Fewer repeats"
                  description="Widens artist and track spacing across shuffled queues."
                  control={
                    <ToggleSwitch
                      checked={settings.fewerRepeats}
                      onChange={() => onUpdateSettings({ fewerRepeats: !settings.fewerRepeats })}
                      ariaLabel="Toggle Fewer Repeats smart shuffle"
                    />
                  }
                />

                {onSetShuffleMode && (
                  <SettingRow
                    title="Shuffle algorithm"
                    description="Smart spaces out artists; True Random uses unbiased Fisher-Yates order."
                    control={
                      <SegmentedRadio
                        value={shuffleMode}
                        options={[
                          { value: 'smart', label: 'Smart' },
                          { value: 'true', label: 'True Random' },
                        ]}
                        onChange={onSetShuffleMode}
                        ariaLabel="Shuffle algorithm"
                      />
                    }
                  />
                )}

                {onSetStartScreen && (
                  <SettingRow
                    title="Start screen"
                    description="Choose which page opens first when you launch Vesper."
                    control={
                      <SegmentedRadio
                        value={startScreen}
                        options={[
                          { value: 'home', label: 'Home' },
                          { value: 'explore', label: 'Explore' },
                          { value: 'library', label: 'Library' },
                          { value: 'favorites', label: 'Favorites' },
                        ]}
                        onChange={onSetStartScreen}
                        ariaLabel="Default start screen"
                      />
                    }
                  />
                )}

                <SettingRow
                  title="Infinite autoplay"
                  description="Queue similar songs automatically when playback reaches the end."
                  control={
                    <ToggleSwitch
                      checked={settings.autoplay}
                      onChange={() => onUpdateSettings({ autoplay: !settings.autoplay })}
                      ariaLabel="Toggle Infinite Autoplay"
                    />
                  }
                />

                <SettingRow
                  title="Playlist auto-recheck"
                  description="Check imported Spotify links for new songs automatically."
                  control={
                    <SegmentedRadio
                      value={settings.playlistSyncIntervalMin}
                      options={[
                        { value: 15, label: '15m' },
                        { value: 30, label: '30m' },
                        { value: 60, label: '1h' },
                        { value: 0, label: 'Off' },
                      ]}
                      onChange={(value) => onUpdateSettings({ playlistSyncIntervalMin: value })}
                      ariaLabel="Imported playlist auto-recheck interval"
                    />
                  }
                />

                <div className="space-y-3 px-4 py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-medium text-[#FCFCFC]">
                        YouTube video mini-player
                      </p>
                      <p className="mt-0.5 text-[12px] text-[#9696a4]">
                        Stream audio-only or float a draggable video window.
                      </p>
                    </div>
                    <SegmentedRadio
                      value={settings.youtubeMiniPlayerMode}
                      options={MINI_PLAYER_MODE_OPTIONS}
                      onChange={(value) => onUpdateSettings({ youtubeMiniPlayerMode: value })}
                      ariaLabel="YouTube mini-player mode"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[12px] text-[#9696a4]">Default floating corner</span>
                    <SegmentedRadio
                      value={settings.youtubeMiniPlayerCorner}
                      options={MINI_PLAYER_CORNER_OPTIONS}
                      onChange={(value) => onUpdateSettings({ youtubeMiniPlayerCorner: value })}
                      ariaLabel="Mini-player default corner"
                    />
                  </div>
                </div>
              </SectionGroup>
            )}

            {/* ───────────── SOURCES: Built-in Streaming & Metadata ───────────── */}
            {showSourcesCard && (
              <SectionGroup
                headingId="settings-online-heading"
                title="Online Streaming Sources"
                headerAction={
                  <span className="font-mono text-[11.5px] text-[#9696a4]">12 built in</span>
                }
              >
                <div className="grid grid-cols-1 divide-y divide-white/[0.06] sm:grid-cols-2 sm:divide-y-0">
                  {providers.map((provider, idx) => (
                    <div
                      key={provider.name}
                      className={`flex items-start justify-between gap-3 px-4 py-3.5 ${
                        idx >= 2 ? 'sm:border-t sm:border-white/[0.06]' : ''
                      } ${idx % 2 === 1 ? 'sm:border-l sm:border-white/[0.06]' : ''}`}
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium text-[#FCFCFC]">{provider.name}</p>
                        <p className="mt-0.5 text-[11.5px] text-[#9696a4]">
                          <span className="font-mono">{provider.role}</span> ·{' '}
                          <span className={provider.active ? 'text-[#70d69c]' : 'text-[#9696a4]'}>
                            {provider.status}
                          </span>
                        </p>
                        <p className="mt-1 text-[12px] leading-relaxed text-[#9696a4]">
                          {provider.desc}
                        </p>
                      </div>
                      <Check
                        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                          provider.active ? 'text-[#70d69c]' : 'text-white/25'
                        }`}
                        aria-hidden="true"
                      />
                    </div>
                  ))}
                </div>
              </SectionGroup>
            )}

            {/* ───────────── SOURCES: Keyboard Shortcuts ───────────── */}
            {showShortcutsCard && (
              <SectionGroup headingId="settings-shortcuts-heading" title="Keyboard Shortcuts">
                <div className="grid grid-cols-1 sm:grid-cols-2">
                  {SHORTCUTS.map((shortcut, idx) => (
                    <div
                      key={shortcut.keys}
                      className={`flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-2.5 last:border-b-0 sm:[&:nth-last-child(-n+2)]:border-b-0 ${
                        idx % 2 === 1 ? 'sm:border-l sm:border-white/[0.06]' : ''
                      }`}
                    >
                      <span className="text-[12.5px] text-[#B8B8C0]">{shortcut.label}</span>
                      <kbd className="rounded-md bg-white/[0.07] px-2 py-0.5 font-mono text-[11px] font-medium text-[#FCFCFC] ring-1 ring-inset ring-white/[0.08]">
                        {shortcut.keys}
                      </kbd>
                    </div>
                  ))}
                </div>
              </SectionGroup>
            )}

            {/* ───────────── PRIVACY: Hidden Tracks & Artists ───────────── */}
            {showHiddenCard && onUnblockTrack && (
              <SectionGroup
                headingId="settings-hidden-heading"
                title="Hidden Tracks & Artists"
                headerAction={
                  blockedCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        onClearBlockedTracks?.();
                        onClearBlockedArtists?.();
                      }}
                      className="inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.1] px-2.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F06078]/45 hover:text-[#F06078]"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span className="tabular-nums">Restore all ({blockedCount})</span>
                    </button>
                  ) : undefined
                }
              >
                {blockedCount === 0 ? (
                  <div className="px-4 py-8 text-center">
                    <p className="text-[13.5px] font-medium text-[#FCFCFC]">Nothing hidden yet</p>
                    <p className="mt-1 text-[12px] text-[#9696a4]">
                      Open Playback Tools in the player bar to hide a song or artist permanently.
                    </p>
                  </div>
                ) : (
                  <>
                    {blockedArtists.length > 0 && onUnblockArtist && (
                      <div className="px-4 py-3.5">
                        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#9696a4] tabular-nums">
                          Hidden Artists ({blockedArtists.length})
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {blockedArtists.map((artist) => (
                            <button
                              key={artist}
                              type="button"
                              onClick={() => onUnblockArtist(artist)}
                              title={`Restore ${artist}`}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.04] px-3 py-1 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F06078]/45 hover:text-[#F06078]"
                            >
                              <span>{artist}</span>
                              <RotateCcw className="h-3 w-3 text-[#9696a4]" aria-hidden="true" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {blockedTracks.length > 0 && (
                      <div className="px-4 py-3.5">
                        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#9696a4] tabular-nums">
                          Hidden Songs ({blockedTracks.length})
                        </p>
                        <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                          {blockedTracks.map((entry) => (
                            <div
                              key={entry.id}
                              className="flex items-center justify-between gap-3 py-2.5"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[13px] font-medium text-[#FCFCFC]">
                                  {entry.title}
                                </p>
                                <p className="truncate text-[12px] text-[#9696a4]">
                                  {entry.artist}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => onUnblockTrack(entry.id)}
                                className="inline-flex h-7.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 text-[12px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC]"
                              >
                                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                <span>Restore</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </SectionGroup>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
