import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ArtworkVariant } from '../types/music';
import {
  buildArtworkCandidateChain,
  isYouTubePlaceholderImage,
  markArtworkUrlFailed,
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
  /** Target CDN cover dimension in px (defaults to 544 for sharp square sleeves). */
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
const RETRY_DELAYS_MS = [1200, 3400];

/**
 * Resilient, auto-reloading album cover component.
 * Renders the styled obsidian geometric sleeve instantly underneath, tries direct
 * and same-origin proxy candidates, automatically retries transient CDN/429 hiccups,
 * and listens for network recovery and manual cover refresh events.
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
  onPrimaryFailed,
  onImageExhausted,
}: ArtworkProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const exhaustedNotifiedUrlRef = useRef<string | undefined>(undefined);
  const primaryFailedNotifiedUrlRef = useRef<string | undefined>(undefined);

  const loadedRef = useRef(false);
  const lastIdentityRef = useRef('');

  const [reloadNonce, setReloadNonce] = useState(0);
  const [autoRetryCount, setAutoRetryCount] = useState(0);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);

  const rawPalette = artwork?.palette;
  const c1 = rawPalette?.[0] || DEFAULT_FALLBACK_PALETTE[0];
  const c2 = rawPalette?.[1] || DEFAULT_FALLBACK_PALETTE[1];
  const c3 = rawPalette?.[2] || DEFAULT_FALLBACK_PALETTE[2];
  const imageUrl = artwork?.imageUrl;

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

  // Reset retry state cleanly whenever the track's cover URL changes (before paint to prevent flashing)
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
    setLoaded(false);
  }, [sourceIdentity]);

  // Listen for global cover reload requests or online reconnection once (never churn on loaded flips)
  useEffect(() => {
    const handleReload = () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      setAutoRetryCount(0);
      setCandidateIdx(0);
      setLoaded(false);
      setReloadNonce((n) => n + 1);
    };
    const handleOnline = () => {
      if (!loadedRef.current) handleReload();
    };
    window.addEventListener(VESPER_RELOAD_COVERS_EVENT, handleReload);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener(VESPER_RELOAD_COVERS_EVENT, handleReload);
      window.removeEventListener('online', handleOnline);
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

  // Immediately reveal images that were already decoded/cached before paint (zero flash)
  useLayoutEffect(() => {
    const img = imgRef.current;
    if (!img || !activeSrc || !img.complete) return;
    if (img.naturalWidth > 0) {
      if (isYouTubePlaceholderImage(activeSrc, img.naturalWidth, img.naturalHeight)) {
        markArtworkUrlFailed(activeSrc);
        handleImageError();
        return;
      }
      setLoaded(true);
    }
  }, [activeSrc]);

  const handleImageError = () => {
    if (activeSrc) markArtworkUrlFailed(activeSrc);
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

    // Schedule bounded automatic retry with fresh proxy cache-buster for transient CDN/429 glitches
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

  const monogram = (artwork?.monogram || alt.trim().charAt(0) || 'V').slice(0, 2).toUpperCase();

  return (
    <div
      className={`relative shrink-0 overflow-hidden bg-[#09090d] ${sizeClass} ${roundedClass} ${className}`}
      role={activeSrc ? undefined : 'img'}
      aria-label={activeSrc ? undefined : alt}
    >
      {/* Minimal obsidian fallback sleeve (quiet, non-distracting while loading or when art is absent) */}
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
          onLoad={(e) => {
            const img = e.currentTarget;
            if (isYouTubePlaceholderImage(activeSrc, img.naturalWidth, img.naturalHeight)) {
              handleImageError();
              return;
            }
            setLoaded(true);
          }}
          onError={handleImageError}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${
            isLetterboxedYouTubeThumb(activeSrc) ? 'scale-[1.38]' : ''
          } ${loaded ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </div>
  );
}
