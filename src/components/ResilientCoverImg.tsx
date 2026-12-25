import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  buildArtworkCandidateChain,
  isArtworkUrlLoaded,
  isYouTubePlaceholderImage,
  markArtworkUrlFailed,
  markArtworkUrlLoaded,
  VESPER_RELOAD_COVERS_EVENT,
} from '../utils/artworkCandidates';

interface ResilientCoverImgProps {
  src?: string;
  fallbackSrc?: string;
  alt: string;
  targetPx?: number;
  className?: string;
  priority?: boolean;
  decorative?: boolean;
  fallback?: ReactNode;
  onAllFailed?: () => void;
  onLoaded?: () => void;
}

const RETRY_DELAYS_MS = [1500, 3500, 7500];

/**
 * Zero-flicker, double-buffered cover image for full-bleed slots (heroes, portraits, Daily/Top Mix cards).
 * - Shares an in-memory loaded URL registry so remounts render immediately at full opacity.
 * - Keeps the last decoded image visible while an upgraded URL downloads (no blank flash on artist portrait swaps).
 * - Detects synchronously failed images (`complete && naturalWidth === 0`) and YouTube 120x90 placeholders.
 * - Auto-recovers on global reload, network reconnect, and tab refocus.
 */
export function ResilientCoverImg({
  src,
  fallbackSrc,
  alt,
  targetPx = 500,
  className = '',
  priority = false,
  decorative = false,
  fallback = null,
  onAllFailed,
  onLoaded,
}: ResilientCoverImgProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const notifiedFailRef = useRef(false);
  const loadedRef = useRef(false);

  const initialPrimary = useMemo(
    () => buildArtworkCandidateChain(src, targetPx, fallbackSrc, 0)[0],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [reloadNonce, setReloadNonce] = useState(0);
  const [autoRetryCount, setAutoRetryCount] = useState(0);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [loaded, setLoaded] = useState(() => Boolean(initialPrimary && isArtworkUrlLoaded(initialPrimary)));
  const [displayedSrc, setDisplayedSrc] = useState<string | null>(() =>
    initialPrimary && isArtworkUrlLoaded(initialPrimary) ? initialPrimary : null
  );

  loadedRef.current = loaded;

  const sourceIdentity = `${src ?? ''}|${targetPx}|${fallbackSrc ?? ''}`;
  const lastIdentityRef = useRef(sourceIdentity);
  const candidates = useMemo(
    () => buildArtworkCandidateChain(src, targetPx, fallbackSrc, reloadNonce),
    [src, targetPx, fallbackSrc, reloadNonce]
  );

  useLayoutEffect(() => {
    if (lastIdentityRef.current === sourceIdentity) return;
    lastIdentityRef.current = sourceIdentity;
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    notifiedFailRef.current = false;
    setReloadNonce(0);
    setAutoRetryCount(0);
    setCandidateIdx(0);

    const nextFirst = buildArtworkCandidateChain(src, targetPx, fallbackSrc, 0)[0];
    if (!src && !fallbackSrc) {
      setDisplayedSrc(null);
      setLoaded(false);
    } else if (nextFirst && isArtworkUrlLoaded(nextFirst)) {
      setDisplayedSrc(nextFirst);
      setLoaded(true);
    } else {
      // Keep displayedSrc visible while incoming cover downloads
      setLoaded(false);
    }
  }, [sourceIdentity, src, targetPx, fallbackSrc]);

  // Register global reload, reconnect & tab refocus listeners ONCE
  useEffect(() => {
    const handleReload = () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      notifiedFailRef.current = false;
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
    onLoaded?.();
  };

  const advanceOrRetry = (failedUrl?: string, permanent = false) => {
    if (failedUrl) markArtworkUrlFailed(failedUrl, { permanent });
    if (candidateIdx + 1 < candidates.length) {
      setLoaded(false);
      setCandidateIdx((prev) => prev + 1);
      return;
    }

    setLoaded(false);
    setCandidateIdx(candidates.length);

    if (autoRetryCount < RETRY_DELAYS_MS.length && (src || fallbackSrc)) {
      const delay = RETRY_DELAYS_MS[autoRetryCount];
      if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        setAutoRetryCount((c) => c + 1);
        setCandidateIdx(0);
        setReloadNonce((n) => n + 1);
      }, delay);
    } else if (!notifiedFailRef.current) {
      notifiedFailRef.current = true;
      onAllFailed?.();
    }
  };

  // Detect cached images synchronously before paint OR immediately recover from failed loads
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
        advanceOrRetry(activeSrc, true);
        return;
      }
      markSuccess(activeSrc);
    } else {
      advanceOrRetry(activeSrc, false);
    }
  }, [activeSrc, sourceIdentity, reloadNonce]);

  if (!activeSrc && !displayedSrc) {
    return <>{fallback}</>;
  }

  // If we have a previously decoded cover being replaced by a new URL, keep it visible underneath
  if (displayedSrc && activeSrc && displayedSrc !== activeSrc) {
    return (
      <>
        <img
          src={displayedSrc}
          alt={decorative ? '' : alt}
          aria-hidden={decorative ? true : undefined}
          referrerPolicy="no-referrer"
          decoding="async"
          draggable={false}
          className={className}
        />
        <img
          ref={imgRef}
          src={activeSrc}
          alt=""
          aria-hidden
          referrerPolicy="no-referrer"
          loading={priority || isArtworkUrlLoaded(activeSrc) ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={priority ? 'high' : 'auto'}
          draggable={false}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (isYouTubePlaceholderImage(activeSrc, img.naturalWidth, img.naturalHeight)) {
              advanceOrRetry(activeSrc, true);
              return;
            }
            markSuccess(activeSrc);
          }}
          onError={() => advanceOrRetry(activeSrc, false)}
          className={`absolute inset-0 ${className} transition-opacity duration-200 ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </>
    );
  }

  const singleSrc = activeSrc ?? displayedSrc!;
  const showImmediately = loaded || singleSrc === displayedSrc || isArtworkUrlLoaded(singleSrc);

  return (
    <img
      ref={imgRef}
      src={singleSrc}
      alt={decorative ? '' : alt}
      aria-hidden={decorative ? true : undefined}
      referrerPolicy="no-referrer"
      loading={priority || showImmediately ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : 'auto'}
      draggable={false}
      onLoad={(e) => {
        const img = e.currentTarget;
        if (isYouTubePlaceholderImage(singleSrc, img.naturalWidth, img.naturalHeight)) {
          advanceOrRetry(singleSrc, true);
          return;
        }
        markSuccess(singleSrc);
      }}
      onError={() => advanceOrRetry(singleSrc, false)}
      className={`${className} ${
        showImmediately ? '' : 'opacity-0 transition-opacity duration-200'
      }`}
    />
  );
}
