import { memo, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  Home,
  Loader2,
  LogIn,
  Menu,
  PanelRightOpen,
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
  isHomeActive?: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  onGoHome?: () => void;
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
  onShowNowPlaying?: () => void;
}

export const TopBar = memo(function TopBar({
  searchQuery,
  canGoBack,
  canGoForward,
  isHomeActive = false,
  onGoBack,
  onGoForward,
  onGoHome,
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
  onShowNowPlaying,
}: TopBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.photoUrl]);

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
    <header className="vesper-safe-top relative z-20 flex min-h-[58px] shrink-0 items-center justify-between gap-1.5 border-b border-white/[0.04] bg-[#070709]/88 px-2.5 backdrop-blur-md sm:h-[64px] sm:gap-3 sm:px-4 md:min-h-[64px] lg:gap-4 lg:px-5">
      {/* Left: Mobile Menu + History Navigation */}
      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            title="Menu"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#B8B8C0] transition-colors active:bg-white/[0.1] hover:bg-white/[0.08] hover:text-[#FCFCFC] md:hidden"
          >
            <Menu className="h-[19px] w-[19px]" aria-hidden="true" />
          </button>
        )}
        {canGoBack && (
          <button
            type="button"
            onClick={onGoBack}
            aria-label="Go back"
            className="flex h-10 w-9 shrink-0 items-center justify-center rounded-full text-[#D0D0D8] transition-colors active:bg-white/[0.1] hover:bg-white/[0.08] hover:text-[#FCFCFC] sm:hidden"
          >
            <ChevronLeft className="h-[19px] w-[19px]" aria-hidden="true" />
          </button>
        )}
        <div className="hidden shrink-0 items-center gap-0.5 sm:flex">
          <button
            type="button"
            onClick={onGoBack}
            disabled={!canGoBack}
            aria-label="Go back"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#B8B8C0] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC] disabled:cursor-not-allowed disabled:opacity-25"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onGoForward}
            disabled={!canGoForward}
            aria-label="Go forward"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#B8B8C0] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC] disabled:cursor-not-allowed disabled:opacity-25"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Center: Home Button (Desktop) + Sleek Pill Search Bar */}
      <div className="flex min-w-0 flex-1 items-center justify-center gap-2 sm:px-2">
        {onGoHome && (
          <button
            type="button"
            onClick={onGoHome}
            aria-label="Home"
            aria-current={isHomeActive ? 'page' : undefined}
            title="Home"
            className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors duration-150 md:flex ${
              isHomeActive
                ? 'bg-white/[0.12] text-[#FCFCFC]'
                : 'bg-white/[0.05] text-[#9e9eac] hover:bg-white/[0.1] hover:text-[#FCFCFC]'
            }`}
          >
            <Home
              className={`h-[18px] w-[18px] transition-colors sm:h-[19px] sm:w-[19px] ${isHomeActive ? 'text-[#FCFCFC]' : ''}`}
              strokeWidth={isHomeActive ? 2.3 : 1.9}
              aria-hidden="true"
            />
          </button>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit(searchQuery);
          }}
          className="relative min-w-0 w-full max-w-[460px] flex-1"
          role="search"
        >
          <label htmlFor="vesper-global-search" className="sr-only">
            What do you want to play?
          </label>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-[17px] w-[17px] -translate-y-1/2 text-[#8a8a98] transition-colors sm:left-3.5 sm:h-[18px] sm:w-[18px]"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            id="vesper-global-search"
            name="vesper-global-search"
            type="text"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={searchQuery}
            onFocus={() => onSearchFocus?.()}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={effectivelyOffline ? 'Search offline...' : 'Search music...'}
            className={`h-10 w-full min-w-0 rounded-full border border-white/[0.06] bg-[#14141a] pl-9 text-[16px] text-[#FCFCFC] caret-[#FCFCFC] placeholder-[#7e7e8c] transition-colors duration-150 hover:border-white/[0.12] hover:bg-[#1a1a22] focus:border-white/[0.22] focus:bg-[#1c1c24] focus:text-[#FCFCFC] focus:outline-none sm:h-9 sm:pl-10 sm:text-[13.5px] ${
              searchQuery ? 'pr-9 lg:pr-14' : 'pr-3 lg:pr-14'
            }`}
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[#828290] hover:bg-white/[0.1] hover:text-[#FCFCFC] sm:right-2"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <kbd
              className="pointer-events-none absolute top-1/2 right-3.5 hidden -translate-y-1/2 rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] leading-none text-[#8c8c9a] lg:inline-block"
              aria-hidden="true"
            >
              ⌘K
            </kbd>
          )}
        </form>
      </div>

      {/* Right: Quiet utility controls + Account */}
      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
        <PWAInstallButton compact />

        {onToggleOfflineMode && (
          <button
            type="button"
            onClick={onToggleOfflineMode}
            aria-pressed={offlineMode}
            aria-label={offlineMode ? 'Offline Mode is ON' : 'Switch to Offline Mode'}
            title={
              offlineMode
                ? 'Offline Mode is ON (click to go online)'
                : !isOnline
                ? 'Browser is offline'
                : 'Switch to Offline Mode'
            }
            className={`inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full text-[12.5px] font-medium transition-colors whitespace-nowrap sm:h-9 ${
              effectivelyOffline
                ? 'bg-[#D01840]/20 px-2.5 text-[#F06078] ring-1 ring-[#F06078]/40 hover:bg-[#D01840]/30 2xl:px-3'
                : 'w-9 text-[#a2a2ae] hover:bg-white/[0.07] hover:text-[#FCFCFC] sm:w-9 2xl:w-auto 2xl:px-3'
            }`}
          >
            <WifiOff className="h-[16px] w-[16px] shrink-0" aria-hidden="true" />
            <span className="hidden 2xl:inline">Offline</span>
          </button>
        )}

        {onToggleParty && (
          <button
            type="button"
            onClick={onToggleParty}
            aria-label={partyActive ? `Listening Party (${partyMemberCount} listening)` : 'Listen together with friends'}
            title={partyActive ? `Listening Party (${partyMemberCount} listening)` : 'Listen together with friends'}
            className={`inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full text-[12.5px] font-medium transition-colors whitespace-nowrap sm:h-9 ${
              partyActive
                ? 'bg-[#D01840]/20 px-2.5 text-[#FCFCFC] ring-1 ring-[#F06078]/40 hover:bg-[#D01840]/30 2xl:px-3'
                : 'w-9 text-[#a2a2ae] hover:bg-white/[0.07] hover:text-[#FCFCFC] 2xl:w-auto 2xl:px-3'
            }`}
          >
            {partyActive ? (
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#F06078] shadow-[0_0_8px_#F06078]" aria-hidden="true" />
            ) : (
              <Users className="h-[16px] w-[16px] shrink-0" aria-hidden="true" />
            )}
            <span className="hidden 2xl:inline">
              {partyActive ? `Party · ${partyMemberCount}` : 'Party'}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenAddLocal}
          aria-label="Add local audio files"
          title="Add local audio files"
          className="hidden h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-full text-[12.5px] font-medium text-[#a2a2ae] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC] whitespace-nowrap sm:inline-flex 2xl:w-auto 2xl:px-3"
        >
          <FolderPlus className="h-[16px] w-[16px] shrink-0" aria-hidden="true" />
          <span className="hidden 2xl:inline">Add Files</span>
        </button>

        {user ? (
          <button
            type="button"
            onClick={onOpenAccount}
            aria-label={`Account & sync (${user.displayName})`}
            title={`Signed in as ${user.displayName}${cloudSyncing ? ' (syncing...)' : ''}`}
            className="ml-0.5 inline-flex h-9 shrink-0 items-center gap-2 rounded-full bg-white/[0.06] p-1 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.11] whitespace-nowrap sm:ml-1 sm:h-8.5 sm:pr-3"
          >
            {user.photoUrl && !avatarFailed ? (
              <img
                src={user.photoUrl}
                alt={user.displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="h-7 w-7 rounded-full object-cover sm:h-6 sm:w-6"
              />
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#D01840] text-[11px] font-bold text-[#FCFCFC] sm:h-6 sm:w-6">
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
            className="ml-0.5 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.09] px-2.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.15] disabled:opacity-55 whitespace-nowrap sm:ml-1 sm:h-8.5 sm:px-3.5"
          >
            {authBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">Sign in</span>
          </button>
        ) : null}

        {onShowNowPlaying && (
          <button
            type="button"
            onClick={onShowNowPlaying}
            aria-label="Show Now Playing view"
            title="Show Now Playing view"
            className="ml-0.5 hidden h-8.5 w-8.5 shrink-0 items-center justify-center rounded-full text-[#a2a2ae] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC] md:inline-flex"
          >
            <PanelRightOpen className="h-[17px] w-[17px]" aria-hidden="true" />
          </button>
        )}
      </div>
    </header>
  );
});
