import { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, FolderPlus, Search, X } from 'lucide-react';

interface TopBarProps {
  searchQuery: string;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoBack: () => void;
  onGoForward: () => void;
  onSearchChange: (q: string) => void;
  onSearchSubmit: (q: string) => void;
  onOpenAddLocal: () => void;
}

export function TopBar({
  searchQuery,
  canGoBack,
  canGoForward,
  onGoBack,
  onGoForward,
  onSearchChange,
  onSearchSubmit,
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
    <header className="relative z-20 flex h-[64px] shrink-0 items-center justify-between gap-4 border-b border-white/[0.06] bg-[#09090E]/92 px-5 backdrop-blur-md lg:px-6">
      {/* Left: History Navigation + Instant Search */}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onGoBack}
            disabled={!canGoBack}
            aria-label="Go back"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#B8B8C0] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC] disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onGoForward}
            disabled={!canGoForward}
            aria-label="Go forward"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#B8B8C0] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC] disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearchSubmit(searchQuery);
          }}
          className="relative min-w-[160px] max-w-[440px] flex-1"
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
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search tracks, artists, albums..."
            className="h-9.5 w-full min-w-0 rounded-md border border-white/[0.06] bg-[#141419] pr-9 pl-10 text-[13px] text-[#FCFCFC] placeholder-[#707070] transition-colors focus:border-[#F06078]/60 focus:bg-[#191920] focus:outline-none md:pr-12"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-[#707070] hover:bg-white/[0.08] hover:text-[#FCFCFC]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : (
            <kbd
              className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 font-mono text-[10.5px] leading-none text-[#707070] md:inline-block"
              aria-hidden="true"
            >
              ⌘K
            </kbd>
          )}
        </form>
      </div>

      {/* Right: Single clean primary utility action (Lyrics/Queue live exclusively in PlayerBar) */}
      <button
        type="button"
        onClick={onOpenAddLocal}
        title="Add local audio files"
        className="inline-flex h-9 shrink-0 items-center gap-2 rounded-md border border-white/[0.08] bg-[#17171d] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:border-white/[0.16] hover:bg-[#22222a] whitespace-nowrap"
      >
        <FolderPlus className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
        <span className="hidden sm:inline">Add Files</span>
      </button>
    </header>
  );
}
