import { memo, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileUp,
  FlaskConical,
  Home,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  Menu,
  Search,
  Settings,
  Shield,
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
  isExploreActive?: boolean;
  isLabsActive?: boolean;
  isAppOwner?: boolean;
  isOwnerDashboardActive?: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  onGoHome?: () => void;
  onGoExplore?: () => void;
  onOpenLabs?: () => void;
  onOpenOwnerDashboard?: () => void;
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
  isExploreActive = false,
  isLabsActive = false,
  isAppOwner = false,
  isOwnerDashboardActive = false,
  onGoBack,
  onGoForward,
  onGoHome,
  onGoExplore,
  onOpenLabs,
  onOpenOwnerDashboard,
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
        setAccountMenuOpen(false);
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
      className={`${isBelow ? 'border-t border-white/[0.06]' : 'vesper-safe-top border-b border-white/[0.05]'} @container/topbar relative z-20 flex shrink-0 items-center justify-between gap-1.5 overflow-visible bg-[#07070b]/90 px-2.5 backdrop-blur-xl @[520px]/topbar:gap-2.5 @[520px]/topbar:px-4 @[860px]/topbar:gap-4 @[860px]/topbar:px-5 ${
        compact ? 'min-h-[50px] @[520px]/topbar:h-[52px]' : 'min-h-[58px] @[520px]/topbar:h-[64px]'
      }`}
    >
      {/* Left: Mobile Menu + History Navigation */}
      <div className="flex shrink-0 items-center gap-0.5 @[520px]/topbar:gap-1">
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
            className="flex h-9 w-8 shrink-0 items-center justify-center rounded-full text-[#D0D0D8] transition-colors active:bg-white/[0.1] hover:bg-white/[0.08] hover:text-[#FCFCFC] @[460px]/topbar:hidden"
          >
            <ChevronLeft className="h-[18px] w-[18px]" aria-hidden="true" />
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
          <div className="hidden shrink-0 items-center gap-0.5 @[460px]/topbar:flex">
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
              className="hidden h-8 w-8 items-center justify-center rounded-full text-[#B8B8C0] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC] disabled:cursor-not-allowed disabled:opacity-25 @[540px]/topbar:flex"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Center: Home Button + Unified Search & Vesper Explore Pill */}
      <div className={`flex min-w-0 flex-1 items-center ${alignClass} gap-1.5 @[520px]/topbar:gap-2 @[520px]/topbar:px-1`}>
        {onGoHome && (
          <button
            type="button"
            onClick={() => {
              setAccountMenuOpen(false);
              onGoHome();
            }}
            aria-label="Home"
            aria-current={isHomeActive ? 'page' : undefined}
            title="Home"
            className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-all duration-150 @[420px]/topbar:flex ${
              isHomeActive
                ? 'border-white/[0.14] bg-white/[0.12] text-[#FCFCFC] shadow-[0_2px_10px_rgba(0,0,0,0.35)]'
                : 'border-white/[0.06] bg-[#14141b] text-[#9e9eac] hover:border-white/[0.12] hover:bg-[#1b1b24] hover:text-[#FCFCFC]'
            }`}
          >
            <Home
              className={`h-[18px] w-[18px] transition-colors ${isHomeActive ? 'text-[#FCFCFC]' : ''}`}
              strokeWidth={isHomeActive ? 2.25 : 1.85}
              aria-hidden="true"
            />
          </button>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit(searchQuery);
          }}
          className="group/search relative flex h-10 w-full min-w-0 max-w-[492px] flex-1 items-center overflow-hidden rounded-full border border-white/[0.07] bg-[#14141b] transition-all duration-150 hover:border-white/[0.14] hover:bg-[#191922] focus-within:border-white/[0.24] focus-within:bg-[#1c1c26] focus-within:shadow-[0_0_0_3px_rgba(255,255,255,0.04)]"
          role="search"
        >
          <label htmlFor="vesper-global-search" className="sr-only">
            What do you want to play?
          </label>
          <Search
            className="pointer-events-none ml-3 h-[16px] w-[16px] shrink-0 text-[#8a8a98] transition-colors group-focus-within/search:text-[#d8d8e4] @[520px]/topbar:ml-4 @[520px]/topbar:h-[18px] @[520px]/topbar:w-[18px]"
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
            onFocus={() => {
              setAccountMenuOpen(false);
              onSearchFocus?.();
            }}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={effectivelyOffline ? 'Search offline...' : 'Search music...'}
            className="h-full w-0 min-w-0 flex-1 bg-transparent pl-2 pr-1.5 text-[16px] text-[#FCFCFC] caret-[#FCFCFC] placeholder-[#7e7e8c] focus:outline-none @[520px]/topbar:pl-2.5 @[520px]/topbar:pr-2 @[520px]/topbar:text-[13.5px]"
          />

          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#8e8e9c] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <kbd
              className="pointer-events-none mr-2 hidden shrink-0 rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] leading-none text-[#8e8e9c] @[720px]/topbar:inline-block"
              aria-hidden="true"
            >
              ⌘K
            </kbd>
          )}

          {onGoExplore && (
            <>
              <span
                aria-hidden="true"
                className="hidden h-5 w-px shrink-0 bg-white/[0.1] @[360px]/topbar:block"
              />
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  onGoExplore();
                }}
                aria-label="Explore"
                aria-current={isExploreActive ? 'page' : undefined}
                title="Explore music"
                data-testid="topbar-explore-btn"
                className={`group/exp mr-1 hidden h-8 w-8 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full transition-all duration-150 @[360px]/topbar:ml-1 @[360px]/topbar:flex ${
                  isExploreActive
                    ? 'bg-[#D01840]/20 ring-1 ring-[#F06078]/65'
                    : 'hover:bg-white/[0.08]'
                }`}
              >
                <img
                  src="/assets/aistudio/image_4f65ae0c.png"
                  alt=""
                  draggable={false}
                  className={`h-6 w-6 scale-[1.45] object-cover mix-blend-lighten transition-transform duration-150 group-hover/exp:scale-[1.58] ${
                    isExploreActive ? 'brightness-115' : 'opacity-90 group-hover/exp:opacity-100'
                  }`}
                />
              </button>
            </>
          )}
        </form>
      </div>

      {/* Right: Quiet utility controls + Spotify-style Profile Menu */}
      <div className="flex shrink-0 items-center gap-0.5 @[520px]/topbar:gap-1.5">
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
            className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full text-[12.5px] font-medium transition-colors whitespace-nowrap ${
              effectivelyOffline
                ? 'bg-[#D01840]/20 px-2.5 text-[#F06078] ring-1 ring-[#F06078]/40 hover:bg-[#D01840]/30 @[860px]/topbar:px-3'
                : 'w-9 text-[#a2a2ae] hover:bg-white/[0.07] hover:text-[#FCFCFC] @[860px]/topbar:w-auto @[860px]/topbar:px-3'
            }`}
          >
            <WifiOff className="h-[16px] w-[16px] shrink-0" aria-hidden="true" />
            <span className="hidden @[860px]/topbar:inline">Offline</span>
          </button>
        )}

        {onToggleParty && showPartyButton && (
          <button
            type="button"
            onClick={onToggleParty}
            aria-label={partyActive ? `Listening Party (${partyMemberCount} listening)` : 'Listen together with friends'}
            title={partyActive ? `Listening Party (${partyMemberCount} listening)` : 'Listen together with friends'}
            className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full text-[12.5px] font-medium transition-colors whitespace-nowrap ${
              partyActive
                ? 'bg-[#D01840]/20 px-2.5 text-[#FCFCFC] ring-1 ring-[#F06078]/40 hover:bg-[#D01840]/30 @[860px]/topbar:px-3'
                : 'hidden w-9 text-[#a2a2ae] hover:bg-white/[0.07] hover:text-[#FCFCFC] @[440px]/topbar:inline-flex @[860px]/topbar:w-auto @[860px]/topbar:px-3'
            }`}
          >
            {partyActive ? (
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#F06078] shadow-[0_0_8px_#F06078]" aria-hidden="true" />
            ) : (
              <Users className="h-[16px] w-[16px] shrink-0" aria-hidden="true" />
            )}
            <span className="hidden @[860px]/topbar:inline">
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
            className="hidden h-8.5 shrink-0 items-center gap-1.5 rounded-full bg-white/[0.09] px-3 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.16] disabled:opacity-55 whitespace-nowrap @[520px]/topbar:inline-flex @[600px]/topbar:px-3.5"
          >
            {authBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
            ) : (
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden @[580px]/topbar:inline">{authBusy ? 'Waiting…' : 'Sign in'}</span>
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

              {/* Labs */}
              {onOpenLabs && (
                <>
                  <div className="my-1 border-t border-white/[0.07]" />
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="profile-menu-labs"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onOpenLabs();
                    }}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium transition-colors ${
                      isLabsActive
                        ? 'bg-[#D01840]/16 text-[#FCFCFC]'
                        : 'text-[#FCFCFC] hover:bg-white/[0.08]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <FlaskConical
                        className={`h-4 w-4 shrink-0 ${isLabsActive ? 'text-[#F06078]' : 'text-[#B8B8C0]'}`}
                        aria-hidden="true"
                      />
                      <span>Labs</span>
                    </span>
                    {isLabsActive && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[#F06078]" aria-hidden="true" />
                    )}
                  </button>
                </>
              )}

              {/* Owner Dashboard (strictly hidden from non-owners & guests) */}
              {isAppOwner && onOpenOwnerDashboard && (
                <>
                  <div className="my-1 border-t border-white/[0.07]" />
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="profile-menu-owner"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      onOpenOwnerDashboard();
                    }}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium transition-colors ${
                      isOwnerDashboardActive
                        ? 'bg-[#D01840]/20 text-[#FCFCFC]'
                        : 'text-[#FCFCFC] hover:bg-white/[0.08]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Shield
                        className={`h-4 w-4 shrink-0 ${
                          isOwnerDashboardActive ? 'text-[#F06078]' : 'text-[#F06078]'
                        }`}
                        aria-hidden="true"
                      />
                      <span>Owner Dashboard</span>
                    </span>
                    {isOwnerDashboardActive && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[#F06078]" aria-hidden="true" />
                    )}
                  </button>
                </>
              )}

              {/* Settings */}
              {onOpenAccount && (
                <>
                  {!onOpenLabs && <div className="my-1 border-t border-white/[0.07]" />}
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
