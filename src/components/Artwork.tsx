import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ArtworkVariant } from '../types/music';
import {
  buildArtworkCandidateChain,
  isArtworkUrlLoaded,
  isYouTubePlaceholderImage,
  markArtworkUrlFailed,
  markArtworkUrlLoaded,
  VESPER_RELOAD_COVERS_EVENT,
} from '../utils/artworkCandidates';

interface ArtworkProps {
  artwork?: Partial<ArtworkVariant> | null;
  alt: string;
  sizeClass?: string;
  roundedClass?: string;
  className?: string;
  /** Load immediately with high fetch priority (use for hero, player bar, and above-the-fold cards). */
  priority?: boolean;
  /** Target CDN cover dimension in px (canonically snapped to 250 / 500 / 1000 for cache sharing). */
  targetPx?: number;
  /** Optional secondary image URL if the primary cover fails (e.g. YouTube hqdefault thumbnail). */
  fallbackImageUrl?: string;
  /** Optional callback fired once if the primary cover URL fails (even when fallbackImageUrl takes over). */
  onPrimaryFailed?: (failedUrl?: string) => void;
  /** Optional callback fired when all URL candidates + proxy fallbacks fail so a parent can re-resolve art. */
  onImageExhausted?: (failedUrl?: string) => void;
}

function isLetterboxedYouTubeThumb(url?: string): boolean {
  if (!url) return false;
  return /i\.ytimg\.com\/vi\/[^/]+\/(?:hqdefault|sddefault|default)\.jpg/i.test(url);
}

const DEFAULT_FALLBACK_PALETTE: [string, string, string] = ['#14141a', '#24242f', '#e5e7eb'];
const RETRY_DELAYS_MS = [1200, 3200, 7500];

/**
 * Zero-flicker, double-buffered album cover component (Spotify / Apple Music pattern):
 * - Shares an in-memory loaded URL registry so remounts paint instantly with zero flash.
 * - Keeps the previously decoded cover visible underneath while an upgraded/new cover downloads.
 * - Snaps sizes to canonical cache buckets (250 / 500 / 1000) via buildArtworkCandidateChain.
 * - Auto-recovers from transient CDN errors, YouTube 120x90 placeholders, offline reconnects, and tab refocus.
 */
