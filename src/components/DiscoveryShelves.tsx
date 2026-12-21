import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2, Pause, Play } from 'lucide-react';
import type { CuratedMixCard } from '../utils/discoveryEngine';
import { Artwork } from './Artwork';

function VesperGlyph({ color = '#09090d', size = 16 }: { color?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      <path d="M3.5 5.5L10.3 19H13.7L20.5 5.5H17.4L12 16.2L6.6 5.5H3.5Z" fill={color} />
      <path d="M8.6 5.5L12 12.2L15.4 5.5H13.1L12 7.8L10.9 5.5H8.6Z" fill={color} fillOpacity="0.62" />
    </svg>
  );
}

function getArtistInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((p) => /[a-z0-9]/i.test(p));
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function ClickableMixCaption({
  mix,
  onOpenMix,
  onOpenArtist,
}: {
  mix: CuratedMixCard;
  onOpenMix: (mix: CuratedMixCard) => void;
  onOpenArtist?: (artistName: string) => void;
}) {
  if (mix.kind === 'discover-weekly' || mix.kind === 'release-radar') {
    return (
      <button
        type="button"
        onClick={() => onOpenMix(mix)}
        className="mt-1 line-clamp-2 text-left text-[12.5px] leading-[1.35] text-[#8d8d9b] transition-colors hover:text-[#d4d4de]"
      >
        {mix.subtitle}
      </button>
    );
  }

  const artists = mix.featuredArtists.slice(0, 3);
  if (artists.length === 0) {
    return (
      <button
        type="button"
        onClick={() => onOpenMix(mix)}
        className="mt-1 line-clamp-2 text-left text-[12.5px] leading-[1.35] text-[#8d8d9b] transition-colors hover:text-[#d4d4de]"
      >
        {mix.subtitle}
      </button>
    );
  }

  return (
    <p className="mt-1 line-clamp-2 text-left text-[12px] leading-[1.35] text-[#8d8d9b]">
      {mix.kind === 'radio-station' && <span>With </span>}
      {artists.map((artist, idx) => (
        <span key={`${mix.id}-cap-${artist}-${idx}`}>
          {onOpenArtist ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenArtist(artist);
              }}
              className="cursor-pointer text-left text-[#a4a4b2] transition-colors hover:text-[#FCFCFC] hover:underline"
            >
              {artist}
            </button>
          ) : (
            <span className="text-[#a4a4b2]">{artist}</span>
          )}
          {idx < artists.length - 1 && <span>, </span>}
        </span>
      ))}
      <span> and more</span>
    </p>
  );
}

function ShelfHeader({
  id,
  eyebrow,
  title,
  expanded,
  onToggleExpand,
  onScrollLeft,
  onScrollRight,
}: {
  id: string;
  eyebrow?: string;
  title: string;
  expanded: boolean;
  onToggleExpand: () => void;
  onScrollLeft: () => void;
  onScrollRight: () => void;
}) {
  return (
    <div className="mb-4 flex items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-0.5 truncate text-[12px] font-medium text-[#8a8a98]">{eyebrow}</p>
        )}
        <h2
          id={id}
          className="font-display text-[22px] leading-[1.15] font-bold tracking-[-0.02em] text-[#FCFCFC]"
        >
          {title}
        </h2>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {!expanded && (
          <div className="hidden items-center gap-0.5 sm:flex">
            <button
              type="button"
              onClick={onScrollLeft}
              aria-label={`Scroll ${title} left`}
              className="flex h-7 w-7 items-center justify-center rounded-full text-[#8a8a98] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onScrollRight}
              aria-label={`Scroll ${title} right`}
              className="flex h-7 w-7 items-center justify-center rounded-full text-[#8a8a98] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={onToggleExpand}
          className="text-[12.5px] font-semibold text-[#9a9aa8] transition-colors hover:text-[#FCFCFC] hover:underline whitespace-nowrap"
        >
          {expanded ? 'Show less' : 'Show all'}
        </button>
      </div>
    </div>
  );
}

