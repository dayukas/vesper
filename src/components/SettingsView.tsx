import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowDownToLine,
  Ban,
  Check,
  Cloud,
  Download,
  Folder,
  FolderPlus,
  Globe,
  HardDrive,
  HardDriveDownload,
  Keyboard,
  Loader2,
  LogIn,
  LogOut,
  Minimize2,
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
  MiniPlayerCorner,
  ProviderStatus,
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
  getGlassAccentOption,
  getMiniPlayerThemeOption,
  GLASS_ACCENT_OPTIONS,
  MINI_PLAYER_THEME_OPTIONS,
} from '../utils/theme';

export type SettingsSectionId = 'general' | 'library' | 'playback' | 'sources' | 'privacy';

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
  onEditProfile?: () => void;
  desktopUpdateState?: DesktopUpdateState;
  onCheckForDesktopUpdates?: () => void;
  onInstallDesktopUpdate?: () => void;
  requestedSection?: { section: SettingsSectionId; nonce: number } | null;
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

const NAV_ITEMS: Array<{
  id: SettingsSectionId;
  label: string;
  description: string;
  icon: typeof Palette;
}> = [
  { id: 'general', label: 'General', description: 'Account, theme & app', icon: Palette },
  { id: 'library', label: 'Library & Storage', description: 'Files, offline & cache', icon: Folder },
  { id: 'playback', label: 'Playback', description: 'Audio, shuffle & video', icon: Sliders },
  { id: 'sources', label: 'Sources', description: 'Providers & shortcuts', icon: Globe },
  { id: 'privacy', label: 'Hidden & Blocked', description: 'Muted tracks & artists', icon: Ban },
];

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
  tone = 'accent',
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (next: T) => void;
  ariaLabel: string;
  mono?: boolean;
  tone?: 'accent' | 'neutral';
}) {
  return (
    <div
      className="inline-flex shrink-0 flex-wrap items-center gap-0.5 rounded-lg bg-white/[0.05] p-0.5 ring-1 ring-inset ring-white/[0.06]"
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
            className={`cursor-pointer rounded-md px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors ${
              mono ? 'font-mono tabular-nums' : ''
            } ${
              active
                ? tone === 'accent'
                  ? 'bg-[#D01840] text-[#FCFCFC]'
                  : 'bg-white/[0.14] text-[#FCFCFC]'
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

function SectionCard({
  id,
  headingId,
  title,
  description,
  icon: Icon,
  headerAction,
  children,
}: {
  id?: string;
  headingId: string;
  title: string;
  description?: string;
  icon: typeof Palette;
  headerAction?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className="vesper-settings-card rounded-2xl border border-white/[0.07] bg-[#0e0e13]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#D01840]/12 text-[#F06078]">
            <Icon className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2
              id={headingId}
              className="font-display text-[15.5px] font-semibold tracking-tight text-[#FCFCFC]"
            >
              {title}
            </h2>
            {description && (
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-[#9696a4]">{description}</p>
            )}
          </div>
        </div>
        {headerAction && <div className="shrink-0">{headerAction}</div>}
      </div>
      <div className="divide-y divide-white/[0.06] px-5">{children}</div>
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
      className={`flex flex-wrap justify-between gap-x-6 gap-y-3 py-4 sm:flex-nowrap ${
        align === 'center' ? 'items-center' : 'items-start'
      }`}
    >
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-medium text-[#FCFCFC]">{title}</p>
        {description && (
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-[#9696a4]">{description}</p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">{control}</div>
    </div>
  );
}

function matchesQuery(query: string, ...terms: string[]): boolean {
  if (!query) return true;
  const hay = terms.join(' ').toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((token) => hay.includes(token));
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
  onEditProfile,
  desktopUpdateState,
  onCheckForDesktopUpdates,
  onInstallDesktopUpdate,
  requestedSection = null,
}: SettingsViewProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(
    () => requestedSection?.section ?? 'general'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [newFolderPath, setNewFolderPath] = useState('');
  const [folderError, setFolderError] = useState<string | null>(null);
  const backupFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!requestedSection) return;
    setActiveSection(requestedSection.section);
    setSearchQuery('');
  }, [requestedSection?.nonce, requestedSection?.section]);

  const query = searchQuery.trim();
  const isSearching = query.length > 0;

  const visibleNavItems = useMemo(
    () =>
      NAV_ITEMS.filter((item) => {
        if (item.id === 'privacy' && !onUnblockTrack) return false;
        return true;
      }),
    [onUnblockTrack]
  );

  useEffect(() => {
    if (!visibleNavItems.some((item) => item.id === activeSection)) {
      setActiveSection('general');
    }
  }, [activeSection, visibleNavItems]);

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
  const glassMeta = getGlassAccentOption(activeGlassAccent);
  const activeMiniPlayerTheme = settings.miniPlayerTheme ?? DEFAULT_MINI_PLAYER_THEME;
  const miniThemeMeta = getMiniPlayerThemeOption(activeMiniPlayerTheme);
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

  // Match visibility helpers (when searching, show matching cards from all sections)
  const showCard = (section: SettingsSectionId, keywords: string) =>
    isSearching ? matchesQuery(query, keywords) : activeSection === section;

  const showAccountCard = showCard(
    'general',
    'account cloud sync google sign in sign out firebase profile pwa install backup cross device'
  );
  const showAppearanceCard = showCard(
    'general',
    'appearance theme obsidian pure black oled amoled 100% true black glassy frosted liquid glass accent color mini player transparent crystal clear glow matte'
  );
  const showDesktopTrayCard =
    isDesktopRuntime &&
    (Boolean(onToggleCloseToTray) || Boolean(onToggleDiscordRpc)) &&
    showCard('general', 'desktop close system tray background windows quit discord rich presence activity status profile listening paused timer logo');
  const showDesktopUpdatesCard =
    isDesktopRuntime &&
    Boolean(desktopUpdateState) &&
    showCard('general', 'desktop updates version release github check install');

  const showLocalFilesCard = showCard(
    'library',
    'add local audio files import mp3 flac wav m4a alac ogg folders watch directory scan path'
  );
  const showOfflineCard = showCard(
    'library',
    'offline mode saved downloaded music airplane storage bytes clear remove save file quality strict match preview providers source picker'
  );
  const showCacheCard = showCard(
    'library',
    'disk cache limit 500 mb 1 gb 2 gb storage shards clear cache library backup json export import restore'
  );

  const showAudioCard = showCard(
    'playback',
    'audio output device routing wasapi exclusive lossless dac windows mixer bit perfect'
  );
  const showPlaybackCard = showCard(
    'playback',
    'playback background screen lock crossfade gapless fewer repeats smart shuffle true random start screen home explore library favorites infinite autoplay playlist sync auto recheck spotify interval youtube video mini player corner audio only compact expanded'
  );

  const showSourcesCard = showCard(
    'sources',
    `online streaming sources providers built in api ${providers.map((p) => `${p.name} ${p.role} ${p.desc}`).join(' ')}`
  );
  const showShortcutsCard = showCard(
    'sources',
    `keyboard shortcuts hotkeys ${SHORTCUTS.map((s) => `${s.keys} ${s.label}`).join(' ')}`
  );

  const showHiddenCard =
    Boolean(onUnblockTrack) &&
    showCard(
      'privacy',
      `hidden blocked tracks artists never play again restore unblock mute ${blockedArtists.join(' ')} ${blockedTracks
        .map((t) => `${t.title} ${t.artist}`)
        .join(' ')}`
    );

  const hasAnyVisibleCard =
    showAccountCard ||
    showAppearanceCard ||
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

  return (
    <div className="mx-auto max-w-[1040px] px-4 py-5 pb-14 sm:px-6 md:py-7 md:pb-16">
      {/* Page Header + Search */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.07] pb-5">
        <div className="min-w-0">
          <h1 className="font-display text-[26px] font-bold tracking-tight text-[#FCFCFC] sm:text-[30px]">
            Settings
          </h1>
          <p className="mt-1 text-[13.5px] text-[#9696a4]">
            Manage your account, appearance, local files, storage, and playback preferences.
          </p>
        </div>

        <div className="relative w-full sm:w-[270px]">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#9696a4]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search settings…"
            aria-label="Search settings"
            data-testid="settings-search-input"
            className="h-9.5 w-full rounded-lg border border-white/[0.08] bg-white/[0.04] pr-8 pl-9 text-[13px] text-[#FCFCFC] placeholder-[#9696a4] transition-colors focus:border-[#F06078]/60 focus:bg-white/[0.06] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear settings search"
              className="absolute top-1/2 right-2 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[#9696a4] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Main Two-Column Settings Layout */}
      <div className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
        {/* Mobile Horizontal Tabs */}
        {!isSearching && (
          <nav
            aria-label="Settings categories"
            className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 lg:hidden"
          >
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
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
                  onClick={() => setActiveSection(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#D01840]/18 text-[#FCFCFC] ring-1 ring-inset ring-[#F06078]/35'
                      : 'bg-white/[0.03] text-[#9696a4] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${active ? 'text-[#F06078]' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                  {count > 0 && (
                    <span className="font-mono text-[11px] text-[#9696a4] tabular-nums">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        )}

        {/* Desktop Sticky Category Sidebar */}
        <aside className="hidden lg:block lg:w-[216px] lg:shrink-0">
          <nav
            aria-label="Settings categories"
            className="sticky top-6 flex flex-col gap-1"
          >
            {visibleNavItems.map((item) => {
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
                  onClick={() => {
                    setSearchQuery('');
                    setActiveSection(item.id);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`group flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors ${
                    active
                      ? 'bg-white/[0.07] text-[#FCFCFC]'
                      : 'text-[#9696a4] hover:bg-white/[0.04] hover:text-[#FCFCFC]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 shrink-0 transition-colors ${
                        active ? 'text-[#F06078]' : 'text-[#9696a4] group-hover:text-[#FCFCFC]'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-medium leading-tight">
                        {item.label}
                      </p>
                      <p className="mt-0.5 truncate text-[11.5px] leading-tight text-[#9696a4]">
                        {item.description}
                      </p>
                    </div>
                  </div>
                  {count > 0 && (
                    <span className="shrink-0 font-mono text-[11px] text-[#9696a4] tabular-nums">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Active Section Content */}
        <div className="min-w-0 flex-1 space-y-5">
          {isSearching && hasAnyVisibleCard && (
            <div className="flex items-center justify-between gap-2 text-[12.5px] text-[#9696a4]">
              <span>
                Showing results for <span className="font-medium text-[#FCFCFC]">&ldquo;{query}&rdquo;</span>
              </span>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="cursor-pointer font-medium text-[#F06078] transition-colors hover:text-[#FCFCFC]"
              >
                Clear search
              </button>
            </div>
          )}

          {!hasAnyVisibleCard && (
            <div className="vesper-settings-card flex flex-col items-center justify-center rounded-2xl border border-white/[0.07] bg-[#0e0e13] px-6 py-12 text-center">
              <Search className="h-6 w-6 text-[#9696a4]" aria-hidden="true" />
              <p className="mt-3 font-display text-[15px] font-semibold text-[#FCFCFC]">
                No settings match &ldquo;{query}&rdquo;
              </p>
              <p className="mt-1 text-[13px] text-[#9696a4]">
                Try searching for theme, local files, offline, cache, crossfade, or shortcuts.
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="mt-4 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.08] px-4 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.14]"
              >
                Clear search
              </button>
            </div>
          )}

          {/* ───────────── GENERAL: Account & Cloud Sync ───────────── */}
          {showAccountCard && (
            <SectionCard
              headingId="settings-account-heading"
              title="Account & Cloud Sync"
              description="Sync playlists, Favorites, history, EQ, and settings across devices with Google."
              icon={Cloud}
              headerAction={<PWAInstallButton />}
            >
              <div className="py-4">
                {user ? (
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-3.5">
                      <UserAvatar
                        photoUrl={user.photoUrl}
                        displayName={user.displayName}
                        sizeClass="h-11 w-11"
                        textClass="text-[15px]"
                        iconClass="h-5 w-5"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-semibold text-[#FCFCFC]">
                          {user.displayName}
                          {user.username ? (
                            <span className="ml-1.5 font-normal text-[#9696a4]">
                              {formatUserHandle(user)}
                            </span>
                          ) : null}
                        </p>
                        <p className="truncate text-[12.5px] text-[#9696a4]">
                          {user.email} · <span className="text-[#70d69c]">Cloud connected</span>
                        </p>
                        {lastCloudSyncedAt && (
                          <p className="mt-0.5 text-[11.5px] text-[#9696a4] tabular-nums">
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
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.07] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12]"
                        >
                          <Pencil className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                          <span>Edit profile</span>
                        </button>
                      )}
                      {onSyncNow && (
                        <button
                          type="button"
                          disabled={cloudSyncing || !isOnline || settings.offlineMode}
                          onClick={onSyncNow}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.07] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-45"
                        >
                          {cloudSyncing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                          )}
                          <span>{cloudSyncing ? 'Syncing…' : 'Sync Now'}</span>
                        </button>
                      )}
                      {onSignOut && (
                        <button
                          type="button"
                          onClick={onSignOut}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.1] px-3.5 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:border-[#F85038]/50 hover:text-[#F85038]"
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
                      <p className="mt-0.5 text-[12.5px] text-[#9696a4]">
                        Your library stays local right now. Sign in with Google to back it up to the cloud.
                      </p>
                    </div>
                    {onSignIn && (
                      <button
                        type="button"
                        disabled={!isOnline || settings.offlineMode}
                        onClick={onSignIn}
                        data-testid="settings-google-signin-btn"
                        className="inline-flex h-9.5 shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-[#D01840] px-4 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {authBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <LogIn className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>{authBusy ? 'Waiting for browser…' : 'Sign in with Google'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </SectionCard>
          )}

          {/* ───────────── GENERAL: Appearance & Theme ───────────── */}
          {showAppearanceCard && (
            <SectionCard
              headingId="settings-appearance-heading"
              title="Appearance & Theme"
              description="Switch between Obsidian matte dark, 100% Pure Black OLED, and frosted Glassy surfaces."
              icon={Palette}
            >
              {/* Theme Mode Cards */}
              <div className="py-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <button
                    type="button"
                    aria-pressed={activeTheme === 'obsidian'}
                    onClick={() => onUpdateSettings({ theme: 'obsidian' })}
                    className={`flex cursor-pointer flex-col gap-3 rounded-xl border p-3 text-left transition-colors ${
                      activeTheme === 'obsidian'
                        ? 'border-[#F06078] bg-white/[0.05]'
                        : 'border-white/[0.07] bg-white/[0.02] hover:border-white/[0.16]'
                    }`}
                  >
                    <div className="relative h-20 w-full overflow-hidden rounded-lg border border-white/[0.08] bg-[#070709] p-2.5">
                      <div className="flex h-full gap-2">
                        <div className="w-8 rounded bg-[#09090e] ring-1 ring-white/[0.06]" />
                        <div className="flex flex-1 flex-col justify-between">
                          <div className="flex items-center gap-1.5">
                            <span className="h-2 w-10 rounded-full bg-white/[0.22]" />
                            <span className="h-2 w-2 rounded-full bg-[#D01840]" />
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            <span className="h-7 rounded bg-[#141419] ring-1 ring-white/[0.05]" />
                            <span className="h-7 rounded bg-[#141419] ring-1 ring-white/[0.05]" />
                            <span className="h-7 rounded bg-[#141419] ring-1 ring-white/[0.05]" />
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-display text-[13.5px] font-semibold text-[#FCFCFC]">
                          Obsidian
                        </p>
                        <p className="text-[12px] text-[#9696a4]">
                          Matte dark · Default
                        </p>
                      </div>
                      {activeTheme === 'obsidian' && (
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC]">
                          <Check className="h-3 w-3 stroke-[2.75]" aria-hidden="true" />
                        </span>
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    aria-pressed={activeTheme === 'black'}
                    onClick={() => onUpdateSettings({ theme: 'black' })}
                    className={`flex cursor-pointer flex-col gap-3 rounded-xl border p-3 text-left transition-colors ${
                      activeTheme === 'black'
                        ? 'border-[#F06078] bg-white/[0.05]'
                        : 'border-white/[0.09] bg-black hover:border-white/[0.22]'
                    }`}
                  >
                    <div className="relative h-20 w-full overflow-hidden rounded-lg border border-white/[0.14] bg-[#000000] p-2.5">
                      <div className="flex h-full gap-2">
                        <div className="w-8 rounded border border-white/[0.12] bg-[#000000]" />
                        <div className="flex flex-1 flex-col justify-between">
                          <div className="flex items-center gap-1.5">
                            <span className="h-2 w-10 rounded-full bg-white/[0.34]" />
                            <span className="h-2 w-2 rounded-full bg-[#D01840]" />
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            <span className="h-7 rounded border border-white/[0.12] bg-[#000000]" />
                            <span className="h-7 rounded border border-white/[0.12] bg-[#000000]" />
                            <span className="h-7 rounded border border-white/[0.12] bg-[#000000]" />
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-display text-[13.5px] font-semibold text-[#FCFCFC]">
                          Pure Black
                        </p>
                        <p className="text-[12px] text-[#9696a4]">
                          100% true black · OLED
                        </p>
                      </div>
                      {activeTheme === 'black' && (
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC]">
                          <Check className="h-3 w-3 stroke-[2.75]" aria-hidden="true" />
                        </span>
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    aria-pressed={activeTheme === 'glassy'}
                    onClick={() => onUpdateSettings({ theme: 'glassy' })}
                    className={`flex cursor-pointer flex-col gap-3 rounded-xl border p-3 text-left transition-colors ${
                      activeTheme === 'glassy'
                        ? 'border-[#F06078] bg-white/[0.06]'
                        : 'border-white/[0.07] bg-white/[0.02] hover:border-white/[0.16]'
                    }`}
                  >
                    <div
                      className="relative h-20 w-full overflow-hidden rounded-lg border border-white/[0.18] p-2.5"
                      style={{
                        background: `radial-gradient(circle at 18% 20%, rgba(${glassMeta.rgb}, 0.45) 0%, transparent 58%), radial-gradient(circle at 86% 78%, rgba(${glassMeta.secondaryRgb}, 0.42) 0%, transparent 60%), #080c17`,
                      }}
                    >
                      <div className="flex h-full gap-2">
                        <div className="w-8 rounded border border-white/[0.16] bg-white/[0.08] backdrop-blur-md" />
                        <div className="flex flex-1 flex-col justify-between">
                          <div className="flex items-center gap-1.5">
                            <span className="h-2 w-10 rounded-full bg-white/[0.45]" />
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: glassMeta.accent }}
                            />
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            <span className="h-7 rounded border border-white/[0.14] bg-white/[0.1] backdrop-blur-md" />
                            <span className="h-7 rounded border border-white/[0.14] bg-white/[0.1] backdrop-blur-md" />
                            <span className="h-7 rounded border border-white/[0.14] bg-white/[0.1] backdrop-blur-md" />
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-display text-[13.5px] font-semibold text-[#FCFCFC]">
                          Glassy
                        </p>
                        <p className="text-[12px] text-[#9696a4]">
                          Frosted liquid glass · {glassMeta.label}
                        </p>
                      </div>
                      {activeTheme === 'glassy' && (
                        <span
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[#070709]"
                          style={{ backgroundColor: glassMeta.accent }}
                        >
                          <Check className="h-3 w-3 stroke-[2.75]" aria-hidden="true" />
                        </span>
                      )}
                    </div>
                  </button>
                </div>
              </div>

              {/* Glassy Accent Swatches */}
              <div className="py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[13.5px] font-medium text-[#FCFCFC]">Glassy theme color</p>
                    <p className="mt-0.5 text-[12px] text-[#9696a4]">
                      {activeTheme === 'glassy'
                        ? 'Choose the glow and accent color used across Glassy surfaces.'
                        : 'Select a swatch to preview and switch straight to Glassy.'}
                    </p>
                  </div>
                  <span className="text-[12px] font-medium text-[#B8B8C0]">{glassMeta.label}</span>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {GLASS_ACCENT_OPTIONS.map((opt) => {
                    const isSelected = activeGlassAccent === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => onUpdateSettings({ theme: 'glassy', glassAccent: opt.id })}
                        className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
                          isSelected
                            ? 'border-white/[0.3] bg-white/[0.1] text-[#FCFCFC]'
                            : 'border-white/[0.08] bg-white/[0.02] text-[#B8B8C0] hover:border-white/[0.18] hover:text-[#FCFCFC]'
                        }`}
                      >
                        <span
                          className="h-3 w-3 shrink-0 rounded-full ring-1 ring-white/25"
                          style={{
                            background: `linear-gradient(135deg, ${opt.soft}, ${opt.accent} 55%, ${opt.deep})`,
                          }}
                          aria-hidden="true"
                        />
                        <span className="whitespace-nowrap">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Mini Player Theme */}
              <div className="py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[13.5px] font-medium text-[#FCFCFC]">Mini player theme</p>
                    <p className="mt-0.5 text-[12px] text-[#9696a4]">
                      Set the transparency and tint of the floating lyrics and queue window.
                    </p>
                  </div>
                  <span className="text-[12px] font-medium text-[#B8B8C0]">
                    {miniThemeMeta.label}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {MINI_PLAYER_THEME_OPTIONS.map((opt) => {
                    const selected = activeMiniPlayerTheme === opt.id;
                    const overlayStyle: React.CSSProperties =
                      opt.id === 'clear'
                        ? {
                            background: 'transparent',
                            backdropFilter: 'none',
                            borderColor: 'rgba(255, 255, 255, 0.36)',
                          }
                        : opt.id === 'glass'
                          ? {
                              background: 'rgba(18, 24, 40, 0.36)',
                              backdropFilter: 'blur(8px)',
                              borderColor: 'rgba(255, 255, 255, 0.24)',
                            }
                          : opt.id === 'ambient'
                            ? {
                                background: `linear-gradient(155deg, rgba(${glassMeta.rgb}, 0.34), rgba(10, 12, 22, 0.42))`,
                                backdropFilter: 'blur(9px)',
                                borderColor: `rgba(${glassMeta.rgb}, 0.45)`,
                              }
                            : {
                                background: '#070709',
                                borderColor: 'rgba(255, 255, 255, 0.14)',
                              };

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => onUpdateSettings({ miniPlayerTheme: opt.id })}
                        className={`flex cursor-pointer flex-col gap-2 rounded-xl border p-2 text-left transition-colors ${
                          selected
                            ? 'border-[#F06078] bg-white/[0.06]'
                            : 'border-white/[0.07] bg-white/[0.02] hover:border-white/[0.16]'
                        }`}
                      >
                        <div
                          className="relative h-11 w-full overflow-hidden rounded-lg"
                          style={{
                            background: `linear-gradient(135deg, rgba(${glassMeta.rgb}, 0.65) 0%, #3b1d5a 52%, rgba(${glassMeta.secondaryRgb}, 0.65) 100%)`,
                          }}
                        >
                          <div className="flex h-full items-center justify-center p-1.5">
                            <div
                              className="flex h-full w-full flex-col items-center justify-center gap-0.5 rounded border px-1.5"
                              style={overlayStyle}
                            >
                              <span
                                className="h-1 w-8 rounded-full bg-white/90"
                                style={{ boxShadow: '0 1px 4px rgba(0,0,0,0.8)' }}
                              />
                              <span
                                className="h-1 w-6 rounded-full bg-white/55"
                                style={{ boxShadow: '0 1px 4px rgba(0,0,0,0.8)' }}
                              />
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-1 px-0.5">
                          <span className="truncate text-[12px] font-medium text-[#FCFCFC]">
                            {opt.label}
                          </span>
                          {selected && (
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#F06078]"
                              aria-hidden="true"
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </SectionCard>
          )}

          {/* ───────────── GENERAL (Desktop only): Desktop Behavior ───────────── */}
          {showDesktopTrayCard && (
            <SectionCard
              headingId="settings-desktop-tray-heading"
              title="Desktop Behavior"
              description="Windows desktop integration and background playback controls."
              icon={Minimize2}
            >
              {onToggleCloseToTray && (
                <SettingRow
                  title="Close to System Tray"
                  description="Keep music playing when you close the window. Right-click the Vesper tray icon for quick controls or to quit."
                  control={
                    <ToggleSwitch
                      checked={closeToTray}
                      onChange={() => onToggleCloseToTray(!closeToTray)}
                      ariaLabel="Close to System Tray"
                    />
                  }
                />
              )}
              {onToggleDiscordRpc && (
                <SettingRow
                  title="Show activity on Discord"
                  description="Display Vesper and the song you're listening to on your Discord profile when the Discord app is running."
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
                  title="Discord member-list status"
                  description="Choose what friends see next to your name in Discord server lists while playing."
                  control={
                    <div className="inline-flex rounded-lg bg-white/[0.05] p-0.5" role="group" aria-label="Discord status display mode">
                      {(
                        [
                          { value: 'track', label: 'Track' },
                          { value: 'artist', label: 'Artist' },
                          { value: 'app', label: 'Vesper' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={discordDisplayMode === opt.value}
                          onClick={() => onChangeDiscordDisplayMode(opt.value)}
                          className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors whitespace-nowrap ${
                            discordDisplayMode === opt.value
                              ? 'bg-[#D01840] text-[#FCFCFC]'
                              : 'text-[#9696a4] hover:text-[#FCFCFC]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  }
                />
              )}
              {onToggleDiscordRpc && discordRpcEnabled && onChangeDiscordPauseBehavior && (
                <SettingRow
                  title="When paused"
                  description="Clear status matches Spotify and stops Discord from counting upward while paused. Upload Vesper's icon in Discord Developer Portal to show the logo next to Listening to Vesper."
                  control={
                    <div className="inline-flex rounded-lg bg-white/[0.05] p-0.5" role="group" aria-label="Discord pause behavior">
                      {(
                        [
                          { value: 'clear', label: 'Clear status' },
                          { value: 'show_paused', label: 'Show paused' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={discordPauseBehavior === opt.value}
                          onClick={() => onChangeDiscordPauseBehavior(opt.value)}
                          className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors whitespace-nowrap ${
                            discordPauseBehavior === opt.value
                              ? 'bg-[#D01840] text-[#FCFCFC]'
                              : 'text-[#9696a4] hover:text-[#FCFCFC]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  }
                />
              )}
            </SectionCard>
          )}

          {/* ───────────── GENERAL (Desktop only): Updates ───────────── */}
          {showDesktopUpdatesCard && desktopUpdateState && (
            <SectionCard
              headingId="settings-updates-heading"
              title="Desktop Updates"
              description={
                desktopUpdateState.currentVersion
                  ? `Vesper v${desktopUpdateState.currentVersion} · Signed releases from GitHub`
                  : 'Signed releases from GitHub'
              }
              icon={ArrowDownToLine}
              headerAction={
                <div className="flex items-center gap-2">
                  {desktopUpdateState.status === 'available' &&
                    desktopUpdateState.availableUpdate &&
                    onInstallDesktopUpdate && (
                      <button
                        type="button"
                        onClick={onInstallDesktopUpdate}
                        className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg bg-[#D01840] px-3.5 text-[12px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e11d48]"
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
                      className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.07] px-3.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {desktopUpdateState.status === 'checking' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {desktopUpdateState.status === 'checking'
                          ? 'Checking…'
                          : 'Check for Updates'}
                      </span>
                    </button>
                  )}
                </div>
              }
            >
              <div className="py-3.5 text-[12.5px]">
                {desktopUpdateState.status === 'up-to-date' && (
                  <p className="text-[#70d69c]">You&apos;re running the latest version of Vesper.</p>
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
                    Vesper checks automatically for signed updates while you&apos;re online.
                  </p>
                )}
              </div>
            </SectionCard>
          )}

          {/* ───────────── LIBRARY: Local Audio Files & Folders ───────────── */}
          {showLocalFilesCard && (
            <SectionCard
              headingId="settings-folders-heading"
              title="Local Audio Files & Folders"
              description="Import tracks directly from your device or watch directories for lossless audio."
              icon={Folder}
            >
              {onOpenAddLocal && (
                <SettingRow
                  title="Add local audio files"
                  description="Import MP3, FLAC, WAV, ALAC, M4A, or OGG files straight into your Vesper library."
                  control={
                    <button
                      type="button"
                      onClick={onOpenAddLocal}
                      data-testid="settings-add-local-files-btn"
                      className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
                    >
                      <FolderPlus className="h-4 w-4" aria-hidden="true" />
                      <span>Add Local Files</span>
                    </button>
                  }
                />
              )}

              <div className="py-4">
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">Watched folders</p>
                <p className="mt-0.5 text-[12.5px] text-[#9696a4]">
                  Directories scanned for FLAC, WAV, ALAC, MP3, and M4A tracks.
                </p>

                {settings.localFolders.length === 0 ? (
                  <p className="mt-3 text-[12.5px] text-[#9696a4]">
                    No folders added yet. Enter a local path below to start watching it.
                  </p>
                ) : (
                  <div className="mt-3 divide-y divide-white/[0.06] border-y border-white/[0.06]">
                    {settings.localFolders.map((folder) => (
                      <div
                        key={folder}
                        className="flex items-center justify-between gap-3 py-2.5"
                      >
                        <p className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-[#FCFCFC]">
                          {folder}
                        </p>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onScanFolder(folder)}
                            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 text-[12px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.11] hover:text-[#FCFCFC]"
                          >
                            <RefreshCw className="h-3 w-3" aria-hidden="true" />
                            <span>Scan</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveFolder(folder)}
                            aria-label={`Remove folder ${folder}`}
                            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#9696a4] transition-colors hover:bg-white/[0.07] hover:text-[#F85038]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={handleAddFolder} className="mt-3.5 flex flex-wrap items-center gap-2">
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
                    className="h-9.5 min-w-[200px] flex-1 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 font-mono text-[13px] text-[#FCFCFC] placeholder-[#9696a4] focus:border-[#F06078]/60 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex h-9.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.08] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#D01840]"
                  >
                    <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add Folder</span>
                  </button>
                </form>
                {folderError && (
                  <p className="mt-2 text-[12px] text-[#F85038]" role="alert">
                    {folderError}
                  </p>
                )}
              </div>
            </SectionCard>
          )}

          {/* ───────────── LIBRARY: Offline Mode & Saved Music ───────────── */}
          {showOfflineCard && (
            <SectionCard
              headingId="settings-offline-heading"
              title="Offline Mode & Saved Music"
              description="Save songs inside Vesper for zero-signal playback, or export audio files to your device."
              icon={HardDriveDownload}
              headerAction={
                onClearOfflineTracks && offlineTracks.length > 0 ? (
                  <button
                    type="button"
                    onClick={onClearOfflineTracks}
                    className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F85038]/50 hover:text-[#F85038]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="tabular-nums">Clear ({offlineTracks.length})</span>
                  </button>
                ) : undefined
              }
            >
              <SettingRow
                title="Offline Mode"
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
                description="Rejects remixes, extended mixes, covers, and wrong-length versions so offline downloads match the studio track."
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
                description="When no full-length open stream matches, fall back to official iTunes or Deezer 30-second previews."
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
                title="Download quality preference"
                description="Prefer lossless/high-bitrate sources when available, or smaller standard files to save space."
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
                description="Automatically download the best verified match, or open the source picker to preview and choose yourself."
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

              <div className="border-t border-white/[0.06] py-3.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[13px] font-medium text-[#FCFCFC]">Download providers</p>
                    <p className="text-[12px] text-[#9696a4]">
                      Toggle which open-audio and preview sources Vesper checks when downloading.
                    </p>
                  </div>
                  {(settings.offlineDisabledProviders?.length ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ offlineDisabledProviders: [] })}
                      className="text-[12px] font-medium text-[#F06078] hover:underline whitespace-nowrap"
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
                        className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-[#c8c8d4] whitespace-nowrap"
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

              <div className="border-t border-white/[0.06] py-4">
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
                  <p className="mt-2 text-[12.5px] text-[#9696a4]">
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
            </SectionCard>
          )}

          {/* ───────────── LIBRARY: Disk Cache & Backup ───────────── */}
          {showCacheCard && (
            <SectionCard
              headingId="settings-cache-heading"
              title="Cache & Backup"
              description="Storage limit for stream metadata, artwork thumbnails, lyrics, and local backups."
              icon={HardDrive}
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
              <div className="flex flex-wrap items-center gap-4 py-4">
                <div className="min-w-[200px] flex-1">
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-[12.5px]">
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
                  className="inline-flex h-8.5 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F85038]/50 hover:text-[#F85038] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clear Cache</span>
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
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.07] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12]"
                        >
                          <Download className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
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
                            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#D01840] px-3.5 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e01e4a]"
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
            </SectionCard>
          )}

          {/* ───────────── PLAYBACK: Audio Output ───────────── */}
          {showAudioCard && (
            <SectionCard
              headingId="settings-audio-heading"
              title="Audio Output"
              description="Device routing and exclusive mode for lossless desktop playback."
              icon={Volume2}
            >
              <div className="py-4">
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
                  className="h-10 w-full rounded-lg border border-white/[0.08] bg-[#141419] px-3 text-[13px] text-[#FCFCFC] focus:border-[#F06078]/60 focus:outline-none"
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
                description="Bypass the Windows mixer for bit-perfect FLAC/WAV output when connected to the desktop audio engine."
                control={
                  <ToggleSwitch
                    checked={settings.wasapiExclusive}
                    onChange={() => onUpdateSettings({ wasapiExclusive: !settings.wasapiExclusive })}
                    ariaLabel="Toggle WASAPI Exclusive Mode"
                  />
                }
              />
            </SectionCard>
          )}

          {/* ───────────── PLAYBACK: Controls & Queue ───────────── */}
          {showPlaybackCard && (
            <SectionCard
              headingId="settings-playback-heading"
              title="Playback & Smart Shuffle"
              description="Tune transitions, background listening, queue ordering, and mini-player video mode."
              icon={Sliders}
            >
              <SettingRow
                title="Background Playback"
                description="Keep audio playing with your screen locked or while switching apps, with lock-screen media controls."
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

              {/* Crossfade Slider */}
              <div className="py-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="settings-crossfade-slider"
                    className="text-[13.5px] font-medium text-[#FCFCFC]"
                  >
                    Crossfade duration
                  </label>
                  <span className="font-mono text-[12.5px] font-medium text-[#F06078] tabular-nums">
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
                title="Fewer Repeats"
                description="Widens artist and track spacing across shuffled queues for fresher sessions."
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
                  title="Shuffle Algorithm"
                  description="Smart spaces out artists; True Random uses an unbiased Fisher-Yates order."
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
                  title="Start Screen"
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
                title="Infinite Autoplay"
                description="Automatically queues similar songs when playback reaches the end."
                control={
                  <ToggleSwitch
                    checked={settings.autoplay}
                    onChange={() => onUpdateSettings({ autoplay: !settings.autoplay })}
                    ariaLabel="Toggle Infinite Autoplay"
                  />
                }
              />

              <SettingRow
                title="Playlist Auto-Recheck"
                description="Checks imported Spotify links for new songs and syncs them automatically."
                control={
                  <SegmentedRadio
                    value={settings.playlistSyncIntervalMin}
                    options={[
                      { value: 15, label: '15 min' },
                      { value: 30, label: '30 min' },
                      { value: 60, label: '1 hr' },
                      { value: 0, label: 'Off' },
                    ]}
                    onChange={(value) => onUpdateSettings({ playlistSyncIntervalMin: value })}
                    ariaLabel="Imported playlist auto-recheck interval"
                  />
                }
              />

              <div className="space-y-3 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-medium text-[#FCFCFC]">
                      YouTube Video Mini-Player
                    </p>
                    <p className="mt-0.5 text-[12.5px] text-[#9696a4]">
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
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="text-[12.5px] text-[#9696a4]">Default floating corner</span>
                  <SegmentedRadio
                    value={settings.youtubeMiniPlayerCorner}
                    options={MINI_PLAYER_CORNER_OPTIONS}
                    onChange={(value) => onUpdateSettings({ youtubeMiniPlayerCorner: value })}
                    ariaLabel="Mini-player default corner"
                    tone="neutral"
                  />
                </div>
              </div>
            </SectionCard>
          )}

          {/* ───────────── SOURCES: Built-in Streaming & Metadata ───────────── */}
          {showSourcesCard && (
            <SectionCard
              headingId="settings-online-heading"
              title="Online Streaming Sources"
              description="Built-in music and metadata catalogs enabled for every listener — no API keys needed."
              icon={Globe}
              headerAction={
                <span className="font-mono text-[11.5px] font-medium text-[#F06078]">
                  12 built in
                </span>
              }
            >
              <div className="grid grid-cols-1 divide-y divide-white/[0.06] py-1 sm:grid-cols-2 sm:gap-x-8 sm:divide-y-0">
                {providers.map((provider, idx) => (
                  <div
                    key={provider.name}
                    className={`flex items-start justify-between gap-3 py-3.5 ${
                      idx >= 2 ? 'sm:border-t sm:border-white/[0.06]' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-medium text-[#FCFCFC]">{provider.name}</p>
                      <p className="mt-0.5 text-[11.5px] text-[#9696a4]">
                        <span className="font-mono">{provider.role}</span> ·{' '}
                        <span className={provider.active ? 'text-[#F06078]' : 'text-[#9696a4]'}>
                          {provider.status}
                        </span>
                      </p>
                      <p className="mt-1 text-[12px] leading-relaxed text-[#9696a4]">
                        {provider.desc}
                      </p>
                    </div>
                    <Check
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        provider.active ? 'text-[#F06078]' : 'text-white/25'
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                ))}
              </div>
            </SectionCard>
          )}

          {/* ───────────── SOURCES: Keyboard Shortcuts ───────────── */}
          {showShortcutsCard && (
            <SectionCard
              headingId="settings-shortcuts-heading"
              title="Keyboard Shortcuts"
              description="Quick keys for playback, seeking, lyrics, queue, and instant search."
              icon={Keyboard}
            >
              <div className="grid grid-cols-1 gap-x-8 py-2 sm:grid-cols-2">
                {SHORTCUTS.map((shortcut) => (
                  <div
                    key={shortcut.keys}
                    className="flex items-center justify-between gap-3 border-b border-white/[0.06] py-2.5 last:border-b-0 sm:[&:nth-last-child(-n+2)]:border-b-0"
                  >
                    <span className="text-[13px] text-[#B8B8C0]">{shortcut.label}</span>
                    <kbd className="rounded-md bg-white/[0.07] px-2 py-1 font-mono text-[11px] font-medium text-[#FCFCFC] ring-1 ring-inset ring-white/[0.08]">
                      {shortcut.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </SectionCard>
          )}

          {/* ───────────── PRIVACY: Hidden Tracks & Artists ───────────── */}
          {showHiddenCard && onUnblockTrack && (
            <SectionCard
              headingId="settings-hidden-heading"
              title="Hidden Tracks & Artists"
              description="Blocked from Home, Mixes, and Infinite Autoplay. Restore anything anytime."
              icon={Ban}
              headerAction={
                blockedCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClearBlockedTracks?.();
                      onClearBlockedArtists?.();
                    }}
                    className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F06078]/45 hover:text-[#F06078]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="tabular-nums">Restore all ({blockedCount})</span>
                  </button>
                ) : undefined
              }
            >
              {blockedCount === 0 ? (
                <div className="py-6 text-center">
                  <p className="text-[13.5px] font-medium text-[#FCFCFC]">Nothing hidden yet</p>
                  <p className="mt-1 text-[12.5px] text-[#9696a4]">
                    Open Playback Tools in the player bar to hide a song or artist permanently.
                  </p>
                </div>
              ) : (
                <>
                  {blockedArtists.length > 0 && onUnblockArtist && (
                    <div className="py-4">
                      <p className="mb-2.5 text-[11.5px] font-semibold uppercase tracking-wide text-[#9696a4] tabular-nums">
                        Hidden Artists ({blockedArtists.length})
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {blockedArtists.map((artist) => (
                          <button
                            key={artist}
                            type="button"
                            onClick={() => onUnblockArtist(artist)}
                            title={`Restore ${artist}`}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.09] bg-white/[0.04] px-3 py-1.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F06078]/45 hover:text-[#F06078]"
                          >
                            <span>{artist}</span>
                            <RotateCcw className="h-3 w-3 text-[#9696a4]" aria-hidden="true" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {blockedTracks.length > 0 && (
                    <div className="py-4">
                      <p className="mb-2 text-[11.5px] font-semibold uppercase tracking-wide text-[#9696a4] tabular-nums">
                        Hidden Songs ({blockedTracks.length})
                      </p>
                      <div className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                        {blockedTracks.map((entry) => (
                          <div
                            key={entry.id}
                            className="flex items-center justify-between gap-3 py-2.5"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[13.5px] font-medium text-[#FCFCFC]">
                                {entry.title}
                              </p>
                              <p className="truncate text-[12px] text-[#9696a4]">{entry.artist}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onUnblockTrack(entry.id)}
                              className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-white/[0.06] px-3 text-[12px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC]"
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
            </SectionCard>
          )}
        </div>
      </div>
    </div>
  );
}
