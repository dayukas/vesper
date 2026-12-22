import { Loader2, Pause, Play } from 'lucide-react';
import {
  formatRecentCollectionMeta,
  getRecentGridLayout,
  type RecentCollectionEntry,
  type RecentGridLayout,
} from '../utils/recentPlaylists';
import { Artwork } from './Artwork';
import { ResilientCoverImg } from './ResilientCoverImg';

interface RecentPlaylistsGridProps {
  entries: RecentCollectionEntry[];
  activeKey: string | null;
  isPlaying: boolean;
  loadingKey?: string | null;
  onOpen: (entry: RecentCollectionEntry) => void;
  onPlay: (entry: RecentCollectionEntry) => void;
  onClear?: () => void;
}

function MiniVesperGlyph({ color = 'rgba(255,255,255,0.8)', size = 10 }: { color?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      <path d="M3.5 5.5L10.3 19H13.7L20.5 5.5H17.4L12 16.2L6.6 5.5H3.5Z" fill={color} />
      <path d="M8.6 5.5L12 12.2L15.4 5.5H13.1L12 7.8L10.9 5.5H8.6Z" fill={color} fillOpacity="0.62" />
    </svg>
  );
}

function EqualizerBars() {
  return (
    <span className="inline-flex h-3 w-3 shrink-0 items-end justify-between" aria-hidden="true">
      <span className="eq-bar-1 h-full w-[2.5px] rounded-full bg-[#F06078]" />
      <span className="eq-bar-2 h-full w-[2.5px] rounded-full bg-[#F06078]" />
      <span className="eq-bar-3 h-full w-[2.5px] rounded-full bg-[#F06078]" />
    </span>
  );
}

