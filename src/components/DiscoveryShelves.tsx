import { useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Crown, Globe, Loader2, LogIn, Pause, Play, Plus, RefreshCw } from 'lucide-react';
import type { CuratedMixCard, MoreLikeArtistShelf } from '../utils/discoveryEngine';
import type { Track } from '../types/music';
import {
  extractCommunityGenres,
  formatCommunityCreatorLabel,
  formatCommunityFreshness,
  isOfficialOwnerCommunityDoc,
  publicPlaylistDocToPlaylist,
  rankCommunityPlaylistsForTaste,
  type CommunityTasteSignal,
  type PublicPlaylistDoc,
} from '../utils/communityPlaylist';
import { Artwork } from './Artwork';
import { ResilientCoverImg } from './ResilientCoverImg';
import { UserAvatar } from './UserAvatar';
import { isCollectionActivelyPlaying } from '../utils/recentPlaylists';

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
  showControls = true,
  action,
}: {
  id: string;
  eyebrow?: string;
  title: string;
  expanded: boolean;
  onToggleExpand: () => void;
  onScrollLeft: () => void;
  onScrollRight: () => void;
  showControls?: boolean;
  action?: ReactNode;
}) {
  return (
    <div className="mb-2.5 flex items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-0.5 truncate text-[11px] font-medium text-[#8a8a98]">{eyebrow}</p>
        )}
        <h2
          id={id}
          className="font-display text-[19px] leading-[1.15] font-bold tracking-[-0.02em] text-[#FCFCFC]"
        >
          {title}
        </h2>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {action}
        {showControls && (
          <>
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
          </>
        )}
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
      className={`absolute top-2 right-2 z-20 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-all duration-150 md:top-auto md:right-2.5 md:bottom-2.5 md:h-9 md:w-9 ${colorClasses} ${
        active || loading
          ? 'translate-y-0 opacity-100'
          : 'translate-y-0 opacity-90 md:translate-y-1.5 md:opacity-0 md:group-hover:translate-y-0 md:group-hover:opacity-100 focus-visible:opacity-100'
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
        <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-35" aria-hidden="true">
          <ResilientCoverImg
            src={coverUrl}
            alt=""
            decorative
            targetPx={500}
            className="h-full w-full scale-110 object-cover blur-[2px] saturate-125"
          />
        </div>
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

      <div className="relative z-10 flex h-full w-full flex-col justify-between p-4">
        <div className="flex items-center justify-between">
          <VesperGlyph color="rgba(255,255,255,0.72)" size={14} />
          <span className="font-mono text-[10px] font-medium tracking-[0.06em] text-white/65 tabular-nums">
            50
          </span>
        </div>

        <div className="flex flex-col items-start justify-end text-left leading-[0.94] select-none">
          <span className="mb-1 text-[9.5px] font-semibold tracking-[0.16em] text-[#ff9eb0] uppercase">
            Weekly Mix
          </span>
          <span className="font-display text-[22px] font-extrabold tracking-[-0.035em] text-[#FCFCFC] drop-shadow-[0_4px_16px_rgba(0,0,0,0.55)]">
            Discover
          </span>
          <span className="font-display text-[22px] font-extrabold tracking-[-0.035em] text-[#FCFCFC]/92 drop-shadow-[0_4px_16px_rgba(0,0,0,0.55)]">
            Weekly
          </span>
        </div>
      </div>
    </div>
  );
}

function ReleaseRadarCover({
  coverUrl,
  fallbackCoverUrl,
  artwork,
  title,
  onImageError,
}: {
  coverUrl?: string;
  fallbackCoverUrl?: string;
  artwork: CuratedMixCard['artwork'];
  title: string;
  onImageError?: () => void;
}) {
  const fallbackSleeve = (
    <div className="h-full w-full grayscale">
      <Artwork
        artwork={{ ...artwork, imageUrl: undefined }}
        alt={title}
        sizeClass="w-full h-full"
        roundedClass="rounded-none"
      />
    </div>
  );

  return (
    <div className="pointer-events-none relative h-full w-full overflow-hidden bg-[#12090d]">
      {coverUrl || fallbackCoverUrl ? (
        <ResilientCoverImg
          src={coverUrl}
          fallbackSrc={fallbackCoverUrl}
          alt={title}
          targetPx={500}
          onAllFailed={onImageError}
          fallback={fallbackSleeve}
          className="h-full w-full object-cover object-top grayscale contrast-125 brightness-90 transition-transform duration-300 group-hover:scale-[1.04]"
        />
      ) : (
        fallbackSleeve
      )}

      {/* Subtle crimson/rose top-edge ambient sheen + bottom contrast scrim */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 80% 10%, rgba(208,24,64,0.22) 0%, transparent 55%), linear-gradient(180deg, rgba(0,0,0,0.12) 0%, rgba(0,0,0,0.2) 48%, rgba(10,5,8,0.92) 100%)',
        }}
        aria-hidden="true"
      />

      <span className="pointer-events-none absolute top-3 left-3 opacity-75" aria-hidden="true">
        <VesperGlyph color="#FCFCFC" size={13} />
      </span>

      <div className="pointer-events-none absolute inset-x-3.5 bottom-3.5 flex flex-col items-start">
        <span className="mb-1 text-[9.5px] font-semibold tracking-[0.16em] text-[#F06078] uppercase">
          New Releases
        </span>
        <span className="font-display text-[21px] leading-[1.02] font-extrabold tracking-[-0.03em] text-[#FCFCFC]">
          Release Radar
        </span>
      </div>
      <span
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[2.5px]"
        style={{ background: 'linear-gradient(90deg, #D01840 0%, #F06078 65%, transparent 100%)' }}
        aria-hidden="true"
      />
    </div>
  );
}

interface DiscoveryShelfProps {
  id: string;
  title: string;
  eyebrow?: string;
  mixes: CuratedMixCard[];
  currentTrackId: string | null;
  activeCollectionKey?: string | null;
  isPlaying: boolean;
  loadingMixId?: string | null;
  getArtistImage: (artist: string) => string | null;
  onArtistImageError: (artist: string, failedUrl?: string) => void;
  onOpenMix: (mix: CuratedMixCard) => void;
  onPlayMix: (mix: CuratedMixCard) => void;
  onOpenArtist?: (artistName: string) => void;
}

export function MadeForShelf({
  id,
  title,
  eyebrow,
  mixes,
  activeCollectionKey = null,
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
            ? 'grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6'
            : 'no-scrollbar vesper-rail-fade -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 sm:pr-6'
        }
      >
        {mixes.map((mix, idx) => {
          const active = isCollectionActivelyPlaying({
            collectionKind: 'mix',
            collectionId: mix.id,
            activeCollectionKey,
            isPlaying,
          });
          const loading = loadingMixId === mix.id;
          const leadArtistImg = mix.seedArtists[0] ? getArtistImage(mix.seedArtists[0]) : null;
          const coverSrc =
            mix.kind === 'release-radar'
              ? leadArtistImg ?? mix.coverUrl ?? undefined
              : mix.coverUrl ?? leadArtistImg ?? undefined;
          const fallbackCoverSrc =
            mix.kind === 'release-radar'
              ? leadArtistImg && mix.coverUrl && mix.coverUrl !== leadArtistImg
                ? mix.coverUrl
                : undefined
              : mix.coverUrl && leadArtistImg && leadArtistImg !== mix.coverUrl
              ? leadArtistImg
              : undefined;
          const resolvedMix =
            coverSrc && coverSrc !== mix.coverUrl ? { ...mix, coverUrl: coverSrc } : mix;
          const isDailySix = mix.kind === 'daily-mix' && mix.shortNumber === '06';
          const dailyFallbackSleeve = (
            <Artwork
              artwork={{ ...mix.artwork, imageUrl: undefined }}
              alt={mix.title}
              sizeClass="w-full h-full"
              roundedClass="rounded-none"
            />
          );

          return (
            <div
              key={mix.id}
              className={`group flex min-w-0 flex-col transition-transform duration-200 ${
                expanded ? 'w-full' : 'w-[144px] shrink-0 sm:w-[160px]'
              }`}
            >
              <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-[#121218] shadow-[0_14px_30px_-16px_rgba(0,0,0,0.85)]">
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
                    fallbackCoverUrl={fallbackCoverSrc}
                    artwork={mix.artwork}
                    title={mix.title}
                    onImageError={() => {
                      if (mix.seedArtists[0] && coverSrc === leadArtistImg) {
                        onArtistImageError(mix.seedArtists[0], coverSrc);
                      }
                    }}
                  />
                ) : (
                  <div className="pointer-events-none relative h-full w-full">
                    {coverSrc || fallbackCoverSrc ? (
                      <ResilientCoverImg
                        src={coverSrc}
                        fallbackSrc={fallbackCoverSrc}
                        alt={mix.title}
                        targetPx={500}
                        priority={idx < 7}
                        onAllFailed={() => {
                          if (mix.seedArtists[0] && coverSrc === leadArtistImg) {
                            onArtistImageError(mix.seedArtists[0], coverSrc);
                          }
                        }}
                        fallback={dailyFallbackSleeve}
                        className={`h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.04] ${
                          isDailySix ? 'grayscale contrast-115 brightness-95' : ''
                        }`}
                      />
                    ) : (
                      dailyFallbackSleeve
                    )}
                    <div
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/88 via-black/28 to-black/10"
                      aria-hidden="true"
                    />
                    <span
                      className="pointer-events-none absolute top-3 left-3 opacity-70"
                      aria-hidden="true"
                    >
                      <VesperGlyph color="#FCFCFC" size={12} />
                    </span>

                    {/* Bold Daily Mix bottom strip + high-contrast numeric tile */}
                    {(() => {
                      const hex = mix.accentColor.replace('#', '');
                      const r = parseInt(hex.slice(0, 2), 16) || 0;
                      const g = parseInt(hex.slice(2, 4), 16) || 0;
                      const b = parseInt(hex.slice(4, 6), 16) || 0;
                      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
                      const badgeInk = lum < 0.52 ? '#FCFCFC' : '#09090d';
                      return (
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-stretch justify-between">
                          <span
                            className="mb-2.5 ml-2.5 inline-flex items-center px-1.5 py-0.5 font-display text-[11px] leading-none font-extrabold tracking-[-0.01em] shadow-sm"
                            style={{ backgroundColor: mix.accentColor, color: badgeInk }}
                          >
                            Daily Mix
                          </span>
                          <span
                            className="flex min-w-[38px] items-center justify-center px-2 py-1 font-display text-[20px] leading-none font-black tracking-[-0.04em] tabular-nums"
                            style={{ backgroundColor: mix.accentColor, color: badgeInk }}
                          >
                            {mix.shortNumber}
                          </span>
                        </div>
                      );
                    })()}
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
                className="mt-2 truncate text-left font-display text-[13.5px] font-bold text-[#FCFCFC] transition-colors hover:text-[#F06078]"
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
  activeCollectionKey = null,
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
            ? 'grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6'
            : 'no-scrollbar vesper-rail-fade -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 sm:pr-6'
        }
      >
        {mixes.map((mix) => {
          const active = isCollectionActivelyPlaying({
            collectionKind: 'mix',
            collectionId: mix.id,
            activeCollectionKey,
            isPlaying,
          });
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
              className={`group flex min-w-0 flex-col ${
                expanded ? 'w-full' : 'w-[144px] shrink-0 sm:w-[160px]'
              }`}
            >
              <div
                className="relative flex aspect-square w-full flex-col justify-between gap-1 overflow-hidden rounded-xl p-3.5 select-none shadow-[0_14px_30px_-16px_rgba(0,0,0,0.8)] transition-transform duration-200 group-hover:scale-[1.015]"
                style={{
                  backgroundColor: mix.surfaceColor,
                  backgroundImage: isDarkSurface
                    ? 'radial-gradient(circle at 82% 14%, rgba(240,96,120,0.2) 0%, transparent 56%), linear-gradient(180deg, rgba(255,255,255,0.03) 0%, rgba(0,0,0,0.36) 100%)'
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
                  <VesperGlyph color="rgba(255,255,255,0.68)" size={13} />
                  <span className="text-[9.5px] font-semibold tracking-[0.16em] uppercase opacity-70">
                    Radio
                  </span>
                </div>

                {/* Overlapping Trio Artist Circles — balanced proportions above bottom title & play button */}
                <div className="pointer-events-none relative z-10 flex min-h-0 flex-1 items-center justify-center pb-1">
                  <div
                    className="-mr-3.5 aspect-square h-[52%] max-h-[42px] shrink-0 overflow-hidden rounded-full bg-black/25 shadow-sm transition-transform duration-300 group-hover:-translate-x-1"
                    style={{ boxShadow: `0 0 0 2px ${mix.surfaceColor}` }}
                  >
                    {leftImg ? (
                      <ResilientCoverImg
                        src={leftImg}
                        alt=""
                        decorative
                        targetPx={250}
                        onAllFailed={() => leftArtist && onArtistImageError(leftArtist, leftImg)}
                        fallback={
                          <span className="flex h-full w-full items-center justify-center bg-black/25 text-[10px] font-bold">
                            {getArtistInitials(leftArtist || centerArtist)}
                          </span>
                        }
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center bg-black/25 text-[10px] font-bold">
                        {getArtistInitials(leftArtist || centerArtist)}
                      </span>
                    )}
                  </div>

                  <div
                    className="relative z-10 aspect-square h-[78%] max-h-[68px] shrink-0 overflow-hidden rounded-full bg-black/30 shadow-md transition-transform duration-300 group-hover:scale-[1.05]"
                    style={{ boxShadow: `0 0 0 3px ${mix.surfaceColor}` }}
                  >
                    {centerImg ? (
                      <ResilientCoverImg
                        src={centerImg}
                        fallbackSrc={mix.coverUrl && mix.coverUrl !== centerImg ? mix.coverUrl : undefined}
                        alt={centerArtist}
                        targetPx={250}
                        onAllFailed={() => onArtistImageError(centerArtist, centerImg)}
                        fallback={
                          <span className="flex h-full w-full items-center justify-center bg-black/30 font-display text-[16px] font-extrabold">
                            {getArtistInitials(centerArtist)}
                          </span>
                        }
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center bg-black/30 font-display text-[16px] font-extrabold">
                        {getArtistInitials(centerArtist)}
                      </span>
                    )}
                  </div>

                  <div
                    className="-ml-3.5 aspect-square h-[52%] max-h-[42px] shrink-0 overflow-hidden rounded-full bg-black/25 shadow-sm transition-transform duration-300 group-hover:translate-x-1"
                    style={{ boxShadow: `0 0 0 2px ${mix.surfaceColor}` }}
                  >
                    {rightImg ? (
                      <ResilientCoverImg
                        src={rightImg}
                        alt=""
                        decorative
                        targetPx={250}
                        onAllFailed={() => rightArtist && onArtistImageError(rightArtist, rightImg)}
                        fallback={
                          <span className="flex h-full w-full items-center justify-center bg-black/25 text-[10px] font-bold">
                            {getArtistInitials(rightArtist || centerArtist)}
                          </span>
                        }
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center bg-black/25 text-[10px] font-bold">
                        {getArtistInitials(rightArtist || centerArtist)}
                      </span>
                    )}
                  </div>
                </div>

                <p className="pointer-events-none relative z-10 shrink-0 truncate pr-9 pb-0.5 text-left font-display text-[15px] leading-[1.2] font-black tracking-[-0.025em]">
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
                className="mt-2 truncate text-left font-display text-[13.5px] font-bold text-[#FCFCFC] transition-colors hover:text-[#F06078]"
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
  activeCollectionKey = null,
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
            ? 'grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6'
            : 'no-scrollbar vesper-rail-fade -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 sm:pr-6'
        }
      >
        {mixes.map((mix) => {
          const active = isCollectionActivelyPlaying({
            collectionKind: 'mix',
            collectionId: mix.id,
            activeCollectionKey,
            isPlaying,
          });
          const loading = loadingMixId === mix.id;
          const seedArtistImg = mix.seedArtists[0] ? getArtistImage(mix.seedArtists[0]) : null;
          const coverSrc = mix.coverUrl ?? seedArtistImg ?? undefined;
          const resolvedMix =
            coverSrc && coverSrc !== mix.coverUrl ? { ...mix, coverUrl: coverSrc } : mix;

          return (
            <div
              key={mix.id}
              className={`group flex min-w-0 flex-col ${
                expanded ? 'w-full' : 'w-[144px] shrink-0 sm:w-[160px]'
              }`}
            >
              <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-[#121218] shadow-[0_14px_30px_-16px_rgba(0,0,0,0.85)]">
                <button
                  type="button"
                  onClick={() => onOpenMix(resolvedMix)}
                  aria-label={`Open ${mix.title}`}
                  className="absolute inset-0 z-10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                />

                {coverSrc ? (
                  <ResilientCoverImg
                    src={coverSrc}
                    fallbackSrc={
                      seedArtistImg && mix.coverUrl && mix.coverUrl !== seedArtistImg
                        ? mix.coverUrl
                        : undefined
                    }
                    alt={mix.title}
                    targetPx={500}
                    onAllFailed={() => {
                      if (mix.seedArtists[0] && coverSrc === seedArtistImg) {
                        onArtistImageError(mix.seedArtists[0], coverSrc);
                      }
                    }}
                    fallback={
                      <div className="pointer-events-none h-full w-full">
                        <Artwork
                          artwork={{ ...mix.artwork, imageUrl: undefined }}
                          alt={mix.title}
                          sizeClass="w-full h-full"
                          roundedClass="rounded-none"
                        />
                      </div>
                    }
                    className="pointer-events-none h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.04]"
                  />
                ) : (
                  <div className="pointer-events-none h-full w-full">
                    <Artwork
                      artwork={{ ...mix.artwork, imageUrl: undefined }}
                      alt={mix.title}
                      sizeClass="w-full h-full"
                      roundedClass="rounded-none"
                    />
                  </div>
                )}

                <div
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/88 via-black/26 to-black/8"
                  aria-hidden="true"
                />

                <span
                  className="pointer-events-none absolute top-3 left-3 opacity-70"
                  aria-hidden="true"
                >
                  <VesperGlyph color="#FCFCFC" size={12} />
                </span>

                {/* High-contrast white label ribbon with colored edge bar */}
                <div className="pointer-events-none absolute inset-x-0 bottom-3 flex flex-col">
                  <div className="flex items-stretch bg-[#FCFCFC]/95 shadow-[0_6px_18px_-6px_rgba(0,0,0,0.75)]">
                    <span
                      className="w-1.5 shrink-0"
                      style={{ backgroundColor: mix.accentColor }}
                      aria-hidden="true"
                    />
                    <span className="truncate px-2.5 py-1.5 font-display text-[13.5px] leading-tight font-extrabold tracking-[-0.02em] text-[#09090d]">
                      {mix.title}
                    </span>
                  </div>
                  <span
                    className="h-[3px] w-full"
                    style={{ backgroundColor: mix.accentColor }}
                    aria-hidden="true"
                  />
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
                className="mt-2 truncate text-left font-display text-[13.5px] font-bold text-[#FCFCFC] transition-colors hover:text-[#F06078]"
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

interface MoreLikeArtistShelfProps {
  shelf: MoreLikeArtistShelf;
  currentTrackId: string | null;
  activeCollectionKey?: string | null;
  isPlaying: boolean;
  loadingMixId?: string | null;
  getArtistImage: (artist: string) => string | null;
  onArtistImageError: (artist: string, failedUrl?: string) => void;
  onOpenMix: (mix: CuratedMixCard) => void;
  onPlayMix: (mix: CuratedMixCard) => void;
  onPlayTrack: (track: Track, contextTracks: Track[], contextLabel: string) => void;
  onTogglePlay: () => void;
  onOpenArtist: (artistName: string) => void;
}

export function MoreLikeArtistShelfSection({
  shelf,
  currentTrackId,
  activeCollectionKey = null,
  isPlaying,
  loadingMixId,
  getArtistImage,
  onArtistImageError,
  onOpenMix,
  onPlayMix,
  onPlayTrack,
  onTogglePlay,
  onOpenArtist,
}: MoreLikeArtistShelfProps) {
  const [expanded, setExpanded] = useState(false);
  const railRef = useRef<HTMLDivElement>(null);

  if (!shelf.items || shelf.items.length === 0) return null;

  const seedAvatar = getArtistImage(shelf.artistName) ?? shelf.radioMix.coverUrl ?? null;
  const headingId = `heading-${shelf.id}`;

  return (
    <section aria-labelledby={headingId}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <button
          type="button"
          onClick={() => onOpenArtist(shelf.artistName)}
          className="group flex min-w-0 items-center gap-3 text-left focus-visible:outline-offset-4"
        >
          <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-full bg-[#16161d] ring-1 ring-white/[0.1] shadow-[0_8px_20px_-8px_rgba(0,0,0,0.85)]">
            {seedAvatar ? (
              <ResilientCoverImg
                src={seedAvatar}
                alt={shelf.artistName}
                targetPx={140}
                onAllFailed={() => onArtistImageError(shelf.artistName, seedAvatar)}
                className="h-full w-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
                fallback={
                  <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#4a1224] to-[#160b10] font-display text-[13px] font-bold text-[#FCFCFC]">
                    {getArtistInitials(shelf.artistName)}
                  </span>
                }
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#4a1224] to-[#160b10] font-display text-[13px] font-bold text-[#FCFCFC]">
                {getArtistInitials(shelf.artistName)}
              </span>
            )}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[11px] font-medium text-[#8a8a98]">More like</span>
            <h2
              id={headingId}
              className="truncate font-display text-[20px] leading-[1.12] font-bold tracking-[-0.025em] text-[#FCFCFC] transition-colors group-hover:text-[#F06078]"
            >
              {shelf.artistName}
            </h2>
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => onPlayMix(shelf.radioMix)}
            aria-label={`Play ${shelf.artistName} vibe radio`}
            className="hidden items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 text-[11.5px] font-semibold text-[#d4d4de] transition-colors hover:bg-[#D01840] hover:text-[#FCFCFC] sm:inline-flex whitespace-nowrap"
          >
            <Play className="h-3 w-3 fill-current" aria-hidden="true" />
            <span>Play vibe</span>
          </button>
          {!expanded && (
            <div className="hidden items-center gap-0.5 sm:flex">
              <button
                type="button"
                onClick={() => railRef.current?.scrollBy({ left: -420, behavior: 'smooth' })}
                aria-label={`Scroll More like ${shelf.artistName} left`}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#8a8a98] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => railRef.current?.scrollBy({ left: 420, behavior: 'smooth' })}
                aria-label={`Scroll More like ${shelf.artistName} right`}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#8a8a98] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="text-[12.5px] font-semibold text-[#9a9aa8] transition-colors hover:text-[#FCFCFC] hover:underline whitespace-nowrap"
          >
            {expanded ? 'Show less' : 'Show all'}
          </button>
        </div>
      </div>

      <div
        ref={railRef}
        className={
          expanded
            ? 'grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6'
            : 'no-scrollbar vesper-rail-fade -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 sm:pr-6'
        }
      >
        {shelf.items.map((item) => {
          const widthClass = expanded ? 'w-full' : 'w-[144px] shrink-0 sm:w-[160px]';

          if (item.kind === 'track') {
            const isCurrent = currentTrackId === item.track.id;
            const active = isCurrent && isPlaying;
            return (
              <div key={item.id} className={`group flex min-w-0 flex-col ${widthClass}`}>
                <div className="relative aspect-square w-full overflow-hidden rounded-xl bg-[#121218] shadow-[0_14px_30px_-16px_rgba(0,0,0,0.85)]">
                  <button
                    type="button"
                    onClick={() =>
                      isCurrent
                        ? onTogglePlay()
                        : onPlayTrack(item.track, shelf.allTracks, `More like ${shelf.artistName}`)
                    }
                    aria-label={active ? `Pause ${item.title}` : `Play ${item.title}`}
                    className="absolute inset-0 z-10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                  />
                  <Artwork
                    artwork={item.track.artwork}
                    alt={item.title}
                    sizeClass="h-full w-full"
                    roundedClass="rounded-none"
                    targetPx={360}
                    className="pointer-events-none transition-transform duration-300 group-hover:scale-[1.04]"
                  />
                  <FloatingPlayButton
                    active={active}
                    loading={false}
                    label={active ? `Pause ${item.title}` : `Play ${item.title}`}
                    onClick={() =>
                      isCurrent
                        ? onTogglePlay()
                        : onPlayTrack(item.track, shelf.allTracks, `More like ${shelf.artistName}`)
                    }
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    isCurrent
                      ? onTogglePlay()
                      : onPlayTrack(item.track, shelf.allTracks, `More like ${shelf.artistName}`)
                  }
                  className={`mt-2 truncate text-left font-display text-[13.5px] font-bold transition-colors hover:text-[#F06078] ${
                    isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                  }`}
                >
                  {item.title}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenArtist(item.subtitle.split(/,|&|\bfeat\.?\b/i)[0]?.trim() || item.subtitle)}
                  className="mt-1 truncate text-left text-[12px] text-[#8d8d9b] transition-colors hover:text-[#FCFCFC] hover:underline"
                >
                  {item.subtitle}
                </button>
              </div>
            );
          }

          if (item.kind === 'radio') {
            const mix = item.mix;
            const active = isCollectionActivelyPlaying({
              collectionKind: 'mix',
              collectionId: mix.id,
              activeCollectionKey,
              isPlaying,
            });
            const loading = loadingMixId === mix.id;
            const centerArtist = mix.seedArtists[0] ?? shelf.artistName;
            const leftArtist = mix.featuredArtists[0] ?? mix.seedArtists[1];
            const rightArtist = mix.featuredArtists[1] ?? mix.seedArtists[2];
            const centerImg = getArtistImage(centerArtist) ?? mix.coverUrl ?? null;
            const leftImg = leftArtist ? getArtistImage(leftArtist) : null;
            const rightImg = rightArtist ? getArtistImage(rightArtist) : null;
            const resolvedMix = centerImg && centerImg !== mix.coverUrl ? { ...mix, coverUrl: centerImg } : mix;

            return (
              <div key={item.id} className={`group flex min-w-0 flex-col ${widthClass}`}>
                <div
                  className="relative flex aspect-square w-full flex-col justify-between gap-1 overflow-hidden rounded-xl p-3.5 select-none shadow-[0_14px_30px_-16px_rgba(0,0,0,0.85)] transition-transform duration-200 group-hover:scale-[1.015]"
                  style={{
                    backgroundColor: mix.surfaceColor,
                    backgroundImage:
                      'radial-gradient(circle at 82% 14%, rgba(240,96,120,0.22) 0%, transparent 56%), linear-gradient(180deg, rgba(255,255,255,0.03) 0%, rgba(0,0,0,0.38) 100%)',
                    color: '#FCFCFC',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onOpenMix(resolvedMix)}
                    aria-label={`Open ${item.title}`}
                    className="absolute inset-0 z-10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                  />
                  <div className="pointer-events-none relative z-10 flex w-full shrink-0 items-center justify-between">
                    <VesperGlyph color="rgba(255,255,255,0.7)" size={13} />
                    <span className="text-[9.5px] font-semibold tracking-[0.16em] uppercase opacity-75">
                      Radio
                    </span>
                  </div>
                  <div className="pointer-events-none relative z-10 flex min-h-0 flex-1 items-center justify-center">
                    <div
                      className="-mr-4 aspect-square h-[58%] max-h-[48px] shrink-0 overflow-hidden rounded-full bg-black/25"
                      style={{ boxShadow: `0 0 0 2px ${mix.surfaceColor}` }}
                    >
                      {leftImg ? (
                        <ResilientCoverImg
                          src={leftImg}
                          alt=""
                          decorative
                          targetPx={180}
                          onAllFailed={() => leftArtist && onArtistImageError(leftArtist, leftImg)}
                          fallback={
                            <span className="flex h-full w-full items-center justify-center text-[10px] font-bold">
                              {getArtistInitials(leftArtist || centerArtist)}
                            </span>
                          }
                          className="h-full w-full object-cover object-top"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-[10px] font-bold">
                          {getArtistInitials(leftArtist || centerArtist)}
                        </span>
                      )}
                    </div>
                    <div
                      className="relative z-10 aspect-square h-[88%] max-h-[76px] shrink-0 overflow-hidden rounded-full bg-black/30 shadow-md transition-transform duration-300 group-hover:scale-[1.06]"
                      style={{ boxShadow: `0 0 0 3px ${mix.surfaceColor}` }}
                    >
                      {centerImg ? (
                        <ResilientCoverImg
                          src={centerImg}
                          alt={centerArtist}
                          targetPx={200}
                          onAllFailed={() => onArtistImageError(centerArtist, centerImg)}
                          fallback={
                            <span className="flex h-full w-full items-center justify-center font-display text-[15px] font-extrabold">
                              {getArtistInitials(centerArtist)}
                            </span>
                          }
                          className="h-full w-full object-cover object-top"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center font-display text-[15px] font-extrabold">
                          {getArtistInitials(centerArtist)}
                        </span>
                      )}
                    </div>
                    <div
                      className="-ml-4 aspect-square h-[58%] max-h-[48px] shrink-0 overflow-hidden rounded-full bg-black/25"
                      style={{ boxShadow: `0 0 0 2px ${mix.surfaceColor}` }}
                    >
                      {rightImg ? (
                        <ResilientCoverImg
                          src={rightImg}
                          alt=""
                          decorative
                          targetPx={180}
                          onAllFailed={() => rightArtist && onArtistImageError(rightArtist, rightImg)}
                          fallback={
                            <span className="flex h-full w-full items-center justify-center text-[10px] font-bold">
                              {getArtistInitials(rightArtist || centerArtist)}
                            </span>
                          }
                          className="h-full w-full object-cover object-top"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-[10px] font-bold">
                          {getArtistInitials(rightArtist || centerArtist)}
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="pointer-events-none relative z-10 shrink-0 truncate pb-0.5 text-left font-display text-[15px] leading-[1.2] font-black tracking-[-0.025em]">
                    {shelf.artistName}
                  </p>
                  <FloatingPlayButton
                    active={active}
                    loading={loading}
                    variant="light"
                    label={active ? `Pause ${item.title}` : `Play ${item.title}`}
                    onClick={() => onPlayMix(resolvedMix)}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onOpenMix(resolvedMix)}
                  className="mt-2 truncate text-left font-display text-[13.5px] font-bold text-[#FCFCFC] transition-colors hover:text-[#F06078]"
                >
                  {item.title}
                </button>
                <ClickableMixCaption mix={resolvedMix} onOpenMix={onOpenMix} onOpenArtist={onOpenArtist} />
              </div>
            );
          }

          if (item.kind === 'mix') {
            const mix = item.mix;
            const active = isCollectionActivelyPlaying({
              collectionKind: 'mix',
              collectionId: mix.id,
              activeCollectionKey,
              isPlaying,
            });
            const loading = loadingMixId === mix.id;
            const coverSrc = mix.coverUrl ?? (mix.seedArtists[0] ? getArtistImage(mix.seedArtists[0]) : null) ?? undefined;
            const resolvedMix = coverSrc && coverSrc !== mix.coverUrl ? { ...mix, coverUrl: coverSrc } : mix;

            return (
              <div key={item.id} className={`group flex min-w-0 flex-col ${widthClass}`}>
                <div
                  className="relative aspect-square w-full overflow-hidden rounded-xl bg-[#121218] shadow-[0_14px_30px_-16px_rgba(0,0,0,0.85)]"
                  style={{
                    backgroundImage: `linear-gradient(145deg, ${item.surfacePalette[1]} 0%, ${item.surfacePalette[0]} 70%)`,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onOpenMix(resolvedMix)}
                    aria-label={`Open ${item.title}`}
                    className="absolute inset-0 z-10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                  />
                  {coverSrc && (
                    <div className="pointer-events-none absolute inset-0 opacity-65">
                      <ResilientCoverImg
                        src={coverSrc}
                        alt={item.title}
                        targetPx={360}
                        className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.04]"
                      />
                    </div>
                  )}
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background: `linear-gradient(180deg, rgba(7,7,9,0.22) 0%, rgba(7,7,9,0.34) 45%, rgba(7,7,9,0.92) 100%)`,
                    }}
                    aria-hidden="true"
                  />
                  <span className="pointer-events-none absolute top-3 left-3 opacity-75" aria-hidden="true">
                    <VesperGlyph color="#FCFCFC" size={12} />
                  </span>
                  <div className="pointer-events-none absolute inset-x-3.5 bottom-3 flex flex-col items-start gap-1">
                    <span
                      className="h-[2.5px] w-6 rounded-full"
                      style={{ backgroundColor: item.accentColor }}
                      aria-hidden="true"
                    />
                    <span className="text-[9.5px] font-semibold tracking-[0.14em] text-white/75 uppercase">
                      {item.eyebrow}
                    </span>
                    <span className="max-w-full truncate font-display text-[16px] leading-tight font-extrabold tracking-[-0.025em] text-[#FCFCFC]">
                      {item.title}
                    </span>
                  </div>
                  <FloatingPlayButton
                    active={active}
                    loading={loading}
                    label={active ? `Pause ${item.title}` : `Play ${item.title}`}
                    onClick={() => onPlayMix(resolvedMix)}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onOpenMix(resolvedMix)}
                  className="mt-2 truncate text-left font-display text-[13.5px] font-bold text-[#FCFCFC] transition-colors hover:text-[#F06078]"
                >
                  {item.title}
                </button>
                <ClickableMixCaption mix={resolvedMix} onOpenMix={onOpenMix} onOpenArtist={onOpenArtist} />
              </div>
            );
          }

          // Similar Artist circular card
          const peerImg = getArtistImage(item.artistName);
          return (
            <div key={item.id} className={`group flex min-w-0 flex-col ${widthClass}`}>
              <button
                type="button"
                onClick={() => onOpenArtist(item.artistName)}
                className="flex flex-col text-left focus-visible:outline-offset-4"
              >
                <span className="relative aspect-square w-full overflow-hidden rounded-full bg-[#14141b] ring-1 ring-white/[0.08] shadow-[0_14px_28px_-14px_rgba(0,0,0,0.85)] transition-transform duration-200 group-hover:scale-[1.03] group-hover:ring-[#F06078]/45">
                  {peerImg ? (
                    <ResilientCoverImg
                      src={peerImg}
                      alt={item.artistName}
                      targetPx={300}
                      onAllFailed={() => onArtistImageError(item.artistName, peerImg)}
                      className="h-full w-full object-cover object-top"
                      fallback={
                        <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#3a1220] to-[#170c12] font-display text-[22px] font-bold text-[#FCFCFC]">
                          {getArtistInitials(item.artistName)}
                        </span>
                      }
                    />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#3a1220] to-[#170c12] font-display text-[22px] font-bold text-[#FCFCFC]">
                      {getArtistInitials(item.artistName)}
                    </span>
                  )}
                </span>
                <span className="mt-2 truncate font-display text-[13.5px] font-bold text-[#FCFCFC] transition-colors group-hover:text-[#F06078]">
                  {item.artistName}
                </span>
                <span className="mt-1 truncate text-[12px] text-[#8d8d9b]">{item.subtitle}</span>
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export interface MiniCommunityShelfProps {
  id: string;
  items: PublicPlaylistDoc[];
  loading?: boolean;
  effectiveOffline?: boolean;
  activeCollectionKey?: string | null;
  isPlaying: boolean;
  loadingPublicId?: string | null;
  tasteProfile?: CommunityTasteSignal | null;
  currentUserUid?: string | null;
  onOpenPlaylist: (doc: PublicPlaylistDoc) => void;
  onPlayPlaylist: (doc: PublicPlaylistDoc) => void;
  onOpenPublish: () => void;
  onRefresh?: () => void;
}

export function MiniCommunityShelf({
  id,
  items,
  loading = false,
  effectiveOffline = false,
  activeCollectionKey = null,
  isPlaying,
  loadingPublicId = null,
  tasteProfile = null,
  currentUserUid = null,
  onOpenPlaylist,
  onPlayPlaylist,
  onOpenPublish,
  onRefresh,
}: MiniCommunityShelfProps) {
  const [expanded, setExpanded] = useState(false);
  const [sortMode, setSortMode] = useState<'for_you' | 'newest'>('for_you');
  const [genreFilter, setGenreFilter] = useState<string | null>(null);
  const railRef = useRef<HTMLDivElement>(null);

  const availableGenres = items.length >= 2 ? extractCommunityGenres(items, 5) : [];
  const activeGenre =
    genreFilter && availableGenres.some((g) => g.toLowerCase() === genreFilter.toLowerCase())
      ? genreFilter
      : null;

  const rankedItems = rankCommunityPlaylistsForTaste(items, tasteProfile, {
    sort: sortMode,
    genreFilter: activeGenre,
    ownerUid: currentUserUid,
  });

  return (
    <section aria-labelledby={id}>
      <ShelfHeader
        id={id}
        eyebrow="Shared by listeners"
        title="Darbe"
        expanded={expanded}
        showControls={items.length > 0}
        onToggleExpand={() => setExpanded((e) => !e)}
        onScrollLeft={() => railRef.current?.scrollBy({ left: -420, behavior: 'smooth' })}
        onScrollRight={() => railRef.current?.scrollBy({ left: 420, behavior: 'smooth' })}
        action={
          <div className="flex items-center gap-1.5">
            {onRefresh && !effectiveOffline && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                aria-label="Refresh Darbe"
                title="Refresh"
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#8a8a98] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC] disabled:opacity-45"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            )}
            {items.length > 0 && (
              <button
                type="button"
                onClick={onOpenPublish}
                title={
                  currentUserUid
                    ? 'Publish one of your playlists to Darbe'
                    : 'Sign in with Google to publish a playlist to Darbe'
                }
                className="inline-flex h-7 items-center gap-1.5 rounded-full bg-white/[0.07] px-3 text-[12px] font-semibold text-[#FCFCFC] transition-colors hover:bg-white/[0.14] whitespace-nowrap"
              >
                {currentUserUid ? (
                  <Plus className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                ) : (
                  <LogIn className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                )}
                <span>{currentUserUid ? 'Publish' : 'Sign in to publish'}</span>
              </button>
            )}
          </div>
        }
      />

      {items.length >= 2 && (
        <div className="no-scrollbar mb-3 flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <div
            className="inline-flex shrink-0 rounded-lg border border-white/[0.07] bg-white/[0.025] p-0.5"
            role="group"
            aria-label="Sort Darbe playlists"
          >
            <button
              type="button"
              aria-pressed={sortMode === 'for_you'}
              onClick={() => setSortMode('for_you')}
              className={`rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                sortMode === 'for_you'
                  ? 'bg-[#D01840] text-[#FCFCFC]'
                  : 'text-[#9696a4] hover:text-[#FCFCFC]'
              }`}
            >
              For You
            </button>
            <button
              type="button"
              aria-pressed={sortMode === 'newest'}
              onClick={() => setSortMode('newest')}
              className={`rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                sortMode === 'newest'
                  ? 'bg-[#D01840] text-[#FCFCFC]'
                  : 'text-[#9696a4] hover:text-[#FCFCFC]'
              }`}
            >
              Newest
            </button>
          </div>

          {availableGenres.length > 0 && (
            <>
              <span className="mx-1 h-4 w-px shrink-0 bg-white/[0.1]" aria-hidden="true" />
              <button
                type="button"
                aria-pressed={activeGenre === null}
                onClick={() => setGenreFilter(null)}
                className={`shrink-0 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                  activeGenre === null
                    ? 'bg-white/[0.13] text-[#FCFCFC]'
                    : 'text-[#8e8e9d] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
                }`}
              >
                All
              </button>
              {availableGenres.map((genre) => {
                const selected = activeGenre?.toLowerCase() === genre.toLowerCase();
                return (
                  <button
                    key={genre}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setGenreFilter(selected ? null : genre)}
                    className={`shrink-0 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                      selected
                        ? 'bg-white/[0.13] text-[#FCFCFC]'
                        : 'text-[#8e8e9d] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
                    }`}
                  >
                    {genre}
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="no-scrollbar flex gap-3 overflow-hidden pb-1">
          {[0, 1, 2, 3, 4].map((slot) => (
            <div key={`comm-skel-${slot}`} className="w-[144px] shrink-0 sm:w-[160px]">
              <div className="aspect-square w-full animate-pulse rounded-xl bg-white/[0.045]" />
              <div className="mt-2 h-3.5 w-4/5 animate-pulse rounded bg-white/[0.05]" />
              <div className="mt-1.5 h-3 w-3/5 animate-pulse rounded bg-white/[0.035]" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-start justify-between gap-4 rounded-xl border border-white/[0.08] bg-white/[0.025] px-5 py-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#241219] text-[#F06078]">
              <Globe className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-[14px] font-bold text-[#FCFCFC]">
                {effectiveOffline
                  ? 'Darbe is paused offline'
                  : 'Be the first to share a playlist'}
              </p>
              <p className="mt-0.5 text-[12.5px] text-[#8d8d9b]">
                {effectiveOffline
                  ? 'Reconnect to discover public playlists on Darbe.'
                  : currentUserUid
                  ? 'Publish one of your playlists to Darbe so anyone on Vesper can listen and save it.'
                  : 'Sign in with Google to publish one of your playlists to Darbe so anyone on Vesper can listen and save it.'}
              </p>
            </div>
          </div>
          {!effectiveOffline && (
            <button
              type="button"
              onClick={onOpenPublish}
              className="vesper-crimson-glow inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap"
            >
              {currentUserUid ? (
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{currentUserUid ? 'Share a playlist' : 'Sign in to publish'}</span>
            </button>
          )}
        </div>
      ) : rankedItems.length === 0 ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] px-4 py-3 text-[12.5px] text-[#9a9aa8]">
          <span>No playlists found for {activeGenre}.</span>
          <button
            type="button"
            onClick={() => setGenreFilter(null)}
            className="font-medium text-[#F06078] hover:text-[#FCFCFC]"
          >
            Show all
          </button>
        </div>
      ) : (
        <div
          ref={railRef}
          className={
            expanded
              ? 'grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6'
              : 'no-scrollbar vesper-rail-fade -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 sm:pr-6'
          }
        >
          {rankedItems.map(({ doc: item, reason }, idx) => {
            const active = isCollectionActivelyPlaying({
              collectionKind: 'mix',
              collectionId: item.publicId,
              activeCollectionKey,
              isPlaying,
            });
            const loadingCard = loadingPublicId === item.publicId;
            const previewPlaylist = publicPlaylistDocToPlaylist(item);
            const creatorLabel = formatCommunityCreatorLabel(item);
            const freshness = formatCommunityFreshness(item.updatedAt, item.createdAt);
            const isOfficialOwner = isOfficialOwnerCommunityDoc(item);
            const hasCollage = !item.artworkImageUrl && item.coverUrls.length >= 2;
            const singleCover = item.artworkImageUrl || item.coverUrls[0] || '';
            const secondaryLine =
              reason || (item.genre && item.genre !== 'Mix' ? item.genre : '') || freshness;

            const fallbackArtwork = (
              <Artwork
                artwork={{ ...previewPlaylist.artwork, imageUrl: undefined }}
                alt={item.name}
                sizeClass="w-full h-full"
                roundedClass="rounded-none"
              />
            );

            return (
              <div
                key={item.publicId}
                className={`group flex min-w-0 flex-col transition-transform duration-200 ${
                  expanded ? 'w-full' : 'w-[144px] shrink-0 sm:w-[160px]'
                }`}
              >
                <div
                  className={`relative aspect-square w-full overflow-hidden rounded-xl bg-[#121218] shadow-[0_14px_30px_-16px_rgba(0,0,0,0.85)] ${
                    isOfficialOwner
                      ? 'border border-[#f0c05a]/45 ring-1 ring-[#D01840]/35'
                      : 'border border-white/[0.06]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onOpenPlaylist(item)}
                    aria-label={`Open ${item.name} by ${creatorLabel}${isOfficialOwner ? ' (Official Vesper Owner)' : ''}`}
                    className="absolute inset-0 z-10 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                  />

                  {isOfficialOwner && (
                    <span
                      title="Official Vesper Owner playlist"
                      className="pointer-events-none absolute top-2 left-2 z-20 inline-flex items-center gap-1 rounded-md border border-[#f0c05a]/40 bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold tracking-[0.02em] text-[#f5d07a] backdrop-blur-md"
                    >
                      <Crown className="h-2.5 w-2.5 fill-[#f0c05a]/25 text-[#f0c05a]" aria-hidden="true" />
                      <span>Official</span>
                    </span>
                  )}

                  {hasCollage ? (
                    <div className="pointer-events-none grid h-full w-full grid-cols-2 grid-rows-2">
                      {[0, 1, 2, 3].map((slot) => (
                        <ResilientCoverImg
                          key={`${item.publicId}-col-${slot}`}
                          src={item.coverUrls[slot % item.coverUrls.length]}
                          alt=""
                          decorative
                          targetPx={240}
                          priority={idx < 5 && slot === 0}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          fallback={
                            <div
                              className="h-full w-full bg-gradient-to-br from-[#231420] to-[#101016]"
                              aria-hidden="true"
                            />
                          }
                        />
                      ))}
                    </div>
                  ) : singleCover ? (
                    <ResilientCoverImg
                      src={singleCover}
                      alt={item.name}
                      targetPx={480}
                      priority={idx < 5}
                      fallback={fallbackArtwork}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                    />
                  ) : (
                    fallbackArtwork
                  )}

                  <FloatingPlayButton
                    active={active}
                    loading={loadingCard}
                    label={active ? `Pause ${item.name}` : `Play ${item.name}`}
                    onClick={() => onPlayPlaylist(item)}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => onOpenPlaylist(item)}
                  className={`mt-2 truncate text-left font-display text-[13.5px] font-bold transition-colors ${
                    isOfficialOwner
                      ? 'text-[#fff7e2] hover:text-[#f5d07a]'
                      : 'text-[#FCFCFC] hover:text-[#F06078]'
                  }`}
                >
                  {item.name}
                </button>
                <div className="mt-1 flex min-w-0 items-center gap-1.5 text-[12px] text-[#8d8d9b]">
                  <UserAvatar
                    photoUrl={item.ownerPhotoUrl}
                    displayName={creatorLabel}
                    sizeClass="h-4 w-4 shrink-0"
                    textClass="text-[8px]"
                    iconClass="h-2.5 w-2.5"
                    className={isOfficialOwner ? 'ring-1 ring-[#f0c05a]/70' : 'ring-0'}
                  />
                  <span className="inline-flex min-w-0 items-center gap-1 truncate">
                    <span className={`truncate ${isOfficialOwner ? 'font-medium text-[#f5d07a]' : ''}`}>
                      {creatorLabel}
                    </span>
                    {isOfficialOwner && (
                      <Crown
                        className="h-3 w-3 shrink-0 fill-[#f0c05a]/25 text-[#f0c05a]"
                        aria-label="Official Vesper Owner"
                      />
                    )}
                    <span className="shrink-0">
                      · {item.trackCount} {item.trackCount === 1 ? 'track' : 'tracks'}
                    </span>
                  </span>
                </div>
                {secondaryLine && (
                  <p
                    className={`mt-0.5 truncate text-[11px] ${
                      isOfficialOwner && !reason
                        ? 'text-[#f0c05a]/85'
                        : reason === 'Your playlist' || reason.startsWith('Matches ')
                        ? 'text-[#F06078]/90'
                        : 'text-[#737382]'
                    }`}
                  >
                    {secondaryLine}
                    {reason && freshness && reason !== freshness ? ` · ${freshness}` : ''}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

