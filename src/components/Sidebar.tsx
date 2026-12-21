import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Disc3,
  Download,
  FileUp,
  Heart,
  Link2,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { NavRoute, Playlist, Track } from '../types/music';
import { buildLibraryAlbums } from '../services/musicService';
import {
  formatBytes,
  getPlaylistOfflineSummary,
  isTrackAvailableOffline,
  type PlaylistDownloadProgress,
} from '../utils/offline';
import { Artwork } from './Artwork';

const SIDEBAR_STORAGE_KEY = 'vesper_sidebar_state_v1';
const COLLAPSED_WIDTH = 72;
const DEFAULT_WIDTH = 264;
const WIDE_WIDTH = 380;
const MIN_EXPANDED_WIDTH = 224;
const MAX_EXPANDED_WIDTH = 440;
const SNAP_COLLAPSE_THRESHOLD = 152;

type LibraryChip = 'all' | 'playlists' | 'albums';

interface SavedSidebarState {
  collapsed: boolean;
  width: number;
}

function loadSidebarState(): SavedSidebarState {
  try {
    const raw = localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (!raw) return { collapsed: false, width: DEFAULT_WIDTH };
    const parsed = JSON.parse(raw) as Partial<SavedSidebarState>;
    const width =
      typeof parsed.width === 'number' && Number.isFinite(parsed.width)
        ? Math.min(MAX_EXPANDED_WIDTH, Math.max(MIN_EXPANDED_WIDTH, Math.round(parsed.width)))
        : DEFAULT_WIDTH;
    return { collapsed: Boolean(parsed.collapsed), width };
  } catch {
    return { collapsed: false, width: DEFAULT_WIDTH };
  }
}

interface SidebarProps {
  route: NavRoute;
  tracks: Track[];
  playlists: Playlist[];
  likedCount: number;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  onNavigate: (route: NavRoute) => void;
  onOpenImportCsv: () => void;
  onOpenPasteSpotifyLink: () => void;
  onOpenCreatePlaylist: () => void;
  onOpenAddLocal: () => void;
  onDeletePlaylist?: (playlistId: string) => void;
  playlistDownloadProgress?: PlaylistDownloadProgress;
}