export function Artwork({
  artwork,
  alt,
  sizeClass = 'w-12 h-12',
  roundedClass = 'rounded-lg',
  className = '',
  priority = false,
  targetPx = 500,
  fallbackImageUrl,
  onPrimaryFailed,
  onImageExhausted,
}: ArtworkProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const exhaustedNotifiedUrlRef = useRef<string | undefined>(undefined);
  const primaryFailedNotifiedUrlRef = useRef<string | undefined>(undefined);
  const loadedRef = useRef(false);

  const rawPalette = artwork?.palette;
  const c1 = rawPalette?.[0] || DEFAULT_FALLBACK_PALETTE[0];
  const c2 = rawPalette?.[1] || DEFAULT_FALLBACK_PALETTE[1];
  const c3 = rawPalette?.[2] || DEFAULT_FALLBACK_PALETTE[2];
  const imageUrl = artwork?.imageUrl;

  const initialPrimary = useMemo(
    () => buildArtworkCandidateChain(imageUrl, targetPx, fallbackImageUrl, 0)[0],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [reloadNonce, setReloadNonce] = useState(0);
  const [autoRetryCount, setAutoRetryCount] = useState(0);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [loaded, setLoaded] = useState(() => Boolean(initialPrimary && isArtworkUrlLoaded(initialPrimary)));
  // Double-buffer layer: holds the last successfully decoded cover so upgrades never blink blank
  const [displayedSrc, setDisplayedSrc] = useState<string | null>(() =>
    initialPrimary && isArtworkUrlLoaded(initialPrimary) ? initialPrimary : null
  );

  loadedRef.current = loaded;

  const candidates = useMemo(
    () => buildArtworkCandidateChain(imageUrl, targetPx, fallbackImageUrl, reloadNonce),
    [imageUrl, targetPx, fallbackImageUrl, reloadNonce]
  );
  const primaryCandidateCount = useMemo(
    () => (imageUrl ? buildArtworkCandidateChain(imageUrl, targetPx, undefined, reloadNonce).length : 0),
    [imageUrl, targetPx, reloadNonce]
  );
  const sourceIdentity = `${imageUrl ?? ''}|${targetPx}|${fallbackImageUrl ?? ''}`;
  const lastIdentityRef = useRef(sourceIdentity);

  useLayoutEffect(() => {
    if (lastIdentityRef.current === sourceIdentity) return;
    lastIdentityRef.current = sourceIdentity;
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    exhaustedNotifiedUrlRef.current = undefined;
    primaryFailedNotifiedUrlRef.current = undefined;
    setReloadNonce(0);
    setAutoRetryCount(0);
    setCandidateIdx(0);

    const nextFirst = buildArtworkCandidateChain(imageUrl, targetPx, fallbackImageUrl, 0)[0];
    if (!imageUrl && !fallbackImageUrl) {
      setDisplayedSrc(null);
      setLoaded(false);
    } else if (nextFirst && isArtworkUrlLoaded(nextFirst)) {
      setDisplayedSrc(nextFirst);
      setLoaded(true);
    } else {
      // Keep displayedSrc visible underneath while incoming URL downloads!
      setLoaded(false);
    }
  }, [sourceIdentity, imageUrl, targetPx, fallbackImageUrl]);

  // Listen for global cover reload requests, online reconnection, or tab refocus once
  useEffect(() => {
    const handleReload = () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      exhaustedNotifiedUrlRef.current = undefined;
      primaryFailedNotifiedUrlRef.current = undefined;
      setAutoRetryCount(0);
      setCandidateIdx(0);
      if (!loadedRef.current) setLoaded(false);
      setReloadNonce((n) => n + 1);
    };
    const handleOnline = () => {
      if (!loadedRef.current) handleReload();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && !loadedRef.current) {
        handleReload();
      }
    };
    window.addEventListener(VESPER_RELOAD_COVERS_EVENT, handleReload);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener(VESPER_RELOAD_COVERS_EVENT, handleReload);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, []);

  const activeSrc = candidates[candidateIdx];

  const markSuccess = (url: string) => {
    markArtworkUrlLoaded(url);
    setDisplayedSrc(url);
    setLoaded(true);
  };

  const handleImageError = (permanent = false) => {
    if (activeSrc) markArtworkUrlFailed(activeSrc, { permanent });
    const nextIdx = candidateIdx + 1;
    if (
      onPrimaryFailed &&
      imageUrl &&
      primaryCandidateCount > 0 &&
      nextIdx >= primaryCandidateCount &&
      primaryFailedNotifiedUrlRef.current !== imageUrl
    ) {
      primaryFailedNotifiedUrlRef.current = imageUrl;
      onPrimaryFailed(imageUrl);
    }

    if (nextIdx < candidates.length) {
      setLoaded(false);
      setCandidateIdx(nextIdx);
      return;
    }

    setLoaded(false);
    setCandidateIdx(candidates.length);

    const exhaustedTarget = imageUrl || fallbackImageUrl;
    if (
      onImageExhausted &&
      exhaustedTarget &&
      exhaustedNotifiedUrlRef.current !== exhaustedTarget
    ) {
      exhaustedNotifiedUrlRef.current = exhaustedTarget;
      onImageExhausted(exhaustedTarget);
    }

    if (autoRetryCount < RETRY_DELAYS_MS.length && (imageUrl || fallbackImageUrl)) {
      const delay = RETRY_DELAYS_MS[autoRetryCount];
      if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        setAutoRetryCount((c) => c + 1);
        setCandidateIdx(0);
        setReloadNonce((n) => n + 1);
      }, delay);
    }
  };

  // Immediately reveal cached images OR immediately advance past synchronously failed images
  useLayoutEffect(() => {
    const img = imgRef.current;
    if (!img || !activeSrc) return;
    if (isArtworkUrlLoaded(activeSrc)) {
      markSuccess(activeSrc);
      return;
    }
    if (!img.complete) return;
    if (img.getAttribute('src') !== activeSrc) return;
    if (img.naturalWidth > 0) {
      if (isYouTubePlaceholderImage(activeSrc, img.naturalWidth, img.naturalHeight)) {
        handleImageError(true);
        return;
      }
      markSuccess(activeSrc);
    } else {
      handleImageError(false);
    }
  }, [activeSrc, sourceIdentity, reloadNonce]);

  const monogram = Array.from((artwork?.monogram || alt.trim().charAt(0) || 'V').trim())
    .slice(0, 3)
    .join('')
    .toUpperCase();
  const motif = artwork?.motif || 'rings';
  const hasVisibleImage = Boolean(displayedSrc || (loaded && activeSrc));

  return (
    <div
      className={`@container relative shrink-0 overflow-hidden bg-[#09090d] ${sizeClass} ${roundedClass} ${className}`}
      role={activeSrc || displayedSrc ? undefined : 'img'}
      aria-label={activeSrc || displayedSrc ? undefined : alt}
    >
      {/* Obsidian editorial geometric cover shown when no image has decoded yet */}
      <div
        className={`flex h-full w-full items-center justify-center transition-opacity duration-200 ${
          hasVisibleImage ? 'opacity-0' : 'opacity-100'
        }`}
        style={{
          background: `radial-gradient(circle at 30% 24%, ${c2} 0%, ${c1} 68%, #09090d 100%)`,
        }}
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 100 100"
          className="h-full w-full opacity-75"
          preserveAspectRatio="xMidYMid slice"
        >
          {motif === 'waves' && (
            <>
              <path d="M-8 66 Q 22 44, 50 62 T 108 56" fill="none" stroke={c3} strokeOpacity="0.28" strokeWidth="1.5" />
              <path d="M-8 78 Q 25 56, 54 74 T 108 68" fill="none" stroke={c3} strokeOpacity="0.2" strokeWidth="1.2" />
              <path d="M-8 36 Q 28 20, 58 34 T 108 26" fill="none" stroke={c3} strokeOpacity="0.16" strokeWidth="1" />
            </>
          )}
          {motif === 'bars' && (
            <>
              <rect x="16" y="54" width="6" height="32" rx="3" fill={c3} fillOpacity="0.2" />
              <rect x="28" y="34" width="6" height="52" rx="3" fill={c3} fillOpacity="0.28" />
              <rect x="40" y="44" width="6" height="42" rx="3" fill={c3} fillOpacity="0.22" />
              <rect x="52" y="24" width="6" height="62" rx="3" fill={c3} fillOpacity="0.3" />
              <rect x="64" y="40" width="6" height="46" rx="3" fill={c3} fillOpacity="0.22" />
              <rect x="76" y="56" width="6" height="30" rx="3" fill={c3} fillOpacity="0.18" />
            </>
          )}
          {motif === 'prism' && (
            <>
              <polygon points="50,12 88,78 12,78" fill={c3} fillOpacity="0.06" stroke={c3} strokeOpacity="0.28" strokeWidth="1.2" />
              <polygon points="50,24 76,72 24,72" fill="none" stroke={c3} strokeOpacity="0.18" strokeWidth="1" />
              <line x1="50" y1="12" x2="50" y2="86" stroke={c3} strokeOpacity="0.14" strokeWidth="1" />
            </>
          )}
          {motif === 'horizon' && (
            <>
              <circle cx="50" cy="48" r="22" fill={c3} fillOpacity="0.12" stroke={c3} strokeOpacity="0.28" strokeWidth="1.2" />
              <line x1="8" y1="62" x2="92" y2="62" stroke={c3} strokeOpacity="0.32" strokeWidth="1.4" />
              <line x1="18" y1="71" x2="82" y2="71" stroke={c3} strokeOpacity="0.2" strokeWidth="1" />
              <line x1="30" y1="80" x2="70" y2="80" stroke={c3} strokeOpacity="0.14" strokeWidth="1" />
            </>
          )}
          {motif === 'grid' && (
            <>
              <path d="M25 0 V100 M50 0 V100 M75 0 V100 M0 25 H100 M0 50 H100 M0 75 H100" stroke={c3} strokeOpacity="0.16" strokeWidth="1" />
              <rect x="25" y="25" width="50" height="50" fill={c3} fillOpacity="0.06" stroke={c3} strokeOpacity="0.26" strokeWidth="1.2" />
              <circle cx="50" cy="50" r="14" fill="none" stroke={c3} strokeOpacity="0.22" strokeWidth="1" />
            </>
          )}
          {motif === 'rings' && (
            <>
              <circle cx="50" cy="50" r="36" fill="none" stroke={c3} strokeOpacity="0.24" strokeWidth="1.2" />
              <circle cx="50" cy="50" r="24" fill="none" stroke={c3} strokeOpacity="0.18" strokeWidth="1" />
              <circle cx="50" cy="50" r="10" fill={c3} fillOpacity="0.12" />
            </>
          )}
        </svg>
      </div>

      {!hasVisibleImage && !activeSrc && (
        <span
          className="pointer-events-none absolute inset-0 flex items-center justify-center font-display text-[clamp(12px,30cqw,52px)] leading-none font-bold tracking-wide text-[#FCFCFC]/92 drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)]"
          aria-hidden="true"
        >
          {monogram}
        </span>
      )}

      {/* Double-buffer base layer: keeps previous decoded cover visible during upgrades/switches */}
      {displayedSrc && displayedSrc !== activeSrc && (
        <img
          src={displayedSrc}
          alt={alt}
          aria-hidden={loaded && Boolean(activeSrc) ? true : undefined}
          referrerPolicy="no-referrer"
          decoding="async"
          draggable={false}
          className={`absolute inset-0 h-full w-full select-none object-cover ${
            isLetterboxedYouTubeThumb(displayedSrc) ? 'scale-[1.38]' : ''
          }`}
        />
      )}

      {activeSrc && (
        <img
          ref={imgRef}
          src={activeSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          loading={priority || isArtworkUrlLoaded(activeSrc) ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : 'auto'}
          draggable={false}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (isYouTubePlaceholderImage(activeSrc, img.naturalWidth, img.naturalHeight)) {
              handleImageError(true);
              return;
            }
            markSuccess(activeSrc);
          }}
          onError={() => handleImageError(false)}
          className={`absolute inset-0 h-full w-full select-none object-cover ${
            isLetterboxedYouTubeThumb(activeSrc) ? 'scale-[1.38]' : ''
          } ${
            loaded || displayedSrc === activeSrc
              ? 'opacity-100'
              : 'opacity-0 transition-opacity duration-200'
          }`}
        />
      )}
    </div>
  );
}
