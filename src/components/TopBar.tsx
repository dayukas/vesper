import { memo, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileUp,
  Home,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  Menu,
  Search,
  Settings,
  User,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import type { CloudUserInfo } from '../utils/cloudSync';
import { formatUserHandle } from '../utils/userProfile';
import { PWAInstallButton } from './PWAInstallButton';
import { UserAvatar } from './UserAvatar';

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
  onSignOut?: () => void;
  onEditProfile?: () => void;
  onOpenAccount?: () => void;
  onOpenImportLink?: () => void;
  onOpenImportCsv?: () => void;
  showHistoryArrows?: boolean;
  showPartyButton?: boolean;
  showOfflineControl?: boolean;
  showRestoreSidebarButton?: boolean;
  onRestoreSidebar?: () => void;
  position?: 'above' | 'below';
  searchAlign?: 'left' | 'center' | 'right';
  compact?: boolean;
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
  onSignOut,
  onEditProfile,
  onOpenAccount,
  onOpenImportLink,
  onOpenImportCsv,
  showHistoryArrows = true,
  showPartyButton = true,
  showOfflineControl = true,
  showRestoreSidebarButton = false,
  onRestoreSidebar,
  position = 'above',
  searchAlign = 'center',
  compact = false,
}: TopBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === 'Escape' && accountMenuOpen) {
        setAccountMenuOpen(false);
        menuTriggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [accountMenuOpen]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [accountMenuOpen]);

  const effectivelyOffline = offlineMode || !isOnline;
  const hasImports = Boolean(onOpenImportLink || onOpenImportCsv);

  const isBelow = position === 'below';
  const alignClass =
    searchAlign === 'left'
      ? 'justify-start'
      : searchAlign === 'right'
      ? 'justify-end'
      : 'justify-center';

  return (
    <header
      data-topbar-position={position}
      data-topbar-align={searchAlign}
      className={`${isBelow ? 'border-t border-white/[0.06]' : 'vesper-safe-top border-b border-white/[0.04]'} relative z-20 flex shrink-0 items-center justify-between gap-1.5 bg-[#070709]/88 px-2.5 backdrop-blur-md sm:gap-3 sm:px-4 lg:gap-4 lg:px-5 ${
        compact ? 'min-h-[48px] sm:h-[50px] md:min-h-[50px]' : 'min-h-[58px] sm:h-[64px] md:min-h-[64px]'
      }`}
    >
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
        {showRestoreSidebarButton && onRestoreSidebar && (
          <button
            type="button"
            onClick={onRestoreSidebar}
            aria-label="Show sidebar"
            title="Show sidebar"
            className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#B8B8C0] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC] md:flex"
          >
            <Menu className="h-[17px] w-[17px]" aria-hidden="true" />
          </button>
        )}
        {showHistoryArrows && (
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
        )}
      </div>

      {/* Center: Home Button (Desktop) + Sleek Pill Search Bar */}
      <div className={`flex min-w-0 flex-1 items-center ${alignClass} gap-2 sm:px-2`}>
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

      {/* Right: Quiet utility controls + Spotify-style Profile Menu */}
      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
        <PWAInstallButton compact />

        {onToggleOfflineMode && showOfflineControl && (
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

        {onToggleParty && showPartyButton && (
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

        {!user && onSignIn && (
          <button
            type="button"
            onClick={onSignIn}
            disabled={authBusy && !isOnline}
            aria-label={authBusy ? 'Finish Google sign-in in your browser' : 'Sign in with Google'}
            title={authBusy ? 'Click to view browser sign-in status' : 'Sign in with Google'}
            data-testid="google-signin-btn"
            className="hidden h-8.5 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.09] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.16] disabled:opacity-55 whitespace-nowrap sm:inline-flex"
          >
            {authBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
            ) : (
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{authBusy ? 'Waiting…' : 'Sign in'}</span>
          </button>
        )}

        {/* Spotify-style Circular Profile Avatar & Dropdown Menu */}
        <div className="relative ml-0.5" ref={accountMenuRef}>
          <button
            ref={menuTriggerRef}
            type="button"
            onClick={() => setAccountMenuOpen((prev) => !prev)}
            aria-haspopup="menu"
            aria-expanded={accountMenuOpen}
            aria-label={user ? `Profile menu (${user.displayName})` : 'Profile & Settings menu'}
            title={
              user
                ? `${user.displayName}${user.username ? ` (${formatUserHandle(user)})` : ''}${cloudSyncing ? ' · Syncing…' : ''}`
                : 'Profile, Import & Settings'
            }
            data-testid="profile-menu-btn"
            className={`relative flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition-all focus-visible:outline-offset-2 ${
              accountMenuOpen
                ? 'ring-2 ring-[#F06078]/70 bg-white/[0.14]'
                : 'bg-white/[0.09] ring-1 ring-white/[0.08] hover:scale-[1.04] hover:bg-white/[0.14] hover:ring-white/[0.22]'
            }`}
          >
            {user ? (
              <UserAvatar
                photoUrl={user.photoUrl}
                displayName={user.displayName}
                sizeClass="h-8 w-8"
                textClass="text-[12px]"
                iconClass="h-4 w-4"
              />
            ) : (
              <User className="h-[17px] w-[17px] text-[#E4E4EC]" aria-hidden="true" />
            )}
            {cloudSyncing && (
              <span
                className="pointer-events-none absolute -right-0.5 -bottom-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#070709]"
                aria-hidden="true"
              >
                <Loader2 className="h-2.5 w-2.5 animate-spin text-[#F06078]" />
              </span>
            )}
          </button>

          {accountMenuOpen && (
            <div
              role="menu"
              aria-label="Profile menu"
              className={`absolute ${
                isBelow ? 'bottom-11' : 'top-11'
              } right-0 z-50 w-60 rounded-xl border border-white/[0.1] bg-[#16161d] p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.68)]`}
            >
              {/* Identity Header */}
              <div className="mb-1 border-b border-white/[0.07] px-3 py-2.5">
                {user ? (
                  <>
                    <p className="truncate text-[13.5px] font-semibold text-[#FCFCFC]">
                      {user.displayName}
                    </p>
                    <p className="truncate text-[11.5px] text-[#9696a4]">
                      {user.username ? formatUserHandle(user) : user.email || 'Vesper listener'}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-[13.5px] font-semibold text-[#FCFCFC]">Guest</p>
                    <p className="text-[11.5px] text-[#9696a4]">Sign in to sync your library</p>
                  </>
                )}
              </div>

              {/* Profile / Sign in */}
              {user && onEditProfile ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onEditProfile();
                  }}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.08]"
                >
                  <User className="h-4 w-4 shrink-0 text-[#B8B8C0]" aria-hidden="true" />
                  <span>Profile</span>
                </button>
              ) : !user && onSignIn ? (
                <button
                  type="button"
                  role="menuitem"
                  disabled={authBusy && !isOnline}
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onSignIn();
                  }}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.08] disabled:opacity-50"
                >
                  {authBusy ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#F06078]" aria-hidden="true" />
                  ) : (
                    <LogIn className="h-4 w-4 shrink-0 text-[#F06078]" aria-hidden="true" />
                  )}
                  <span>{authBusy ? 'Waiting for browser…' : 'Sign in with Google'}</span>
                </button>
              ) : null}

              {/* Import Actions */}
              {hasImports && (
                <>
                  <div className="my-1 border-t border-white/[0.07]" />
                  {onOpenImportLink && (
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="profile-menu-import-link"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onOpenImportLink();
                      }}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.08]"
                    >
                      <Link2 className="h-4 w-4 shrink-0 text-[#B8B8C0]" aria-hidden="true" />
                      <span>Import by link</span>
                    </button>
                  )}
                  {onOpenImportCsv && (
                    <button
                      type="button"
                      role="menuitem"
                      data-testid="profile-menu-import-csv"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        onOpenImportCsv();
                      }}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.08]"
                    >
                      <FileUp className="h-4 w-4 shrink-0 text-[#B8B8C0]" aria-hidden="true" />
                      <span>Import CSV</span>
                    </button>
                  )}
                </>
              )}

              {/* Settings */}
              {onOpenAccount && (
                <>
                  <div className="my-1 border-t border-white/[0.07]" />
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="profile-menu-settings"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onOpenAccount();
                    }}
                    className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.08]"
                  >
                    <Settings className="h-4 w-4 shrink-0 text-[#B8B8C0]" aria-hidden="true" />
                    <span>Settings</span>
                  </button>
                </>
              )}

              {/* Log out */}
              {user && onSignOut && (
                <>
                  <div className="my-1 border-t border-white/[0.07]" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onSignOut();
                    }}
                    className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium text-[#D0D0D8] transition-colors hover:bg-[#F85038]/12 hover:text-[#F85038]"
                  >
                    <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Log out</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
});
