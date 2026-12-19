import { useEffect, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  ListMusic,
  Mic2,
  Search,
  X,
} from 'lucide-react';
import type { RightPanelTab } from '../types/music';

interface TopBarProps {
  searchQuery: string;
  canGoBack: boolean;
  canGoForward: boolean;
  rightPanelOpen: boolean;
  rightPanelTab: RightPanelTab;
  onGoBack: () => void;
  onGoForward: () => void;
  onSearchChange: (q: string) => void;
  onSearchSubmit: (q: string) => void;
  onSearchFocus?: () => void;
  onToggleRightPanel: (tab: RightPanelTab) => void;
  onOpenAddLocal: () => void;
}

export function TopBar({
  searchQuery,
  canGoBack,
  canGoForward,
  rightPanelOpen,
  rightPanelTab,
  onGoBack,
  onGoForward,
  onSearchChange,
  onSearchSubmit,
  onSearchFocus,
  onToggleRightPanel,
  onOpenAddLocal,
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

  return (
    <header className="relative z-20 flex h-[64px] shrink-0 items-center justify-between gap-3 border-b border-white/[0.06] bg-[#09090E]/92 px-4 backdrop-blur-md lg:gap-5 lg:px-6">
      {/* Left: History Navigation + Instant Search */}
      <div className="flex min-w-0 flex-1 items-center gap-2.5 lg:gap-4">
        <div className="flex shrink-0 items-center gap-1.5">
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
          className="relative min-w-[150px] max-w-[460px] flex-1"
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
            placeholder="What do you want to play?"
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

      {/* Right: Functional Quick Controls */}
      <div className="flex shrink-0 items-center gap-1.5 lg:gap-2">
        <button
          type="button"
          onClick={onOpenAddLocal}
          title="Add local audio files"
          className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-white/[0.06] bg-[#1e1e24] px-2.5 text-[13px] font-medium text-[#FCFCFC] transition-all hover:border-white/[0.12] hover:bg-[#282830] whitespace-nowrap lg:px-3.5"
        >
          <FolderPlus className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
          <span className="hidden lg:inline">Add Files</span>
        </button>

        <div className="mx-0.5 h-5 w-px bg-white/[0.08] lg:mx-1" aria-hidden="true" />

        <button
          type="button"
          onClick={() => onToggleRightPanel('lyrics')}
          aria-pressed={rightPanelOpen && rightPanelTab === 'lyrics'}
          aria-label="Toggle lyrics panel"
          title="Toggle lyrics panel (L)"
          className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium transition-all whitespace-nowrap lg:px-3 ${
            rightPanelOpen && rightPanelTab === 'lyrics'
              ? 'border border-[#F06078]/30 bg-[#24161c] text-[#F06078]'
              : 'border border-transparent text-[#B8B8C0] hover:bg-[#17171d] hover:text-[#FCFCFC]'
          }`}
        >
          <Mic2 className="h-4 w-4" aria-hidden="true" />
          <span className="hidden xl:inline">Lyrics</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleRightPanel('queue')}
          aria-pressed={rightPanelOpen && rightPanelTab === 'queue'}
          aria-label="Toggle queue panel"
          title="Toggle queue panel (Q)"
          className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium transition-all whitespace-nowrap lg:px-3 ${
            rightPanelOpen && rightPanelTab === 'queue'
              ? 'border border-[#F06078]/30 bg-[#24161c] text-[#F06078]'
              : 'border border-transparent text-[#B8B8C0] hover:bg-[#17171d] hover:text-[#FCFCFC]'
          }`}
        >
          <ListMusic className="h-4 w-4" aria-hidden="true" />
          <span className="hidden xl:inline">Queue</span>
        </button>
      </div>
    </header>
  );
}