function FloatingPlayButton({
  active,
  loading,
  label,
  onClick,
  variant = 'crimson',
}: {
  active: boolean;
  loading: boolean;
  label: string;
  onClick: () => void;
  variant?: 'crimson' | 'dark' | 'light';
}) {
  const colorClasses =
    variant === 'light'
      ? 'bg-[#FCFCFC] text-[#09090d] shadow-[0_10px_24px_-4px_rgba(0,0,0,0.65)] hover:bg-[#ffe5ea] hover:scale-105'
      : variant === 'dark'
      ? 'bg-[#09090d] text-[#FCFCFC] shadow-[0_10px_24px_-4px_rgba(0,0,0,0.6)] hover:bg-[#1a1a22] hover:scale-105'
      : 'vesper-crimson-glow bg-[#D01840] text-[#FCFCFC] hover:bg-[#F06078] hover:text-[#070709] hover:scale-105';

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={label}
      className={`absolute right-3 bottom-3 z-20 flex h-10.5 w-10.5 cursor-pointer items-center justify-center rounded-full transition-all duration-150 ${colorClasses} ${
        active || loading
          ? 'translate-y-0 opacity-100'
          : 'translate-y-1.5 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:opacity-100'
      }`}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : active ? (
        <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
      ) : (
        <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
      )}
    </button>
  );
}

function DiscoverWeeklyCover({ coverUrl }: { coverUrl?: string }) {
  return (
    <div className="pointer-events-none relative h-full w-full overflow-hidden bg-[#12070c]">
      {coverUrl && (
        <img
          src={coverUrl}
          alt=""
          aria-hidden="true"
          loading="lazy"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full scale-110 object-cover opacity-35 blur-[2px] saturate-125"
        />
      )}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 20% 15%, rgba(248,80,56,0.5) 0%, transparent 52%), radial-gradient(circle at 88% 85%, rgba(208,24,64,0.58) 0%, transparent 54%), linear-gradient(135deg, #1a070f 0%, #260a16 48%, #09070b 100%)',
        }}
        aria-hidden="true"
      />
      {/* Sharp geometric editorial ribbons matching Vesper crimson, rose, and coral */}
      <svg
        viewBox="0 0 200 200"
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="dw-a" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f85038" />
            <stop offset="100%" stopColor="#d01840" />
          </linearGradient>
          <linearGradient id="dw-b" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f06078" />
            <stop offset="100%" stopColor="#7a1230" />
          </linearGradient>
          <linearGradient id="dw-c" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="#ff9eb0" />
            <stop offset="100%" stopColor="#d01840" />
          </linearGradient>
        </defs>
        <polygon points="8,-8 44,18 32,68 -4,44" fill="url(#dw-a)" opacity="0.92" />
        <polygon points="104,-6 146,16 130,58 88,36" fill="url(#dw-b)" opacity="0.9" />
        <polygon points="172,18 214,34 198,86 156,66" fill="url(#dw-c)" opacity="0.86" />
        <polygon points="12,146 62,162 46,214 -4,198" fill="url(#dw-b)" opacity="0.92" />
        <polygon points="124,142 180,156 164,212 108,196" fill="url(#dw-a)" opacity="0.92" />
        <polygon points="74,174 114,184 106,214 66,204" fill="#ffc2cd" opacity="0.85" />
      </svg>

      <div className="relative z-10 flex h-full w-full flex-col justify-between p-3.5">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/95 shadow-sm">
          <VesperGlyph color="#1a060d" size={13} />
        </span>

        <div className="flex flex-col items-center justify-center text-center leading-[0.88] select-none">
          <span className="font-display text-[22px] font-black tracking-[-0.04em] text-[#FCFCFC] drop-shadow-[0_4px_16px_rgba(0,0,0,0.6)] sm:text-[25px]">
            DISCOVER
          </span>
          <span className="font-display text-[22px] font-black tracking-[-0.04em] text-[#FCFCFC] drop-shadow-[0_4px_16px_rgba(0,0,0,0.6)] sm:text-[25px]">
            WEEKLY
          </span>
        </div>

        <span className="self-center rounded-full bg-black/45 px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.08em] text-[#FCFCFC]/90 uppercase backdrop-blur-sm">
          50 songs
        </span>
      </div>
    </div>
  );
}

