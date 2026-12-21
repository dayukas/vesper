import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  buildArtworkCandidateChain,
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

const RETRY_DELAYS_MS = [1200, 3400];

/**
 * Drop-in replacement for raw `<img>` cover slots (collages, artist portraits, heroes, backdrops).
 * Automatically falls back through URL variants & `/api/artwork/proxy`, retries transient errors,
 * reloads on `vesper:reload-covers` or browser `online` events, and never shows a broken image icon.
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

  const [reloadNonce, setReloadNonce] = useState(0);
  const [autoRetryCount, setAutoRetryCount] = useState(0);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);

  const candidates = useMemo(
    () => buildArtworkCandidateChain(src, targetPx, fallbackSrc, reloadNonce),
    [src, targetPx, fallbackSrc, reloadNonce]
  );
  const sourceIdentity = `${src ?? ''}|${targetPx}|${fallbackSrc ?? ''}`;

  useEffect(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    notifiedFailRef.current = false;
    setReloadNonce(0);
    setAutoRetryCount(0);
    setCandidateIdx(0);
    setLoaded(false);
  }, [sourceIdentity]);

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
      if (!loaded) handleReload();
    };
    window.addEventListener(VESPER_RELOAD_COVERS_EVENT, handleReload);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener(VESPER_RELOAD_COVERS_EVENT, handleReload);
      window.removeEventListener('online', handleOnline);
    };
  }, [loaded]);

  useEffect(() => {
    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, []);

  const activeSrc = candidates[candidateIdx];

  useEffect(() => {
    const img = imgRef.current;
    if (img && activeSrc && img.complete && img.naturalWidth > 0) {
      setLoaded(true);
      onLoaded?.();
    }
  }, [activeSrc, onLoaded]);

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
      onLoad={() => {
        setLoaded(true);
        onLoaded?.();
      }}
      onError={() => {
        if (candidateIdx + 1 < candidates.length) {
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
      }}
      className={`${className} transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-0'}`}
    />
  );
}
