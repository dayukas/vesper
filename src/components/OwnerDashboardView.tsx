import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  History,
  LayoutDashboard,
  Loader2,
  Megaphone,
  Radio,
  RefreshCw,
  Save,
  Search,
  Server,
  Shield,
  Sliders,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type { Playlist, Track } from '../types/music';
import type { CloudUserInfo } from '../utils/cloudSync';
import type { PublicPlaylistDoc } from '../utils/communityPlaylist';
import {
  DEFAULT_GLOBAL_APP_CONFIG,
  formatOwnerAuditActionLabel,
  isVerifiedAppOwner,
  OWNER_CONFIG_LIMITS,
  type AnnouncementLevel,
  type GlobalAppConfig,
  type OwnerAuditLogEntry,
} from '../utils/ownerAccess';
import { computePlaylistHealth } from '../utils/playlistLogic';
import {
  deletePublicPlaylistForOwner,
  fetchAllPublicPlaylistsForOwner,
  fetchGlobalAppConfig,
  fetchOwnerAuditLogs,
  fetchOwnerProviderDiagnostics,
  saveGlobalAppConfig,
  setPublicPlaylistVisibilityForOwner,
  type OwnerProviderDiagnostics,
} from '../services/ownerDashboardService';

type OwnerTab = 'overview' | 'community' | 'controls' | 'health' | 'audit';

interface OwnerDashboardViewProps {
  user: CloudUserInfo | null;
  playlists: Playlist[];
  tracks: Track[];
  onBack: () => void;
  onRepairPlaylist: (playlistId: string) => void;
  onRepairAllPlaylists: () => void;
  onAppConfigUpdated?: (config: GlobalAppConfig) => void;
  onToast: (message: string) => void;
}

const PROVIDER_LABELS: Record<string, string> = {
  youtube: 'YouTube',
  jamendo: 'Jamendo',
  audius: 'Audius',
  hearthis: 'Hearthis',
  internetArchive: 'Internet Archive',
  fma: 'Free Music Archive',
  deezer: 'Deezer',
  itunes: 'iTunes',
  musicBrainz: 'MusicBrainz',
  coverArtArchive: 'Cover Art Archive',
  theAudioDb: 'TheAudioDB',
  lrclib: 'LRCLIB Lyrics',
  openverse: 'Openverse',
  ccmixter: 'ccMixter',
  wikimedia: 'Wikimedia',
  phishin: 'Phish.in',
  listenBrainz: 'ListenBrainz',
};

function formatDateTime(ms: number): string {
  if (!ms) return 'Just now';
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return '—';
  }
}

