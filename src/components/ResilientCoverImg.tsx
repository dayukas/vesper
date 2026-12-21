import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  buildArtworkCandidateChain,
  isYouTubePlaceholderImage,
  markArtworkUrlFailed,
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

const RETRY_DELAYS_MS = [1500, 4000];

/**
 * Drop-in replacement for raw `<img>` cover slots (collages, artist portraits, heroes, backdrops).
 * - Detects cached images synchronously in useLayoutEffect (zero flash).
 * - Detects YouTube's 120x90 gray placeholder image (which doesn't fire onError) and skips to hqdefault.
 * - Falls back through URL variants & `/api/artwork/proxy` with bounded backoff retries.
 * - Never overrides caller opacity classes once loaded (only hides with `opacity-0` while loading).
 */
export function ResilientCoverImg({
  src,
  fallbackSrc,
  alt,
  targetPx = 544,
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
  const lastIdentityRef = useRef('');

  const [reloadNonce, setReloadNonce] = useState(0);
  const [autoRetryCount, setAutoRetryCount] = useState(0);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);

  loadedRef.current = loaded;

  const sourceIdentity = `${src ?? ''}|${targetPx}|${fallbackSrc ?? ''}`;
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
    // Keep loaded state smooth if the incoming element is already decoded in browser cache
    const img = imgRef.current;
    const isAlreadyDecoded = Boolean(
      img &&
        img.complete &&
        img.naturalWidth > 0 &&
        !isYouTubePlaceholderImage(img.currentSrc || img.src, img.naturalWidth, img.naturalHeight)
    );
    if (!isAlreadyDecoded) {
      setLoaded(false);
    }
  }, [sourceIdentity]);

  // Register global reload & reconnect listeners ONCE (never churn on loaded flips)
  useEffect(() => {
    const handleReload = () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      notifiedFailRef.current = false;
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

  const advanceOrRetry = (failedUrl?: string) => {
    if (failedUrl) markArtworkUrlFailed(failedUrl);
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

  // Detect cached images synchronously before paint (zero flash) & reject YouTube 120x90 placeholders
  useLayoutEffect(() => {
    const img = imgRef.current;
    if (!img || !activeSrc || !img.complete) return;
    if (img.naturalWidth > 0) {
      if (isYouTubePlaceholderImage(activeSrc, img.naturalWidth, img.naturalHeight)) {
        advanceOrRetry(activeSrc);
        return;
      }
      setLoaded(true);
      onLoaded?.();
    }
  }, [activeSrc]);

  if (!activeSrc) {
    return <>{fallback}</>;
  }

  return (
    <img
      ref={imgRef}
      src={activeSrc}
      alt={decorative ? '' : alt}
      aria-hidden={decorative ? true : undefined}
      referrerPolicy="no-referrer"
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : 'auto'}
      onLoad={(e) => {
        const img = e.currentTarget;
        if (isYouTubePlaceholderImage(activeSrc, img.naturalWidth, img.naturalHeight)) {
          advanceOrRetry(activeSrc);
          return;
        }
        setLoaded(true);
        onLoaded?.();
      }}
      onError={() => advanceOrRetry(activeSrc)}
      className={`${className} transition-opacity duration-200 ${loaded ? '' : 'opacity-0'}`}
    />
  );
}