function ReleaseRadarCover({
  coverUrl,
  artwork,
  title,
  onImageError,
}: {
  coverUrl?: string;
  artwork: CuratedMixCard['artwork'];
  title: string;
  onImageError?: () => void;
}) {
  return (
    <div className="pointer-events-none relative h-full w-full overflow-hidden bg-[#12090d]">
      {coverUrl ? (
        <img
          src={coverUrl}
          alt={title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={onImageError}
          className="h-full w-full object-cover object-top grayscale contrast-125 brightness-90 transition-transform duration-300 group-hover:scale-[1.04]"
        />
      ) : (
        <div className="h-full w-full grayscale">
          <Artwork
            artwork={artwork}
            alt={title}
            sizeClass="w-full h-full"
            roundedClass="rounded-none"
          />
        </div>
      )}

      {/* Subtle crimson/rose top-edge ambient sheen + bottom contrast scrim */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 80% 10%, rgba(208,24,64,0.28) 0%, transparent 55%), linear-gradient(180deg, rgba(0,0,0,0.12) 0%, rgba(0,0,0,0.22) 52%, rgba(16,6,11,0.92) 100%)',
        }}
        aria-hidden="true"
      />

      <span
        className="pointer-events-none absolute top-2.5 left-2.5 flex h-5.5 w-5.5 items-center justify-center rounded-full bg-white/95 shadow-md"
        aria-hidden="true"
      >
        <VesperGlyph color="#18070d" size={11} />
      </span>

      {/* Vesper crimson-rose slanted two-tier "Release Radar" editorial banner */}
      <div className="pointer-events-none absolute inset-x-0 bottom-3.5 flex flex-col items-start">
        <span
          className="ml-2.5 -skew-x-12 rounded-[2px] px-2 py-0.5 font-display text-[11px] leading-none font-extrabold tracking-[0.02em] text-[#FCFCFC] shadow-sm"
          style={{ background: 'linear-gradient(90deg, #D01840 0%, #F06078 100%)' }}
        >
          Release
        </span>
        <div
          className="mt-0.5 flex w-full items-center px-3 py-1 shadow-[0_8px_20px_rgba(208,24,64,0.45)]"
          style={{
            background: 'linear-gradient(90deg, #D01840 0%, #F06078 58%, rgba(240,96,120,0.2) 100%)',
          }}
        >
          <span className="-skew-x-8 font-display text-[22px] leading-[1.02] font-black tracking-[-0.03em] text-[#FCFCFC] drop-shadow-[0_2px_6px_rgba(0,0,0,0.35)]">
            Radar
          </span>
        </div>
      </div>
    </div>
  );
}

interface DiscoveryShelfProps {
  id: string;
  title: string;
  eyebrow?: string;
  mixes: CuratedMixCard[];
  currentTrackId: string | null;
  isPlaying: boolean;
  loadingMixId?: string | null;
  getArtistImage: (artist: string) => string | null;
  onArtistImageError: (artist: string) => void;
  onOpenMix: (mix: CuratedMixCard) => void;
  onPlayMix: (mix: CuratedMixCard) => void;
  onOpenArtist?: (artistName: string) => void;
}