export function OwnerDashboardView({
  user,
  playlists,
  tracks,
  onBack,
  onRepairPlaylist,
  onRepairAllPlaylists,
  onAppConfigUpdated,
  onToast,
}: OwnerDashboardViewProps) {
  const authorized = isVerifiedAppOwner(user);

  const [tab, setTab] = useState<OwnerTab>('overview');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [publicPlaylists, setPublicPlaylists] = useState<PublicPlaylistDoc[]>([]);
  const [auditLogs, setAuditLogs] = useState<OwnerAuditLogEntry[]>([]);
  const [diagnostics, setDiagnostics] = useState<OwnerProviderDiagnostics | null>(null);

  const [configDraft, setConfigDraft] = useState<GlobalAppConfig>({
    ...DEFAULT_GLOBAL_APP_CONFIG,
  });
  const [savedConfig, setSavedConfig] = useState<GlobalAppConfig>({
    ...DEFAULT_GLOBAL_APP_CONFIG,
  });
  const [savingConfig, setSavingConfig] = useState(false);

  const [communitySearch, setCommunitySearch] = useState('');
  const [communityFilter, setCommunityFilter] = useState<'all' | 'visible' | 'hidden'>('all');
  const [busyPlaylistId, setBusyPlaylistId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<PublicPlaylistDoc | null>(null);

  const loadAll = useCallback(async () => {
    if (!authorized || !user) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [plRes, cfgRes, logRes, diagRes] = await Promise.allSettled([
        fetchAllPublicPlaylistsForOwner(user, 100),
        fetchGlobalAppConfig(),
        fetchOwnerAuditLogs(user, 50),
        fetchOwnerProviderDiagnostics(),
      ]);

      if (plRes.status === 'fulfilled') {
        setPublicPlaylists(plRes.value);
      } else {
        setErrorMsg('Could not load all community playlists. Ensure the updated Firestore rules are deployed.');
      }
      if (cfgRes.status === 'fulfilled') {
        setConfigDraft(cfgRes.value);
        setSavedConfig(cfgRes.value);
        onAppConfigUpdated?.(cfgRes.value);
      }
      if (logRes.status === 'fulfilled') {
        setAuditLogs(logRes.value);
      }
      if (diagRes.status === 'fulfilled') {
        setDiagnostics(diagRes.value);
      }
    } finally {
      setLoading(false);
    }
  }, [authorized, onAppConfigUpdated, user]);

  useEffect(() => {
    if (authorized) {
      void loadAll();
    }
  }, [authorized, loadAll]);

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  const healthReports = useMemo(
    () => playlists.map((pl) => computePlaylistHealth(pl, trackById)),
    [playlists, trackById]
  );

  const healthSummary = useMemo(() => {
    let healthy = 0;
    let attention = 0;
    let broken = 0;
    let totalDuplicates = 0;
    let totalDangling = 0;
    let scoreSum = 0;

    for (const r of healthReports) {
      if (r.status === 'healthy') healthy += 1;
      else if (r.status === 'attention') attention += 1;
      else broken += 1;
      totalDuplicates += r.duplicateCount;
      totalDangling += r.danglingCount;
      scoreSum += r.score;
    }

    const avgScore = healthReports.length > 0 ? Math.round(scoreSum / healthReports.length) : 100;
    const repairableCount = healthReports.filter((r) => r.needsRepair).length;
    return {
      total: healthReports.length,
      healthy,
      attention,
      broken,
      totalDuplicates,
      totalDangling,
      avgScore,
      repairableCount,
    };
  }, [healthReports]);

  const communityStats = useMemo(() => {
    let visible = 0;
    let hidden = 0;
    let totalTracks = 0;
    for (const pl of publicPlaylists) {
      if (pl.isPublic) visible += 1;
      else hidden += 1;
      totalTracks += Number(pl.trackCount) || 0;
    }
    return { total: publicPlaylists.length, visible, hidden, totalTracks };
  }, [publicPlaylists]);

  const providerEntries = useMemo(() => {
    if (!diagnostics) return [];
    return Object.entries(diagnostics.providers).sort((a, b) => a[0].localeCompare(b[0]));
  }, [diagnostics]);

  const activeProvidersCount = useMemo(
    () => providerEntries.filter(([, ok]) => ok).length,
    [providerEntries]
  );

  const filteredCommunity = useMemo(() => {
    const q = communitySearch.trim().toLowerCase();
    return publicPlaylists.filter((pl) => {
      if (communityFilter === 'visible' && !pl.isPublic) return false;
      if (communityFilter === 'hidden' && pl.isPublic) return false;
      if (!q) return true;
      return (
        pl.name.toLowerCase().includes(q) ||
        pl.ownerName.toLowerCase().includes(q) ||
        (pl.ownerUsername || '').toLowerCase().includes(q) ||
        (pl.genre || '').toLowerCase().includes(q)
      );
    });
  }, [communityFilter, communitySearch, publicPlaylists]);

  const configDirty = useMemo(
    () =>
      configDraft.announcementEnabled !== savedConfig.announcementEnabled ||
      configDraft.announcementText !== savedConfig.announcementText ||
      configDraft.announcementLevel !== savedConfig.announcementLevel ||
      configDraft.communityPublishEnabled !== savedConfig.communityPublishEnabled ||
      configDraft.listenAlongEnabled !== savedConfig.listenAlongEnabled ||
      configDraft.canvasClipsDefault !== savedConfig.canvasClipsDefault,
    [configDraft, savedConfig]
  );

  const handleToggleVisibility = async (pl: PublicPlaylistDoc) => {
    if (!user) return;
    const nextPublic = !pl.isPublic;
    setBusyPlaylistId(pl.publicId);
    try {
      await setPublicPlaylistVisibilityForOwner({
        actor: user,
        publicId: pl.publicId,
        name: pl.name,
        isPublic: nextPublic,
      });
      setPublicPlaylists((prev) =>
        prev.map((item) =>
          item.publicId === pl.publicId ? { ...item, isPublic: nextPublic } : item
        )
      );
      onToast(
        nextPublic
          ? `Restored "${pl.name}" to Darbe community.`
          : `Hidden "${pl.name}" from Darbe community.`
      );
      void fetchOwnerAuditLogs(user, 50)
        .then(setAuditLogs)
        .catch(() => {});
    } catch {
      onToast('Could not update playlist visibility. Check rules deployment.');
    } finally {
      setBusyPlaylistId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!user || !confirmDelete) return;
    const target = confirmDelete;
    setConfirmDelete(null);
    setBusyPlaylistId(target.publicId);
    try {
      await deletePublicPlaylistForOwner({
        actor: user,
        publicId: target.publicId,
        name: target.name,
      });
      setPublicPlaylists((prev) => prev.filter((item) => item.publicId !== target.publicId));
      onToast(`Deleted "${target.name}".`);
      void fetchOwnerAuditLogs(user, 50)
        .then(setAuditLogs)
        .catch(() => {});
    } catch {
      onToast('Could not delete community playlist. Check rules deployment.');
    } finally {
      setBusyPlaylistId(null);
    }
  };

  const handleSaveConfig = async () => {
    if (!user) return;
    setSavingConfig(true);
    try {
      const updated = await saveGlobalAppConfig(user, configDraft);
      setConfigDraft(updated);
      setSavedConfig(updated);
      onAppConfigUpdated?.(updated);
      onToast('App controls saved.');
      void fetchOwnerAuditLogs(user, 50)
        .then(setAuditLogs)
        .catch(() => {});
    } catch {
      onToast('Could not save app controls. Check rules deployment.');
    } finally {
      setSavingConfig(false);
    }
  };

  // Hard render guard in addition to App.tsx route guard
  if (!authorized || !user) return null;

  const tabs: Array<{ id: OwnerTab; label: string; icon: typeof LayoutDashboard; badge?: number }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'community', label: 'Community', icon: Globe, badge: communityStats.total },
    { id: 'controls', label: 'Controls', icon: Sliders },
    {
      id: 'health',
      label: 'Playlist Health',
      icon: Wrench,
      badge: healthSummary.repairableCount > 0 ? healthSummary.repairableCount : undefined,
    },
    { id: 'audit', label: 'Audit Log', icon: History, badge: auditLogs.length || undefined },
  ];

  return (
    <div className="mx-auto w-full max-w-[1160px] px-5 pt-6 pb-20 sm:px-8">
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div className="flex items-start gap-3.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="mt-0.5 flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/[0.1] bg-[#131319] text-[#D0D0D8] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <div>
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#D01840]/20 text-[#F06078]">
                <Shield className="h-4 w-4" aria-hidden="true" />
              </span>
              <h1 className="text-[24px] font-bold tracking-tight text-[#FCFCFC]">
                Owner Dashboard
              </h1>
            </div>
            <p className="mt-1 text-[13px] text-[#9696a4]">
              Private workspace · verified owner <span className="text-[#D4D4DC]">{user.email}</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-white/[0.12] bg-[#131319] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.08] disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5 text-[#B8B8C0]" aria-hidden="true" />
          )}
          <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="mb-5 flex items-start gap-3 rounded-xl border border-[#F85038]/35 bg-[#F85038]/10 px-4 py-3 text-[13px] text-[#ffd4cc]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F85038]" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Owner Dashboard sections"
        className="mb-6 flex flex-wrap gap-1.5 border-b border-white/[0.08] pb-3"
      >
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-3.5 py-2 text-[13px] font-medium transition-colors ${
                active
                  ? 'bg-[#D01840]/20 text-[#FCFCFC] ring-1 ring-[#D01840]/45'
                  : 'text-[#9e9eac] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
              }`}
            >
              <Icon className={`h-4 w-4 ${active ? 'text-[#F06078]' : 'text-[#8e8e9c]'}`} aria-hidden="true" />
              <span>{item.label}</span>
              {typeof item.badge === 'number' && (
                <span className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10.5px] text-[#D0D0D8]">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-white/[0.08] bg-[#131319] p-5">
              <div className="flex items-center justify-between text-[12px] font-medium text-[#9696a4]">
                <span>Community Playlists</span>
                <Globe className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
              </div>
              <p className="mt-2 font-mono text-[28px] font-semibold tracking-tight text-[#FCFCFC]">
                {communityStats.total}
              </p>
              <p className="mt-1 text-[12px] text-[#8e8e9c]">
                {communityStats.visible} visible · {communityStats.hidden} hidden
              </p>
            </div>

            <div className="rounded-2xl border border-white/[0.08] bg-[#131319] p-5">
              <div className="flex items-center justify-between text-[12px] font-medium text-[#9696a4]">
                <span>Community Tracks</span>
                <Radio className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
              </div>
              <p className="mt-2 font-mono text-[28px] font-semibold tracking-tight text-[#FCFCFC]">
                {communityStats.totalTracks}
              </p>
              <p className="mt-1 text-[12px] text-[#8e8e9c]">Published snapshots</p>
            </div>

            <div className="rounded-2xl border border-white/[0.08] bg-[#131319] p-5">
              <div className="flex items-center justify-between text-[12px] font-medium text-[#9696a4]">
                <span>Playlist Health</span>
                <CheckCircle2
                  className={`h-4 w-4 ${
                    healthSummary.avgScore >= 85 ? 'text-[#70d69c]' : 'text-[#f5ab5a]'
                  }`}
                  aria-hidden="true"
                />
              </div>
              <p className="mt-2 font-mono text-[28px] font-semibold tracking-tight text-[#FCFCFC]">
                {healthSummary.avgScore}%
              </p>
              <p className="mt-1 text-[12px] text-[#8e8e9c]">
                {healthSummary.repairableCount > 0
                  ? `${healthSummary.repairableCount} need cleanup`
                  : `${healthSummary.total} clean playlists`}
              </p>
            </div>

            <div className="rounded-2xl border border-white/[0.08] bg-[#131319] p-5">
              <div className="flex items-center justify-between text-[12px] font-medium text-[#9696a4]">
                <span>Music Providers</span>
                <Server className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
              </div>
              <p className="mt-2 font-mono text-[28px] font-semibold tracking-tight text-[#FCFCFC]">
                {diagnostics?.reachable ? `${activeProvidersCount}/${providerEntries.length}` : '—'}
              </p>
              <p className="mt-1 text-[12px] text-[#8e8e9c]">
                {diagnostics?.reachable ? 'Backend reachable' : 'Status unavailable'}
              </p>
            </div>
          </div>

          {/* Feature Flag & Announcement Snapshot */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-white/[0.08] bg-[#131319] p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-[15px] font-semibold text-[#FCFCFC]">Live App Controls</h2>
                <button
                  type="button"
                  onClick={() => setTab('controls')}
                  className="cursor-pointer text-[12px] font-medium text-[#F06078] hover:underline"
                >
                  Edit controls
                </button>
              </div>
              <div className="space-y-2.5 text-[13px]">
                <div className="flex items-center justify-between rounded-lg bg-white/[0.03] px-3 py-2">
                  <span className="text-[#C8C8D4]">Announcement banner</span>
                  <span className={savedConfig.announcementEnabled ? 'text-[#f5ab5a]' : 'text-[#8e8e9c]'}>
                    {savedConfig.announcementEnabled ? `Active (${savedConfig.announcementLevel})` : 'Off'}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-white/[0.03] px-3 py-2">
                  <span className="text-[#C8C8D4]">Community publishing</span>
                  <span className={savedConfig.communityPublishEnabled ? 'text-[#70d69c]' : 'text-[#F85038]'}>
                    {savedConfig.communityPublishEnabled ? 'Enabled' : 'Paused'}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-white/[0.03] px-3 py-2">
                  <span className="text-[#C8C8D4]">Listen Along hosting</span>
                  <span className={savedConfig.listenAlongEnabled ? 'text-[#70d69c]' : 'text-[#F85038]'}>
                    {savedConfig.listenAlongEnabled ? 'Enabled' : 'Paused'}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-white/[0.03] px-3 py-2">
                  <span className="text-[#C8C8D4]">Canvas clips default</span>
                  <span className={savedConfig.canvasClipsDefault ? 'text-[#70d69c]' : 'text-[#8e8e9c]'}>
                    {savedConfig.canvasClipsDefault ? 'On' : 'Off'}
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-white/[0.08] bg-[#131319] p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-[15px] font-semibold text-[#FCFCFC]">Provider Readiness</h2>
                <span className="font-mono text-[11px] text-[#8e8e9c]">
                  {diagnostics ? formatDateTime(diagnostics.checkedAtMs) : '—'}
                </span>
              </div>
              {providerEntries.length === 0 ? (
                <p className="text-[13px] text-[#8e8e9c]">
                  Backend provider diagnostics are unavailable in this environment.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2 text-[12px]">
                  {providerEntries.map(([key, ok]) => (
                    <div
                      key={key}
                      className="flex items-center justify-between rounded-lg bg-white/[0.03] px-2.5 py-1.5"
                    >
                      <span className="truncate text-[#C8C8D4]">
                        {PROVIDER_LABELS[key] || key}
                      </span>
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          ok ? 'bg-[#70d69c]' : 'bg-[#6b6b78]'
                        }`}
                        aria-label={ok ? 'Active' : 'Unavailable'}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* COMMUNITY MODERATION */}
      {tab === 'community' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-[240px] flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#8e8e9c]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={communitySearch}
                onChange={(e) => setCommunitySearch(e.target.value)}
                placeholder="Search playlists, creators, genres…"
                className="h-9 w-full rounded-lg border border-white/[0.1] bg-[#131319] pr-3 pl-9 text-[13px] text-[#FCFCFC] placeholder-[#7f7f8d] focus:border-[#F06078]/60 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-white/[0.1] bg-[#131319] p-1">
              {(['all', 'visible', 'hidden'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setCommunityFilter(f)}
                  className={`cursor-pointer rounded-md px-3 py-1 text-[12px] font-medium capitalize transition-colors ${
                    communityFilter === f
                      ? 'bg-white/[0.12] text-[#FCFCFC]'
                      : 'text-[#9696a4] hover:text-[#FCFCFC]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {filteredCommunity.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.08] bg-[#131319] px-6 py-12 text-center">
              <Globe className="mx-auto h-7 w-7 text-[#6b6b78]" aria-hidden="true" />
              <p className="mt-3 text-[14px] font-medium text-[#D4D4DC]">
                {publicPlaylists.length === 0
                  ? 'No community playlists published yet'
                  : 'No playlists match this filter'}
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#131319]">
              <div className="divide-y divide-white/[0.06]">
                {filteredCommunity.map((pl) => {
                  const busy = busyPlaylistId === pl.publicId;
                  return (
                    <div
                      key={pl.publicId}
                      className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 transition-colors hover:bg-white/[0.025]"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3.5">
                        {pl.artworkImageUrl ? (
                          <img
                            src={pl.artworkImageUrl}
                            alt=""
                            className="h-11 w-11 shrink-0 rounded-lg object-cover"
                          />
                        ) : (
                          <div
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#241019] text-[13px] font-bold text-[#F06078]"
                            aria-hidden="true"
                          >
                            {pl.artworkMonogram || 'PL'}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-[14px] font-semibold text-[#FCFCFC]">
                              {pl.name}
                            </p>
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium ${
                                pl.isPublic
                                  ? 'bg-[#70d69c]/15 text-[#70d69c]'
                                  : 'bg-[#f5ab5a]/15 text-[#f5ab5a]'
                              }`}
                            >
                              {pl.isPublic ? 'Visible' : 'Hidden'}
                            </span>
                          </div>
                          <p className="truncate text-[12px] text-[#9696a4]">
                            by {pl.ownerName}
                            {pl.ownerUsername ? ` (@${pl.ownerUsername})` : ''} · {pl.trackCount} tracks
                            {pl.genre ? ` · ${pl.genre}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleVisibility(pl)}
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 text-[12px] font-medium text-[#E4E4EC] transition-colors hover:bg-white/[0.1] disabled:opacity-50"
                        >
                          {busy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : pl.isPublic ? (
                            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{pl.isPublic ? 'Hide' : 'Restore'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDelete(pl)}
                          aria-label={`Delete "${pl.name}"`}
                          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#F85038]/30 bg-[#F85038]/10 px-3 text-[12px] font-medium text-[#F85038] transition-colors hover:bg-[#F85038]/20 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* APP CONTROLS */}
      {tab === 'controls' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-white/[0.08] bg-[#131319] p-6">
            <div className="mb-4 flex items-center gap-2.5">
              <Megaphone className="h-4.5 w-4.5 text-[#F06078]" aria-hidden="true" />
              <h2 className="text-[16px] font-semibold text-[#FCFCFC]">Global Announcement Banner</h2>
            </div>

            <div className="space-y-4">
              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl bg-white/[0.03] px-4 py-3">
                <div>
                  <p className="text-[13.5px] font-medium text-[#FCFCFC]">Show banner to all listeners</p>
                  <p className="text-[12px] text-[#9696a4]">
                    Displays a compact top notice when text is entered below.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={configDraft.announcementEnabled}
                  onChange={(e) =>
                    setConfigDraft((prev) => ({ ...prev, announcementEnabled: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[#D01840]"
                />
              </label>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-[12px] font-medium text-[#B8B8C0]">
                    Banner message
                  </label>
                  <input
                    type="text"
                    maxLength={OWNER_CONFIG_LIMITS.announcementTextMax}
                    value={configDraft.announcementText}
                    onChange={(e) =>
                      setConfigDraft((prev) => ({ ...prev, announcementText: e.target.value }))
                    }
                    placeholder="Scheduled maintenance or feature announcement…"
                    className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0b10] px-3 text-[13px] text-[#FCFCFC] placeholder-[#6e6e7c] focus:border-[#F06078]/60 focus:outline-none"
                  />
                  <p className="mt-1 text-right font-mono text-[11px] text-[#80808e]">
                    {configDraft.announcementText.length}/{OWNER_CONFIG_LIMITS.announcementTextMax}
                  </p>
                </div>

                <div>
                  <label className="mb-1.5 block text-[12px] font-medium text-[#B8B8C0]">
                    Tone
                  </label>
                  <select
                    value={configDraft.announcementLevel}
                    onChange={(e) =>
                      setConfigDraft((prev) => ({
                        ...prev,
                        announcementLevel: e.target.value as AnnouncementLevel,
                      }))
                    }
                    className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0b10] px-3 text-[13px] text-[#FCFCFC] focus:border-[#F06078]/60 focus:outline-none"
                  >
                    <option value="info">Info</option>
                    <option value="warn">Warning</option>
                    <option value="alert">Alert</option>
                  </select>
                </div>
              </div>

              {configDraft.announcementText.trim() && (
                <div
                  className={`rounded-lg border px-3.5 py-2 text-[12.5px] ${
                    configDraft.announcementLevel === 'alert'
                      ? 'border-[#F85038]/40 bg-[#F85038]/12 text-[#ffd4cc]'
                      : configDraft.announcementLevel === 'warn'
                        ? 'border-[#f5ab5a]/40 bg-[#f5ab5a]/12 text-[#fde4c4]'
                        : 'border-[#69b8ff]/35 bg-[#69b8ff]/12 text-[#d6ebff]'
                  }`}
                >
                  <span className="mr-2 font-semibold uppercase tracking-wide opacity-80">Preview:</span>
                  {configDraft.announcementText.trim()}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-white/[0.08] bg-[#131319] p-6">
            <h2 className="mb-4 text-[16px] font-semibold text-[#FCFCFC]">Feature Flags</h2>
            <div className="space-y-3">
              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl bg-white/[0.03] px-4 py-3">
                <div>
                  <p className="text-[13.5px] font-medium text-[#FCFCFC]">Community Publishing</p>
                  <p className="text-[12px] text-[#9696a4]">Allow listeners to publish playlists to Darbe.</p>
                </div>
                <input
                  type="checkbox"
                  checked={configDraft.communityPublishEnabled}
                  onChange={(e) =>
                    setConfigDraft((prev) => ({
                      ...prev,
                      communityPublishEnabled: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 accent-[#D01840]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl bg-white/[0.03] px-4 py-3">
                <div>
                  <p className="text-[13.5px] font-medium text-[#FCFCFC]">Listen Along Hosting</p>
                  <p className="text-[12px] text-[#9696a4]">Enable starting new live listening sessions.</p>
                </div>
                <input
                  type="checkbox"
                  checked={configDraft.listenAlongEnabled}
                  onChange={(e) =>
                    setConfigDraft((prev) => ({ ...prev, listenAlongEnabled: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[#D01840]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl bg-white/[0.03] px-4 py-3">
                <div>
                  <p className="text-[13.5px] font-medium text-[#FCFCFC]">Canvas Clips Default</p>
                  <p className="text-[12px] text-[#9696a4]">Default preference for looping visuals on new sessions.</p>
                </div>
                <input
                  type="checkbox"
                  checked={configDraft.canvasClipsDefault}
                  onChange={(e) =>
                    setConfigDraft((prev) => ({ ...prev, canvasClipsDefault: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[#D01840]"
                />
              </label>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3">
            {configDirty && (
              <span className="text-[12px] text-[#f5ab5a]">Unsaved changes</span>
            )}
            <button
              type="button"
              disabled={!configDirty || savingConfig}
              onClick={() => void handleSaveConfig()}
              className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-[#D01840] px-5 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#b91538] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {savingConfig ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{savingConfig ? 'Saving…' : 'Save Controls'}</span>
            </button>
          </div>
        </div>
      )}

      {/* PLAYLIST HEALTH */}
      {tab === 'health' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#131319] p-5">
            <div>
              <h2 className="text-[16px] font-semibold text-[#FCFCFC]">Library Playlist Health</h2>
              <p className="mt-0.5 text-[12.5px] text-[#9696a4]">
                {healthSummary.healthy} healthy · {healthSummary.attention} attention ·{' '}
                {healthSummary.broken} broken · {healthSummary.totalDuplicates} duplicates ·{' '}
                {healthSummary.totalDangling} missing refs
              </p>
            </div>

            {healthSummary.repairableCount > 0 && (
              <button
                type="button"
                onClick={onRepairAllPlaylists}
                className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#b91538]"
              >
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Repair All ({healthSummary.repairableCount})</span>
              </button>
            )}
          </div>

          <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#131319]">
            <div className="divide-y divide-white/[0.06]">
              {healthReports.map((r) => (
                <div
                  key={r.playlistId}
                  className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-[14px] font-semibold text-[#FCFCFC]">{r.name}</p>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10.5px] font-medium ${
                          r.status === 'healthy'
                            ? 'bg-[#70d69c]/15 text-[#70d69c]'
                            : r.status === 'attention'
                              ? 'bg-[#f5ab5a]/15 text-[#f5ab5a]'
                              : 'bg-[#F85038]/15 text-[#F85038]'
                        }`}
                      >
                        {r.score}%
                      </span>
                    </div>
                    <p className="mt-0.5 text-[12px] text-[#9696a4]">
                      {r.resolvedCount} tracks · {r.playableCount} playable
                      {r.duplicateCount > 0 ? ` · ${r.duplicateCount} duplicates` : ''}
                      {r.danglingCount > 0 ? ` · ${r.danglingCount} missing refs` : ''}
                      {r.previewOnlyCount > 0 ? ` · ${r.previewOnlyCount} preview-only` : ''}
                    </p>
                  </div>

                  {r.needsRepair ? (
                    <button
                      type="button"
                      onClick={() => onRepairPlaylist(r.playlistId)}
                      className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[#F06078]/40 bg-[#D01840]/15 px-3 text-[12px] font-medium text-[#F06078] transition-colors hover:bg-[#D01840]/25"
                    >
                      <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Repair</span>
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[12px] text-[#70d69c]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Clean</span>
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* AUDIT LOG */}
      {tab === 'audit' && (
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#131319]">
          {auditLogs.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <History className="mx-auto h-7 w-7 text-[#6b6b78]" aria-hidden="true" />
              <p className="mt-3 text-[14px] font-medium text-[#D4D4DC]">No owner actions logged yet</p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {auditLogs.map((entry) => (
                <div key={entry.logId} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-white/[0.08] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[#F06078]">
                        {formatOwnerAuditActionLabel(entry.action)}
                      </span>
                      <p className="truncate text-[13.5px] text-[#FCFCFC]">{entry.summary}</p>
                    </div>
                    <p className="mt-1 text-[11.5px] text-[#8e8e9c]">
                      {entry.actorEmail} · target {entry.targetId}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-[#8e8e9c]">
                    {formatDateTime(entry.createdAtMs)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Delete Confirmation Modal (no window.confirm) */}
      {confirmDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="owner-delete-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/[0.12] bg-[#16161d] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h3 id="owner-delete-title" className="text-[17px] font-semibold text-[#FCFCFC]">
                Delete community playlist?
              </h3>
              <button
                type="button"
                aria-label="Cancel"
                onClick={() => setConfirmDelete(null)}
                className="cursor-pointer rounded-lg p-1 text-[#9696a4] hover:bg-white/[0.08] hover:text-[#FCFCFC]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2 text-[13.5px] text-[#B8B8C0]">
              This permanently removes <strong className="text-[#FCFCFC]">{confirmDelete.name}</strong> and
              its track snapshots from Darbe community. This action is recorded in the owner audit log.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="h-9 cursor-pointer rounded-lg border border-white/[0.12] px-4 text-[13px] font-medium text-[#FCFCFC] hover:bg-white/[0.08]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                className="h-9 cursor-pointer rounded-lg bg-[#D01840] px-4 text-[13px] font-semibold text-[#FCFCFC] hover:bg-[#b91538]"
              >
                Delete permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default OwnerDashboardView;
