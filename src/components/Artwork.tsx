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

    // If a YouTube maxres/sd thumbnail fails, fall back cleanly to hqdefault
    const ytMatch = raw.match(/^(https:\/\/i\.ytimg\.com\/vi\/[^/]+)\/(?:maxresdefault|sddefault|hqdefault|mqdefault|default)\.jpg/i);
    if (ytMatch) {
      push(`${ytMatch[1]}/hqdefault.jpg`);
    }
  }

  push(fallbackImageUrl);
  return candidates;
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
      {/* Instant geometric sleeve (shown immediately while raster cover decodes or if unavailable) */}
      <svg
        viewBox="0 0 100 100"
        className={`h-full w-full transition-opacity duration-200 ${loaded ? 'opacity-0' : 'opacity-95'}`}
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        {artwork.motif === 'rings' && (
          <>
            <circle cx="50" cy="50" r="38" fill="none" stroke={c3} strokeOpacity="0.3" strokeWidth="1.3" />
            <circle cx="50" cy="50" r="27" fill="none" stroke={c3} strokeOpacity="0.48" strokeWidth="1.3" />
            <circle cx="50" cy="50" r="16" fill="none" stroke={c3} strokeOpacity="0.68" strokeWidth="1.4" />
            <circle cx="50" cy="50" r="5" fill={c3} fillOpacity="0.9" />
          </>
        )}
        {artwork.motif === 'waves' && (
          <>
            <path d="M-5 65 Q 25 38, 50 58 T 105 52" fill="none" stroke={c3} strokeOpacity="0.72" strokeWidth="1.8" />
            <path d="M-5 74 Q 25 48, 50 66 T 105 62" fill="none" stroke={c3} strokeOpacity="0.42" strokeWidth="1.5" />
            <path d="M-5 54 Q 28 28, 52 46 T 105 40" fill="none" stroke={c3} strokeOpacity="0.28" strokeWidth="1.2" />
          </>
        )}
        {artwork.motif === 'horizon' && (
          <>
            <rect x="0" y="58" width="100" height="42" fill={c1} fillOpacity="0.78" />
            <line x1="0" y1="58" x2="100" y2="58" stroke={c3} strokeOpacity="0.8" strokeWidth="1.6" />
            <circle cx="50" cy="58" r="22" fill={c3} fillOpacity="0.18" />
            <circle cx="50" cy="58" r="10" fill={c3} fillOpacity="0.45" />
          </>
        )}
        {artwork.motif === 'grid' && (
          <>
            <line x1="20" y1="0" x2="20" y2="100" stroke={c3} strokeOpacity="0.22" strokeWidth="1" />
            <line x1="50" y1="0" x2="50" y2="100" stroke={c3} strokeOpacity="0.34" strokeWidth="1" />
            <line x1="80" y1="0" x2="80" y2="100" stroke={c3} strokeOpacity="0.22" strokeWidth="1" />
            <line x1="0" y1="25" x2="100" y2="25" stroke={c3} strokeOpacity="0.22" strokeWidth="1" />
            <line x1="0" y1="55" x2="100" y2="55" stroke={c3} strokeOpacity="0.34" strokeWidth="1" />
            <line x1="0" y1="80" x2="100" y2="80" stroke={c3} strokeOpacity="0.2" strokeWidth="1" />
            <rect x="35" y="40" width="30" height="30" rx="3" fill={c3} fillOpacity="0.28" stroke={c3} strokeOpacity="0.72" strokeWidth="1.2" />
          </>
        )}
        {artwork.motif === 'bars' && (
          <>
            {[22, 34, 46, 58, 70, 82].map((x, idx) => {
              const h = [26, 48, 34, 60, 40, 28][idx];
              return (
                <rect
                  key={x}
                  x={x - 3}
                  y={84 - h}
                  width="6"
                  height={h}
                  rx="2"
                  fill={c3}
                  fillOpacity={0.3 + idx * 0.08}
                />
              );
            })}
          </>
        )}
        {artwork.motif === 'prism' && (
          <>
            <polygon points="50,14 84,78 16,78" fill="none" stroke={c3} strokeOpacity="0.75" strokeWidth="1.6" />
            <polygon points="50,28 72,70 28,70" fill={c3} fillOpacity="0.18" />
            <line x1="50" y1="14" x2="50" y2="78" stroke={c3} strokeOpacity="0.38" strokeWidth="1" />
          </>
        )}
      </svg>

      {!loaded && !activeSrc && (
        <span
          className="pointer-events-none absolute inset-0 flex items-center justify-center font-display text-[clamp(11px,32%,26px)] font-bold tracking-tight text-[#FCFCFC]/85 drop-shadow-sm"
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
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
}