export function MadeForShelf({
  id,
  title,
  eyebrow,
  mixes,
  currentTrackId,
  isPlaying,
  loadingMixId,
  getArtistImage,
  onArtistImageError,
  onOpenMix,
  onPlayMix,
  onOpenArtist,
}: DiscoveryShelfProps) {
  const [expanded, setExpanded] = useState(false);
  const railRef = useRef<HTMLDivElement>(null);

  if (mixes.length === 0) return null;

  return (
    <section aria-labelledby={id}>
      <ShelfHeader
        id={id}
        eyebrow={eyebrow}
        title={title}
        expanded={expanded}
        onToggleExpand={() => setExpanded((e) => !e)}
        onScrollLeft={() => railRef.current?.scrollBy({ left: -420, behavior: 'smooth' })}
        onScrollRight={() => railRef.current?.scrollBy({ left: 420, behavior: 'smooth' })}
      />

      <div
        ref={railRef}
        className={
          expanded
            ? 'grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4'
            : 'no-scrollbar flex gap-4 overflow-x-auto pb-1'
        }
      >
        {mixes.map((mix) => {
          const active =
            isPlaying &&
            Boolean(currentTrackId) &&
            mix.tracks.some((t) => t.id === currentTrackId);
          const loading = loadingMixId === mix.id;
          const leadArtistImg = mix.seedArtists[0] ? getArtistImage(mix.seedArtists[0]) : null;
          const coverSrc = leadArtistImg ?? mix.coverUrl ?? undefined;
          const resolvedMix =
            coverSrc && coverSrc !== mix.coverUrl ? { ...mix, coverUrl: coverSrc } : mix;
          const isDailySix = mix.kind === 'daily-mix' && mix.shortNumber === '06';

          return (
            <div
              key={mix.id}
              className={`group flex min-w-0 flex-col rounded-xl p-2 transition-colors hover:bg-white/[0.04] ${
                expanded ? 'w-full' : 'w-[170px] shrink-0 sm:w-[176px]'
              }`}
            >
              <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#121218] shadow-[0_12px_28px_-14px_rgba(0,0,0,0.85)] ring-1 ring-white/[0.06]">
                <button
                  type="button"
                  onClick={() => onOpenMix(resolvedMix)}
                  aria-label={`Open ${mix.title}`}
                  className="absolute inset-0 z-10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                />

                {mix.kind === 'discover-weekly' ? (
                  <DiscoverWeeklyCover coverUrl={mix.coverUrl} />
                ) : mix.kind === 'release-radar' ? (
                  <ReleaseRadarCover
                    coverUrl={coverSrc}
                    artwork={mix.artwork}
                    title={mix.title}
                    onImageError={() => {
                      if (mix.seedArtists[0] && coverSrc === leadArtistImg) {
                        onArtistImageError(mix.seedArtists[0]);
                      }
                    }}
                  />
                ) : (
                  <div className="pointer-events-none relative h-full w-full">
                    {coverSrc ? (
                      <img
                        src={coverSrc}
                        alt={mix.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() => {
                          if (mix.seedArtists[0] && coverSrc === leadArtistImg) {
                            onArtistImageError(mix.seedArtists[0]);
                          }
                        }}
                        className={`h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.04] ${
                          isDailySix ? 'grayscale contrast-115 brightness-95' : ''
                        }`}
                      />
                    ) : (
                      <Artwork
                        artwork={mix.artwork}
                        alt={mix.title}
                        sizeClass="w-full h-full"
                        roundedClass="rounded-none"
                      />
                    )}
                    <div
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 via-black/35 to-transparent"
                      aria-hidden="true"
                    />
                    <span
                      className="pointer-events-none absolute top-2.5 left-2.5 flex h-5.5 w-5.5 items-center justify-center rounded-full shadow-md"
                      style={{ backgroundColor: mix.accentColor }}
                      aria-hidden="true"
                    >
                      <VesperGlyph color={mix.accentTextColor} size={11} />
                    </span>

                    {/* Signature Daily Mix bottom pill bar */}
                    <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex items-end justify-between gap-1.5">
                      <span
                        className="truncate rounded-[4px] px-2 py-0.5 text-[11px] font-bold tracking-[0.01em] shadow-sm"
                        style={{
                          backgroundColor: mix.accentColor,
                          color: mix.accentTextColor,
                        }}
                      >
                        Daily Mix
                      </span>
                      <span
                        className="rounded-[4px] px-2 py-0 font-display text-[22px] leading-[1.08] font-black tracking-[-0.04em] tabular-nums shadow-sm"
                        style={{
                          backgroundColor: mix.accentColor,
                          color: mix.accentTextColor,
                        }}
                      >
                        {mix.shortNumber}
                      </span>
                    </div>
                  </div>
                )}

                <FloatingPlayButton
                  active={active}
                  loading={loading}
                  label={active ? `Pause ${mix.title}` : `Play ${mix.title}`}
                  onClick={() => onPlayMix(mix)}
                />
              </div>

              <button
                type="button"
                onClick={() => onOpenMix(resolvedMix)}
                className="mt-2.5 truncate text-left font-display text-[14.5px] font-bold text-[#FCFCFC] transition-colors hover:text-[#F06078]"
              >
                {mix.title}
              </button>
              <ClickableMixCaption mix={resolvedMix} onOpenMix={onOpenMix} onOpenArtist={onOpenArtist} />
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function RecommendedStationsShelf({
  id,
  title,
  eyebrow,
  mixes,
  currentTrackId,
  isPlaying,
  loadingMixId,
  getArtistImage,
  onArtistImageError,
  onOpenMix,
  onPlayMix,
  onOpenArtist,
}: DiscoveryShelfProps) {
  const [expanded, setExpanded] = useState(false);
  const railRef = useRef<HTMLDivElement>(null);

  if (mixes.length === 0) return null;

  return (
    <section aria-labelledby={id}>
      <ShelfHeader
        id={id}
        eyebrow={eyebrow}
        title={title}
        expanded={expanded}
        onToggleExpand={() => setExpanded((e) => !e)}
        onScrollLeft={() => railRef.current?.scrollBy({ left: -420, behavior: 'smooth' })}
        onScrollRight={() => railRef.current?.scrollBy({ left: 420, behavior: 'smooth' })}
      />

      <div
        ref={railRef}
        className={
          expanded
            ? 'grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6'
            : 'no-scrollbar flex gap-4 overflow-x-auto pb-1'
        }
      >
        {mixes.map((mix) => {
          const active =
            isPlaying &&
            Boolean(currentTrackId) &&
            mix.tracks.some((t) => t.id === currentTrackId);
          const loading = loadingMixId === mix.id;
          const centerArtist = mix.seedArtists[0] ?? mix.title;
          const leftArtist = mix.featuredArtists[0] ?? mix.seedArtists[1];
          const rightArtist = mix.featuredArtists[1] ?? mix.seedArtists[2];

          const centerImg = getArtistImage(centerArtist) ?? mix.coverUrl ?? null;
          const resolvedMix =
            centerImg && centerImg !== mix.coverUrl ? { ...mix, coverUrl: centerImg } : mix;
          const leftImg = leftArtist ? getArtistImage(leftArtist) : null;
          const rightImg = rightArtist ? getArtistImage(rightArtist) : null;

          const isDarkSurface = mix.accentTextColor.toLowerCase() === '#fcfcfc';

          return (
            <div
              key={mix.id}
              className={`group flex min-w-0 flex-col rounded-xl p-2 transition-colors hover:bg-white/[0.04] ${
                expanded ? 'w-full' : 'w-[174px] shrink-0 sm:w-[182px]'
              }`}
            >
              <div
                className="relative flex aspect-square w-full flex-col justify-between gap-1 overflow-hidden rounded-lg p-3 select-none ring-1 ring-white/[0.08] shadow-[0_12px_28px_-14px_rgba(0,0,0,0.75)] transition-transform duration-200 group-hover:scale-[1.015]"
                style={{
                  backgroundColor: mix.surfaceColor,
                  backgroundImage: isDarkSurface
                    ? 'radial-gradient(circle at 84% 12%, rgba(240,96,120,0.18) 0%, transparent 56%), linear-gradient(180deg, rgba(255,255,255,0.04) 0%, rgba(0,0,0,0.28) 100%)'
                    : 'radial-gradient(circle at 84% 12%, rgba(255,255,255,0.22) 0%, transparent 55%), linear-gradient(180deg, transparent 48%, rgba(0,0,0,0.14) 100%)',
                  color: mix.accentTextColor,
                }}
              >
                <button
                  type="button"
                  onClick={() => onOpenMix(resolvedMix)}
                  aria-label={`Open ${mix.title} Radio`}
                  className={`absolute inset-0 z-10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] ${
                    isDarkSurface ? 'focus-visible:outline-[#F06078]' : 'focus-visible:outline-[#09090d]'
                  }`}
                />

                <div className="pointer-events-none relative z-10 flex w-full shrink-0 items-center justify-between">
                  <VesperGlyph color={mix.accentTextColor} size={14} />
                  <span className="text-[9.5px] font-black tracking-[0.14em] uppercase opacity-90">
                    RADIO
                  </span>
                </div>

                {/* Overlapping Trio Artist Circles — proportional height so bottom title never clips */}
                <div className="pointer-events-none relative z-10 flex min-h-0 flex-1 items-center justify-center">
                  <div
                    className="-mr-4 aspect-square h-[58%] max-h-[48px] shrink-0 overflow-hidden rounded-full bg-black/25 shadow-sm transition-transform duration-300 group-hover:-translate-x-1"
                    style={{ boxShadow: `0 0 0 2px ${mix.surfaceColor}` }}
                  >
                    {leftImg ? (
                      <img
                        src={leftImg}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() => leftArtist && onArtistImageError(leftArtist)}
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center bg-black/25 text-[10px] font-bold">
                        {getArtistInitials(leftArtist || centerArtist)}
                      </span>
                    )}
                  </div>

                  <div
                    className="relative z-10 aspect-square h-[88%] max-h-[76px] shrink-0 overflow-hidden rounded-full bg-black/30 shadow-md transition-transform duration-300 group-hover:scale-[1.06]"
                    style={{ boxShadow: `0 0 0 3px ${mix.surfaceColor}` }}
                  >
                    {centerImg ? (
                      <img
                        src={centerImg}
                        alt={centerArtist}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() => onArtistImageError(centerArtist)}
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center bg-black/30 font-display text-[16px] font-extrabold">
                        {getArtistInitials(centerArtist)}
                      </span>
                    )}
                  </div>

                  <div
                    className="-ml-4 aspect-square h-[58%] max-h-[48px] shrink-0 overflow-hidden rounded-full bg-black/25 shadow-sm transition-transform duration-300 group-hover:translate-x-1"
                    style={{ boxShadow: `0 0 0 2px ${mix.surfaceColor}` }}
                  >
                    {rightImg ? (
                      <img
                        src={rightImg}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() => rightArtist && onArtistImageError(rightArtist)}
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center bg-black/25 text-[10px] font-bold">
                        {getArtistInitials(rightArtist || centerArtist)}
                      </span>
                    )}
                  </div>
                </div>

                <p className="pointer-events-none relative z-10 shrink-0 truncate pb-0.5 text-left font-display text-[15.5px] leading-[1.2] font-black tracking-[-0.025em]">
                  {mix.title}
                </p>

                <FloatingPlayButton
                  active={active}
                  loading={loading}
                  variant={isDarkSurface ? 'light' : 'dark'}
                  label={active ? `Pause ${mix.title} Radio` : `Play ${mix.title} Radio`}
                  onClick={() => onPlayMix(mix)}
                />
              </div>

              <button
                type="button"
                onClick={() => onOpenMix(resolvedMix)}
                className="mt-2.5 truncate text-left font-display text-[14px] font-bold text-[#FCFCFC] transition-colors hover:text-[#F06078]"
              >
                {mix.title} Radio
              </button>
              <ClickableMixCaption mix={resolvedMix} onOpenMix={onOpenMix} onOpenArtist={onOpenArtist} />
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function TopMixesShelf({
  id,
  title,
  eyebrow,
  mixes,
  currentTrackId,
  isPlaying,
  loadingMixId,
  getArtistImage,
  onArtistImageError,
  onOpenMix,
  onPlayMix,
  onOpenArtist,
}: DiscoveryShelfProps) {
  const [expanded, setExpanded] = useState(false);
  const railRef = useRef<HTMLDivElement>(null);

  if (mixes.length === 0) return null;

  return (
    <section aria-labelledby={id}>
      <ShelfHeader
        id={id}
        eyebrow={eyebrow}
        title={title}
        expanded={expanded}
        onToggleExpand={() => setExpanded((e) => !e)}
        onScrollLeft={() => railRef.current?.scrollBy({ left: -420, behavior: 'smooth' })}
        onScrollRight={() => railRef.current?.scrollBy({ left: 420, behavior: 'smooth' })}
      />

      <div
        ref={railRef}
        className={
          expanded
            ? 'grid grid-cols-2 gap-4 sm:grid-cols-3'
            : 'no-scrollbar flex gap-4 overflow-x-auto pb-1'
        }
      >
        {mixes.map((mix) => {
          const active =
            isPlaying &&
            Boolean(currentTrackId) &&
            mix.tracks.some((t) => t.id === currentTrackId);
          const loading = loadingMixId === mix.id;
          const seedArtistImg = mix.seedArtists[0] ? getArtistImage(mix.seedArtists[0]) : null;
          const coverSrc = seedArtistImg ?? mix.coverUrl ?? undefined;
          const resolvedMix =
            coverSrc && coverSrc !== mix.coverUrl ? { ...mix, coverUrl: coverSrc } : mix;

          return (
            <div
              key={mix.id}
              className={`group flex min-w-0 flex-col rounded-xl p-2 transition-colors hover:bg-white/[0.04] ${
                expanded ? 'w-full' : 'w-[170px] shrink-0 sm:w-[176px]'
              }`}
            >
              <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#121218] shadow-[0_12px_28px_-14px_rgba(0,0,0,0.85)] ring-1 ring-white/[0.06]">
                <button
                  type="button"
                  onClick={() => onOpenMix(resolvedMix)}
                  aria-label={`Open ${mix.title}`}
                  className="absolute inset-0 z-10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                />

                {coverSrc ? (
                  <img
                    src={coverSrc}
                    alt={mix.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() => {
                      if (mix.seedArtists[0] && coverSrc === seedArtistImg) {
                        onArtistImageError(mix.seedArtists[0]);
                      }
                    }}
                    className="pointer-events-none h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.04]"
                  />
                ) : (
                  <div className="pointer-events-none h-full w-full">
                    <Artwork
                      artwork={mix.artwork}
                      alt={mix.title}
                      sizeClass="w-full h-full"
                      roundedClass="rounded-none"
                    />
                  </div>
                )}

                <div
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 via-black/25 to-transparent"
                  aria-hidden="true"
                />

                <span
                  className="pointer-events-none absolute top-2.5 left-2.5 flex h-5 w-5 items-center justify-center rounded-full shadow-sm"
                  style={{ backgroundColor: mix.accentColor }}
                  aria-hidden="true"
                >
                  <VesperGlyph color={mix.accentTextColor} size={10} />
                </span>

                {/* Signature Top Mix bottom color-accented strip */}
                <div className="pointer-events-none absolute inset-x-0 bottom-3 flex items-stretch">
                  <span
                    className="w-1.5 shrink-0"
                    style={{ backgroundColor: mix.accentColor }}
                    aria-hidden="true"
                  />
                  <span
                    className="truncate py-1 pr-3 pl-2 font-display text-[13.5px] leading-tight font-extrabold tracking-[-0.02em] shadow-sm"
                    style={{
                      backgroundColor: mix.accentColor,
                      color: mix.accentTextColor,
                    }}
                  >
                    {mix.title}
                  </span>
                </div>

                <FloatingPlayButton
                  active={active}
                  loading={loading}
                  label={active ? `Pause ${mix.title}` : `Play ${mix.title}`}
                  onClick={() => onPlayMix(mix)}
                />
              </div>

              <button
                type="button"
                onClick={() => onOpenMix(resolvedMix)}
                className="mt-2.5 truncate text-left font-display text-[14.5px] font-bold text-[#FCFCFC] transition-colors hover:text-[#F06078]"
              >
                {mix.title}
              </button>
              <ClickableMixCaption mix={resolvedMix} onOpenMix={onOpenMix} onOpenArtist={onOpenArtist} />
            </div>
          );
        })}
      </div>
    </section>
  );
}
