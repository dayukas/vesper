import { useEffect, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  Loader2,
  LogIn,
  Menu,
  Search,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import type { CloudUserInfo } from '../utils/cloudSync';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  searchQuery: string;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  onSearchChange: (q: string) => void;
  onSearchSubmit: (q: string) => void;
  onSearchFocus?: () => void;
  onOpenAddLocal: () => void;
  onOpenMobileMenu?: () => void;
  partyActive?: boolean;
  partyMemberCount?: number;
  onToggleParty?: () => void;
  offlineMode?: boolean;
  isOnline?: boolean;
  onToggleOfflineMode?: () => void;
  user?: CloudUserInfo | null;
  authBusy?: boolean;
  cloudSyncing?: boolean;
  onSignIn?: () => void;
  onOpenAccount?: () => void;
}

export function TopBar({
  searchQuery,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  onSearchChange,
  onSearchSubmit,
  onSearchFocus,
  onOpenAddLocal,
  onOpenMobileMenu,
  partyActive = false,
  partyMemberCount = 0,
  onToggleParty,
  offlineMode = false,
  isOnline = true,
  onToggleOfflineMode,
  user = null,
  authBusy = false,
  cloudSyncing = false,
  onSignIn,
  onOpenAccount,
}: TopBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const effectivelyOffline = offlineMode || !isOnline;

  return (
    <header className="relative z-20 flex h-[64px] shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] bg-[#09090E]/92 px-3 backdrop-blur-md sm:gap-3 sm:px-4 lg:gap-4 lg:px-6">
      {/* Left: Mobile Menu + History Navigation + Instant Search */}
      <div className="flex min-w-0 flex-1 items-center gap-2 lg:gap-4">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            title="Menu"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/[0.06] bg-[#16161b] text-[#FCFCFC] transition-colors hover:bg-[#242428] md:hidden"
          >
            <Menu className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
          <button
            type="button"
            onClick={onGoBack}
            disabled={!canGoBack}
            aria-label="Go back"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.05] bg-[#16161b] text-[#FCFCFC] transition-all hover:bg-[#242428] disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onGoForward}
            disabled={!canGoForward}
            aria-label="Go forward"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.05] bg-[#16161b] text-[#FCFCFC] transition-all hover:bg-[#242428] disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit(searchQuery);
          }}
          className="relative min-w-0 max-w-[460px] flex-1"
          role="search"
        >
          <label htmlFor="vesper-global-search" className="sr-only">
            Search tracks, artists, albums, and playlists
          </label>
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#707070]"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            id="vesper-global-search"
            type="text"
            value={searchQuery}
            onFocus={() => onSearchFocus?.()}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={effectivelyOffline ? 'Search saved offline songs...' : 'What do you want to play?'}
            className="h-10 w-full min-w-0 rounded-full border border-white/[0.06] bg-[#15151a] pr-9 pl-10 text-[13px] text-[#FCFCFC] placeholder-[#707070] transition-all focus:border-[#F06078]/60 focus:bg-[#1c1c23] focus:shadow-[0_0_0_3px_rgba(208,24,64,0.16)] focus:outline-none md:pr-14"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-1 text-[#707070] hover:bg-[#28282C] hover:text-[#FCFCFC]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <kbd
              className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-white/[0.08] bg-[#1f1f26] px-1.5 py-0.5 font-mono text-[10px] leading-none text-[#8e8e98] md:inline-block"
              aria-hidden="true"
            >
              ⌘K
            </kbd>
          )}
        </form>
      </div>

      {/* Right: Install App + Offline + Party + Add Files + Account */}
      <div className="flex shrink-0 items-center gap-1.5 lg:gap-2">
        <PWAInstallButton compact />

        {onToggleOfflineMode && (
          <button
            type="button"
            onClick={onToggleOfflineMode}
            aria-pressed={offlineMode}
            title={
              offlineMode
                ? 'Offline Mode is ON (click to go online)'
                : !isOnline
                ? 'Browser is offline'
                : 'Switch to Offline Mode'
            }
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] font-medium transition-all whitespace-nowrap lg:px-3 ${
              effectivelyOffline
                ? 'border-[#F06078]/50 bg-[#D01840]/20 text-[#F06078] hover:bg-[#D01840]/30'
                : 'border-white/[0.06] bg-[#1e1e24] text-[#B8B8C0] hover:border-white/[0.12] hover:bg-[#282830] hover:text-[#FCFCFC]'
            }`}
          >
            <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">{offlineMode ? 'Offline' : 'Offline'}</span>
          </button>
        )}

        {onToggleParty && (
          <button
            type="button"
            onClick={onToggleParty}
            title={partyActive ? `Listening Party (${partyMemberCount} listening)` : 'Listen together with friends'}
            className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-2.5 text-[13px] font-medium transition-all whitespace-nowrap lg:px-3.5 ${
              partyActive
                ? 'border-[#F06078]/50 bg-[#D01840]/20 text-[#FCFCFC] hover:bg-[#D01840]/30'
                : 'border-white/[0.06] bg-[#1e1e24] text-[#FCFCFC] hover:border-white/[0.12] hover:bg-[#282830]'
            }`}
          >
            {partyActive ? (
              <span className="h-2 w-2 rounded-full bg-[#F06078] shadow-[0_0_8px_#F06078]" aria-hidden="true" />
            ) : (
              <Users className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {partyActive ? `Party · ${partyMemberCount}` : 'Party'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenAddLocal}
          title="Add local audio files"
          className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-white/[0.06] bg-[#1e1e24] px-2.5 text-[13px] font-medium text-[#FCFCFC] transition-all hover:border-white/[0.12] hover:bg-[#282830] whitespace-nowrap lg:px-3.5"
        >
          <FolderPlus className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
          <span className="hidden xl:inline">Add Files</span>
        </button>

        {user ? (
          <button
            type="button"
            onClick={onOpenAccount}
            aria-label={`Account & sync (${user.displayName})`}
            title={`Signed in as ${user.displayName}${cloudSyncing ? ' (syncing...)' : ''}`}
            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-white/[0.08] bg-[#1a1a22] pr-3 pl-1.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F06078]/40 hover:bg-[#24242d] whitespace-nowrap"
          >
            {user.photoUrl ? (
              <img
                src={user.photoUrl}
                alt={user.displayName}
                referrerPolicy="no-referrer"
                className="h-6 w-6 rounded-full object-cover"
              />
            ) : (
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#D01840] text-[11px] font-bold text-[#FCFCFC]">
                {user.displayName.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="hidden max-w-[92px] truncate sm:inline">{user.displayName.split(' ')[0]}</span>
            {cloudSyncing && <Loader2 className="h-3 w-3 animate-spin text-[#F06078]" aria-hidden="true" />}
          </button>
        ) : onSignIn ? (
          <button
            type="button"
            onClick={onSignIn}
            disabled={authBusy}
            aria-label="Sign in with Google"
            title="Sign in with Google"
            data-testid="google-signin-btn"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#D01840] px-3 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-55 whitespace-nowrap"
          >
            {authBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">Sign in</span>
          </button>
        ) : null}
      </div>
    </header>
  );
}
