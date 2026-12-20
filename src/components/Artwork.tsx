import { useEffect, useMemo, useRef, useState } from 'react';
import type { ArtworkVariant } from '../types/music';
import { upgradeArtworkUrl } from '../utils/formatters';

interface ArtworkProps {
  artwork: ArtworkVariant;
  alt: string;
  sizeClass?: string;
  roundedClass?: string;
  className?: string;
  /** Load immediately with high fetch priority (use for hero, player bar, and above-the-fold cards). */
  priority?: boolean;
  /** Target CDN cover dimension in px (defaults to 544 for sharp square sleeves). */
  targetPx?: number;
  /** Optional secondary image URL if the primary cover fails (e.g. YouTube hqdefault thumbnail). */
  fallbackImageUrl?: string;
}

function buildArtworkCandidates(
  rawUrl: string | undefined,
  targetPx: number,
  fallbackImageUrl?: string
): string[] {
  const candidates: string[] = [];
  const push = (url?: string) => {
    const clean = url?.trim();
    if (clean && !candidates.includes(clean)) candidates.push(clean);
  };

  if (rawUrl && rawUrl.trim()) {
    const raw = rawUrl.trim();
    const upgraded = upgradeArtworkUrl(raw, targetPx);
    push(upgraded);
    push(raw);

    // For YouTube Music / Google CDN covers, also try stripping transform suffixes (-l90-rj)
    if (upgraded && /^https:\/\/(?:yt3|lh3)\.googleusercontent\.com\//i.test(upgraded)) {
      const stripped = upgraded.replace(/(=w\d+-h\d+)-[a-z0-9-]+$/i, '$1');
      push(stripped);
      // And try a smaller reliable size if large resize hiccups
      const smaller = upgraded.replace(/=w\d+-h\d+/i, '=w240-h240');
      push(smaller);
    }

    // For YouTube thumbnails, prefer crisp black-bar-free 16:9 variants before falling back to 4:3 hqdefault
    const ytMatch = raw.match(/^(https:\/\/i\.ytimg\.com\/vi\/[^/]+)\/(?:maxresdefault|sddefault|hqdefault|mqdefault|default)\.jpg/i);
    if (ytMatch) {
      candidates.length = 0;
      push(`${ytMatch[1]}/maxresdefault.jpg`);
      push(`${ytMatch[1]}/mqdefault.jpg`);
      push(`${ytMatch[1]}/hqdefault.jpg`);
      push(raw);
    }
  }

  push(fallbackImageUrl);
  return candidates;
}

function isLetterboxedYouTubeThumb(url?: string): boolean {
  if (!url) return false;
  return /i\.ytimg\.com\/vi\/[^/]+\/(?:hqdefault|sddefault|default)\.jpg/i.test(url);
}

/**
 * Resilient, fast-loading album cover component.
 * Renders the styled obsidian geometric sleeve instantly underneath, then
 * smoothly crossfades the upgraded HD raster cover once decoded so slots
 * never flash blank or broken.
 */
export function Artwork({
  artwork,
  alt,
  sizeClass = 'w-12 h-12',
  roundedClass = 'rounded-lg',
  className = '',
  priority = false,
  targetPx = 544,
  fallbackImageUrl,
}: ArtworkProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const candidates = useMemo(
    () => buildArtworkCandidates(artwork.imageUrl, targetPx, fallbackImageUrl),
    [artwork.imageUrl, targetPx, fallbackImageUrl]
  );
  const candidatesKey = candidates.join('|');
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [c1, c2, c3] = artwork.palette;

  useEffect(() => {
    setCandidateIdx(0);
    setLoaded(false);
  }, [candidatesKey]);

  const activeSrc = candidates[candidateIdx];

  // Immediately reveal images that were already decoded/cached before React attached onLoad
  useEffect(() => {
    const img = imgRef.current;
    if (img && activeSrc && img.complete && img.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [activeSrc]);

  const monogram = (artwork.monogram || alt.trim().charAt(0) || 'V').slice(0, 2).toUpperCase();

  return (
    <div
      className={`relative shrink-0 overflow-hidden ${sizeClass} ${roundedClass} ${className}`}
      style={{
        background: `linear-gradient(145deg, ${c1} 0%, ${c2} 62%, ${c1} 100%)`,
      }}
      role={activeSrc ? undefined : 'img'}
      aria-label={activeSrc ? undefined : alt}
    >
      {/* Minimal obsidian fallback sleeve (quiet, non-distracting when no official image is available) */}
      <div
        className={`flex h-full w-full items-center justify-center transition-opacity duration-200 ${
          loaded ? 'opacity-0' : 'opacity-100'
        }`}
        style={{
          background: `radial-gradient(circle at 32% 28%, ${c2} 0%, ${c1} 68%, #09090d 100%)`,
        }}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 100 100"
          className="h-full w-full opacity-45"
          preserveAspectRatio="xMidYMid slice"
        >
          <circle cx="50" cy="50" r="36" fill="none" stroke={c3} strokeOpacity="0.18" strokeWidth="1" />
          <circle cx="50" cy="50" r="24" fill="none" stroke={c3} strokeOpacity="0.14" strokeWidth="1" />
          <circle cx="50" cy="50" r="10" fill={c3} fillOpacity="0.08" />
        </svg>
      </div>

      {!loaded && !activeSrc && (
        <span
          className="pointer-events-none absolute inset-0 flex items-center justify-center font-display text-[clamp(11px,28%,22px)] font-semibold tracking-wide text-[#FCFCFC]/65"
          aria-hidden="true"
        >
          {monogram}
        </span>
      )}

      {activeSrc && (
        <img
          ref={imgRef}
          src={activeSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : 'auto'}
          onLoad={() => setLoaded(true)}
          onError={() => {
            if (candidateIdx + 1 < candidates.length) {
              setCandidateIdx((prev) => prev + 1);
            } else {
              setLoaded(false);
              setCandidateIdx(candidates.length);
            }
          }}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${
            isLetterboxedYouTubeThumb(activeSrc) ? 'scale-[1.38]' : ''
          } ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </div>
  );
}
