import {
  Compass,
  Disc3,
  FileUp,
  Heart,
  Home,
  Library,
  Link2,
  Plus,
  Settings,
} from 'lucide-react';
import type { NavRoute, Playlist, Track } from '../types/music';

interface SidebarProps {
  route: NavRoute;
  tracks: Track[];
  playlists: Playlist[];
  likedCount: number;
  onNavigate: (route: NavRoute) => void;
  onOpenImportCsv: () => void;
  onOpenPasteSpotifyLink: () => void;
  onOpenCreatePlaylist: () => void;
  onOpenAddLocal: () => void;
}

export function Sidebar({
  route,
  tracks,
  playlists,
  likedCount,
  onNavigate,
  onOpenImportCsv,
  onOpenPasteSpotifyLink,
  onOpenCreatePlaylist,
}: SidebarProps) {
  const trackById = new Map(tracks.map((t) => [t.id, t]));

  const isFavoritesActive = route.view === 'library' && route.sourceFilter === 'liked';
  const isAlbumsActive = route.view === 'library' && route.sourceFilter === 'albums';
  const isLibraryActive = route.view === 'library' && !isFavoritesActive && !isAlbumsActive;

  const navItems: Array<{
    key: string;
    label: string;
    icon: typeof Home;
    active: boolean;
    onClick: () => void;
    count?: number;
  }> = [
    {
      key: 'home',
      label: 'Home',
      icon: Home,
      active: route.view === 'home',
      onClick: () => onNavigate({ view: 'home' }),
    },
    {
      key: 'explore',
      label: 'Explore',
      icon: Compass,
      active: route.view === 'explore',
      onClick: () => onNavigate({ view: 'explore' }),
    },
    {
      key: 'library',
      label: 'Library',
      icon: Library,
      active: isLibraryActive,
      onClick: () => onNavigate({ view: 'library', sourceFilter: 'all' }),
    },
  ];

  const collectionItems: Array<{
    key: string;
    label: string;
    icon: typeof Heart;
    active: boolean;
    onClick: () => void;
    count?: number;
  }> = [
    {
      key: 'favorites',
      label: 'Favorites',
      icon: Heart,
      active: isFavoritesActive,
      onClick: () => onNavigate({ view: 'library', sourceFilter: 'liked' }),
      count: likedCount,
    },
    {
      key: 'albums',
      label: 'Albums',
      icon: Disc3,
      active: isAlbumsActive,
      onClick: () => onNavigate({ view: 'library', sourceFilter: 'albums' }),
    },
  ];

  return (
    <aside
      className="flex min-h-0 w-[220px] shrink-0 flex-col border-r border-white/[0.06] bg-[#09090E] select-none xl:w-[232px]"
      aria-label="Primary Sidebar"
    >
      {/* Brand Lockup */}
      <div className="flex h-[64px] shrink-0 items-center px-4 xl:px-5">
        <button
          type="button"
          onClick={() => onNavigate({ view: 'home' })}
          className="group flex items-center gap-2.5 text-left focus-visible:outline-offset-4"
          aria-label="Vesper Home"
        >
          <span
            className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#F06078] via-[#D01840] to-[#98102e] shadow-[0_4px_16px_rgba(208,24,64,0.45)] transition-transform duration-200 group-hover:scale-105"
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 text-[#FCFCFC]" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 6.5 L12 18 L19 6.5" />
            </svg>
          </span>
          <span className="font-display text-[19px] font-bold tracking-tight text-[#FCFCFC] whitespace-nowrap">
            Vesper
          </span>
        </button>
      </div>

      {/* Primary Navigation */}
      <div className="shrink-0 px-3">
        <nav aria-label="Main navigation" className="space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                aria-current={item.active ? 'page' : undefined}
                className={`relative flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-[14px] font-medium transition-colors duration-150 whitespace-nowrap ${
                  item.active
                    ? 'bg-gradient-to-r from-[#28161d] to-[#1d1d24] text-[#FCFCFC] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                    : 'text-[#B8B8C0] hover:bg-[#16161c] hover:text-[#FCFCFC]'
                }`}
              >
                <Icon
                  className={`h-[18px] w-[18px] shrink-0 ${item.active ? 'text-[#F06078]' : 'text-[#8e8e98]'}`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="my-3.5 border-t border-white/[0.06]" aria-hidden="true" />

        {/* Clean Collections */}
        <nav aria-label="Collections" className="space-y-0.5">
          {collectionItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                aria-current={item.active ? 'page' : undefined}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2 text-[13.5px] font-medium transition-colors duration-150 whitespace-nowrap ${
                  item.active
                    ? 'bg-[#20161b] text-[#FCFCFC]'
                    : 'text-[#B8B8C0] hover:bg-[#16161c] hover:text-[#FCFCFC]'
                }`}
              >
                <Icon
                  className={`h-[16px] w-[16px] shrink-0 ${item.active ? 'text-[#F06078]' : 'text-[#808088]'}`}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
                {typeof item.count === 'number' && (
                  <span
                    className={`ml-auto font-mono text-[11px] tabular-nums ${
                      item.active ? 'text-[#F06078]' : 'text-[#707070]'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Playlists (ample room, independently scrollable above footer) */}
      <div className="mt-5 flex min-h-0 flex-1 flex-col px-3">
        <div className="mb-1.5 flex shrink-0 items-center justify-between px-3.5">
          <h2 className="font-sans text-[11.5px] font-semibold tracking-wide text-[#7a7a84]">
            Playlists
          </h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onOpenImportCsv}
              title="Import Exportify CSV"
              aria-label="Import Exportify CSV playlist"
              className="rounded-lg p-1 text-[#707070] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenCreatePlaylist}
              title="Create playlist"
              aria-label="Create new playlist"
              className="rounded-lg p-1 text-[#707070] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div
          className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pb-3 pr-0.5"
          aria-label="Playlists"
        >
          {playlists.length === 0 ? (
            <p className="px-3.5 py-2 text-[12px] text-[#707070]">
              No playlists yet.
            </p>
          ) : (
            playlists.map((pl) => {
              const active = route.view === 'playlist' && route.playlistId === pl.id;
              const missingInPlaylist = pl.trackIds.filter((id) => {
                const t = trackById.get(id);
                return t && !t.playable;
              }).length;

              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => onNavigate({ view: 'playlist', playlistId: pl.id })}
                  className={`group flex w-full flex-col rounded-xl px-3.5 py-2 text-left transition-colors duration-150 ${
                    active
                      ? 'bg-[#242428] text-[#FCFCFC]'
                      : 'text-[#B8B8C0] hover:bg-[#17171b] hover:text-[#FCFCFC]'
                  }`}
                >
                  <span className="truncate text-[13px] font-medium">{pl.name}</span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#707070] tabular-nums">
                    <span>{pl.trackIds.length} tracks</span>
                    {pl.origin === 'exportify' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>CSV</span>
                      </>
                    )}
                    {pl.origin === 'spotify_link' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Link</span>
                      </>
                    )}
                    {missingInPlaylist > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#F85038]">{missingInPlaylist} unmatched</span>
                      </>
                    )}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Bottom Anchored Actions */}
      <div className="shrink-0 space-y-2 border-t border-white/[0.06] p-3">
        <button
          type="button"
          onClick={() => onNavigate({ view: 'settings' })}
          aria-current={route.view === 'settings' ? 'page' : undefined}
          className={`flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
            route.view === 'settings'
              ? 'bg-[#242428] text-[#FCFCFC]'
              : 'text-[#B8B8C0] hover:bg-[#17171b] hover:text-[#FCFCFC]'
          }`}
        >
          <Settings
            className={`h-4 w-4 shrink-0 ${route.view === 'settings' ? 'text-[#F06078]' : 'text-[#707070]'}`}
            aria-hidden="true"
          />
          <span>Settings</span>
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onOpenPasteSpotifyLink}
            title="Paste a public Spotify link"
            className="flex items-center justify-center gap-1.5 rounded-xl border border-[#3a1f28] bg-[#1a1116] px-2 py-2 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F06078]/60 hover:bg-[#24161e] whitespace-nowrap"
          >
            <Link2 className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
            <span>Paste Link</span>
          </button>

          <button
            type="button"
            onClick={onOpenImportCsv}
            title="Import Exportify CSV"
            className="flex items-center justify-center gap-1.5 rounded-xl border border-[#28282C] bg-[#16161a] px-2 py-2 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:border-[#3a3a42] hover:bg-[#242428] whitespace-nowrap"
          >
            <FileUp className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
            <span>Import CSV</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
