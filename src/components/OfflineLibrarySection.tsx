import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpCircle,
  Check,
  Download,
  HardDriveDownload,
  ListMusic,
  Loader2,
  Play,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { AppSettings, Playlist, Track } from '../types/music';
import { formatTime } from '../utils/formatters';
import {
  buildOfflineLibraryGroups,
  filterAndSortOfflineTracks,
  formatBytes,
  getOfflineStats,
  isPreviewOnlyTrack,
  OFFLINE_PROVIDER_LABELS,
  OFFLINE_PROVIDER_OPTIONS,
  type OfflineSongsFilter,
  type OfflineSortBy,
  type PlaylistDownloadProgress,
} from '../utils/offline';
import { isTauriDesktopRuntime } from '../utils/desktopUpdater';
import { searchDownloadableTracks, type DownloadableSearchResult } from '../services/offlineCacheService';
import { Artwork } from './Artwork';
import { TrackTable } from './TrackTable';

export interface FailedDownloadItem {
  track: Track;
  error: string;
  mode: 'offline' | 'file';
  timestamp: number;
}

type OfflineSubTab = 'songs' | 'playlists' | 'artists';

interface OfflineLibrarySectionProps {
  tracks: Track[];
  playlists: Playlist[];
  likedTrackIds: Set<string>;
  currentTrackId: string | null;
  isPlaying: boolean;
  query: string;
  activeDownloadIds: Set<string>;
  failedDownloads: FailedDownloadItem[];
  upgradingPreviews?: boolean;
  effectiveOffline?: boolean;
  playlistDownloadProgress?: PlaylistDownloadProgress;
  onCancelPlaylistDownload?: () => void;
  onPlayTrack: (track: Track, contextTracks: Track[], contextLabel?: string) => void;
  onTogglePlay: () => void;
  onToggleLike: (trackId: string) => void;
  onPlayNext: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onOpenSpotify: (track: Track) => void;
  onLinkTrack: (track: Track) => void;
  onShareTrack?: (track: Track) => void;
  onOpenArtist?: (artistName: string) => void;
  onOpenPlaylist?: (playlistId: string) => void;
  onSaveTrackOffline?: (track: Track, options?: { forceUpgrade?: boolean }) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onDownloadTrackFile?: (track: Track) => void;
  onChooseDownloadSource?: (track: Track, mode?: 'offline' | 'file') => void;
  onRetryFailedDownload?: (item: FailedDownloadItem) => void;
  onRetryAllFailedDownloads?: () => void;
  onDismissFailedDownload?: (trackId: string) => void;
  onClearFailedDownloads?: () => void;
  onUpgradeAllPreviews?: () => void;
  onClearOfflineTracks?: () => void;
  settings?: AppSettings;
  onUpdateSettings?: (patch: Partial<AppSettings>) => void;
}

const PROVIDER_LABELS: Record<string, string> = OFFLINE_PROVIDER_LABELS;

