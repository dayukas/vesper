import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Heart,
  Link2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { NavRoute, Playlist, Track } from '../types/music';
import {
  formatBytes,
  getPlaylistOfflineSummary,
  isTrackAvailableOffline,
  type PlaylistDownloadProgress,
} from '../utils/offline';
import {
  hasDraggedFiles,
  hasDraggedVesperTrack,
  parseTrackDragPayload,
  VESPER_TRACK_DRAG_MIME,
} from '../utils/dragLogic';
import {
  extractPlaylistIdFromLibraryKey,
  LIKED_LIBRARY_KEY,
  loadLibraryOrder,
  OFFLINE_LIBRARY_KEY,
  reconcileLibraryOrder,
  reorderLibraryOrder,
  saveLibraryOrder,
  toPlaylistLibraryKey,
} from '../utils/libraryOrder';
import {
  shouldSuppressClickAfterDrag,
  startPointerDragCandidate,
  subscribePointerDragCommit,
  subscribePointerDragState,
  type ActivePointerDragState,
} from '../utils/pointerDrag';
import { readDroppedDataTransferFiles } from '../utils/musicImport';
import { Artwork } from './Artwork';

const SIDEBAR_STORAGE_KEY = 'vesper_sidebar_state_v1';
const COLLAPSED_WIDTH = 72;
const DEFAULT_WIDTH = 264;
const MIN_EXPANDED_WIDTH = 224;
const MAX_EXPANDED_WIDTH = 440;
const SNAP_COLLAPSE_THRESHOLD = 152;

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
  onOpenCreatePlaylist: () => void;
  onOpenImportLink?: () => void;
  onDeletePlaylist?: (playlistId: string) => void;
  onDropTrackToPlaylist?: (trackId: string, playlistId: string) => void;
  onDropTrackToLiked?: (trackId: string) => void;
  onDropTrackToOffline?: (trackId: string) => void;
  onDropFilesToTarget?: (
    files: Array<File & { relativeFolder?: string }>,
    target: { kind: 'playlist'; playlistId: string } | { kind: 'liked' } | { kind: 'offline' }
  ) => void;
  playlistDownloadProgress?: PlaylistDownloadProgress;
  collabMemberCounts?: Record<string, number>;
  collabRoleById?: Record<string, 'owner' | 'collaborator'>;
  onOpenJoinCollab?: () => void;
  side?: 'left' | 'right';
  showPlaylists?: boolean;
  compactRail?: boolean;
  preferredWidth?: number;
  maxExpandedWidth?: number;
  onCompactRailChange?: (compact: boolean) => void;
  onWidthChange?: (width: number) => void;
}

