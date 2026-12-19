import {
  Cloud,
  Compass,
  Disc3,
  FileUp,
  FolderPlus,
  Heart,
  Home,
  Library,
  Plus,
  Settings,
  Unlink,
  Youtube,
} from 'lucide-react';
import type { LibrarySourceFilter, NavRoute, Playlist, Track } from '../types/music';

interface SidebarProps {
  route: NavRoute;
  tracks: Track[];
  playlists: Playlist[];
  likedCount: number;
  onNavigate: (route: NavRoute) => void;
  onOpenImportCsv: () => void;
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
  onOpenCreatePlaylist,
  onOpenAddLocal,
}: SidebarProps) {
  const youtubeCount = tracks.filter((t) => t.source === 'youtube').length;
  const audiusCount = tracks.filter((t) => t.source === 'audius').length;
  const jamendoCount = tracks.filter((t) => t.source === 'jamendo').length;
  const unmatchedCount = tracks.filter((t) => !t.playable && t.source === 'imported').length;

  const trackById = new Map(tracks.map((t) => [t.id, t]));

  const isNavActive = (view: NavRoute['view']) =>
    route.view === view && !(view === 'library' && route.view === 'library' && route.sourceFilter && route.sourceFilter !== 'all');

  const isFilterActive = (filter: LibrarySourceFilter) =>
    route.view === 'library' && route.sourceFilter === filter;

  const navItems: Array<{ view: 'home' | 'explore' | 'library'; label: string; icon: typeof Home }> = [
    { view: 'home', label: 'Home', icon: Home },
    { view: 'explore', label: 'Explore', icon: Compass },
    { view: 'library', label: 'Library', icon: Library },
  ];

  const sourceItems: Array<{ filter: LibrarySourceFilter; label: string; count: number; icon: typeof Cloud }> = [
    { filter: 'youtube', label: 'YouTube Music', count: youtubeCount, icon: Youtube },
    { filter: 'audius', label: 'Audius Streams', count: audiusCount, icon: Cloud },
    { filter: 'jamendo', label: 'Jamendo', count: jamendoCount, icon: Disc3 },
    { filter: 'liked', label: 'Favorites', count: likedCount, icon: Heart },
    { filter: 'unmatched', label: 'Unmatched', count: unmatchedCount, icon: Unlink },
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

      {/* Main Nav & Sources (anchored) */}
      <div className="shrink-0 px-3">
        <nav aria-label="Main navigation" className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(item.view);
            return (
              <button
                key={item.view}
                type="button"
                onClick={() =>
                  item.view === 'library'
                    ? onNavigate({ view: 'library', sourceFilter: 'all' })
                    : onNavigate({ view: item.view })
                }
                aria-current={active ? 'page' : undefined}
                className={`relative flex w-full items-center gap-3 rounded-full px-3.5 py-2.5 text-[14px] font-medium transition-all duration-150 whitespace-nowrap ${
                  active
                    ? 'bg-gradient-to-r from-[#28161d] to-[#202026] text-[#FCFCFC] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                    : 'text-[#B8B8C0] hover:bg-[#16161c] hover:text-[#FCFCFC]'
                }`}
              >
                <Icon
                  className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-[#F06078]' : 'text-[#9e9ea8]'}`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Sources */}
        <div className="mt-6">
          <div className="mb-2 flex items-center justify-between px-3.5">
            <h2 className="font-sans text-[12px] font-semibold tracking-wide text-[#707070]">
              Sources
            </h2>
            <button
              type="button"
              onClick={onOpenAddLocal}
              title="Index local audio files"
              aria-label="Add local audio files"
              className="rounded-full p-1 text-[#707070] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
            >
              <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-0.5">
            {sourceItems.map((item) => {
              const Icon = item.icon;
              const active = isFilterActive(item.filter);
              return (
                <button
                  key={item.filter}
                  type="button"
                  onClick={() => onNavigate({ view: 'library', sourceFilter: item.filter })}
                  className={`flex w-full items-center gap-3 rounded-full px-3.5 py-2 text-[13px] font-medium transition-colors duration-150 whitespace-nowrap ${
                    active
                      ? 'bg-[#242428] text-[#FCFCFC]'
                      : 'text-[#B8B8C0] hover:bg-[#17171b] hover:text-[#FCFCFC]'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active
                        ? 'text-[#F06078]'
                        : item.filter === 'unmatched' && item.count > 0
                        ? 'text-[#F85038]'
                        : 'text-[#707070]'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="truncate">{item.label}</span>
                  <span
                    className={`ml-auto font-mono text-[11px] tabular-nums ${
                      active ? 'text-[#FCFCFC]/80' : 'text-[#707070]'
                    }`}
                  >
                    {item.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Playlists (independently scrollable above footer) */}
      <div className="mt-6 flex min-h-0 flex-1 flex-col px-3">
        <div className="mb-2 flex shrink-0 items-center justify-between px-3.5">
          <h2 className="font-sans text-[12px] font-semibold tracking-wide text-[#707070]">
            Playlists
          </h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onOpenImportCsv}
              title="Import Exportify CSV"
              aria-label="Import Exportify CSV playlist"
              className="rounded-full p-1 text-[#707070] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenCreatePlaylist}
              title="Create playlist"
              aria-label="Create new playlist"
              className="rounded-full p-1 text-[#707070] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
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
      <div className="shrink-0 space-y-2 border-t border-[#202024] p-3">
        <button
          type="button"
          onClick={() => onNavigate({ view: 'settings' })}
          aria-current={route.view === 'settings' ? 'page' : undefined}
          className={`flex w-full items-center gap-2.5 rounded-full px-3.5 py-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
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

        <button
          type="button"
          onClick={onOpenImportCsv}
          className="flex w-full items-center justify-center gap-2 rounded-full border border-[#28282C] bg-[#16161a] px-4 py-2 text-[13px] font-medium text-[#FCFCFC] transition-colors hover:border-[#3a3a42] hover:bg-[#242428] whitespace-nowrap"
        >
          <FileUp className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
          <span>Import Exportify CSV</span>
        </button>
      </div>
    </aside>
  );
}