export function Sidebar({
  route,
  tracks,
  playlists,
  likedCount,
  mobileOpen = false,
  onCloseMobile,
  onNavigate,
  onOpenImportCsv,
  onOpenPasteSpotifyLink,
  onOpenCreatePlaylist,
  onDeletePlaylist,
  playlistDownloadProgress,
}: SidebarProps) {
  const [sidebarState, setSidebarState] = useState<SavedSidebarState>(() => loadSidebarState());
  const [dragging, setDragging] = useState(false);
  const [libraryChip, setLibraryChip] = useState<LibraryChip>('all');
  const [playlistsScrolled, setPlaylistsScrolled] = useState(false);
  const lastExpandedWidthRef = useRef<number>(
    sidebarState.width >= MIN_EXPANDED_WIDTH ? sidebarState.width : DEFAULT_WIDTH
  );

  const collapsed = mobileOpen ? false : sidebarState.collapsed;
  const width = sidebarState.width;
  const isWide = !collapsed && width >= 340;

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(sidebarState));
    } catch {
      // Ignore storage quota errors
    }
  }, [sidebarState]);

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = collapsed ? COLLAPSED_WIDTH : width;
    setDragging(true);

    const onMove = (ev: PointerEvent) => {
      const nextRaw = startWidth + (ev.clientX - startX);
      if (nextRaw < SNAP_COLLAPSE_THRESHOLD) {
        setSidebarState((prev) => (prev.collapsed ? prev : { ...prev, collapsed: true }));
        return;
      }
      const clamped = Math.min(MAX_EXPANDED_WIDTH, Math.max(MIN_EXPANDED_WIDTH, Math.round(nextRaw)));
      lastExpandedWidthRef.current = clamped;
      setSidebarState({ collapsed: false, width: clamped });
    };

    const onUp = () => {
      setDragging(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const toggleCollapsed = () => {
    setSidebarState((prev) =>
      prev.collapsed
        ? { collapsed: false, width: Math.max(MIN_EXPANDED_WIDTH, lastExpandedWidthRef.current) }
        : { ...prev, collapsed: true }
    );
  };

  const toggleWide = () => {
    setSidebarState((prev) => {
      if (prev.collapsed) return { collapsed: false, width: WIDE_WIDTH };
      if (prev.width >= 340) {
        lastExpandedWidthRef.current = DEFAULT_WIDTH;
        return { collapsed: false, width: DEFAULT_WIDTH };
      }
      lastExpandedWidthRef.current = WIDE_WIDTH;
      return { collapsed: false, width: WIDE_WIDTH };
    });
  };

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const offlineCount = useMemo(
    () => tracks.filter((t) => isTrackAvailableOffline(t)).length,
    [tracks]
  );
  const offlineBytes = useMemo(
    () => tracks.reduce((sum, t) => sum + (t.offlineCached ? t.offlineSizeBytes ?? 0 : 0), 0),
    [tracks]
  );
  const albumCount = useMemo(() => buildLibraryAlbums(tracks).length, [tracks]);

  const isFavoritesActive = route.view === 'library' && route.sourceFilter === 'liked';
  const isOfflineActive = route.view === 'library' && route.sourceFilter === 'offline';
  const isAlbumsActive = route.view === 'library' && route.sourceFilter === 'albums';

  const navItems: Array<{
    key: string;
    label: string;
    icon: typeof Compass;
    active: boolean;
    onClick: () => void;
  }> = [
    {
      key: 'explore',
      label: 'Explore',
      icon: Compass,
      active: route.view === 'explore',
      onClick: () => onNavigate({ view: 'explore' }),
    },
  ];

  const showPinnedCollections = libraryChip === 'all' || libraryChip === 'playlists';
  const showAlbums = libraryChip === 'all' || libraryChip === 'albums';
  const showPlaylists = libraryChip === 'all' || libraryChip === 'playlists';

  const appliedWidth = collapsed ? COLLAPSED_WIDTH : width;

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/65 backdrop-blur-xs md:hidden"
          aria-hidden="true"
          onClick={onCloseMobile}
        />
      )}
      <aside
        style={{ '--sidebar-w': `${appliedWidth}px` } as React.CSSProperties}
        className={`${
          mobileOpen
            ? 'fixed inset-y-0 left-0 z-50 flex w-[272px] shadow-2xl md:relative md:inset-auto md:z-auto md:w-[var(--sidebar-w)] md:shadow-none'
            : 'relative hidden md:flex md:w-[var(--sidebar-w)]'
        } min-h-0 shrink-0 flex-col border-r border-white/[0.06] bg-[#08080c] select-none ${
          dragging ? '' : 'transition-[width] duration-200 ease-out'
        }`}
        aria-label="Primary Sidebar"
      >
        {/* Brand Lockup */}
        <div
          className={`flex h-[58px] shrink-0 items-center ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => onNavigate({ view: 'home' })}
            className="group flex items-center gap-2.5 text-left focus-visible:outline-offset-4"
            aria-label="Vesper Home"
            title="Vesper Home"
          >
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#070709] transition-transform duration-200 group-hover:scale-105"
              aria-hidden="true"
            >
              <img
                src="/assets/aistudio/image_4f65ae0c.png"
                alt=""
                className="h-full w-full scale-[1.55] object-cover mix-blend-lighten"
                draggable={false}
              />
            </span>
            {!collapsed && (
              <span className="font-display text-[18px] font-bold tracking-[-0.02em] text-[#FCFCFC] whitespace-nowrap">
                Vesper
              </span>
            )}
          </button>

          {mobileOpen && onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#9A9AA6] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC] md:hidden"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

      {/* Primary Navigation */}
      <div className={`shrink-0 ${collapsed ? 'px-2' : 'px-2.5'}`}>
        <nav aria-label="Main navigation" className="space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                aria-current={item.active ? 'page' : undefined}
                title={item.label}
                aria-label={item.label}
                className={`relative flex w-full items-center rounded-lg py-2 text-[13.5px] font-medium transition-colors duration-150 whitespace-nowrap ${
                  collapsed ? 'justify-center px-0' : 'gap-3 px-3'
                } ${
                  item.active
                    ? 'bg-white/[0.07] text-[#FCFCFC]'
                    : 'text-[#9A9AA6] hover:bg-white/[0.04] hover:text-[#FCFCFC]'
                }`}
              >
                {item.active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1/2 left-0 h-4 w-[2.5px] -translate-y-1/2 rounded-r-full bg-[#D01840]"
                  />
                )}
                <Icon
                  className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                    item.active ? 'text-[#F06078]' : 'text-[#787884]'
                  }`}
                  aria-hidden="true"
                />
                {!collapsed && <span>{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="mx-2 my-3 border-t border-white/[0.06]" aria-hidden="true" />
      </div>

      {/* Your Library Section (Spotify-style collapsible/expandable rail) */}
      <div className={`flex min-h-0 flex-1 flex-col ${collapsed ? 'px-2' : 'px-2.5'}`}>
        {/* Library Header */}
        {collapsed ? (
          <div className="mb-2 flex shrink-0 flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Expand Your Library"
              aria-label="Expand Your Library"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9A9AA6] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC]"
            >
              <PanelLeftOpen className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenCreatePlaylist}
              title="Create playlist"
              aria-label="Create new playlist"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#9A9AA6] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC]"
            >
              <Plus className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="shrink-0 space-y-2.5 pb-2.5">
            <div className="flex items-center justify-between pl-1 pr-0.5">
              <button
                type="button"
                onClick={toggleCollapsed}
                title="Collapse Your Library"
                aria-label="Collapse Your Library"
                className="group flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-white/[0.04]"
              >
                <PanelLeftClose
                  className="h-[17px] w-[17px] shrink-0 text-[#888894] transition-colors group-hover:text-[#FCFCFC]"
                  aria-hidden="true"
                />
                <h2 className="truncate font-display text-[14px] font-semibold tracking-tight text-[#D4D4DC] transition-colors group-hover:text-[#FCFCFC]">
                  Your Library
                </h2>
              </button>

              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={onOpenCreatePlaylist}
                  title="Create playlist"
                  aria-label="Create new playlist"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-[#888894] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={toggleWide}
                  title={isWide ? 'Shrink Library' : 'Expand Library'}
                  aria-label={isWide ? 'Shrink Library width' : 'Expand Library width'}
                  className="hidden h-7 w-7 items-center justify-center rounded-full text-[#888894] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC] md:flex"
                >
                  {isWide ? (
                    <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {/* Quiet segmented filter tabs */}
            <div className="flex items-center gap-1.5 px-1" role="group" aria-label="Filter library sidebar">
              {(
                [
                  { id: 'playlists', label: 'Playlists' },
                  { id: 'albums', label: 'Albums' },
                ] as const
              ).map((chip) => {
                const active = libraryChip === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setLibraryChip(active ? 'all' : chip.id)}
                    className={`rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white/[0.16] text-[#FCFCFC]'
                        : 'bg-white/[0.05] text-[#9c9ca8] hover:bg-white/[0.09] hover:text-[#FCFCFC]'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Scrollable Collections + Playlists List */}
        <div
          onScroll={(e) => {
            const scrolled = e.currentTarget.scrollTop > 4;
            if (scrolled !== playlistsScrolled) setPlaylistsScrolled(scrolled);
          }}
          className={`vesper-sidebar-scroll min-h-0 flex-1 overflow-y-auto pt-0.5 pb-6 ${
            collapsed ? 'flex flex-col items-center gap-1.5' : 'space-y-0.5'
          } ${
            playlistsScrolled
              ? '[mask-image:linear-gradient(to_bottom,transparent_0%,black_18px,black_calc(100%-24px),transparent_100%)]'
              : '[mask-image:linear-gradient(to_bottom,black_calc(100%-24px),transparent_100%)]'
          }`}
          aria-label="Playlists"
        >
          {/* Pinned Liked Songs Tile */}
          {showPinnedCollections && (
            <button
              type="button"
              onClick={() => onNavigate({ view: 'library', sourceFilter: 'liked' })}
              aria-current={isFavoritesActive ? 'page' : undefined}
              title={`Liked Songs · ${likedCount} ${likedCount === 1 ? 'song' : 'songs'}`}
              aria-label={`Liked Songs ${likedCount}`}
              className={`group/pl relative flex items-center rounded-lg transition-colors duration-150 focus-visible:outline-offset-[-2px] ${
                collapsed ? 'justify-center p-1' : 'w-full gap-3 px-2 py-1.5 text-left'
              } ${
                isFavoritesActive
                  ? 'bg-white/[0.08] text-[#FCFCFC]'
                  : 'text-[#B8B8C0] hover:bg-white/[0.045] hover:text-[#FCFCFC]'
              }`}
            >
              {isFavoritesActive && !collapsed && (
                <span
                  aria-hidden="true"
                  className="absolute top-1/2 left-0 h-5 w-[2.5px] -translate-y-1/2 rounded-r-full bg-[#D01840]"
                />
              )}
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#D01840] via-[#8E1B42] to-[#2e0917] shadow-inner ${
                  isFavoritesActive ? 'ring-2 ring-[#F06078]/65' : 'ring-1 ring-white/[0.06]'
                }`}
                aria-hidden="true"
              >
                <Heart className="h-[19px] w-[19px] fill-[#FCFCFC] text-[#FCFCFC]" />
              </span>
              {!collapsed && (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium leading-tight text-[#FCFCFC]">
                    Liked Songs
                  </p>
                  <p className="mt-0.5 truncate text-[11.5px] leading-tight text-[#7c7c88] tabular-nums">
                    {likedCount} {likedCount === 1 ? 'song' : 'songs'}
                  </p>
                </div>
              )}
            </button>
          )}

          {/* Pinned Offline Tile */}
          {showPinnedCollections && (
            <button
              type="button"
              onClick={() => onNavigate({ view: 'library', sourceFilter: 'offline' })}
              aria-current={isOfflineActive ? 'page' : undefined}
              title={`Offline · ${offlineCount} ${offlineCount === 1 ? 'song' : 'songs'}`}
              aria-label={`Offline ${offlineCount}`}
              className={`group/pl relative flex items-center rounded-lg transition-colors duration-150 focus-visible:outline-offset-[-2px] ${
                collapsed ? 'justify-center p-1' : 'w-full gap-3 px-2 py-1.5 text-left'
              } ${
                isOfflineActive
                  ? 'bg-white/[0.08] text-[#FCFCFC]'
                  : 'text-[#B8B8C0] hover:bg-white/[0.045] hover:text-[#FCFCFC]'
              }`}
            >
              {isOfflineActive && !collapsed && (
                <span
                  aria-hidden="true"
                  className="absolute top-1/2 left-0 h-5 w-[2.5px] -translate-y-1/2 rounded-r-full bg-[#2dd4bf]"
                />
              )}
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#0f5b66] via-[#0b3e4f] to-[#082230] shadow-inner ${
                  isOfflineActive ? 'ring-2 ring-[#5eead4]/65' : 'ring-1 ring-white/[0.06]'
                }`}
                aria-hidden="true"
              >
                <Download className="h-[19px] w-[19px] text-[#5eead4]" />
              </span>
              {!collapsed && (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium leading-tight text-[#FCFCFC]">
                    Offline
                  </p>
                  <p className="mt-0.5 truncate text-[11.5px] leading-tight text-[#7c7c88] tabular-nums">
                    {offlineCount} {offlineCount === 1 ? 'song' : 'songs'}
                    {offlineBytes > 0 ? ` · ${formatBytes(offlineBytes)}` : ''}
                  </p>
                </div>
              )}
            </button>
          )}

          {/* Pinned Albums Tile */}
          {showAlbums && (
            <button
              type="button"
              onClick={() => onNavigate({ view: 'library', sourceFilter: 'albums' })}
              aria-current={isAlbumsActive ? 'page' : undefined}
              title={`Albums · ${albumCount} ${albumCount === 1 ? 'album' : 'albums'}`}
              aria-label="Albums"
              className={`group/pl relative flex items-center rounded-lg transition-colors duration-150 focus-visible:outline-offset-[-2px] ${
                collapsed ? 'justify-center p-1' : 'w-full gap-3 px-2 py-1.5 text-left'
              } ${
                isAlbumsActive
                  ? 'bg-white/[0.08] text-[#FCFCFC]'
                  : 'text-[#B8B8C0] hover:bg-white/[0.045] hover:text-[#FCFCFC]'
              }`}
            >
              {isAlbumsActive && !collapsed && (
                <span
                  aria-hidden="true"
                  className="absolute top-1/2 left-0 h-5 w-[2.5px] -translate-y-1/2 rounded-r-full bg-[#4ade80]"
                />
              )}
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#0e4f42] to-[#0a2420] ${
                  isAlbumsActive ? 'ring-2 ring-[#4ade80]/60' : 'ring-1 ring-white/[0.06]'
                }`}
                aria-hidden="true"
              >
                <Disc3 className="h-[19px] w-[19px] text-[#4ade80]" />
              </span>
              {!collapsed && (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium leading-tight text-[#FCFCFC]">
                    Albums
                  </p>
                  <p className="mt-0.5 truncate text-[11.5px] leading-tight text-[#7c7c88] tabular-nums">
                    {albumCount} {albumCount === 1 ? 'album' : 'albums'}
                  </p>
                </div>
              )}
            </button>
          )}

          {/* Playlist Rows */}
          {showPlaylists &&
            (playlists.length === 0 ? (
              !collapsed && (
                <p className="px-3 py-3 text-[12px] text-[#6e6e7a]">
                  No playlists yet.
                </p>
              )
            ) : (
              playlists.map((pl) => {
                const active = route.view === 'playlist' && route.playlistId === pl.id;
                const missingInPlaylist = pl.trackIds.filter((id) => {
                  const t = trackById.get(id);
                  return t && !t.playable;
                }).length;
                const offlineSummary = getPlaylistOfflineSummary(pl.trackIds, trackById);
                const isDownloadingPl = Boolean(
                  playlistDownloadProgress?.running && playlistDownloadProgress.playlistId === pl.id
                );

                const originLabel =
                  pl.origin === 'exportify'
                    ? 'CSV'
                    : pl.origin === 'spotify_link'
                    ? 'Spotify'
                    : 'Playlist';

                return (
                  <div key={pl.id} className={collapsed ? 'relative' : 'group/pl relative'}>
                    <button
                      type="button"
                      onClick={() => onNavigate({ view: 'playlist', playlistId: pl.id })}
                      aria-current={active ? 'page' : undefined}
                      title={`${pl.name} · ${pl.trackIds.length} tracks${
                        offlineSummary.status === 'full' ? ' · Offline' : ''
                      }`}
                      aria-label={pl.name}
                      className={`relative flex items-center rounded-lg transition-colors duration-150 focus-visible:outline-offset-[-2px] ${
                        collapsed
                          ? 'justify-center p-1'
                          : `w-full gap-3 py-1.5 pl-2 text-left ${
                              onDeletePlaylist
                                ? 'pr-2 group-hover/pl:pr-8 group-focus-within/pl:pr-8'
                                : 'pr-2'
                            }`
                      } ${
                        active
                          ? 'bg-white/[0.08] text-[#FCFCFC]'
                          : 'text-[#B8B8C0] hover:bg-white/[0.045] hover:text-[#FCFCFC]'
                      }`}
                    >
                      {active && !collapsed && (
                        <span
                          aria-hidden="true"
                          className="absolute top-1/2 left-0 h-5 w-[2.5px] -translate-y-1/2 rounded-r-full bg-[#D01840]"
                        />
                      )}
                      <div className="relative shrink-0">
                        <Artwork
                          artwork={pl.artwork}
                          alt={pl.name}
                          sizeClass="h-11 w-11 shrink-0"
                          roundedClass="rounded-md"
                          targetPx={140}
                          className={`transition-shadow duration-150 ${
                            active
                              ? collapsed
                                ? 'ring-2 ring-[#F06078]/75'
                                : 'ring-1 ring-[#F06078]/45'
                              : 'ring-1 ring-white/[0.05] group-hover/pl:ring-white/[0.14]'
                          }`}
                        />
                        {offlineSummary.status === 'full' && (
                          <span
                            title="Available offline"
                            className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border border-[#08080c] bg-[#70d69c]"
                            aria-hidden="true"
                          />
                        )}
                      </div>
                      {!collapsed && (
                        <div className="min-w-0 flex-1">
                          <p
                            className={`truncate text-[13.5px] font-medium leading-tight ${
                              active ? 'text-[#FCFCFC]' : 'text-[#E0E0E6] group-hover/pl:text-[#FCFCFC]'
                            }`}
                          >
                            {pl.name}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1 truncate text-[11.5px] leading-tight text-[#7c7c88] tabular-nums">
                            <span>{originLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span>{pl.trackIds.length} tracks</span>
                            {isDownloadingPl ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate font-medium text-[#F06078]">
                                  Saving {playlistDownloadProgress?.done}/{playlistDownloadProgress?.total}
                                </span>
                              </>
                            ) : offlineSummary.status === 'full' ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate font-medium text-[#70d69c]">
                                  Offline
                                </span>
                              </>
                            ) : offlineSummary.status === 'partial' ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate font-medium text-[#70d69c]/85">
                                  {offlineSummary.availableOfflineCount}/{offlineSummary.totalCount} offline
                                </span>
                              </>
                            ) : null}
                            {isWide && missingInPlaylist > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate font-medium text-[#F85038]">
                                  {missingInPlaylist} unmatched
                                </span>
                              </>
                            )}
                            {!isWide && missingInPlaylist > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate font-medium text-[#F85038]">
                                  {missingInPlaylist}!
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      )}
                    </button>

                    {!collapsed && onDeletePlaylist && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeletePlaylist(pl.id);
                        }}
                        title={`Remove ${pl.name}`}
                        aria-label={`Remove playlist ${pl.name}`}
                        className="absolute top-1/2 right-1.5 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-[#787884] opacity-0 transition-all duration-150 hover:bg-[#F85038]/15 hover:text-[#F85038] focus-visible:opacity-100 group-hover/pl:opacity-100 group-focus-within/pl:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })
            ))}
        </div>
      </div>

      {/* Bottom Anchored Actions */}
      <div className={`shrink-0 space-y-1.5 border-t border-white/[0.06] ${collapsed ? 'p-2' : 'p-2.5'}`}>
        <button
          type="button"
          onClick={() => onNavigate({ view: 'settings' })}
          aria-current={route.view === 'settings' ? 'page' : undefined}
          title="Settings"
          aria-label="Settings"
          className={`relative flex w-full items-center rounded-lg py-1.5 text-[13px] font-medium transition-colors whitespace-nowrap ${
            collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'
          } ${
            route.view === 'settings'
              ? 'bg-white/[0.07] text-[#FCFCFC]'
              : 'text-[#8e8e9a] hover:bg-white/[0.04] hover:text-[#FCFCFC]'
          }`}
        >
          {route.view === 'settings' && !collapsed && (
            <span
              aria-hidden="true"
              className="absolute top-1/2 left-0 h-3.5 w-[2.5px] -translate-y-1/2 rounded-r-full bg-[#D01840]"
            />
          )}
          <Settings
            className={`h-4 w-4 shrink-0 ${route.view === 'settings' ? 'text-[#F06078]' : 'text-[#70707c]'}`}
            aria-hidden="true"
          />
          {!collapsed && <span>Settings</span>}
        </button>

        {collapsed ? (
          <button
            type="button"
            onClick={onOpenPasteSpotifyLink}
            title="Paste a public Spotify link"
            aria-label="Paste Spotify link"
            className="flex h-8.5 w-full items-center justify-center rounded-lg border border-white/[0.06] bg-white/[0.03] text-[#9A9AA6] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <Link2 className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onOpenPasteSpotifyLink}
              title="Paste a public Spotify link"
              className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.025] px-2 text-[11.5px] font-medium text-[#a4a4b2] transition-colors hover:border-white/[0.12] hover:bg-white/[0.07] hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <Link2 className="h-3.5 w-3.5 shrink-0 text-[#7c7c88]" aria-hidden="true" />
              <span>Paste Link</span>
            </button>

            <button
              type="button"
              onClick={onOpenImportCsv}
              title="Import Exportify CSV"
              className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-white/[0.06] bg-white/[0.025] px-2 text-[11.5px] font-medium text-[#a4a4b2] transition-colors hover:border-white/[0.12] hover:bg-white/[0.07] hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <FileUp className="h-3.5 w-3.5 shrink-0 text-[#7c7c88]" aria-hidden="true" />
              <span>Import CSV</span>
            </button>
          </div>
        )}
      </div>

      {/* Draggable Right-Edge Resize Handle (Desktop) */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        onPointerDown={startResize}
        onDoubleClick={toggleCollapsed}
        title="Drag to resize · Double-click to collapse/expand"
        className={`group/resize absolute top-0 right-[-3px] bottom-0 z-20 hidden w-[6px] cursor-col-resize md:block ${
          dragging ? 'bg-[#D01840]/55' : 'hover:bg-[#D01840]/40'
        } transition-colors`}
      />
      </aside>
    </>
  );
}