export const Sidebar = memo(function Sidebar({
  route,
  tracks,
  playlists,
  likedCount,
  mobileOpen = false,
  onCloseMobile,
  onNavigate,
  onOpenCreatePlaylist,
  onOpenImportLink,
  onDeletePlaylist,
  onDropTrackToPlaylist,
  onDropTrackToLiked,
  onDropTrackToOffline,
  onDropFilesToTarget,
  playlistDownloadProgress,
  collabMemberCounts,
  collabRoleById,
  onOpenJoinCollab,
  side = 'left',
  showPlaylists = true,
  compactRail = false,
  preferredWidth,
  maxExpandedWidth,
  onCompactRailChange,
  onWidthChange,
}: SidebarProps) {
  const [sidebarState, setSidebarState] = useState<SavedSidebarState>(() => loadSidebarState());
  const [dragging, setDragging] = useState(false);
  const [playlistsScrolled, setPlaylistsScrolled] = useState(false);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const [savedLibraryOrder, setSavedLibraryOrder] = useState<string[]>(() => loadLibraryOrder());
  const [pointerDrag, setPointerDrag] = useState<ActivePointerDragState | null>(null);
  const lastExpandedWidthRef = useRef<number>(
    sidebarState.width >= MIN_EXPANDED_WIDTH ? sidebarState.width : DEFAULT_WIDTH
  );
  const lastSyncedPreferredWidthRef = useRef<number | undefined>(preferredWidth);
  const liveWidthRef = useRef<number>(sidebarState.width);
  liveWidthRef.current = sidebarState.width;

  useEffect(() => {
    if (dragging) return;
    if (typeof preferredWidth !== 'number' || !Number.isFinite(preferredWidth)) return;
    if (lastSyncedPreferredWidthRef.current === preferredWidth) return;
    lastSyncedPreferredWidthRef.current = preferredWidth;
    const clamped = Math.min(MAX_EXPANDED_WIDTH, Math.max(MIN_EXPANDED_WIDTH, Math.round(preferredWidth)));
    lastExpandedWidthRef.current = clamped;
    setSidebarState((prev) => (prev.width === clamped ? prev : { ...prev, width: clamped }));
  }, [preferredWidth, dragging]);

  useEffect(() => {
    const clearDrop = () => setDropTargetKey(null);
    window.addEventListener('dragend', clearDrop);
    window.addEventListener('drop', clearDrop);
    return () => {
      window.removeEventListener('dragend', clearDrop);
      window.removeEventListener('drop', clearDrop);
    };
  }, []);

  const playlistIdsKey = useMemo(() => playlists.map((p) => p.id).join('|'), [playlists]);
  const orderedLibraryKeys = useMemo(
    () => reconcileLibraryOrder(savedLibraryOrder, playlists.map((p) => p.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [savedLibraryOrder, playlistIdsKey]
  );
  const orderedLibraryKeysRef = useRef(orderedLibraryKeys);
  orderedLibraryKeysRef.current = orderedLibraryKeys;

  const playlistById = useMemo(
    () => new Map(playlists.map((p) => [p.id, p])),
    [playlists]
  );

  useEffect(() => subscribePointerDragState(setPointerDrag), []);

  useEffect(() => {
    return subscribePointerDragCommit(({ payload, target }) => {
      if (target.zone !== 'library-item') return;
      if (payload.kind === 'library-item' && target.action === 'reorder') {
        const nextOrder = reorderLibraryOrder(
          orderedLibraryKeysRef.current,
          payload.itemKey,
          target.key,
          target.position
        );
        if (nextOrder) {
          setSavedLibraryOrder(nextOrder);
          saveLibraryOrder(nextOrder);
        }
        return;
      }
      if (payload.kind === 'track' && target.action === 'assign') {
        if (target.key === LIKED_LIBRARY_KEY) {
          onDropTrackToLiked?.(payload.trackId);
        } else if (target.key === OFFLINE_LIBRARY_KEY) {
          onDropTrackToOffline?.(payload.trackId);
        } else {
          const playlistId = extractPlaylistIdFromLibraryKey(target.key);
          if (playlistId) onDropTrackToPlaylist?.(payload.trackId, playlistId);
        }
      }
    });
  }, [onDropTrackToLiked, onDropTrackToOffline, onDropTrackToPlaylist]);

  const acceptsTargetDrop = (dt: DataTransfer | null | undefined) =>
    Boolean(
      (hasDraggedVesperTrack(dt) && (onDropTrackToPlaylist || onDropTrackToLiked || onDropTrackToOffline)) ||
        (hasDraggedFiles(dt) && onDropFilesToTarget)
    );

  const handleTargetDragOver = (e: React.DragEvent, key: string) => {
    if (!acceptsTargetDrop(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    if (dropTargetKey !== key) setDropTargetKey(key);
  };

  const handleTargetDragLeave = (e: React.DragEvent, key: string) => {
    if (dropTargetKey !== key) return;
    const next = e.relatedTarget as Node | null;
    if (next && e.currentTarget.contains(next)) return;
    setDropTargetKey(null);
  };

  const handleTargetDrop = async (
    e: React.DragEvent,
    target: { kind: 'playlist'; playlistId: string } | { kind: 'liked' } | { kind: 'offline' }
  ) => {
    setDropTargetKey(null);
    if (hasDraggedVesperTrack(e.dataTransfer)) {
      e.preventDefault();
      e.stopPropagation();
      const payload = parseTrackDragPayload(e.dataTransfer.getData(VESPER_TRACK_DRAG_MIME));
      if (!payload) return;
      if (target.kind === 'playlist') onDropTrackToPlaylist?.(payload.trackId, target.playlistId);
      else if (target.kind === 'liked') onDropTrackToLiked?.(payload.trackId);
      else onDropTrackToOffline?.(payload.trackId);
      return;
    }
    if (hasDraggedFiles(e.dataTransfer) && onDropFilesToTarget) {
      e.preventDefault();
      e.stopPropagation();
      const files = await readDroppedDataTransferFiles(e.dataTransfer);
      if (files.length > 0) {
        onDropFilesToTarget(files, target);
      }
    }
  };

  const collapsed = mobileOpen ? false : compactRail ? true : sidebarState.collapsed;
  const effectiveMaxExpanded =
    typeof maxExpandedWidth === 'number' && Number.isFinite(maxExpandedWidth)
      ? Math.min(MAX_EXPANDED_WIDTH, Math.max(MIN_EXPANDED_WIDTH, Math.round(maxExpandedWidth)))
      : MAX_EXPANDED_WIDTH;
  const width = Math.min(sidebarState.width, effectiveMaxExpanded);
  const isWide = !collapsed && width >= 340;

  useEffect(() => {
    if (dragging) return;
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(sidebarState));
    } catch {
      // Ignore storage quota errors
    }
  }, [sidebarState, dragging]);

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = collapsed ? COLLAPSED_WIDTH : width;
    setDragging(true);

    const onMove = (ev: PointerEvent) => {
      const delta = side === 'right' ? startX - ev.clientX : ev.clientX - startX;
      const nextRaw = startWidth + delta;
      if (nextRaw < SNAP_COLLAPSE_THRESHOLD) {
        setSidebarState((prev) => (prev.collapsed ? prev : { ...prev, collapsed: true }));
        return;
      }
      const clamped = Math.min(effectiveMaxExpanded, Math.max(MIN_EXPANDED_WIDTH, Math.round(nextRaw)));
      lastExpandedWidthRef.current = clamped;
      setSidebarState({ collapsed: false, width: clamped });
    };

    const onUp = () => {
      setDragging(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      if (onWidthChange) {
        const synced = Math.min(380, Math.max(MIN_EXPANDED_WIDTH, Math.round(liveWidthRef.current)));
        lastSyncedPreferredWidthRef.current = synced;
        onWidthChange(synced);
      }
    };

    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const toggleCollapsed = () => {
    if (compactRail && onCompactRailChange) {
      onCompactRailChange(false);
      setSidebarState((prev) => ({
        collapsed: false,
        width: Math.max(MIN_EXPANDED_WIDTH, prev.width || lastExpandedWidthRef.current),
      }));
      return;
    }
    setSidebarState((prev) =>
      prev.collapsed
        ? { collapsed: false, width: Math.max(MIN_EXPANDED_WIDTH, lastExpandedWidthRef.current) }
        : { ...prev, collapsed: true }
    );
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

  const isFavoritesActive = route.view === 'library' && route.sourceFilter === 'liked';
  const isOfflineActive = route.view === 'library' && route.sourceFilter === 'offline';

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
        data-sidebar-side={side}
        data-sidebar-style={compactRail ? 'compact' : 'full'}
        className={`${
          mobileOpen
            ? `vesper-safe-top vesper-safe-bottom fixed inset-y-0 ${side === 'right' ? 'right-0' : 'left-0'} z-50 flex w-[280px] max-w-[85vw] shadow-2xl md:relative md:inset-auto md:z-auto md:w-[var(--sidebar-w)] md:pt-0 md:pb-0 md:shadow-none`
            : 'relative hidden md:flex md:w-[var(--sidebar-w)]'
        } min-h-0 shrink-0 flex-col ${
          side === 'right' ? 'border-l' : 'border-r'
        } border-white/[0.06] bg-[#08080c] select-none ${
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
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#9A9AA6] transition-colors active:bg-white/[0.12] hover:bg-white/[0.07] hover:text-[#FCFCFC] md:hidden"
            >
              <X className="h-4.5 w-4.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Subtle separator below brand lockup */}
        <div className={`shrink-0 ${collapsed ? 'px-3 pb-2' : 'px-4 pb-2.5'}`}>
          <div className="border-t border-white/[0.06]" aria-hidden="true" />
        </div>

        {/* Your Library Section */}
        <div className={`flex min-h-0 flex-1 flex-col ${collapsed ? 'px-2' : 'px-2.5'}`}>
          {/* Library Header */}
          {collapsed ? (
            <div className="mb-2.5 flex shrink-0 flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={toggleCollapsed}
                title="Expand Your Library"
                aria-label="Expand Your Library"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-[#c2c2ce] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
              >
                <PanelLeftOpen className="h-[20px] w-[20px]" strokeWidth={1.9} aria-hidden="true" />
              </button>
              {onOpenImportLink && (
                <button
                  type="button"
                  onClick={onOpenImportLink}
                  title="Import playlist by link"
                  aria-label="Import playlist by link"
                  data-testid="sidebar-import-btn"
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#9A9AA6] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                >
                  <Link2 className="h-[17px] w-[17px]" aria-hidden="true" />
                </button>
              )}
              {onOpenJoinCollab && (
                <button
                  type="button"
                  onClick={onOpenJoinCollab}
                  title="Join shared playlist"
                  aria-label="Join shared playlist"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[#9A9AA6] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                >
                  <UserPlus className="h-[17px] w-[17px]" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={onOpenCreatePlaylist}
                title="Create playlist"
                aria-label="Create new playlist"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#9A9AA6] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
              >
                <Plus className="h-[19px] w-[19px]" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="shrink-0 pb-2.5">
              <div className="flex items-center justify-between gap-1 px-0.5">
                <button
                  type="button"
                  onClick={toggleCollapsed}
                  title="Hide Your Library"
                  aria-label="Hide Your Library"
                  className="group flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition-colors hover:bg-white/[0.06]"
                >
                  <PanelLeftClose
                    className="h-[18px] w-[18px] shrink-0 text-[#b4b4c2] transition-colors group-hover:text-[#FCFCFC]"
                    strokeWidth={1.9}
                    aria-hidden="true"
                  />
                  <h2 className="truncate whitespace-nowrap font-display text-[14.5px] font-semibold tracking-tight text-[#e8e8f0] transition-colors group-hover:text-[#FCFCFC]">
                    Your Library
                  </h2>
                </button>

                <div className="flex shrink-0 items-center gap-0.5">
                  {onOpenImportLink && (
                    <button
                      type="button"
                      onClick={onOpenImportLink}
                      title="Import playlist by link"
                      aria-label="Import playlist by link"
                      data-testid="sidebar-import-btn"
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[#9696a4] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                    >
                      <Link2 className="h-[15px] w-[15px]" aria-hidden="true" />
                    </button>
                  )}
                  {onOpenJoinCollab && (
                    <button
                      type="button"
                      onClick={onOpenJoinCollab}
                      title="Join shared playlist by code or link"
                      aria-label="Join shared playlist"
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[#9696a4] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                    >
                      <UserPlus className="h-[15px] w-[15px]" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenCreatePlaylist}
                    title="Create playlist"
                    aria-label="Create new playlist"
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[#9696a4] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                  >
                    <Plus className="h-[17px] w-[17px]" aria-hidden="true" />
                  </button>
                </div>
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
            !showPlaylists ? 'hidden' : ''
          } ${
            collapsed ? 'flex flex-col items-center gap-1.5' : 'space-y-0.5'
          } ${
            playlistsScrolled
              ? '[mask-image:linear-gradient(to_bottom,transparent_0%,black_18px,black_calc(100%-24px),transparent_100%)]'
              : '[mask-image:linear-gradient(to_bottom,black_calc(100%-24px),transparent_100%)]'
          }`}
          aria-label="Playlists"
        >
          {/* Unified Drag-Reorderable Collections & Playlists List (Spotify-style) */}
          {orderedLibraryKeys.map((itemKey) => {
            const isPointerDraggedItem =
              pointerDrag?.payload.kind === 'library-item' &&
              pointerDrag.payload.itemKey === itemKey;
            const isPointerReorderTarget =
              pointerDrag?.payload.kind === 'library-item' &&
              pointerDrag.target?.zone === 'library-item' &&
              pointerDrag.target.action === 'reorder' &&
              pointerDrag.target.key === itemKey &&
              pointerDrag.payload.itemKey !== itemKey &&
              reorderLibraryOrder(
                orderedLibraryKeys,
                pointerDrag.payload.itemKey,
                itemKey,
                pointerDrag.target.position
              ) !== null;
            const showDropBefore = isPointerReorderTarget && pointerDrag?.target?.position === 'before';
            const showDropAfter = isPointerReorderTarget && pointerDrag?.target?.position === 'after';
            const isPointerTrackAssign =
              pointerDrag?.payload.kind === 'track' &&
              pointerDrag.target?.zone === 'library-item' &&
              pointerDrag.target.action === 'assign' &&
              pointerDrag.target.key === itemKey;

            const dropIndicatorLine = (position: 'before' | 'after') => (
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute ${
                  collapsed ? 'inset-x-0.5' : 'inset-x-2'
                } z-20 h-[2px] rounded-full bg-[#F06078] shadow-[0_0_8px_rgba(240,96,120,0.9)] ${
                  position === 'before' ? '-top-[2px]' : '-bottom-[2px]'
                }`}
              >
                <span className="absolute -top-[3px] left-0 h-2 w-2 rounded-full bg-[#F06078]" />
              </span>
            );

            if (itemKey === LIKED_LIBRARY_KEY) {
              const isHighlighted = dropTargetKey === 'liked' || isPointerTrackAssign;
              return (
                <div
                  key={LIKED_LIBRARY_KEY}
                  data-vesper-drop-zone="library-item"
                  data-vesper-drop-key={LIKED_LIBRARY_KEY}
                  className={`relative ${isPointerDraggedItem ? 'opacity-40' : ''}`}
                >
                  {showDropBefore && dropIndicatorLine('before')}
                  {showDropAfter && dropIndicatorLine('after')}
                  <button
                    type="button"
                    draggable={false}
                    onDragStart={(e) => e.preventDefault()}
                    onPointerDown={(e) =>
                      startPointerDragCandidate(e, {
                        kind: 'library-item',
                        itemKey: LIKED_LIBRARY_KEY,
                        label: 'Liked Songs',
                        sublabel: `${likedCount} ${likedCount === 1 ? 'song' : 'songs'}`,
                      })
                    }
                    onClick={() => {
                      if (shouldSuppressClickAfterDrag()) return;
                      onNavigate({ view: 'library', sourceFilter: 'liked' });
                    }}
                    onDragOver={(e) => handleTargetDragOver(e, 'liked')}
                    onDragLeave={(e) => handleTargetDragLeave(e, 'liked')}
                    onDrop={(e) => void handleTargetDrop(e, { kind: 'liked' })}
                    aria-current={isFavoritesActive ? 'page' : undefined}
                    title={`Liked Songs · ${likedCount} ${likedCount === 1 ? 'song' : 'songs'} · Drag to reorder`}
                    aria-label={`Liked Songs ${likedCount}`}
                    className={`group/pl relative flex select-none cursor-pointer items-center rounded-lg transition-all duration-150 focus-visible:outline-offset-[-2px] active:cursor-grabbing ${
                      collapsed ? 'justify-center p-1' : 'w-full gap-3 px-2 py-1.5 text-left'
                    } ${
                      isHighlighted
                        ? 'bg-[#D01840]/20 text-[#FCFCFC] ring-2 ring-[#F06078]/85'
                        : isFavoritesActive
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
                      className={`flex h-10.5 w-10.5 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#b8163a] via-[#7c1738] to-[#280814] ${
                        isFavoritesActive ? 'ring-1 ring-[#F06078]/60' : ''
                      }`}
                      aria-hidden="true"
                    >
                      <Heart className="h-[17px] w-[17px] fill-[#FCFCFC] text-[#FCFCFC]" />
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
                </div>
              );
            }

            if (itemKey === OFFLINE_LIBRARY_KEY) {
              const isHighlighted = dropTargetKey === 'offline' || isPointerTrackAssign;
              return (
                <div
                  key={OFFLINE_LIBRARY_KEY}
                  data-vesper-drop-zone="library-item"
                  data-vesper-drop-key={OFFLINE_LIBRARY_KEY}
                  className={`relative ${isPointerDraggedItem ? 'opacity-40' : ''}`}
                >
                  {showDropBefore && dropIndicatorLine('before')}
                  {showDropAfter && dropIndicatorLine('after')}
                  <button
                    type="button"
                    draggable={false}
                    onDragStart={(e) => e.preventDefault()}
                    onPointerDown={(e) =>
                      startPointerDragCandidate(e, {
                        kind: 'library-item',
                        itemKey: OFFLINE_LIBRARY_KEY,
                        label: 'Offline',
                        sublabel: `${offlineCount} ${offlineCount === 1 ? 'song' : 'songs'}`,
                      })
                    }
                    onClick={() => {
                      if (shouldSuppressClickAfterDrag()) return;
                      onNavigate({ view: 'library', sourceFilter: 'offline' });
                    }}
                    onDragOver={(e) => handleTargetDragOver(e, 'offline')}
                    onDragLeave={(e) => handleTargetDragLeave(e, 'offline')}
                    onDrop={(e) => void handleTargetDrop(e, { kind: 'offline' })}
                    aria-current={isOfflineActive ? 'page' : undefined}
                    title={`Offline · ${offlineCount} ${offlineCount === 1 ? 'song' : 'songs'} · Drag to reorder`}
                    aria-label={`Offline ${offlineCount}`}
                    className={`group/pl relative flex select-none cursor-pointer items-center rounded-lg transition-all duration-150 focus-visible:outline-offset-[-2px] active:cursor-grabbing ${
                      collapsed ? 'justify-center p-1' : 'w-full gap-3 px-2 py-1.5 text-left'
                    } ${
                      isHighlighted
                        ? 'bg-[#2dd4bf]/18 text-[#FCFCFC] ring-2 ring-[#5eead4]/85'
                        : isOfflineActive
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
                      className={`flex h-10.5 w-10.5 shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-[#0e4f58] via-[#0a3542] to-[#081d28] ${
                        isOfflineActive ? 'ring-1 ring-[#5eead4]/55' : ''
                      }`}
                      aria-hidden="true"
                    >
                      <Download className="h-[17px] w-[17px] text-[#5eead4]" />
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
                </div>
              );
            }

            const playlistId = extractPlaylistIdFromLibraryKey(itemKey);
            const pl = playlistId ? playlistById.get(playlistId) : undefined;
            if (!pl) return null;

            const active = route.view === 'playlist' && route.playlistId === pl.id;
            const missingInPlaylist = pl.trackIds.filter((id) => {
              const t = trackById.get(id);
              return t && !t.playable;
            }).length;
            const offlineSummary = getPlaylistOfflineSummary(pl.trackIds, trackById);
            const isDownloadingPl = Boolean(
              playlistDownloadProgress?.running && playlistDownloadProgress.playlistId === pl.id
            );

            const collabCount = collabMemberCounts?.[pl.id] ?? 0;
            const isCollab = collabCount > 0;
            const originLabel = isCollab
              ? 'Shared'
              : pl.origin === 'exportify'
              ? 'CSV'
              : pl.origin === 'spotify_link'
              ? 'Spotify'
              : 'Playlist';
            const plKey = toPlaylistLibraryKey(pl.id);
            const isHighlighted = dropTargetKey === plKey || isPointerTrackAssign;

            return (
              <div
                key={pl.id}
                data-vesper-drop-zone="library-item"
                data-vesper-drop-key={plKey}
                className={`${collapsed ? 'relative' : 'group/pl relative'} ${
                  isPointerDraggedItem ? 'opacity-40' : ''
                }`}
              >
                {showDropBefore && dropIndicatorLine('before')}
                {showDropAfter && dropIndicatorLine('after')}
                <button
                  type="button"
                  draggable={false}
                  onDragStart={(e) => e.preventDefault()}
                  onPointerDown={(e) =>
                    startPointerDragCandidate(e, {
                      kind: 'library-item',
                      itemKey: plKey,
                      label: pl.name,
                      sublabel: `${originLabel} · ${pl.trackIds.length} tracks`,
                      imageUrl: pl.artwork?.imageUrl,
                    })
                  }
                  onClick={() => {
                    if (shouldSuppressClickAfterDrag()) return;
                    onNavigate({ view: 'playlist', playlistId: pl.id });
                  }}
                  onDragOver={(e) => handleTargetDragOver(e, plKey)}
                  onDragLeave={(e) => handleTargetDragLeave(e, plKey)}
                  onDrop={(e) => void handleTargetDrop(e, { kind: 'playlist', playlistId: pl.id })}
                  aria-current={active ? 'page' : undefined}
                  title={`${pl.name} · ${pl.trackIds.length} tracks${
                    offlineSummary.status === 'full'
                      ? ' · Offline'
                      : offlineSummary.status === 'previews'
                      ? ` · ${offlineSummary.fullOfflineCount} full, ${offlineSummary.previewOfflineCount} 30s preview`
                      : ''
                  } · Drag to reorder`}
                  aria-label={pl.name}
                  className={`relative flex select-none cursor-pointer items-center rounded-lg transition-all duration-150 focus-visible:outline-offset-[-2px] active:cursor-grabbing ${
                    collapsed
                      ? 'justify-center p-1'
                      : `w-full gap-3 py-1.5 pl-2 text-left ${
                          onDeletePlaylist && !pointerDrag
                            ? 'pr-9 md:pr-2 md:group-hover/pl:pr-8 md:group-focus-within/pl:pr-8'
                            : 'pr-2'
                        }`
                  } ${
                    isHighlighted
                      ? 'bg-[#D01840]/20 text-[#FCFCFC] ring-2 ring-[#F06078]/85'
                      : active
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
                      sizeClass="h-10.5 w-10.5 shrink-0"
                      roundedClass="rounded-md"
                      targetPx={140}
                      className={`transition-shadow duration-150 ${
                        active
                          ? collapsed
                            ? 'ring-2 ring-[#F06078]/70'
                            : 'ring-1 ring-[#F06078]/40'
                          : ''
                      }`}
                    />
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
                        {isCollab && (
                          <Users className="h-3 w-3 shrink-0 text-[#F06078]" aria-hidden="true" />
                        )}
                        <span>{originLabel}</span>
                        {isCollab && collabCount > 1 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{collabCount}</span>
                          </>
                        )}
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
                        ) : offlineSummary.status === 'previews' ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate font-medium text-[#f0b35e]">
                              {offlineSummary.fullOfflineCount}/{offlineSummary.totalCount} · {offlineSummary.previewOfflineCount} 30s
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
                              {missingInPlaylist} left
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                  )}
                </button>

                {!collapsed && onDeletePlaylist && !pointerDrag && (() => {
                  const isCollaborator = collabRoleById?.[pl.id] === 'collaborator';
                  const actionVerb = isCollaborator ? 'Leave' : 'Remove';
                  return (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeletePlaylist(pl.id);
                      }}
                      title={`${actionVerb} ${pl.name}`}
                      aria-label={`${actionVerb} playlist ${pl.name}`}
                      className="absolute top-1/2 right-1 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[#787884] opacity-75 transition-all duration-150 hover:bg-[#F85038]/15 hover:text-[#F85038] focus-visible:opacity-100 md:right-1.5 md:h-6 md:w-6 md:opacity-0 md:group-hover/pl:opacity-100 md:group-focus-within/pl:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  );
                })()}
              </div>
            );
          })}
          {playlists.length === 0 && !collapsed && (
            <p className="px-3 py-3 text-[12px] text-[#6e6e7a]">
              No playlists yet.
            </p>
          )}
        </div>
      </div>

      {/* Draggable Right-Edge Resize Handle (Desktop) */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        onPointerDown={startResize}
        onDoubleClick={toggleCollapsed}
        title="Drag to resize · Double-click to collapse/expand"
        className={`group/resize absolute top-0 ${
          side === 'right' ? 'left-[-3px]' : 'right-[-3px]'
        } bottom-0 z-20 hidden w-[6px] cursor-col-resize md:block ${
          dragging ? 'bg-[#D01840]/55' : 'hover:bg-[#D01840]/40'
        } transition-colors`}
      />
      </aside>
    </>
  );
});