function RecentCoverThumb({
  entry,
  sizeClass,
}: {
  entry: RecentCollectionEntry;
  sizeClass: string;
}) {
  const artwork = entry.coverUrl
    ? { ...entry.artwork, imageUrl: entry.coverUrl }
    : entry.artwork;

  if (entry.mixKind === 'discover-weekly') {
    return (
      <div className={`relative ${sizeClass} shrink-0 overflow-hidden bg-[#1a070f]`}>
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 20% 15%, rgba(248,80,56,0.58) 0%, transparent 55%), radial-gradient(circle at 86% 84%, rgba(208,24,64,0.68) 0%, transparent 58%), linear-gradient(135deg, #1e0811 0%, #310a1a 52%, #0a070c 100%)',
          }}
          aria-hidden="true"
        />
        <svg
          viewBox="0 0 80 80"
          className="absolute inset-0 h-full w-full transition-transform duration-300 group-hover:scale-[1.08]"
          aria-hidden="true"
        >
          <polygon points="0,-4 24,10 16,32 -4,20" fill="#f85038" opacity="0.9" />
          <polygon points="48,-4 76,12 66,34 40,18" fill="#f06078" opacity="0.88" />
          <polygon points="6,56 36,64 26,84 -4,78" fill="#b81a40" opacity="0.92" />
          <polygon points="48,54 84,64 74,84 40,76" fill="#f85038" opacity="0.9" />
          <polygon points="28,66 46,72 42,84 24,80" fill="#ffc2cd" opacity="0.82" />
        </svg>
        <div className="relative z-10 flex h-full w-full flex-col justify-between p-1.5">
          <MiniVesperGlyph />
          <span className="font-display text-[11px] leading-[0.95] font-extrabold tracking-[-0.03em] text-[#FCFCFC] drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]">
            DW
          </span>
        </div>
      </div>
    );
  }

  if (entry.mixKind === 'release-radar') {
    return (
      <div className={`relative ${sizeClass} shrink-0 overflow-hidden bg-[#12090d]`}>
        {entry.coverUrl ? (
          <ResilientCoverImg
            src={entry.coverUrl}
            alt={entry.title}
            targetPx={250}
            fallback={
              <div className="h-full w-full grayscale">
                <Artwork
                  artwork={{ ...artwork, imageUrl: undefined }}
                  alt={entry.title}
                  sizeClass="h-full w-full"
                  roundedClass="rounded-none"
                />
              </div>
            }
            className="h-full w-full object-cover object-top grayscale contrast-125 brightness-90 transition-transform duration-300 group-hover:scale-[1.07]"
          />
        ) : (
          <div className="h-full w-full grayscale">
            <Artwork
              artwork={{ ...artwork, imageUrl: undefined }}
              alt={entry.title}
              sizeClass="h-full w-full"
              roundedClass="rounded-none"
            />
          </div>
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 80% 10%, rgba(208,24,64,0.28) 0%, transparent 56%), linear-gradient(180deg, rgba(0,0,0,0.12) 0%, rgba(10,5,8,0.72) 100%)',
          }}
          aria-hidden="true"
        />
        <span className="absolute top-1.5 left-1.5" aria-hidden="true">
          <MiniVesperGlyph size={9} />
        </span>
        <span
          className="absolute inset-x-0 bottom-0 h-[2.5px]"
          style={{ background: 'linear-gradient(90deg, #D01840 0%, #F06078 72%, transparent 100%)' }}
          aria-hidden="true"
        />
      </div>
    );
  }

  if (entry.mixKind === 'daily-mix') {
    const accent = entry.accentColor || '#F06078';
    return (
      <div className={`relative ${sizeClass} shrink-0 overflow-hidden bg-[#121218]`}>
        {entry.coverUrl ? (
          <ResilientCoverImg
            src={entry.coverUrl}
            alt={entry.title}
            targetPx={250}
            fallback={
              <div
                className="h-full w-full"
                style={{
                  background: `radial-gradient(circle at 22% 20%, ${accent}55 0%, transparent 62%), linear-gradient(135deg, ${entry.artwork.palette[0] || '#121218'} 0%, ${entry.artwork.palette[1] || '#1d1624'} 100%)`,
                }}
                aria-hidden="true"
              />
            }
            className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.07]"
          />
        ) : (
          <div
            className="h-full w-full"
            style={{
              background: `radial-gradient(circle at 22% 20%, ${accent}55 0%, transparent 62%), linear-gradient(135deg, ${entry.artwork.palette[0] || '#121218'} 0%, ${entry.artwork.palette[1] || '#1d1624'} 100%)`,
            }}
            aria-hidden="true"
          />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-t from-black/72 via-black/15 to-transparent"
          aria-hidden="true"
        />
        <span className="absolute top-1 left-1 opacity-75" aria-hidden="true">
          <MiniVesperGlyph size={8} />
        </span>
        {entry.shortNumber && (
          <span className="absolute right-1.5 bottom-1 font-display text-[13px] leading-none font-extrabold tracking-[-0.04em] text-[#FCFCFC] tabular-nums drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]">
            {entry.shortNumber}
          </span>
        )}
        <span
          className="absolute inset-x-0 bottom-0 h-[2.5px]"
          style={{ background: `linear-gradient(90deg, ${accent} 0%, transparent 92%)` }}
          aria-hidden="true"
        />
      </div>
    );
  }

  if (entry.mixKind === 'radio-station') {
    const surface = entry.surfaceColor || entry.artwork.palette[1] || '#3d1626';
    return (
      <div
        className={`relative flex ${sizeClass} shrink-0 items-center justify-center overflow-hidden`}
        style={{
          backgroundColor: surface,
          backgroundImage:
            'radial-gradient(circle at 80% 15%, rgba(240,96,120,0.28) 0%, transparent 62%), linear-gradient(180deg, rgba(255,255,255,0.04) 0%, rgba(0,0,0,0.42) 100%)',
        }}
      >
        <div
          className="h-[72%] w-[72%] overflow-hidden rounded-full bg-black/30 ring-2 ring-white/[0.16] transition-transform duration-300 group-hover:scale-[1.08]"
        >
          {entry.coverUrl ? (
            <ResilientCoverImg
              src={entry.coverUrl}
              alt={entry.title}
              targetPx={250}
              fallback={
                <Artwork
                  artwork={{ ...artwork, imageUrl: undefined }}
                  alt={entry.title}
                  sizeClass="h-full w-full"
                  roundedClass="rounded-full"
                />
              }
              className="h-full w-full object-cover object-top"
            />
          ) : (
            <Artwork
              artwork={{ ...artwork, imageUrl: undefined }}
              alt={entry.title}
              sizeClass="h-full w-full"
              roundedClass="rounded-full"
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`relative ${sizeClass} shrink-0 overflow-hidden bg-[#121218]`}>
      <div className="h-full w-full transition-transform duration-300 group-hover:scale-[1.06]">
        <Artwork
          artwork={artwork}
          alt={entry.title}
          sizeClass="h-full w-full"
          roundedClass="rounded-none"
        />
      </div>
    </div>
  );
}

function getLayoutClasses(layout: RecentGridLayout): {
  gridClass: string;
  tileHeight: string;
  coverSize: string;
  titleSize: string;
  showMeta: boolean;
} {
  if (layout === 'single') {
    return {
      gridClass: 'grid grid-cols-1 max-w-[440px]',
      tileHeight: 'h-[54px]',
      coverSize: 'h-[54px] w-[54px]',
      titleSize: 'text-[13.5px]',
      showMeta: true,
    };
  }
  if (layout === 'pair') {
    return {
      gridClass: 'grid grid-cols-2 gap-2',
      tileHeight: 'h-[52px]',
      coverSize: 'h-[52px] w-[52px]',
      titleSize: 'text-[13px]',
      showMeta: true,
    };
  }
  if (layout === 'trio') {
    return {
      gridClass: 'grid grid-cols-1 gap-2 sm:grid-cols-3',
      tileHeight: 'h-[50px]',
      coverSize: 'h-[50px] w-[50px]',
      titleSize: 'text-[12.5px]',
      showMeta: true,
    };
  }
  return {
    gridClass: 'grid grid-cols-2 gap-2 lg:grid-cols-4',
    tileHeight: 'h-[48px]',
    coverSize: 'h-[48px] w-[48px]',
    titleSize: 'text-[12.5px]',
    showMeta: false,
  };
}

/**
 * Adaptive quick-access shelf of ONLY the user's genuinely recently opened or played
 * playlists, mixes, and albums (never individual songs, never random backfill).
 * Hidden entirely when there is no recent history.
 */
export function RecentPlaylistsGrid({
  entries,
  activeKey,
  isPlaying,
  loadingKey = null,
  onOpen,
  onPlay,
  onClear,
}: RecentPlaylistsGridProps) {
  const layout = getRecentGridLayout(entries.length);
  if (layout === 'empty') return null;

  const { gridClass, tileHeight, coverSize, titleSize, showMeta } = getLayoutClasses(layout);
  const isCompactSingle = layout === 'single';

  return (
    <section aria-labelledby="heading-recent-playlists">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2
          id="heading-recent-playlists"
          className="font-display text-[15.5px] font-bold tracking-[-0.02em] text-[#FCFCFC]"
        >
          Recent
        </h2>
        {onClear && (
          <button
            type="button"
            onClick={onClear}
            className="text-[11.5px] font-medium text-[#7e7e8c] transition-colors hover:text-[#FCFCFC] hover:underline whitespace-nowrap"
          >
            Clear
          </button>
        )}
      </div>

      <div className={gridClass}>
        {entries.slice(0, 8).map((entry) => {
          const isCurrent = activeKey === entry.key;
          const active = isCurrent && isPlaying;
          const loading = loadingKey === entry.key;
          const meta = formatRecentCollectionMeta(entry);
          const tintColor = entry.accentColor || entry.artwork.palette[2] || '#D01840';

          return (
            <div
              key={entry.key}
              className={`group relative flex ${tileHeight} items-center overflow-hidden rounded-md transition-colors duration-200 ${
                isCurrent
                  ? 'bg-[#221017] ring-1 ring-[#F06078]/25 hover:bg-[#2a131c]'
                  : 'bg-white/[0.05] ring-1 ring-white/[0.035] hover:bg-white/[0.1] hover:ring-white/[0.08]'
              }`}
            >
              {/* Subtle artwork-derived radial sheen on hover or while active */}
              <div
                className={`pointer-events-none absolute inset-0 transition-opacity duration-200 ${
                  isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
                style={{
                  background: `radial-gradient(ellipse 90% 120% at 15% 50%, ${tintColor}26 0%, transparent 68%)`,
                }}
                aria-hidden="true"
              />

              {/* Full-tile clickable button (zero nested buttons) */}
              <button
                type="button"
                onClick={() => onOpen(entry)}
                aria-label={`Open ${entry.title}`}
                className="absolute inset-0 z-10 cursor-pointer rounded-md focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
              />

              <RecentCoverThumb entry={entry} sizeClass={coverSize} />

              <div
                className={`pointer-events-none relative flex min-w-0 flex-1 flex-col justify-center pl-2.5 ${
                  active || loading || isCompactSingle ? 'pr-10' : 'pr-10 md:pr-3 md:group-hover:pr-10'
                }`}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className={`truncate font-display ${titleSize} leading-[1.2] font-bold tracking-[-0.015em] transition-colors ${
                      isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                    }`}
                  >
                    {entry.title}
                  </span>
                  {active && <EqualizerBars />}
                </div>
                {showMeta && (
                  <span className="mt-0.5 truncate text-[11px] font-medium text-[#8a8a98]">
                    {meta}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPlay(entry);
                }}
                aria-label={active ? `Pause ${entry.title}` : `Play ${entry.title}`}
                className={`vesper-crimson-glow absolute right-2 z-20 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] transition-all duration-150 hover:scale-105 hover:bg-[#F06078] hover:text-[#070709] focus-visible:opacity-100 ${
                  active || loading || isCompactSingle
                    ? 'scale-100 opacity-100'
                    : 'scale-95 opacity-85 md:scale-90 md:opacity-0 md:group-hover:scale-100 md:group-hover:opacity-100'
                }`}
              >
                {loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : active ? (
                  <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                )}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
