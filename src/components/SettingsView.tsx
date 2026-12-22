import { useEffect, useRef, useState } from 'react';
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
  Headphones,
  Infinity as InfinityIcon,
  Loader2,
  LogIn,
  LogOut,
  Minimize2,
  MonitorPlay,
  Palette,
  RefreshCw,
  RotateCcw,
  Shuffle,
  Sliders,
  Trash2,
  Upload,
  Volume2,
  WifiOff,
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
import { formatBytes } from '../utils/offline';
import type { DesktopUpdateState } from '../utils/desktopUpdater';
import type { BlockedTrackEntry, ShuffleMode, StartScreen } from '../utils/playbackTools';
import { PWAInstallButton } from './PWAInstallButton';
import {
  DEFAULT_GLASS_ACCENT,
  DEFAULT_MINI_PLAYER_THEME,
  DEFAULT_THEME_MODE,
  getGlassAccentOption,
  getMiniPlayerThemeOption,
  GLASS_ACCENT_OPTIONS,
  MINI_PLAYER_THEME_OPTIONS,
} from '../utils/theme';

interface SettingsViewProps {
  settings: AppSettings;
  cacheStats: CacheStats;
  providerStatus: ProviderStatus;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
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
  desktopUpdateState?: DesktopUpdateState;
  onCheckForDesktopUpdates?: () => void;
  onInstallDesktopUpdate?: () => void;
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

export function SettingsView({
  settings,
  cacheStats,
  providerStatus,
  onUpdateSettings,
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
  desktopUpdateState,
  onCheckForDesktopUpdates,
  onInstallDesktopUpdate,
}: SettingsViewProps) {
  const [newFolderPath, setNewFolderPath] = useState('');
  const [folderError, setFolderError] = useState<string | null>(null);
  const backupFileRef = useRef<HTMLInputElement>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.photoUrl]);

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
    cacheStats.usedBytes === 0 ? 0 : Math.max(1, Math.round((cacheStats.usedMb / settings.diskCacheLimitMb) * 100))
  );

  return (
    <div className="mx-auto max-w-[920px] space-y-5 px-4 py-5 pb-12 sm:space-y-6 sm:px-6 md:py-6 md:pb-14">
      {/* Header */}
      <div className="border-b border-[#202024] pb-4">
        <h1 className="font-display text-[24px] font-bold tracking-tight text-[#FCFCFC] sm:text-[28px]">
          Settings
        </h1>
        <p className="mt-1 text-[13.5px] text-[#9696a4]">
          Configure local library folders, cache limits, online streaming sources, audio output routing, and shuffle behavior.
        </p>
      </div>

      {/* Appearance & Theme Selector (Obsidian vs Glassy + Glassy Color Accent) */}
      {(() => {
        const activeTheme = settings.theme ?? DEFAULT_THEME_MODE;
        const activeGlassAccent = settings.glassAccent ?? DEFAULT_GLASS_ACCENT;
        const glassMeta = getGlassAccentOption(activeGlassAccent);
        const activeMiniPlayerTheme = settings.miniPlayerTheme ?? DEFAULT_MINI_PLAYER_THEME;
        const miniThemeMeta = getMiniPlayerThemeOption(activeMiniPlayerTheme);
        return (
          <section
            aria-labelledby="settings-appearance-heading"
            className="vesper-settings-card rounded-2xl border border-[#202024] bg-[#0e0e13] p-5"
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1a1418] text-[#F06078]">
                <Palette className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="settings-appearance-heading"
                  className="font-display text-[16px] font-semibold text-[#FCFCFC]"
                >
                  Appearance &amp; Theme
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[#9696a4]">
                  Keep the classic Obsidian dark theme or switch to the frosted Glassy edition with custom accent colors.
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* Theme 1: Obsidian (Default) */}
              <button
                type="button"
                aria-pressed={activeTheme === 'obsidian'}
                onClick={() => onUpdateSettings({ theme: 'obsidian' })}
                className={`group flex flex-col gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                  activeTheme === 'obsidian'
                    ? 'border-[#F06078] bg-white/[0.05]'
                    : 'border-[#202024] bg-[#131318] hover:border-white/[0.16]'
                }`}
              >
                <div className="relative h-20 w-full overflow-hidden rounded-lg border border-white/[0.08] bg-[#070709] p-2.5">
                  <div className="flex h-full gap-2">
                    <div className="w-8 rounded bg-[#09090e] ring-1 ring-white/[0.05]" />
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
                    <p className="font-display text-[14px] font-semibold text-[#FCFCFC]">Obsidian</p>
                    <p className="text-[11.5px] text-[#848492]">Deep matte black · Crimson rose</p>
                  </div>
                  {activeTheme === 'obsidian' && (
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC]">
                      <Check className="h-3 w-3 stroke-[2.75]" aria-hidden="true" />
                    </span>
                  )}
                </div>
              </button>

              {/* Theme 2: Glassy (Frosted Liquid Glass) */}
              <button
                type="button"
                aria-pressed={activeTheme === 'glassy'}
                onClick={() => onUpdateSettings({ theme: 'glassy' })}
                className={`group flex flex-col gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                  activeTheme === 'glassy'
                    ? 'border-[#F06078] bg-white/[0.07]'
                    : 'border-[#202024] bg-[#131318] hover:border-white/[0.16]'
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
                    <p className="font-display text-[14px] font-semibold text-[#FCFCFC]">Glassy</p>
                    <p className="text-[11.5px] text-[#848492]">Frosted liquid glass · {glassMeta.label}</p>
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

            {/* Color Palette Strictly for the Glassy Theme */}
            <div className="mt-4 rounded-xl border border-[#202024] bg-[#131318] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[12.5px] font-semibold text-[#FCFCFC]">Glassy theme color</p>
                  <p className="text-[11.5px] text-[#7c7c8a]">
                    {activeTheme === 'glassy'
                      ? 'Pick the frosted glow and accent color used across Glassy surfaces.'
                      : 'Choose a color now or switch to Glassy above to preview it live.'}
                  </p>
                </div>
                <span className="text-[11.5px] font-medium text-[#B8B8C0]">{glassMeta.label}</span>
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
                      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors ${
                        isSelected
                          ? 'border-white/[0.32] bg-white/[0.12] text-[#FCFCFC]'
                          : 'border-white/[0.08] bg-white/[0.03] text-[#B8B8C0] hover:border-white/[0.18] hover:text-[#FCFCFC]'
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-white/25"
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

            {/* Dedicated Mini Player Theme Selector */}
            <div className="mt-4 rounded-xl border border-[#202024] bg-[#131318] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[12.5px] font-semibold text-[#FCFCFC]">Mini player theme</p>
                  <p className="text-[11.5px] text-[#7c7c8a]">
                    Choose how transparent or tinted the floating lyrics &amp; queue window looks.
                  </p>
                </div>
                <span className="text-[11.5px] font-medium text-[#B8B8C0]">{miniThemeMeta.label}</span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {MINI_PLAYER_THEME_OPTIONS.map((opt) => {
                  const selected = activeMiniPlayerTheme === opt.id;
                  const overlayStyle: React.CSSProperties =
                    opt.id === 'clear'
                      ? {
                          background: 'transparent',
                          backdropFilter: 'none',
                          borderColor: 'rgba(255, 255, 255, 0.34)',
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
                      className={`group flex flex-col gap-2 rounded-xl border p-2.5 text-left transition-colors ${
                        selected
                          ? 'border-[#F06078] bg-white/[0.06]'
                          : 'border-[#202024] bg-white/[0.02] hover:border-white/[0.18]'
                      }`}
                    >
                      <div
                        className="relative h-12 w-full overflow-hidden rounded-lg"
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
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[12px] font-semibold text-[#FCFCFC]">
                          {opt.label}
                        </span>
                        {selected && (
                          <span
                            className="h-2 w-2 shrink-0 rounded-full bg-[#F06078]"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        );
      })()}

      {/* 0. Cloud Account & Cross-Device Sync */}
      <section
        aria-labelledby="settings-account-heading"
        className="vesper-settings-card rounded-2xl border border-[#202024] bg-[#0e0e13] p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1a1418] text-[#F06078]">
              <Cloud className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="settings-account-heading"
                className="font-display text-[16px] font-semibold text-[#FCFCFC]"
              >
                Account &amp; Cloud Sync
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[#9696a4]">
                Sign in with Google to save and sync your playlists, Favorites, listening history, EQ, and settings across devices. Guest listening stays local without login.
              </p>
            </div>
          </div>

          <PWAInstallButton />
        </div>

        <div className="mt-4 rounded-xl border border-[#202024] bg-[#131318] p-4">
          {user ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3">
                {user.photoUrl && !avatarFailed ? (
                  <img
                    src={user.photoUrl}
                    alt={user.displayName}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="h-11 w-11 shrink-0 rounded-full border border-white/[0.1] object-cover"
                  />
                ) : (
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#D01840] font-display text-[15px] font-bold text-[#FCFCFC]">
                    {user.displayName.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-[14px] font-semibold text-[#FCFCFC]">{user.displayName}</p>
                    <span className="rounded-full bg-[#18241d] px-2 py-0.5 text-[10.5px] font-medium text-[#70d69c]">
                      Cloud connected
                    </span>
                  </div>
                  <p className="truncate text-[12px] text-[#9696a4]">{user.email}</p>
                  {lastCloudSyncedAt && (
                    <p className="mt-0.5 text-[11px] text-[#666670]">
                      Last synced {lastCloudSyncedAt}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {onSyncNow && (
                  <button
                    type="button"
                    disabled={cloudSyncing || !isOnline || settings.offlineMode}
                    onClick={onSyncNow}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#28282C] bg-[#1a1a21] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#242428] disabled:opacity-45"
                  >
                    {cloudSyncing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                    )}
                    <span>{cloudSyncing ? 'Syncing...' : 'Sync Now'}</span>
                  </button>
                )}
                {onSignOut && (
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#28282C] bg-[#1a1a21] px-3.5 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:border-[#F85038]/50 hover:text-[#F85038]"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sign out</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">Not signed in</p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Sign in with Google to back up your Vesper library to Firebase Cloud Firestore.
                </p>
              </div>
              {onSignIn && (
                <button
                  type="button"
                  disabled={authBusy || !isOnline || settings.offlineMode}
                  onClick={onSignIn}
                  data-testid="settings-google-signin-btn"
                  className="inline-flex h-9.5 shrink-0 items-center gap-2 rounded-full bg-[#D01840] px-4.5 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-45"
                >
                  {authBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>Sign in with Google</span>
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 0B. Offline Mode & Downloaded Music */}
      <section
        aria-labelledby="settings-offline-heading"
        className="vesper-settings-card rounded-2xl border border-[#202024] bg-[#0e0e13] p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1a1418] text-[#F06078]">
              <HardDriveDownload className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="settings-offline-heading"
                className="font-display text-[16px] font-semibold text-[#FCFCFC]"
              >
                Offline Mode &amp; Saved Music
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[#9696a4]">
                Save songs inside Vesper for airplane or zero-signal playback, or download audio files straight to your device.
              </p>
            </div>
          </div>

          {onClearOfflineTracks && offlineTracks.length > 0 && (
            <button
              type="button"
              onClick={onClearOfflineTracks}
              className="inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full border border-[#28282C] bg-[#1b1b22] px-3.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F85038]/50 hover:text-[#F85038]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear Offline ({offlineTracks.length})</span>
            </button>
          )}
        </div>

        <div className="mt-4 space-y-3">
          <div className="flex items-center justify-between gap-4 rounded-xl border border-[#202024] bg-[#131318] px-4 py-3">
            <div className="flex min-w-0 items-start gap-3">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[#F06078]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">
                  Offline Mode
                </p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  {isOnline
                    ? 'Pauses online streaming queries and plays only saved offline and local songs.'
                    : 'Your browser is currently offline — Vesper is running in offline mode automatically.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.offlineMode}
              aria-label="Toggle Offline Mode"
              onClick={() => onUpdateSettings({ offlineMode: !settings.offlineMode })}
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 ${
                settings.offlineMode ? 'bg-[#D01840]' : 'bg-[#242428]'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-[#FCFCFC] transition-transform duration-150 ${
                  settings.offlineMode ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="rounded-xl border border-[#202024] bg-[#131318] px-4 py-3">
            <div className="flex items-center justify-between gap-2 text-[12.5px]">
              <span className="font-medium text-[#FCFCFC]">
                Saved in App ({offlineTracks.length} {offlineTracks.length === 1 ? 'track' : 'tracks'})
              </span>
              <span className="font-mono text-[#B8B8C0] tabular-nums">
                {formatBytes(offlineTotalBytes)}
              </span>
            </div>

            {offlineTracks.length === 0 ? (
              <p className="mt-2 text-[12px] text-[#9696a4]">
                No downloaded songs inside Vesper yet. Click the download button on any track in Library, Playlists, or the Player Bar to save it offline.
              </p>
            ) : (
              <div className="mt-3 max-h-56 space-y-2 overflow-y-auto pr-1">
                {offlineTracks.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.05] bg-[#181820] px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-medium text-[#FCFCFC]">{t.title}</p>
                      <p className="truncate text-[11.5px] text-[#9696a4]">
                        {t.artist} · {formatBytes(t.offlineSizeBytes ?? 0)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {onDownloadTrackFile && (
                        <button
                          type="button"
                          onClick={() => onDownloadTrackFile(t)}
                          title="Save file to computer"
                          className="inline-flex h-7.5 items-center gap-1 rounded-full border border-[#28282C] bg-[#141419] px-2.5 text-[11.5px] font-medium text-[#FCFCFC] transition-colors hover:border-[#70d69c]/50 hover:text-[#70d69c]"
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
                          className="flex h-7.5 w-7.5 items-center justify-center rounded-full text-[#9696a4] transition-colors hover:bg-[#242428] hover:text-[#F85038]"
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
        </div>
      </section>

      {/* 1. Local Music Folders */}
      <section
        aria-labelledby="settings-folders-heading"
        className="vesper-settings-card rounded-2xl border border-[#202024] bg-[#0e0e13] p-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1a1418] text-[#F06078]">
              <Folder className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="settings-folders-heading"
                className="font-display text-[16px] font-semibold text-[#FCFCFC]"
              >
                Local Music Folders
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[#9696a4]">
                Directories watched for FLAC, WAV, ALAC, MP3, and M4A tracks.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4 space-y-2">
          {settings.localFolders.length === 0 ? (
            <p className="rounded-xl border border-[#1d1d24] bg-[#121216] px-4 py-3 text-[12.5px] text-[#9696a4]">
              No folders configured yet. Add a local path below to begin indexing.
            </p>
          ) : (
            settings.localFolders.map((folder) => (
              <div
                key={folder}
                className="flex items-center justify-between gap-3 rounded-xl border border-[#202024] bg-[#131318] px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-[12.5px] text-[#FCFCFC]">{folder}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onScanFolder(folder)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#28282C] bg-[#1a1a21] px-3 text-[12px] font-medium text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
                  >
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    <span>Scan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveFolder(folder)}
                    aria-label={`Remove folder ${folder}`}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[#9696a4] transition-colors hover:bg-[#242428] hover:text-[#F85038]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleAddFolder} className="mt-4 flex flex-wrap items-center gap-2.5">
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
            className="h-10 min-w-[200px] flex-1 rounded-xl border border-[#28282C] bg-[#16161b] px-3.5 font-mono text-[16px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none sm:text-[12.5px]"
          />
          <button
            type="submit"
            className="inline-flex h-9.5 shrink-0 items-center gap-2 rounded-full bg-[#242428] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#D01840]"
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
      </section>

      {/* 2. Disk Cache Limit */}
      <section
        aria-labelledby="settings-cache-heading"
        className="vesper-settings-card rounded-2xl border border-[#202024] bg-[#0e0e13] p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1a1418] text-[#F06078]">
              <HardDrive className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="settings-cache-heading"
                className="font-display text-[16px] font-semibold text-[#FCFCFC]"
              >
                Disk Cache Limit
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[#9696a4]">
                Storage cap for cached stream metadata, artwork thumbnails, and lyric files.
              </p>
            </div>
          </div>

          <div
            className="flex items-center gap-1 rounded-full border border-[#242428] bg-[#141418] p-1"
            role="radiogroup"
            aria-label="Disk cache limit"
          >
            {CACHE_LIMIT_OPTIONS.map((opt) => {
              const active = settings.diskCacheLimitMb === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onUpdateSettings({ diskCacheLimitMb: opt.value })}
                  className={`rounded-full px-3.5 py-1.5 font-mono text-[12px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#D01840] text-[#FCFCFC]'
                      : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-4 rounded-xl border border-[#202024] bg-[#131318] px-4 py-3">
          <div className="min-w-[180px] flex-1">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-[12px]">
              <span className="text-[#B8B8C0]">
                Cached data ({cacheStats.entries} {cacheStats.entries === 1 ? 'entry' : 'entries'} · {cacheStats.activeBuckets}/{cacheStats.totalBuckets} shards)
              </span>
              <span className="font-mono text-[#FCFCFC] tabular-nums">
                {formatCacheSize(cacheStats)} / {settings.diskCacheLimitMb === 500 ? '500 MB' : `${settings.diskCacheLimitMb / 1024} GB`}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#242428]">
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
            className="inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full border border-[#28282C] bg-[#1b1b22] px-3.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F85038]/50 hover:text-[#F85038] disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear Cache</span>
          </button>
        </div>

        {/* Local-Only JSON Backup Export / Import */}
        {(onExportBackup || onImportBackup) && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#202024] pt-4">
            <div className="min-w-0">
              <p className="text-[13.5px] font-medium text-[#FCFCFC]">Library Backup (.json)</p>
              <p className="mt-0.5 text-[12px] text-[#9696a4]">
                Save or restore your playlists, likes, listening history, followed artists, and settings locally.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {onExportBackup && (
                <button
                  type="button"
                  onClick={onExportBackup}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#1b1b22] px-4 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#282832]"
                >
                  <Download className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                  <span>Export Backup</span>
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
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e01e4a]"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Import Backup</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 3. Audio Output & WASAPI */}
      <section
        aria-labelledby="settings-audio-heading"
        className="vesper-settings-card rounded-2xl border border-[#202024] bg-[#0e0e13] p-5"
      >
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1a1418] text-[#F06078]">
            <Volume2 className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div className="flex-1">
            <h2
              id="settings-audio-heading"
              className="font-display text-[16px] font-semibold text-[#FCFCFC]"
            >
              Audio Output
            </h2>
            <p className="mt-0.5 text-[12.5px] text-[#9696a4]">
              Device routing and exclusive mode options for lossless desktop playback.
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <label
              htmlFor="settings-audio-device"
              className="mb-1.5 block text-[12.5px] font-medium text-[#B8B8C0]"
            >
              Output device
            </label>
            <select
              id="settings-audio-device"
              value={settings.audioOutputDevice}
              onChange={(e) => onUpdateSettings({ audioOutputDevice: e.target.value })}
              className="h-10 w-full rounded-xl border border-[#28282C] bg-[#16161b] px-3.5 text-[16px] text-[#FCFCFC] focus:border-[#F06078] focus:outline-none sm:text-[13px]"
            >
              {AUDIO_OUTPUT_DEVICES.map((device) => (
                <option key={device} value={device} className="bg-[#16161b] text-[#FCFCFC]">
                  {device}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-xl border border-[#202024] bg-[#131318] px-4 py-3">
            <div className="min-w-0">
              <p className="text-[13.5px] font-medium text-[#FCFCFC]">WASAPI Exclusive Mode</p>
              <p className="mt-0.5 text-[12px] text-[#9696a4]">
                Bypass the Windows mixer for bit-perfect FLAC/WAV output when connected to your desktop audio engine.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.wasapiExclusive}
              aria-label="Toggle WASAPI Exclusive Mode"
              onClick={() => onUpdateSettings({ wasapiExclusive: !settings.wasapiExclusive })}
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 ${
                settings.wasapiExclusive ? 'bg-[#D01840]' : 'bg-[#242428]'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-[#FCFCFC] transition-transform duration-150 ${
                  settings.wasapiExclusive ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </section>

      {/* 4. Playback: Crossfade & Fewer Repeats */}
      <section
        aria-labelledby="settings-playback-heading"
        className="vesper-settings-card rounded-2xl border border-[#202024] bg-[#0e0e13] p-5"
      >
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1a1418] text-[#F06078]">
            <Sliders className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div>
            <h2
              id="settings-playback-heading"
              className="font-display text-[16px] font-semibold text-[#FCFCFC]"
            >
              Playback &amp; Smart Shuffle
            </h2>
            <p className="mt-0.5 text-[12.5px] text-[#9696a4]">
              Tune transitions between tracks and how aggressively Smart Shuffle spaces out artists.
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-4">
          {/* Background Music Playback Toggle */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-[#202024] bg-[#131318] px-4 py-3">
            <div className="flex min-w-0 items-start gap-3">
              <Headphones className="mt-0.5 h-4 w-4 shrink-0 text-[#F06078]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">
                  Background Playback
                </p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Keep music playing with your screen locked or while using other apps, enable lock-screen controls, and switch mobile video streams cleanly to audio in the background.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              data-testid="settings-background-playback-switch"
              aria-checked={settings.backgroundPlayback !== false}
              aria-label="Toggle Background Playback"
              onClick={() =>
                onUpdateSettings({ backgroundPlayback: !(settings.backgroundPlayback !== false) })
              }
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 ${
                settings.backgroundPlayback !== false ? 'bg-[#D01840]' : 'bg-[#242428]'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-[#FCFCFC] transition-transform duration-150 ${
                  settings.backgroundPlayback !== false ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Crossfade slider */}
          <div className="rounded-xl border border-[#202024] bg-[#131318] px-4 py-3.5">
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
            <div className="group/range relative flex h-5 items-center">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#242428]">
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
            <div className="mt-1 flex justify-between font-mono text-[10.5px] text-[#9696a4] tabular-nums">
              <span>0s (Gapless)</span>
              <span>6s</span>
              <span>12s</span>
            </div>
          </div>

          {/* Fewer Repeats Smart Shuffle Toggle */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-[#202024] bg-[#131318] px-4 py-3">
            <div className="flex min-w-0 items-start gap-3">
              <Shuffle className="mt-0.5 h-4 w-4 shrink-0 text-[#F06078]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">
                  Fewer Repeats (Smart Shuffle)
                </p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Widens artist and track spacing across shuffled queues for fresher sessions.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.fewerRepeats}
              aria-label="Toggle Fewer Repeats smart shuffle"
              onClick={() => onUpdateSettings({ fewerRepeats: !settings.fewerRepeats })}
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 ${
                settings.fewerRepeats ? 'bg-[#D01840]' : 'bg-[#242428]'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-[#FCFCFC] transition-transform duration-150 ${
                  settings.fewerRepeats ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Shuffle Algorithm: Smart vs True Random */}
          {onSetShuffleMode && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#202024] bg-[#131318] px-4 py-3">
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">
                  Shuffle Algorithm
                </p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Choose Smart Shuffle for artist spacing or True Random for an unbiased Fisher-Yates order.
                </p>
              </div>
              <div
                className="flex shrink-0 items-center gap-1 rounded-full border border-[#242428] bg-[#18181f] p-1"
                role="radiogroup"
                aria-label="Shuffle algorithm"
              >
                {([
                  { value: 'smart', label: 'Smart' },
                  { value: 'true', label: 'True Random' },
                ] as const).map((opt) => {
                  const active = shuffleMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onSetShuffleMode(opt.value)}
                      className={`rounded-full px-3 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[#D01840] text-[#FCFCFC]'
                          : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Default Start Screen */}
          {onSetStartScreen && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#202024] bg-[#131318] px-4 py-3">
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">
                  Start Screen
                </p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Choose which page opens first when you launch Vesper.
                </p>
              </div>
              <div
                className="flex shrink-0 flex-wrap items-center gap-1 rounded-full border border-[#242428] bg-[#18181f] p-1"
                role="radiogroup"
                aria-label="Default start screen"
              >
                {([
                  { value: 'home', label: 'Home' },
                  { value: 'explore', label: 'Explore' },
                  { value: 'library', label: 'Library' },
                  { value: 'favorites', label: 'Favorites' },
                ] as const).map((opt) => {
                  const active = startScreen === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onSetStartScreen(opt.value)}
                      className={`rounded-full px-3 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[#D01840] text-[#FCFCFC]'
                          : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Infinite Autoplay Toggle */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-[#202024] bg-[#131318] px-4 py-3">
            <div className="flex min-w-0 items-start gap-3">
              <InfinityIcon className="mt-0.5 h-4 w-4 shrink-0 text-[#F06078]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">
                  Infinite Autoplay
                </p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Automatically plays similar songs when your queue reaches the end.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoplay}
              aria-label="Toggle Infinite Autoplay"
              onClick={() => onUpdateSettings({ autoplay: !settings.autoplay })}
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 ${
                settings.autoplay ? 'bg-[#D01840]' : 'bg-[#242428]'
              }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-[#FCFCFC] transition-transform duration-150 ${
                  settings.autoplay ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Imported Playlist Auto-Recheck Interval */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#202024] bg-[#131318] px-4 py-3">
            <div className="flex min-w-0 items-start gap-3">
              <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-[#F06078]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">
                  Imported Playlist Auto-Recheck
                </p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Automatically checks imported Spotify links for new songs and adds them to your playlist.
                </p>
              </div>
            </div>
            <div
              className="flex shrink-0 items-center gap-1 rounded-full border border-[#242428] bg-[#18181f] p-1"
              role="radiogroup"
              aria-label="Imported playlist auto-recheck interval"
            >
              {([
                { value: 15, label: '15 min' },
                { value: 30, label: '30 min' },
                { value: 60, label: '1 hr' },
                { value: 0, label: 'Off' },
              ] as const).map((opt) => {
                const active = settings.playlistSyncIntervalMin === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onUpdateSettings({ playlistSyncIntervalMin: opt.value })}
                    className={`rounded-full px-3 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-[#D01840] text-[#FCFCFC]'
                        : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* YouTube Video Mini-Player Options */}
          <div className="space-y-3 rounded-xl border border-[#202024] bg-[#131318] px-4 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <MonitorPlay className="mt-0.5 h-4 w-4 shrink-0 text-[#F06078]" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-[13.5px] font-medium text-[#FCFCFC]">
                    YouTube Video Mini-Player
                  </p>
                  <p className="mt-0.5 text-[12px] text-[#9696a4]">
                    Play YouTube Music cleanly as audio-only, or float a draggable video window right here in Settings.
                  </p>
                </div>
              </div>

              <div
                className="flex shrink-0 items-center gap-1 rounded-full border border-[#242428] bg-[#18181f] p-1"
                role="radiogroup"
                aria-label="YouTube mini-player mode"
              >
                {MINI_PLAYER_MODE_OPTIONS.map((opt) => {
                  const active = settings.youtubeMiniPlayerMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onUpdateSettings({ youtubeMiniPlayerMode: opt.value })}
                      className={`rounded-full px-3 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[#D01840] text-[#FCFCFC]'
                          : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#202024] pt-3">
              <span className="text-[12px] text-[#B8B8C0]">Default floating corner</span>
              <div
                className="flex shrink-0 items-center gap-1 rounded-full border border-[#242428] bg-[#18181f] p-1"
                role="radiogroup"
                aria-label="Mini-player default corner"
              >
                {MINI_PLAYER_CORNER_OPTIONS.map((opt) => {
                  const active = settings.youtubeMiniPlayerCorner === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onUpdateSettings({ youtubeMiniPlayerCorner: opt.value })}
                      className={`rounded-full px-3 py-1 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[#242428] text-[#FCFCFC]'
                          : 'text-[#8b8b96] hover:text-[#FCFCFC]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Online Streaming Sources */}
      <section
        aria-labelledby="settings-online-heading"
        className="vesper-settings-card rounded-2xl border border-[#202024] bg-[#0e0e13] p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1a1418] text-[#F06078]">
              <Globe className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="settings-online-heading"
                className="font-display text-[16px] font-semibold text-[#FCFCFC]"
              >
                Online Streaming Sources
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[#9696a4]">
                All streaming and metadata catalogs are built in and enabled for every listener — no API keys or setup needed.
              </p>
            </div>
          </div>

          <span className="shrink-0 rounded-full border border-[#F06078]/35 bg-[#201219] px-3 py-1 font-mono text-[11px] font-medium text-[#F06078]">
            Built in
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {[
            {
              name: 'YouTube Music',
              role: 'Main (Full)',
              desc: 'Official mainstream full-song streaming via the YouTube IFrame Player API',
              active: providerStatus.youtube,
              badge: providerStatus.youtube ? 'Active' : 'Server key pending',
            },
            {
              name: 'Audius v1',
              role: 'Main Free (Full)',
              desc: 'Keyless direct 320 kbps independent streams, search, and trending playlists',
              active: providerStatus.audius,
              badge: 'Ready',
            },
            {
              name: 'Jamendo v3',
              role: 'Fallback 1 (Full)',
              desc: 'Creative Commons MP3 catalog via server proxy — live stream only, no disk cache',
              active: providerStatus.jamendo,
              badge: providerStatus.jamendo ? 'Active' : 'Server key pending',
            },
            {
              name: 'Internet Archive',
              role: 'Fallback 2 (Full)',
              desc: 'Free public concerts and audio archives (MP3 / OGG / FLAC)',
              active: providerStatus.internetArchive !== false,
              badge: 'Ready',
            },
            {
              name: 'Deezer Public',
              role: 'Fallback 3 (30s)',
              desc: 'Server-proxied charts, 1000px covers, and 30s previews (no browser CORS)',
              active: providerStatus.deezer,
              badge: 'Ready',
            },
            {
              name: 'iTunes Search',
              role: 'Fallback 4 (30s)',
              desc: 'Fast studio artwork lookup and 30s official track previews',
              active: providerStatus.itunes !== false,
              badge: 'Ready',
            },
            {
              name: 'MusicBrainz & Cover Art',
              role: 'Catalog & Covers',
              desc: 'Canonical release metadata (≤1 req/s with User-Agent) & high-res Cover Art Archive',
              active: providerStatus.musicBrainz !== false && providerStatus.coverArtArchive !== false,
              badge: 'Ready',
            },
            {
              name: 'TheAudioDB v1',
              role: 'Artist Bio & Art',
              desc: 'Artist photos, banners, logos, genres, and biographies (cached 24h)',
              active: providerStatus.theAudioDb !== false,
              badge: 'Ready',
            },
            {
              name: 'Openverse Audio',
              role: 'CC Music (Full)',
              desc: 'Keyless meta-search over 5.2M+ Creative Commons & public-domain tracks (music filtered)',
              active: providerStatus.openverse !== false,
              badge: 'Ready',
            },
            {
              name: 'ccMixter',
              role: 'CC MP3s (Full)',
              desc: 'Full-length Creative Commons songs, remixes, and instrumentals streamed via server proxy',
              active: providerStatus.ccmixter !== false,
              badge: 'Ready',
            },
            {
              name: 'ListenBrainz',
              role: 'Fresh Releases',
              desc: 'Keyless discovery feed of fresh releases and singles paired with Cover Art Archive',
              active: providerStatus.listenBrainz !== false,
              badge: 'Ready',
            },
            {
              name: 'LRCLIB',
              role: 'Synced Lyrics',
              desc: 'Exact timestamped lyrics lookup with validated search fallback',
              active: providerStatus.lrclib !== false,
              badge: 'Ready',
            },
          ].map((provider) => (
            <div
              key={provider.name}
              className="flex items-start justify-between gap-3 rounded-xl border border-[#202024] bg-[#131318] px-4 py-3"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <p className="text-[13.5px] font-medium text-[#FCFCFC]">{provider.name}</p>
                  <span className="font-mono text-[10px] text-[#9696a4]">{provider.role}</span>
                  <span
                    className={`text-[10.5px] font-medium ${
                      provider.active ? 'text-[#F06078]' : 'text-[#9696a4]'
                    }`}
                  >
                    {provider.badge}
                  </span>
                </div>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">{provider.desc}</p>
              </div>
              <Check
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  provider.active ? 'text-[#F06078]' : 'text-[#44444c]'
                }`}
                aria-hidden="true"
              />
            </div>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#202024] pt-4 text-[12px] text-[#9696a4]">
          <span className="font-medium text-[#B8B8C0]">Shortcuts</span>
          <span><kbd className="rounded bg-[#1a1a21] px-1.5 py-0.5 font-mono text-[11px] text-[#FCFCFC]">Space</kbd> Play/Pause</span>
          <span><kbd className="rounded bg-[#1a1a21] px-1.5 py-0.5 font-mono text-[11px] text-[#FCFCFC]">← / →</kbd> Seek 5s</span>
          <span><kbd className="rounded bg-[#1a1a21] px-1.5 py-0.5 font-mono text-[11px] text-[#FCFCFC]">Shift+←/→</kbd> Prev/Next</span>
          <span><kbd className="rounded bg-[#1a1a21] px-1.5 py-0.5 font-mono text-[11px] text-[#FCFCFC]">M</kbd> Mute</span>
          <span><kbd className="rounded bg-[#1a1a21] px-1.5 py-0.5 font-mono text-[11px] text-[#FCFCFC]">L</kbd> Lyrics</span>
          <span><kbd className="rounded bg-[#1a1a21] px-1.5 py-0.5 font-mono text-[11px] text-[#FCFCFC]">Q</kbd> Queue</span>
          <span><kbd className="rounded bg-[#1a1a21] px-1.5 py-0.5 font-mono text-[11px] text-[#FCFCFC]">⌘K</kbd> Search</span>
        </div>
      </section>

      {/* 6. Hidden Tracks & Artists ("Never Play Again") */}
      {onUnblockTrack && (
        <section
          aria-labelledby="settings-hidden-heading"
          className="vesper-settings-card rounded-2xl border border-[#202024] bg-[#0e0e13] p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1a1418] text-[#F06078]">
                <Ban className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="settings-hidden-heading"
                  className="font-display text-[16px] font-semibold text-[#FCFCFC]"
                >
                  Hidden Tracks &amp; Artists
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[#9696a4]">
                  Blocked from Home, Mixes, and Infinite Autoplay. Restore anything anytime.
                </p>
              </div>
            </div>
            {(blockedTracks.length > 0 || blockedArtists.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  onClearBlockedTracks?.();
                  onClearBlockedArtists?.();
                }}
                className="inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full border border-[#28282C] bg-[#1b1b22] px-3.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F06078]/40 hover:text-[#F06078]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Restore all ({blockedTracks.length + blockedArtists.length})</span>
              </button>
            )}
          </div>

          <div className="mt-4 space-y-4">
            {blockedTracks.length === 0 && blockedArtists.length === 0 ? (
              <p className="rounded-xl border border-[#1d1d24] bg-[#121216] px-4 py-3 text-[12.5px] text-[#9696a4]">
                Nothing hidden yet. Open Playback Tools in the player bar to hide a song or an entire artist permanently.
              </p>
            ) : (
              <>
                {blockedArtists.length > 0 && onUnblockArtist && (
                  <div className="space-y-2">
                    <p className="text-[11.5px] font-semibold uppercase tracking-wide text-[#9696a4]">
                      Hidden Artists ({blockedArtists.length})
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {blockedArtists.map((artist) => (
                        <button
                          key={artist}
                          type="button"
                          onClick={() => onUnblockArtist(artist)}
                          title={`Restore ${artist}`}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#28282C] bg-[#131318] px-3 py-1.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F06078]/45 hover:text-[#F06078]"
                        >
                          <span>{artist}</span>
                          <RotateCcw className="h-3 w-3 text-[#9696a4]" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {blockedTracks.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11.5px] font-semibold uppercase tracking-wide text-[#9696a4]">
                      Hidden Songs ({blockedTracks.length})
                    </p>
                    {blockedTracks.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[#202024] bg-[#131318] px-3.5 py-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13.5px] font-medium text-[#FCFCFC]">{entry.title}</p>
                          <p className="truncate text-[12px] text-[#9696a4]">{entry.artist}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onUnblockTrack(entry.id)}
                          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[#28282C] bg-[#1a1a21] px-3 text-[12px] font-medium text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          <span>Restore</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      )}

      {/* Desktop System Tray Behavior (strictly Tauri v2 runtime only — hidden on web/Cloudflare) */}
      {isDesktopRuntime && onToggleCloseToTray && (
        <section
          aria-labelledby="settings-desktop-tray-heading"
          className="rounded-2xl border border-[#202024] bg-[#16161b] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1f1318] text-[#F06078]">
                <Minimize2 className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="settings-desktop-tray-heading"
                  className="font-display text-[16px] font-semibold text-[#FCFCFC]"
                >
                  Close to System Tray
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[#707070]">
                  Keep music playing in the background when you close the window. Right-click the Vesper tray icon for quick controls or to quit.
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={closeToTray}
              aria-label="Close to System Tray"
              onClick={() => onToggleCloseToTray(!closeToTray)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                closeToTray
                  ? 'border-[#F06078]/40 bg-[#D01840]'
                  : 'border-[#303038] bg-[#202028]'
              }`}
            >
              <span
                className={`inline-block h-4.5 w-4.5 transform rounded-full bg-[#FCFCFC] shadow transition-transform ${
                  closeToTray ? 'translate-x-[22px]' : 'translate-x-[2px]'
                }`}
              />
            </button>
          </div>
        </section>
      )}

      {/* Desktop App Updates (strictly Tauri v2 runtime only — hidden on web/Cloudflare) */}
      {isDesktopRuntime && desktopUpdateState && (
        <section
          aria-labelledby="settings-updates-heading"
          className="rounded-2xl border border-[#202024] bg-[#16161b] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1f1318] text-[#F06078]">
                <ArrowDownToLine className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="settings-updates-heading"
                  className="font-display text-[16px] font-semibold text-[#FCFCFC]"
                >
                  Desktop Updates
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[#707070]">
                  {desktopUpdateState.currentVersion
                    ? `Vesper v${desktopUpdateState.currentVersion} · Signed releases from GitHub`
                    : 'Signed updates from GitHub Releases'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {desktopUpdateState.status === 'available' && desktopUpdateState.availableUpdate && onInstallDesktopUpdate && (
                <button
                  type="button"
                  onClick={onInstallDesktopUpdate}
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e11d48]"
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
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-full border border-[#28282C] bg-[#1b1b22] px-3.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F06078]/40 hover:text-[#F06078] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {desktopUpdateState.status === 'checking' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {desktopUpdateState.status === 'checking' ? 'Checking…' : 'Check for Updates'}
                  </span>
                </button>
              )}
            </div>
          </div>

          <div className="mt-3.5 rounded-xl border border-[#202024] bg-[#131318] px-3.5 py-2.5 text-[12.5px]">
            {desktopUpdateState.status === 'up-to-date' && (
              <p className="text-[#90d8ab]">You&apos;re running the latest version of Vesper.</p>
            )}
            {desktopUpdateState.status === 'available' && desktopUpdateState.availableUpdate && (
              <p className="text-[#F06078]">
                Version {desktopUpdateState.availableUpdate.version} is ready to install.
              </p>
            )}
            {desktopUpdateState.status === 'downloading' && desktopUpdateState.availableUpdate && (
              <div className="space-y-2">
                <p className="text-[#FCFCFC]">
                  Downloading v{desktopUpdateState.availableUpdate.version}
                  {desktopUpdateState.progressPct !== null ? ` · ${desktopUpdateState.progressPct}%` : '…'}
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
              <p className="text-[#9898A2]">Checking GitHub Releases for a newer signed build…</p>
            )}
            {desktopUpdateState.status === 'idle' && (
              <p className="text-[#707070]">
                Vesper checks automatically for signed updates while you&apos;re online.
              </p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
