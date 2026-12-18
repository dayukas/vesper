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
    <header className="flex h-[64px] shrink-0 items-center justify-between gap-6 border-b border-[#202024] bg-[#09090E] px-6">
      {/* Left: History Navigation + Instant Search */}
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onGoBack}
            disabled={!canGoBack}
            aria-label="Go back"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#17171b] text-[#FCFCFC] transition-colors hover:bg-[#242428] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onGoForward}
            disabled={!canGoForward}
            aria-label="Go forward"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#17171b] text-[#FCFCFC] transition-colors hover:bg-[#242428] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit(searchQuery);
          }}
          className="relative w-full max-w-[440px]"
          role="search"
        >
          <label htmlFor="vesper-global-search" className="sr-only">
            Search tracks, artists, albums, playlists, and radio stations
          </label>
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#707070]"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            id="vesper-global-search"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search tracks, artists, stations..."
            className="h-10 w-full rounded-full border border-[#242428] bg-[#16161a] pr-14 pl-10 text-[13px] text-[#FCFCFC] placeholder-[#707070] transition-colors focus:border-[#404048] focus:bg-[#242428] focus:outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-[#707070] hover:bg-[#28282C] hover:text-[#FCFCFC]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <kbd
              className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 font-mono text-[11px] text-[#707070]"
              aria-hidden="true"
            >
              ⌘K
            </kbd>
          )}
        </form>
      </div>

      {/* Right: Functional Quick Controls */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onOpenAddLocal}
          className="inline-flex h-9 items-center gap-2 rounded-full bg-[#242428] px-3.5 text-[13px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#2d2d33] whitespace-nowrap shrink-0"
        >
          <FolderPlus className="h-4 w-4 text-[#B8B8C0]" aria-hidden="true" />
          <span>Add Files</span>
        </button>

        <div className="mx-1 h-5 w-px bg-[#202024]" aria-hidden="true" />

        <button
          type="button"
          onClick={() => onToggleRightPanel('lyrics')}
          aria-pressed={rightPanelOpen && rightPanelTab === 'lyrics'}
          aria-label="Toggle lyrics panel"
          className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
            rightPanelOpen && rightPanelTab === 'lyrics'
              ? 'bg-[#242428] text-[#F06078]'
              : 'text-[#B8B8C0] hover:bg-[#17171b] hover:text-[#FCFCFC]'
          }`}
        >
          <Mic2 className="h-4 w-4" aria-hidden="true" />
          <span>Lyrics</span>
        </button>

        <button
          type="button"
          onClick={() => onToggleRightPanel('queue')}
          aria-pressed={rightPanelOpen && rightPanelTab === 'queue'}
          aria-label="Toggle queue panel"
          className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
            rightPanelOpen && rightPanelTab === 'queue'
              ? 'bg-[#242428] text-[#F06078]'
              : 'text-[#B8B8C0] hover:bg-[#17171b] hover:text-[#FCFCFC]'
          }`}
        >
          <ListMusic className="h-4 w-4" aria-hidden="true" />
          <span>Queue</span>
        </button>
      </div>
    </header>
  );
}