export function OfflineLibrarySection({
  tracks,
  playlists,
  likedTrackIds,
  currentTrackId,
  isPlaying,
  query,
  activeDownloadIds,
  failedDownloads,
  upgradingPreviews = false,
  effectiveOffline = false,
  playlistDownloadProgress,
  onCancelPlaylistDownload,
  onPlayTrack,
  onTogglePlay,
  onToggleLike,
  onPlayNext,
  onAddToPlaylist,
  onOpenSpotify,
  onLinkTrack,
  onShareTrack,
  onOpenArtist,
  onOpenPlaylist,
  onSaveTrackOffline,
  onRemoveOfflineTrack,
  onDownloadTrackFile,
  onChooseDownloadSource,
  onRetryFailedDownload,
  onRetryAllFailedDownloads,
  onDismissFailedDownload,
  onClearFailedDownloads,
  onUpgradeAllPreviews,
  onClearOfflineTracks,
  settings,
  onUpdateSettings,
}: OfflineLibrarySectionProps) {
  const [subTab, setSubTab] = useState<OfflineSubTab>('songs');
  const [songsFilter, setSongsFilter] = useState<OfflineSongsFilter>('all');
  const [sortBy, setSortBy] = useState<OfflineSortBy>('recent');
  const [drillFilter, setDrillFilter] = useState<{ kind: 'artist'; label: string; key: string } | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);

  // Inline "Find & Download" multi-provider search state
  const [finderOpen, setFinderOpen] = useState(false);
  const [finderQuery, setFinderQuery] = useState('');
  const [finderBusy, setFinderBusy] = useState(false);
  const [finderSearched, setFinderSearched] = useState(false);
  const [finderError, setFinderError] = useState<string | null>(null);
  const [finderResult, setFinderResult] = useState<DownloadableSearchResult>({
    tracks: [],
    providers: {},
    online: true,
  });
  const finderAbortRef = useRef<AbortController | null>(null);
  const finderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (finderOpen) {
      window.setTimeout(() => finderInputRef.current?.focus(), 60);
    }
  }, [finderOpen]);

  useEffect(() => () => finderAbortRef.current?.abort(), []);

  const stats = useMemo(() => getOfflineStats(tracks), [tracks]);
  const groups = useMemo(() => buildOfflineLibraryGroups(tracks, playlists), [tracks, playlists]);

  const savedIdSet = useMemo(
    () => new Set(tracks.filter((t) => Boolean(t.offlineCached || t.blobUrl)).map((t) => t.id)),
    [tracks]
  );

  const offlineSongs = useMemo(() => {
    const base = filterAndSortOfflineTracks(tracks, {
      filter: songsFilter,
      sortBy,
      sortDir: sortBy === 'recent' || sortBy === 'size' ? 'desc' : 'asc',
      query,
    });
    if (!drillFilter) return base;
    const target = groups.artists.find((a) => a.name.toLowerCase() === drillFilter.key);
    if (!target) return base;
    const ids = new Set(target.tracks.map((t) => t.id));
    return base.filter((t) => ids.has(t.id));
  }, [tracks, songsFilter, sortBy, query, drillFilter, groups.artists]);

  const runFinderSearch = async (e?: React.FormEvent, presetQuery?: string) => {
    e?.preventDefault();
    const q = (presetQuery ?? finderQuery).trim();
    if (!q) return;
    if (presetQuery !== undefined) setFinderQuery(presetQuery);
    if (effectiveOffline) {
      setFinderSearched(true);
      setFinderError('Offline Mode is on — go online to search or download new songs.');
      return;
    }
    finderAbortRef.current?.abort();
    const controller = new AbortController();
    finderAbortRef.current = controller;
    setFinderBusy(true);
    setFinderSearched(true);
    setFinderError(null);
    try {
      const result = await searchDownloadableTracks(q, 24, controller.signal, {
        includePreviews: settings?.offlineAllowPreviewFallback !== false,
        disabledProviders: settings?.offlineDisabledProviders ?? [],
      });
      if (controller.signal.aborted) return;
      setFinderResult(result);
    } catch (err) {
      if (controller.signal.aborted) return;
      setFinderError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      if (!controller.signal.aborted) setFinderBusy(false);
    }
  };

  const activeProviderSummary = useMemo(() => {
    return Object.entries(finderResult.providers)
      .filter(([, count]) => count > 0)
      .map(([key, count]) => `${PROVIDER_LABELS[key] ?? key} (${count})`)
      .join(' · ');
  }, [finderResult.providers]);

  const activeDownloadsCount = activeDownloadIds.size;

  const subTabs: Array<{ id: OfflineSubTab; label: string; count: number }> = [
    { id: 'songs', label: 'Songs', count: stats.totalCount },
    { id: 'playlists', label: 'Playlists', count: groups.playlists.length },
    { id: 'artists', label: 'Artists', count: groups.artists.length },
  ];

  const previewTracks = useMemo(
    () => tracks.filter((t) => t.offlineCached && isPreviewOnlyTrack(t)),
    [tracks]
  );

  return (
    <div className="space-y-5">
      {/* Unboxed Storage Summary & Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-[#9696a4] tabular-nums">
          <span className="font-medium text-[#FCFCFC]">
            {stats.totalCount} saved
          </span>
          <span aria-hidden="true">·</span>
          <span>{stats.fullCount} full</span>
          {stats.previewCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#F06078]">{stats.previewCount} {stats.previewCount === 1 ? 'preview' : 'previews'}</span>
            </>
          )}
          {stats.localCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{stats.localCount} local</span>
            </>
          )}
          {stats.totalBytes > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#70d69c]">{formatBytes(stats.totalBytes)}</span>
            </>
          )}
          {activeDownloadsCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5 text-[#F06078]">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                {activeDownloadsCount} downloading
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onUpdateSettings && settings && (
            <button
              type="button"
              onClick={() => setOptionsOpen((o) => !o)}
              aria-expanded={optionsOpen}
              className={`inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F06078]/60 whitespace-nowrap ${
                optionsOpen
                  ? 'border-white/[0.18] bg-white/[0.13] text-[#FCFCFC]'
                  : 'border-white/[0.08] bg-white/[0.05] text-[#C8C8D2] hover:border-white/[0.16] hover:bg-white/[0.1] hover:text-[#FCFCFC]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download Options</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setFinderOpen((o) => !o)}
            className={`inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
              finderOpen
                ? 'bg-[#D01840] text-[#FCFCFC]'
                : 'bg-white/[0.07] text-[#FCFCFC] hover:bg-white/[0.13]'
            }`}
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{finderOpen ? 'Hide Finder' : 'Find & Download'}</span>
          </button>

          {stats.previewCount > 0 && onUpgradeAllPreviews && (
            <button
              type="button"
              disabled={upgradingPreviews}
              onClick={onUpgradeAllPreviews}
              className="inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 text-[12.5px] font-medium text-[#F06078] transition-colors hover:bg-[#D01840]/20 hover:text-[#FCFCFC] disabled:opacity-50 whitespace-nowrap"
            >
              {upgradingPreviews ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowUpCircle className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{upgradingPreviews ? 'Upgrading…' : `Upgrade Previews (${stats.previewCount})`}</span>
            </button>
          )}

          {onClearOfflineTracks && stats.totalCount > 0 && (
            <button
              type="button"
              onClick={onClearOfflineTracks}
              className="inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-[#8e8e98] transition-colors hover:bg-[#D01840]/15 hover:text-[#ff7b89] whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Clear Offline</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Active Playlist Download Progress */}
      {playlistDownloadProgress?.running && (() => {
        const activePl = playlists.find((p) => p.id === playlistDownloadProgress.playlistId);
        const pct = Math.min(
          100,
          Math.max(
            4,
            Math.round((playlistDownloadProgress.done / Math.max(1, playlistDownloadProgress.total)) * 100)
          )
        );
        return (
          <section
            role="status"
            aria-live="polite"
            aria-label="Active playlist download"
            className="rounded-xl border border-[#F06078]/25 bg-[#171115] px-4 py-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
              <div className="flex min-w-0 items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#F06078]" aria-hidden="true" />
                <span className="truncate font-medium text-[#FCFCFC]">
                  Saving {activePl ? `"${activePl.name}"` : 'playlist'} · {playlistDownloadProgress.done}/{playlistDownloadProgress.total}
                  {playlistDownloadProgress.currentTitle ? ` — ${playlistDownloadProgress.currentTitle}` : ''}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-3 tabular-nums">
                <span className="text-[#70d69c]">{playlistDownloadProgress.savedCount} saved</span>
                {playlistDownloadProgress.failedCount > 0 && (
                  <span className="text-[#ff9385]">{playlistDownloadProgress.failedCount} skipped</span>
                )}
                {onCancelPlaylistDownload && (
                  <button
                    type="button"
                    onClick={onCancelPlaylistDownload}
                    className="rounded-full bg-white/[0.08] px-2.5 py-1 text-[11.5px] font-medium text-[#ffd6de] transition-colors hover:bg-[#D01840] hover:text-white"
                  >
                    Stop
                  </button>
                )}
              </div>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-[#D01840] transition-[width] duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </section>
        );
      })()}

      {/* Inline Download Options Panel */}
      {optionsOpen && settings && onUpdateSettings && (() => {
        const disabled = new Set(settings.offlineDisabledProviders ?? []);
        const quality = settings.offlineQuality === 'standard' ? 'standard' : 'best';
        const sourceMode = settings.offlineSourceMode === 'manual' ? 'manual' : 'auto';
        const strictMatch = settings.offlineStrictMatch !== false;
        const allowPreviews = settings.offlineAllowPreviewFallback !== false;

        const toggleProvider = (providerId: string) => {
          const next = new Set(disabled);
          if (next.has(providerId)) next.delete(providerId);
          else next.add(providerId);
          onUpdateSettings({ offlineDisabledProviders: Array.from(next) });
        };

        return (
          <section
            aria-label="Download options"
            className="rounded-xl border border-white/[0.08] bg-[#111116] p-4 sm:p-5"
          >
            <div className="mb-3.5 flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-[15px] font-semibold text-[#FCFCFC]">
                  Download Options
                </h2>
                <p className="mt-0.5 text-[12px] text-[#8e8e98]">
                  Controls track matching accuracy, audio quality, preview fallbacks, and enabled sources.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOptionsOpen(false)}
                aria-label="Close download options"
                className="rounded-full p-1.5 text-[#707070] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="mb-1.5 text-[11.5px] font-medium text-[#9696a4]">Audio quality</p>
                <div className="inline-flex w-full rounded-lg bg-white/[0.05] p-0.5 text-[12px]">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ offlineQuality: 'best' })}
                    className={`flex-1 rounded-md px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap ${
                      quality === 'best' ? 'bg-[#D01840] text-[#FCFCFC]' : 'text-[#9696a4] hover:text-[#FCFCFC]'
                    }`}
                  >
                    Best Available
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ offlineQuality: 'standard' })}
                    className={`flex-1 rounded-md px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap ${
                      quality === 'standard' ? 'bg-[#D01840] text-[#FCFCFC]' : 'text-[#9696a4] hover:text-[#FCFCFC]'
                    }`}
                  >
                    Standard Size
                  </button>
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[11.5px] font-medium text-[#9696a4]">When downloading</p>
                <div className="inline-flex w-full rounded-lg bg-white/[0.05] p-0.5 text-[12px]">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ offlineSourceMode: 'auto' })}
                    className={`flex-1 rounded-md px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap ${
                      sourceMode === 'auto' ? 'bg-[#D01840] text-[#FCFCFC]' : 'text-[#9696a4] hover:text-[#FCFCFC]'
                    }`}
                  >
                    Auto-pick best
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ offlineSourceMode: 'manual' })}
                    className={`flex-1 rounded-md px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap ${
                      sourceMode === 'manual' ? 'bg-[#D01840] text-[#FCFCFC]' : 'text-[#9696a4] hover:text-[#FCFCFC]'
                    }`}
                  >
                    Ask me first
                  </button>
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-white/[0.06] bg-white/[0.03] px-3 py-2.5 transition-colors hover:bg-white/[0.06]">
                <input
                  type="checkbox"
                  checked={strictMatch}
                  onChange={(e) => onUpdateSettings({ offlineStrictMatch: e.target.checked })}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#D01840]"
                />
                <span className="min-w-0">
                  <span className="block text-[12.5px] font-medium text-[#FCFCFC]">Strict track match</span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-[#8e8e98]">
                    Skip remixes &amp; wrong lengths
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-white/[0.06] bg-white/[0.03] px-3 py-2.5 transition-colors hover:bg-white/[0.06]">
                <input
                  type="checkbox"
                  checked={allowPreviews}
                  onChange={(e) => onUpdateSettings({ offlineAllowPreviewFallback: e.target.checked })}
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[#D01840]"
                />
                <span className="min-w-0">
                  <span className="block text-[12.5px] font-medium text-[#FCFCFC]">Allow 30s previews</span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-[#8e8e98]">
                    Use only when no full track matches
                  </span>
                </span>
              </label>
            </div>

            <div className="mt-4 border-t border-white/[0.06] pt-3.5">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11.5px] font-medium text-[#9696a4]">
                  Enabled download providers{' '}
                  <span className="text-[#6d6d7b] tabular-nums">
                    ({OFFLINE_PROVIDER_OPTIONS.length - disabled.size}/{OFFLINE_PROVIDER_OPTIONS.length})
                  </span>
                </p>
                <div className="flex items-center gap-3 text-[11.5px]">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        offlineDisabledProviders: OFFLINE_PROVIDER_OPTIONS.filter((p) => p.kind === 'preview').map(
                          (p) => p.id
                        ),
                      })
                    }
                    className="text-[#9e9eae] transition-colors hover:text-[#FCFCFC]"
                  >
                    Full only
                  </button>
                  {disabled.size > 0 && (
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ offlineDisabledProviders: [] })}
                      className="text-[#F06078] hover:underline"
                    >
                      Enable all
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {OFFLINE_PROVIDER_OPTIONS.map((prov) => {
                  const enabled = !disabled.has(prov.id);
                  const desktopLimited = isTauriDesktopRuntime() && !prov.directDesktop;
                  return (
                    <label
                      key={prov.id}
                      title={
                        desktopLimited
                          ? `${prov.label} needs a web proxy (CORS restricted on desktop)`
                          : prov.kind === 'preview'
                          ? `${prov.label} provides 30-second preview clips`
                          : `${prov.label} provides full-length audio`
                      }
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[12px] transition-colors ${
                        enabled
                          ? 'border-white/[0.1] bg-white/[0.05] text-[#e6e6ee]'
                          : 'border-white/[0.04] bg-white/[0.015] text-[#6d6d7b]'
                      } hover:border-white/[0.2]`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={() => toggleProvider(prov.id)}
                          className="h-3.5 w-3.5 shrink-0 accent-[#D01840]"
                        />
                        <span className="truncate font-medium">
                          {prov.label.replace(/\s*\(30s\)$/, '')}
                        </span>
                      </span>
                      <span
                        className={`shrink-0 text-[10px] font-semibold ${
                          desktopLimited
                            ? 'text-[#7f7f90]'
                            : prov.kind === 'preview'
                            ? 'text-[#F06078]'
                            : 'text-[#70d69c]'
                        }`}
                      >
                        {desktopLimited ? 'Web' : prov.kind === 'preview' ? '30s' : 'Full'}
                      </span>
                    </label>
                  );
                })}
              </div>
              {isTauriDesktopRuntime() && (
                <p className="mt-2.5 text-[11px] text-[#7c7c8c]">
                  Direct desktop downloads work natively on all <span className="text-[#70d69c]">Full</span> and{' '}
                  <span className="text-[#F06078]">30s</span> sources; ccMixter requires a web proxy.
                </p>
              )}
              {disabled.size >= OFFLINE_PROVIDER_OPTIONS.length && (
                <p className="mt-2.5 text-[12px] text-[#ff9385]">
                  All providers are turned off — enable at least one source to search or download.
                </p>
              )}
            </div>
          </section>
        );
      })()}

      {/* Inline Multi-Provider Find & Download Panel */}
      {finderOpen && (
        <section
          aria-label="Find and download music"
          className="rounded-xl border border-white/[0.08] bg-[#111116] p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-[16px] font-semibold text-[#FCFCFC]">
                Find &amp; Download Music
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[#8e8e98]">
                Search Audius, HearThis.at, Free Music Archive, Open Archive, Internet Archive, Phish.in, Openverse, and Wikimedia Commons for direct offline downloads.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFinderOpen(false)}
              aria-label="Close download finder"
              className="rounded-full p-1.5 text-[#707070] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <form onSubmit={(e) => void runFinderSearch(e)} className="mt-4 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#707070]"
                aria-hidden="true"
              />
              <input
                ref={finderInputRef}
                type="text"
                role="searchbox"
                value={finderQuery}
                onChange={(e) => setFinderQuery(e.target.value)}
                placeholder="Search song, artist, classical piece, live set, lofi..."
                aria-label="Search downloadable tracks"
                className="h-10 w-full rounded-full border border-white/[0.1] bg-[#070709] pr-9 pl-10 text-[16px] text-[#FCFCFC] placeholder-[#707078] transition-colors focus:border-white/30 focus:outline-none sm:text-[13px]"
              />
              {finderQuery && (
                <button
                  type="button"
                  onClick={() => setFinderQuery('')}
                  aria-label="Clear download search"
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-0.5 text-[#787886] hover:text-[#FCFCFC]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={finderBusy || !finderQuery.trim()}
              className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-[#D01840] px-5 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-45"
            >
              {finderBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <HardDriveDownload className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Search</span>
            </button>
          </form>

          {!finderSearched && (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#7c7c88]">
              <span>Try:</span>
              {['lofi beats', 'piano nocturne', 'synthwave', 'jazz trio', 'ambient'].map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => void runFinderSearch(undefined, term)}
                  className="text-[#b8b8c4] underline-offset-4 transition-colors hover:text-[#F06078] hover:underline"
                >
                  {term}
                </button>
              ))}
            </div>
          )}

          {finderSearched && (
            <div className="mt-4">
              {finderBusy ? (
                <div className="flex items-center justify-center gap-2 py-8 text-[13px] text-[#9696a4]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#F06078]" aria-hidden="true" />
                  <span>Searching downloadable audio sources…</span>
                </div>
              ) : finderError ? (
                <p className="py-6 text-center text-[13px] text-[#F85038]">{finderError}</p>
              ) : finderResult.tracks.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-[#8e8e98]">
                  No downloadable matches found for &ldquo;{finderQuery}&rdquo;. Try a broader genre or artist name.
                </p>
              ) : (
                <>
                  {activeProviderSummary && (
                    <p className="mb-3 text-[11.5px] text-[#7c7c88] tabular-nums">
                      Found {finderResult.tracks.length} tracks · {activeProviderSummary}
                    </p>
                  )}
                  <div className="max-h-[400px] divide-y divide-white/[0.05] overflow-y-auto pr-1">
                    {finderResult.tracks.map((track) => {
                      const isSaved = savedIdSet.has(track.id);
                      const isDownloading = activeDownloadIds.has(track.id);
                      const isPreview = isPreviewOnlyTrack(track);
                      const isActiveTrack = currentTrackId === track.id;

                      return (
                        <div
                          key={track.id}
                          className="group flex items-center gap-3 py-2.5 transition-colors hover:bg-white/[0.02]"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              isActiveTrack ? onTogglePlay() : onPlayTrack(track, finderResult.tracks)
                            }
                            aria-label={`Play ${track.title}`}
                            className="relative shrink-0 overflow-hidden rounded-md"
                          >
                            <Artwork
                              artwork={track.artwork}
                              alt={track.title}
                              sizeClass="h-10 w-10"
                              roundedClass="rounded-md"
                            />
                            <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity md:group-hover:opacity-100">
                              <Play className="h-3.5 w-3.5 fill-current text-white" aria-hidden="true" />
                            </span>
                          </button>

                          <div className="min-w-0 flex-1">
                            <p className={`truncate text-[13.5px] font-medium ${isActiveTrack ? 'text-[#F06078]' : 'text-[#FCFCFC]'}`}>
                              {track.title}
                            </p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12px] text-[#8e8e98]">
                              <span className="truncate">{track.artist}</span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate text-[#a8a8b6]">{track.formatLabel || track.source}</span>
                              <span aria-hidden="true">·</span>
                              <span className={isPreview ? 'text-[#F06078]' : 'text-[#70d69c]'}>
                                {isPreview ? '30s preview' : 'Full'}
                              </span>
                            </p>
                          </div>

                          <span className="hidden shrink-0 font-mono text-[12px] text-[#7c7c88] tabular-nums sm:inline">
                            {formatTime(track.durationSec)}
                          </span>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {onSaveTrackOffline && (
                              <button
                                type="button"
                                disabled={isDownloading}
                                onClick={() => onSaveTrackOffline(track)}
                                title={isSaved ? 'Saved offline' : 'Save in app for offline playback'}
                                aria-label={isSaved ? `${track.title} saved offline` : `Save ${track.title} offline`}
                                className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors whitespace-nowrap ${
                                  isSaved
                                    ? 'bg-[#70d69c]/15 text-[#70d69c]'
                                    : 'bg-white/[0.08] text-[#FCFCFC] hover:bg-[#D01840]'
                                } disabled:opacity-60`}
                              >
                                {isDownloading ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                ) : isSaved ? (
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : (
                                  <HardDriveDownload className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                                <span className="hidden sm:inline">{isSaved ? 'Saved' : 'Save Offline'}</span>
                              </button>
                            )}
                            {onDownloadTrackFile && (
                              <button
                                type="button"
                                disabled={isDownloading}
                                onClick={() => onDownloadTrackFile(track)}
                                title="Download audio file to device"
                                aria-label={`Download ${track.title} file`}
                                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.05] text-[#B8B8C0] transition-colors hover:bg-white/[0.12] hover:text-[#70d69c] disabled:opacity-50"
                              >
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {/* Failed Downloads Retry Strip */}
      {failedDownloads.length > 0 && (
        <section
          aria-label="Failed downloads"
          className="rounded-xl border border-[#F85038]/25 bg-[#1a1112] px-4 py-3"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#ff9385]">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {failedDownloads.length} download{failedDownloads.length === 1 ? '' : 's'} failed
              </span>
            </p>
            <div className="flex items-center gap-3">
              {onRetryAllFailedDownloads && failedDownloads.length > 1 && (
                <button
                  type="button"
                  onClick={onRetryAllFailedDownloads}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#FCFCFC] transition-colors hover:text-[#F06078] whitespace-nowrap"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Retry all</span>
                </button>
              )}
              {onClearFailedDownloads && (
                <button
                  type="button"
                  onClick={onClearFailedDownloads}
                  className="text-[11.5px] text-[#9696a4] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
                >
                  Dismiss all
                </button>
              )}
            </div>
          </div>
          <div className="divide-y divide-white/[0.05]">
            {failedDownloads.map((item) => {
              const busy = activeDownloadIds.has(item.track.id);
              return (
                <div key={item.track.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-[12px] sm:flex-nowrap sm:gap-3">
                  <div className="min-w-0 flex-1">
                    <span className="truncate font-medium text-[#FCFCFC]">{item.track.title}</span>
                    <span className="mx-1.5 text-[#666670]">·</span>
                    <span className="text-[#b58a85]">{item.error}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {onChooseDownloadSource && (
                      <button
                        type="button"
                        onClick={() => onChooseDownloadSource(item.track, item.mode)}
                        className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 text-[11.5px] font-medium text-[#d4d4de] transition-colors hover:bg-white/[0.14] hover:text-[#FCFCFC] whitespace-nowrap"
                      >
                        <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                        <span>Choose source</span>
                      </button>
                    )}
                    {onRetryFailedDownload && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onRetryFailedDownload(item)}
                        className="inline-flex items-center gap-1 rounded-full bg-white/[0.08] px-2.5 py-1 text-[11.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#D01840] disabled:opacity-50 whitespace-nowrap"
                      >
                        <RotateCcw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
                        <span>Retry</span>
                      </button>
                    )}
                    {onDismissFailedDownload && (
                      <button
                        type="button"
                        onClick={() => onDismissFailedDownload(item.track.id)}
                        aria-label={`Dismiss failed download ${item.track.title}`}
                        className="rounded-full p-1 text-[#707070] hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Organized Offline Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="no-scrollbar flex max-w-full items-center gap-5 overflow-x-auto border-b border-white/[0.06]"
          role="tablist"
          aria-label="Organize offline music"
        >
          {subTabs.map((tab) => {
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubTab(tab.id)}
                className={`relative flex items-center gap-1.5 pb-2.5 text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active ? 'text-[#FCFCFC]' : 'text-[#8e8e98] hover:text-[#FCFCFC]'
                }`}
              >
                <span>{tab.label}</span>
                <span className={`font-mono text-[11px] tabular-nums ${active ? 'text-[#F06078]' : 'text-[#666670]'}`}>
                  {tab.count}
                </span>
                {active && (
                  <span
                    className="absolute right-0 bottom-[-1px] left-0 h-[2px] rounded-full bg-[#D01840]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        {subTab === 'songs' && (
          <div className="flex flex-wrap items-center gap-2">
            {/* Quality / Origin Filter */}
            <div className="inline-flex items-center rounded-full bg-white/[0.04] p-0.5 text-[12px]">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'full', label: 'Full' },
                  { id: 'preview', label: 'Previews' },
                  { id: 'local', label: 'Local' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSongsFilter(opt.id)}
                  className={`rounded-full px-3 py-1 font-medium transition-colors whitespace-nowrap ${
                    songsFilter === opt.id
                      ? 'bg-white/[0.14] text-[#FCFCFC]'
                      : 'text-[#8e8e98] hover:text-[#FCFCFC]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Sort Select */}
            <label className="sr-only" htmlFor="offline-sort-select">
              Sort offline songs
            </label>
            <select
              id="offline-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as OfflineSortBy)}
              className="h-8 rounded-full border border-white/[0.08] bg-[#111116] px-3 text-[16px] text-[#C8C8D2] focus:border-white/30 focus:outline-none sm:text-[12px]"
            >
              <option value="recent">Sort: Recent</option>
              <option value="title">Sort: Title</option>
              <option value="artist">Sort: Artist</option>
              <option value="size">Sort: Size</option>
              <option value="duration">Sort: Duration</option>
            </select>
          </div>
        )}
      </div>

      {/* Active Artist / Album Drill-down Banner */}
      {subTab === 'songs' && drillFilter && (
        <div className="flex items-center justify-between rounded-lg bg-white/[0.04] px-3.5 py-2 text-[12.5px] text-[#d4d4de]">
          <span>
            Showing offline tracks for <span className="font-semibold text-[#FCFCFC]">{drillFilter.label}</span>
          </span>
          <button
            type="button"
            onClick={() => setDrillFilter(null)}
            className="inline-flex items-center gap-1 text-[12px] text-[#F06078] hover:underline"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Show all</span>
          </button>
        </div>
      )}

      {/* Sub-Tab Content */}
      {subTab === 'songs' && (
        <>
          {songsFilter === 'preview' && previewTracks.length > 0 && onSaveTrackOffline && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[#9696a4]">
              <span>
                These tracks are cached as 30s previews. Try upgrading them to full-length open audio.
              </span>
              {onUpgradeAllPreviews && (
                <button
                  type="button"
                  disabled={upgradingPreviews}
                  onClick={onUpgradeAllPreviews}
                  className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#F06078] hover:underline disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Upgrade all previews</span>
                </button>
              )}
            </div>
          )}

          <TrackTable
            tracks={offlineSongs}
            currentTrackId={currentTrackId}
            isPlaying={isPlaying}
            likedTrackIds={likedTrackIds}
            playlists={playlists}
            onPlayTrack={(t, ctx) => onPlayTrack(t, ctx, 'Offline Music')}
            onTogglePlay={onTogglePlay}
            onToggleLike={onToggleLike}
            onPlayNext={onPlayNext}
            onAddToPlaylist={onAddToPlaylist}
            onOpenSpotify={onOpenSpotify}
            onLinkTrack={onLinkTrack}
            onShareTrack={onShareTrack}
            onSaveTrackOffline={onSaveTrackOffline}
            onRemoveOfflineTrack={onRemoveOfflineTrack}
            onDownloadTrackFile={onDownloadTrackFile}
            onChooseDownloadSource={onChooseDownloadSource}
            activeDownloadIds={activeDownloadIds}
            onOpenArtist={onOpenArtist}
            directOfflineRemove
            emptyMessage={
              stats.totalCount === 0
                ? 'No saved offline music yet. Click "Find & Download" above or open any playlist and select Save Offline.'
                : 'No offline tracks match this filter.'
            }
          />
        </>
      )}

      {subTab === 'playlists' && (
        groups.playlists.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.06] bg-white/[0.02] px-6 py-14 text-center">
            <ListMusic className="mb-2.5 h-6 w-6 text-[#666670]" aria-hidden="true" />
            <p className="text-[13.5px] text-[#B8B8C0]">No playlists have offline tracks yet.</p>
            <p className="mt-1 text-[12px] text-[#7c7c88]">
              Open any playlist and click &ldquo;Save Offline&rdquo; to cache all its songs here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {groups.playlists.map((group) => (
              <div
                key={group.playlist.id}
                className="group flex items-center gap-3.5 rounded-xl bg-[#111116] p-3 transition-colors hover:bg-[#17171f]"
              >
                <button
                  type="button"
                  onClick={() => onOpenPlaylist?.(group.playlist.id)}
                  className="shrink-0 overflow-hidden rounded-lg"
                >
                  <Artwork
                    artwork={group.playlist.artwork}
                    alt={group.playlist.name}
                    sizeClass="h-14 w-14"
                    roundedClass="rounded-lg"
                  />
                </button>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onOpenPlaylist?.(group.playlist.id)}
                    className="block w-full truncate text-left font-display text-[14.5px] font-semibold text-[#FCFCFC] hover:text-[#F06078]"
                  >
                    {group.playlist.name}
                  </button>
                  <p className="mt-0.5 text-[12px] text-[#8e8e98] tabular-nums">
                    {group.savedCount}/{group.totalCount} saved
                    {group.totalBytes > 0 ? ` · ${formatBytes(group.totalBytes)}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => group.tracks[0] && onPlayTrack(group.tracks[0], group.tracks, group.playlist.name)}
                  title={`Play ${group.playlist.name} offline`}
                  aria-label={`Play ${group.playlist.name} offline`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[#FCFCFC] transition-colors hover:bg-[#D01840]"
                >
                  <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )
      )}

      {subTab === 'artists' && (
        groups.artists.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-white/[0.06] bg-white/[0.02] px-6 py-14 text-center">
            <User className="mb-2.5 h-6 w-6 text-[#666670]" aria-hidden="true" />
            <p className="text-[13.5px] text-[#B8B8C0]">No offline artists yet.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {groups.artists.map((artist) => (
              <button
                key={artist.name}
                type="button"
                onClick={() => {
                  setDrillFilter({ kind: 'artist', label: artist.name, key: artist.name.toLowerCase() });
                  setSubTab('songs');
                }}
                className="group flex flex-col items-start rounded-xl bg-[#111116] p-3 text-left transition-colors hover:bg-[#17171f]"
              >
                <div className="w-full overflow-hidden rounded-lg">
                  <Artwork
                    artwork={
                      artist.artwork ?? {
                        palette: ['#181018', '#421626', '#F06078'],
                        motif: 'rings',
                        monogram: artist.name.slice(0, 2).toUpperCase(),
                      }
                    }
                    alt={artist.name}
                    sizeClass="w-full aspect-square"
                    roundedClass="rounded-lg"
                  />
                </div>
                <span className="mt-2.5 w-full truncate font-display text-[14px] font-semibold text-[#FCFCFC] group-hover:text-[#F06078]">
                  {artist.name}
                </span>
                <span className="mt-0.5 text-[12px] text-[#8e8e98] tabular-nums">
                  {artist.trackCount} {artist.trackCount === 1 ? 'track' : 'tracks'}
                  {artist.totalBytes > 0 ? ` · ${formatBytes(artist.totalBytes)}` : ''}
                </span>
              </button>
            ))}
          </div>
        )
      )}
    </div>
  );
}
