import { memo, useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Check,
  Film,
  Image as ImageIcon,
  Layers,
  PanelRightClose,
  Plus,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { Track } from '../types/music';
import { formatDisplayArtist, formatDisplayTitle } from '../utils/formatters';
import { getTrackFallbackArtworkUrl, reportBrokenTrackArtwork } from '../utils/artworkCandidates';
import {
  buildYouTubeCanvasPlayerVars,
  CANVAS_MAX_CLIP_SEC,
  CANVAS_MODE_OPTIONS,
  clearTrackCanvasOverride,
  computeCanvasLoopWindow,
  getCanvasMotionVariant,
  getTrackCanvasKey,
  getTrackCanvasOverride,
  isAllowedAppleMotionUrl,
  isAllowedAppleVideoUrl,
  isAllowedDailymotionProxyUrl,
  isAllowedSpotifyCanvasUrl,
  isLowQualityCachedCanvasLookup,
  loadCanvasPreferences,
  resolveActiveCanvasSource,
  saveCanvasPreferences,
  saveTrackCanvasOverride,
  type CanvasLookupResult,
  type CanvasPreferences,
  type CanvasSegmentPreset,
  type CanvasViewMode,
  type TrackCanvasOverride,
} from '../utils/canvasClip';
import { resolveApiUrl } from '../utils/apiBase';
import {
  lookupTrackCanvasClips,
  peekCachedCanvasLookup,
  shouldRefreshCachedCanvasForSpotifyAuth,
  warmSpotifyCanvasArchive,
} from '../services/canvasClipService';
import { loadYouTubeIframeApi, type YTPlayerInstance } from '../services/youtubePlayerService';
import { ArtistLinks } from './ArtistLinks';
import { Artwork } from './Artwork';

interface NowPlayingCanvasCardProps {
  track: Track;
  queueContextLabel?: string;
  isPlaying: boolean;
  isLiked: boolean;
  canvasEnabled: boolean;
  onToggleCanvasEnabled?: (enabled: boolean) => void;
  onClosePanel: () => void;
  onToggleLike?: () => void;
  onMoreLikeThis?: () => void;
  onOpenArtist?: (artistName: string) => void;
  onShareTrack?: (track: Track) => void;
}

function useReducedMotionPref(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const check = () => {
      const attrReduced = document.documentElement.getAttribute('data-reduce-motion') === 'true';
      const mediaReduced =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      setReduced(attrReduced || mediaReduced);
    };
    check();
    const obs = new MutationObserver(check);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-reduce-motion'] });
    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    mq?.addEventListener?.('change', check);
    return () => {
      obs.disconnect();
      mq?.removeEventListener?.('change', check);
    };
  }, []);

  return reduced;
}

export const NowPlayingCanvasCard = memo(function NowPlayingCanvasCard({
  track,
  queueContextLabel,
  isPlaying,
  isLiked,
  canvasEnabled,
  onToggleCanvasEnabled,
  onClosePanel,
  onToggleLike,
  onMoreLikeThis,
  onOpenArtist,
  onShareTrack,
}: NowPlayingCanvasCardProps) {
  const reduceMotion = useReducedMotionPref();
  const trackKey = getTrackCanvasKey(track);
  const songIdentity = `${(track.artist || '').toLowerCase().trim()}::${(track.title || '').toLowerCase().trim()}`;

  const [prefs, setPrefs] = useState<CanvasPreferences>(loadCanvasPreferences);
  const [override, setOverride] = useState<TrackCanvasOverride | null>(() => getTrackCanvasOverride(trackKey));
  const [localBlobUrl, setLocalBlobUrl] = useState<string | null>(null);
  const [lookup, setLookup] = useState<CanvasLookupResult | null>(() => peekCachedCanvasLookup(track));
  const [lookupDone, setLookupDone] = useState<boolean>(() => Boolean(peekCachedCanvasLookup(track)));
  const [lookupRetryNonce, setLookupRetryNonce] = useState(0);
  const [clipReady, setClipReady] = useState(false);
  const [clipPlaying, setClipPlaying] = useState(false);
  const [spotifyFailedUrl, setSpotifyFailedUrl] = useState<string | null>(null);
  const [appleFailedUrl, setAppleFailedUrl] = useState<string | null>(null);
  const [appleVideoFailedUrl, setAppleVideoFailedUrl] = useState<string | null>(null);
  const [dailymotionFailedUrl, setDailymotionFailedUrl] = useState<string | null>(null);
  const [ytFailedIds, setYtFailedIds] = useState<string[]>([]);
  const [videoFailedUrl, setVideoFailedUrl] = useState<string | null>(null);
  const [videoDurationSec, setVideoDurationSec] = useState<number>(track.durationSec || 180);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pageHidden, setPageHidden] = useState(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );

  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const pageHiddenRef = useRef(pageHidden);
  pageHiddenRef.current = pageHidden;

  // Track visibility state so background tabs never burn video decoding
  useEffect(() => {
    const onVis = () => setPageHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Preload the tiny Spotify Canvas archive index once so direct lookups feel instantaneous
  useEffect(() => {
    if (canvasEnabled) warmSpotifyCanvasArchive();
  }, [canvasEnabled]);

  // Close compact popover on outside click / Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  // Cleanup any local object URLs on unmount or replacement
  useEffect(() => {
    return () => {
      if (localBlobUrl) URL.revokeObjectURL(localBlobUrl);
    };
  }, [localBlobUrl]);

  const trackDurationRef = useRef(track.durationSec || 180);
  trackDurationRef.current = track.durationSec || 180;

  const lastSongIdentityRef = useRef<string>(songIdentity);
  const lookupSongIdentityRef = useRef<string>(songIdentity);

  // Reset per-track Canvas state only when the actual song changes (artist::title).
  // Preview -> full-track upgrades change track.id (sp-* -> yt-*) for the SAME song,
  // so keeping the active clip/lookup avoids flashing back to "Finding clip..." or closing the menu.
  useEffect(() => {
    const nextOverride = getTrackCanvasOverride(trackKey);
    setOverride(nextOverride);
    const sameSong = lastSongIdentityRef.current === songIdentity;
    lastSongIdentityRef.current = songIdentity;
    if (sameSong) {
      return;
    }
    const cached = peekCachedCanvasLookup(track);
    lookupSongIdentityRef.current = songIdentity;
    setLookup(cached);
    setLookupDone(Boolean(cached));
    setLookupRetryNonce(0);
    setMenuOpen(false);
    setClipReady(false);
    setClipPlaying(false);
    setSpotifyFailedUrl(null);
    setAppleFailedUrl(null);
    setAppleVideoFailedUrl(null);
    setDailymotionFailedUrl(null);
    setYtFailedIds([]);
    setVideoFailedUrl(null);
    setVideoDurationSec(trackDurationRef.current);
    setLocalBlobUrl(null);
  }, [trackKey, songIdentity]);

  const effectiveMode: CanvasViewMode = !canvasEnabled
    ? 'cover'
    : override?.mode ?? prefs.defaultMode;

  const effectivePreset: CanvasSegmentPreset = override?.preset ?? 'hook';
  const effectiveClipLen = override?.clipDurationSec ?? prefs.clipDurationSec;

  const loopWindow = useMemo(
    () =>
      computeCanvasLoopWindow(videoDurationSec || track.durationSec || 180, {
        preset: effectivePreset,
        clipDurationSec: effectiveClipLen,
        customStartSec: override?.customStartSec,
      }),
    [videoDurationSec, track.durationSec, effectivePreset, effectiveClipLen, override?.customStartSec]
  );

  const loopWindowRef = useRef(loopWindow);
  loopWindowRef.current = loopWindow;

  const activeLookupMatchesSong = Boolean(
    lookup && (lookup.trackKey === trackKey || lookupSongIdentityRef.current === songIdentity)
  );
  const activeLookupRef = useRef<CanvasLookupResult | null>(null);
  activeLookupRef.current = activeLookupMatchesSong ? lookup : null;

  const trackRef = useRef(track);
  trackRef.current = track;
  const spotifyUpgradeAttemptedRef = useRef<string | null>(null);

  // Fetch Spotify Canvas + Apple Motion + official MV candidates in parallel when in 'clip' mode.
  // Keyed on songIdentity (not trackKey/track.spotifyUri) so preview->full-track upgrades never abort
  // an in-flight lookup or reset the safety timer / flash "Finding clip...".
  useEffect(() => {
    const activeTrack = trackRef.current;
    if (!canvasEnabled || effectiveMode !== 'clip' || reduceMotion || activeTrack.isLive) {
      setLookup(null);
      setLookupDone(false);
      return;
    }

    if (lookupRetryNonce > 0) {
      spotifyUpgradeAttemptedRef.current = null;
    }

    const cached = lookupRetryNonce === 0 ? peekCachedCanvasLookup(activeTrack) : null;
    const needsBackgroundRefresh = Boolean(
      cached &&
        (isLowQualityCachedCanvasLookup(cached) || shouldRefreshCachedCanvasForSpotifyAuth(cached))
    );
    if (cached && !needsBackgroundRefresh) {
      lookupSongIdentityRef.current = songIdentity;
      setLookup(cached);
      setLookupDone(true);
      return;
    }
    if (cached) {
      lookupSongIdentityRef.current = songIdentity;
      setLookup(cached);
    }

    const alreadyHasSpotifyCanvas = Boolean(
      activeLookupRef.current?.spotifyCanvasUrl &&
        lookupSongIdentityRef.current === songIdentity
    );
    if (lookupRetryNonce === 0 && alreadyHasSpotifyCanvas) {
      setLookupDone(true);
      return;
    }

    const controller = new AbortController();
    const initialSpotifyUri = activeTrack.spotifyUri || '';
    const alreadyHasClip = Boolean(
      activeLookupRef.current?.spotifyCanvasUrl ||
        activeLookupRef.current?.appleMotionUrl ||
        activeLookupRef.current?.appleVideoUrl ||
        activeLookupRef.current?.dailymotionHlsUrl ||
        activeLookupRef.current?.stockMp4Url
    );
    const alreadyHasRichClip = Boolean(
      activeLookupRef.current?.spotifyCanvasUrl ||
        activeLookupRef.current?.appleMotionUrl ||
        activeLookupRef.current?.appleVideoUrl ||
        activeLookupRef.current?.dailymotionHlsUrl
    );
    const alreadyResolvedSameSong =
      lookupSongIdentityRef.current === songIdentity && activeLookupRef.current !== null;

    // Never flash back to "Finding clip..." if spotifyUri or track.id updates for the same song
    if ((!alreadyHasClip && !alreadyResolvedSameSong) || lookupRetryNonce > 0) {
      setLookupDone(false);
    }

    // Settle briefly (150ms) before starting uncached network lookups or worker streams
    // so rapid consecutive track skips cancel queued fetches cleanly.
    let uiSafetyTimer: number | null = null;
    const settleDelayMs = lookupRetryNonce > 0 ? 0 : 150;
    const lookupStartTimer = window.setTimeout(() => {
      if (controller.signal.aborted) return;

      // Hard UI safety cap so "Finding clip..." can never linger even on stalled networks/IPC
      uiSafetyTimer = window.setTimeout(() => {
        if (!controller.signal.aborted) {
          setLookupDone(true);
        }
      }, 3_800);

      const handlePartial = (partial: CanvasLookupResult) => {
        if (controller.signal.aborted) return;
        const wasSameSong = lookupSongIdentityRef.current === songIdentity;
        lookupSongIdentityRef.current = songIdentity;
        setLookup((prev) => {
          if (!prev || (!wasSameSong && prev.trackKey !== partial.trackKey)) {
            return partial;
          }
          return {
            ...prev,
            ...partial,
            spotifyCanvasUrl: partial.spotifyCanvasUrl ?? prev.spotifyCanvasUrl,
            spotifyCanvasUri: partial.spotifyCanvasUri ?? prev.spotifyCanvasUri,
            appleMotionUrl: partial.appleMotionUrl ?? prev.appleMotionUrl,
            appleMotionAspect: partial.appleMotionAspect ?? prev.appleMotionAspect,
            appleMotionPosterUrl: partial.appleMotionPosterUrl ?? prev.appleMotionPosterUrl,
            appleVideoUrl: partial.appleVideoUrl ?? prev.appleVideoUrl,
            appleVideoPosterUrl: partial.appleVideoPosterUrl ?? prev.appleVideoPosterUrl,
            dailymotionHlsUrl: partial.dailymotionHlsUrl ?? prev.dailymotionHlsUrl,
            youtubeCandidates:
              partial.youtubeCandidates.length > 0 ? partial.youtubeCandidates : prev.youtubeCandidates,
          };
        });
      };

      void lookupTrackCanvasClips(trackRef.current, controller.signal, {
        forceRefresh: lookupRetryNonce > 0,
        backgroundRefresh: lookupRetryNonce === 0 && needsBackgroundRefresh,
        onPartial: handlePartial,
      }).then((res) => {
        if (!controller.signal.aborted) {
          if (uiSafetyTimer !== null) window.clearTimeout(uiSafetyTimer);
          const resHasRichClip = Boolean(
            res?.spotifyCanvasUrl ||
              res?.appleMotionUrl ||
              res?.appleVideoUrl ||
              res?.dailymotionHlsUrl
          );
          const shouldApply =
            Boolean(res && (!alreadyHasRichClip || resHasRichClip || lookupRetryNonce > 0)) ||
            (!res && !alreadyHasClip);
          if (shouldApply) {
            lookupSongIdentityRef.current = songIdentity;
            setLookup(res);
          }
          setLookupDone(true);

          // If a Spotify URI arrived while this lookup was in flight and we still have no Spotify Canvas,
          // do one silent background upgrade without flashing "Finding clip...".
          const latestTrack = trackRef.current;
          if (
            latestTrack.spotifyUri &&
            latestTrack.spotifyUri !== initialSpotifyUri &&
            !res?.spotifyCanvasUrl &&
            spotifyUpgradeAttemptedRef.current !== `${songIdentity}:${latestTrack.spotifyUri}`
          ) {
            spotifyUpgradeAttemptedRef.current = `${songIdentity}:${latestTrack.spotifyUri}`;
            void lookupTrackCanvasClips(latestTrack, controller.signal, {
              backgroundRefresh: true,
              onPartial: handlePartial,
            }).then((upgraded) => {
              if (!controller.signal.aborted && upgraded?.spotifyCanvasUrl) {
                lookupSongIdentityRef.current = songIdentity;
                setLookup(upgraded);
              }
            });
          }
        }
      });
    }, settleDelayMs);

    return () => {
      window.clearTimeout(lookupStartTimer);
      if (uiSafetyTimer !== null) window.clearTimeout(uiSafetyTimer);
      controller.abort();
    };
  }, [canvasEnabled, effectiveMode, reduceMotion, songIdentity, track.isLive, lookupRetryNonce]);

  const activeLookup = activeLookupMatchesSong ? lookup : null;

  const ytFailedSet = useMemo(() => new Set(ytFailedIds), [ytFailedIds]);
  const markYtFailed = (id: string) => {
    setYtFailedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  const hasSpotifyCanvasOption = Boolean(
    activeLookup?.spotifyCanvasUrl &&
      isAllowedSpotifyCanvasUrl(activeLookup.spotifyCanvasUrl) &&
      activeLookup.spotifyCanvasUrl !== spotifyFailedUrl
  );
  const hasAppleOption = Boolean(
    activeLookup?.appleMotionUrl &&
      isAllowedAppleMotionUrl(activeLookup.appleMotionUrl) &&
      activeLookup.appleMotionUrl !== appleFailedUrl
  );
  const hasAppleVideoOption = Boolean(
    activeLookup?.appleVideoUrl &&
      isAllowedAppleVideoUrl(activeLookup.appleVideoUrl) &&
      activeLookup.appleVideoUrl !== appleVideoFailedUrl
  );
  const hasDailymotionOption = Boolean(
    activeLookup?.dailymotionHlsUrl &&
      isAllowedDailymotionProxyUrl(activeLookup.dailymotionHlsUrl) &&
      activeLookup.dailymotionHlsUrl !== dailymotionFailedUrl
  );
  const hasServerBackup = Boolean(activeLookup?.stockMp4Url);
  const hasBackupStockRef = useRef(hasServerBackup);
  hasBackupStockRef.current = hasServerBackup;
  const ytRetryLimit = hasServerBackup ? 1 : 2;
  const eligibleYtCandidates = useMemo(() => {
    const raw = activeLookup?.youtubeCandidates ?? [];
    return raw.filter((c) => {
      if (!c.videoId || ytFailedSet.has(c.videoId)) return false;
      if (hasServerBackup && c.kind === 'video' && c.score < 50) return false;
      return c.score >= 10;
    });
  }, [activeLookup?.youtubeCandidates, hasServerBackup, ytFailedSet]);

  const hasYouTubeOption = Boolean(
    ytFailedIds.length < ytRetryLimit && eligibleYtCandidates.length > 0
  );
  const hasVideoAltOption = hasAppleVideoOption || hasDailymotionOption || hasYouTubeOption;

  const resolvedSource = useMemo(() => {
    const ytBudgetExhausted = ytFailedIds.length >= ytRetryLimit;
    const safeLookup: CanvasLookupResult | null = activeLookup
      ? {
          ...activeLookup,
          spotifyCanvasUrl:
            activeLookup.spotifyCanvasUrl &&
            isAllowedSpotifyCanvasUrl(activeLookup.spotifyCanvasUrl) &&
            activeLookup.spotifyCanvasUrl !== spotifyFailedUrl
              ? activeLookup.spotifyCanvasUrl
              : undefined,
          appleMotionUrl:
            activeLookup.appleMotionUrl && activeLookup.appleMotionUrl !== appleFailedUrl
              ? activeLookup.appleMotionUrl
              : undefined,
          appleVideoUrl:
            activeLookup.appleVideoUrl && activeLookup.appleVideoUrl !== appleVideoFailedUrl
              ? activeLookup.appleVideoUrl
              : undefined,
          dailymotionHlsUrl:
            activeLookup.dailymotionHlsUrl &&
            isAllowedDailymotionProxyUrl(activeLookup.dailymotionHlsUrl) &&
            activeLookup.dailymotionHlsUrl !== dailymotionFailedUrl
              ? activeLookup.dailymotionHlsUrl
              : undefined,
          youtubeCandidates: ytBudgetExhausted ? [] : eligibleYtCandidates,
          stockMp4Url:
            activeLookup.stockMp4Url && activeLookup.stockMp4Url !== videoFailedUrl
              ? activeLookup.stockMp4Url
              : undefined,
        }
      : null;

    // Wait for lookup before falling back to track.youtubeVideoId
    const trackForResolve =
      lookupDone && !ytBudgetExhausted && !(track.youtubeVideoId && ytFailedSet.has(track.youtubeVideoId))
        ? track
        : { ...track, youtubeVideoId: undefined };
    const raw = resolveActiveCanvasSource({
      mode: effectiveMode,
      reduceMotion,
      track: trackForResolve,
      override,
      localBlobUrl,
      lookup: safeLookup,
    });

    if (raw.sourceKind === 'youtube_clip' && raw.youtubeVideoId && (ytBudgetExhausted || ytFailedSet.has(raw.youtubeVideoId))) {
      if (safeLookup?.stockMp4Url) {
        return {
          sourceKind: 'stock_mp4' as const,
          videoUrl: safeLookup.stockMp4Url,
          attribution: safeLookup.stockAttribution || 'Ambient loop',
        };
      }
      return { sourceKind: 'artwork' as const };
    }
    if (
      (raw.sourceKind === 'stock_mp4' || raw.sourceKind === 'custom_url') &&
      raw.videoUrl &&
      raw.videoUrl === videoFailedUrl
    ) {
      return { sourceKind: 'artwork' as const };
    }
    return raw;
  }, [effectiveMode, reduceMotion, track, override, localBlobUrl, activeLookup, lookupDone, spotifyFailedUrl, appleFailedUrl, appleVideoFailedUrl, dailymotionFailedUrl, ytFailedIds.length, ytRetryLimit, ytFailedSet, eligibleYtCandidates, videoFailedUrl]);

  // Mount & drive HLS video streams (Apple Music Motion Artwork OR Dailymotion MV via same-origin HLS proxy)
  useEffect(() => {
    const isHlsStream =
      (resolvedSource.sourceKind === 'apple_motion' || resolvedSource.sourceKind === 'dailymotion_hls') &&
      Boolean(resolvedSource.videoUrl);
    if (!isHlsStream) {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      return;
    }

    const vid = videoRef.current;
    const rawHlsUrl = resolvedSource.videoUrl!;
    const hlsUrl =
      resolvedSource.sourceKind === 'dailymotion_hls' ? resolveApiUrl(rawHlsUrl) : rawHlsUrl;
    const streamKind = resolvedSource.sourceKind;
    if (!vid) return;

    let cancelled = false;
    let readySeen = false;
    let networkRetried = false;
    let mediaRetried = false;
    setClipReady(false);

    const failHls = () => {
      if (cancelled) return;
      setClipReady(false);
      if (streamKind === 'dailymotion_hls') setDailymotionFailedUrl(rawHlsUrl);
      else setAppleFailedUrl(rawHlsUrl);
    };

    // Guard against silently hung CDN streams
    const stallWatchdog = window.setTimeout(() => {
      if (!cancelled && !readySeen && vid.readyState < 2) {
        failHls();
      }
    }, 6500);

    const onVideoReady = () => {
      readySeen = true;
      window.clearTimeout(stallWatchdog);
    };
    vid.addEventListener('canplay', onVideoReady, { once: true });
    vid.addEventListener('playing', onVideoReady, { once: true });

    const startPlayback = () => {
      if (cancelled || pageHiddenRef.current) return;
      vid.muted = true;
      void vid.play().catch(() => {});
    };

    // Prefer hls.js first (Chrome/Chromium/Edge/Android/Tauri return "maybe" for canPlayType
    // even though they lack reliable native HLS playback).
    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        startLevel: -1,
        capLevelToPlayerSize: false,
        capLevelOnFPSDrop: true,
        maxBufferLength: 10,
        maxMaxBufferLength: 20,
        manifestLoadingMaxRetry: 2,
        levelLoadingMaxRetry: 2,
        fragLoadingMaxRetry: 2,
      });
      hlsRef.current = hls;

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        startPlayback();
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data?.fatal || cancelled) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !networkRetried) {
          networkRetried = true;
          hls.startLoad();
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRetried) {
          mediaRetried = true;
          hls.recoverMediaError();
          return;
        }
        failHls();
      });

      hls.loadSource(hlsUrl);
      hls.attachMedia(vid);

      return () => {
        cancelled = true;
        window.clearTimeout(stallWatchdog);
        vid.removeEventListener('canplay', onVideoReady);
        vid.removeEventListener('playing', onVideoReady);
        hls.destroy();
        if (hlsRef.current === hls) hlsRef.current = null;
      };
    }

    // Native HLS fallback (Safari / iOS WKWebView)
    if (vid.canPlayType('application/vnd.apple.mpegurl')) {
      vid.src = hlsUrl;
      vid.load();
      startPlayback();
      return () => {
        cancelled = true;
        window.clearTimeout(stallWatchdog);
        vid.removeEventListener('canplay', onVideoReady);
        vid.removeEventListener('playing', onVideoReady);
        vid.removeAttribute('src');
        vid.load();
      };
    }

    window.clearTimeout(stallWatchdog);
    vid.removeEventListener('canplay', onVideoReady);
    vid.removeEventListener('playing', onVideoReady);
    failHls();
    return;
  }, [resolvedSource.sourceKind, resolvedSource.videoUrl]);

  // Mount & drive the muted cropped YouTube MV fallback clip when active
  useEffect(() => {
    if (resolvedSource.sourceKind !== 'youtube_clip' || !resolvedSource.youtubeVideoId) {
      if (
        resolvedSource.sourceKind !== 'spotify_canvas' &&
        resolvedSource.sourceKind !== 'apple_motion' &&
        resolvedSource.sourceKind !== 'apple_video' &&
        resolvedSource.sourceKind !== 'dailymotion_hls' &&
        resolvedSource.sourceKind !== 'local_file' &&
        resolvedSource.sourceKind !== 'custom_url' &&
        resolvedSource.sourceKind !== 'stock_mp4'
      ) {
        setClipReady(false);
      }
      return;
    }
    const host = ytHostRef.current;
    if (!host) return;

    let cancelled = false;
    let pollTimer: number | null = null;
    const videoId = resolvedSource.youtubeVideoId;
    setClipReady(false);

    host.innerHTML = '';
    const mountEl = document.createElement('div');
    mountEl.style.width = '100%';
    mountEl.style.height = '100%';
    host.appendChild(mountEl);

    let playingSeen = false;
    const stallMs = hasBackupStockRef.current ? 2800 : 4000;
    const stallTimer = window.setTimeout(() => {
      if (!cancelled && !playingSeen) {
        setClipReady(false);
        markYtFailed(videoId);
      }
    }, stallMs);

    const scheduleReveal = () => {
      playingSeen = true;
      window.clearTimeout(stallTimer);
      if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = window.setTimeout(() => {
        if (!cancelled) setClipReady(true);
      }, 260);
    };

    void loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !host.isConnected) return;
        const player = new YT.Player(mountEl, {
          width: '100%',
          height: '100%',
          videoId,
          playerVars: buildYouTubeCanvasPlayerVars(loopWindowRef.current),
          events: {
            onReady: (ev) => {
              if (cancelled) {
                ev.target.destroy();
                return;
              }
              ytPlayerRef.current = ev.target;
              ev.target.mute();
              const d = ev.target.getDuration?.() || 0;
              if (d > 10 && Number.isFinite(d)) {
                setVideoDurationSec(Math.round(d));
              }
              const w = loopWindowRef.current;
              ev.target.seekTo(w.startSec, true);
              if (!pageHiddenRef.current) {
                ev.target.playVideo();
              }
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              if (ev.data === YT.PlayerState.PLAYING) {
                scheduleReveal();
              } else if (ev.data === YT.PlayerState.ENDED) {
                ev.target.seekTo(loopWindowRef.current.startSec, true);
                if (!pageHiddenRef.current) ev.target.playVideo();
              }
            },
            onError: () => {
              if (cancelled) return;
              window.clearTimeout(stallTimer);
              setClipReady(false);
              markYtFailed(videoId);
            },
          },
        });
        ytPlayerRef.current = player;

        pollTimer = window.setInterval(() => {
          const p = ytPlayerRef.current;
          if (!p || cancelled || pageHiddenRef.current) return;
          try {
            const state = p.getPlayerState();
            if (state !== YT.PlayerState.PLAYING) return;
            if (!playingSeen) scheduleReveal();
            const cur = p.getCurrentTime();
            const w = loopWindowRef.current;
            if (cur >= w.endSec - 0.18 || cur < Math.max(0, w.startSec - 1.5)) {
              p.seekTo(w.startSec, true);
            }
          } catch {
            // Player may be transitioning
          }
        }, 280);
      })
      .catch(() => {
        if (!cancelled) {
          window.clearTimeout(stallTimer);
          setClipReady(false);
          markYtFailed(videoId);
        }
      });

    return () => {
      cancelled = true;
      window.clearTimeout(stallTimer);
      if (settleTimerRef.current) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      if (pollTimer !== null) window.clearInterval(pollTimer);
      const p = ytPlayerRef.current;
      ytPlayerRef.current = null;
      if (p) {
        try {
          p.destroy();
        } catch {
          // Ignore teardown errors
        }
      }
    };
  }, [resolvedSource.sourceKind, resolvedSource.youtubeVideoId]);

  // Immediately seek YouTube MV or full MV stream when user switches Hook / Chorus
  useEffect(() => {
    if (resolvedSource.sourceKind === 'youtube_clip') {
      const p = ytPlayerRef.current;
      if (!p) return;
      try {
        p.seekTo(loopWindow.startSec, true);
      } catch {
        // Ignore if not ready
      }
      return;
    }
    if (resolvedSource.sourceKind === 'apple_video' || resolvedSource.sourceKind === 'dailymotion_hls') {
      const v = videoRef.current;
      if (!v || !Number.isFinite(v.duration) || v.duration <= loopWindow.durationSec + 1.5) return;
      try {
        v.currentTime = loopWindow.startSec;
      } catch {
        // Ignore if not seekable yet
      }
    }
  }, [loopWindow.startSec, loopWindow.durationSec, resolvedSource.sourceKind]);

  // Stall watchdog for direct MP4/M4V video streams (Spotify Canvas, Apple Video, Archive/Stock MP4)
  useEffect(() => {
    const kind = resolvedSource.sourceKind;
    if (
      (kind !== 'apple_video' &&
        kind !== 'spotify_canvas' &&
        kind !== 'stock_mp4' &&
        kind !== 'custom_url') ||
      !resolvedSource.videoUrl
    ) {
      return;
    }
    const vid = videoRef.current;
    const url = resolvedSource.videoUrl;
    if (!vid) return;
    let cancelled = false;
    let readySeen = false;
    const timer = window.setTimeout(() => {
      if (!cancelled && !readySeen && vid.readyState < 2) {
        setClipReady(false);
        if (kind === 'spotify_canvas') setSpotifyFailedUrl(url);
        else if (kind === 'apple_video') setAppleVideoFailedUrl(url);
        else setVideoFailedUrl(url);
      }
    }, 8500);
    const onReady = () => {
      readySeen = true;
      window.clearTimeout(timer);
    };
    vid.addEventListener('canplay', onReady, { once: true });
    vid.addEventListener('playing', onReady, { once: true });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      vid.removeEventListener('canplay', onReady);
      vid.removeEventListener('playing', onReady);
    };
  }, [resolvedSource.sourceKind, resolvedSource.videoUrl]);

  // Pause video elements when the tab is hidden or when pauseWhenTrackPaused is enabled and audio is paused.
  // Also retry playback on the next user pointer/key gesture if autoplay was blocked so clips never stay frozen.
  const shouldPauseVisual = pageHidden || (prefs.pauseWhenTrackPaused && !isPlaying);
  useEffect(() => {
    const kickPlayback = () => {
      const vid = videoRef.current;
      if (vid && !shouldPauseVisual && vid.paused) {
        vid.muted = true;
        void vid.play().catch(() => {});
      }
      const p = ytPlayerRef.current;
      if (p && resolvedSource.sourceKind === 'youtube_clip' && !shouldPauseVisual) {
        try {
          p.mute();
          p.playVideo();
        } catch {
          // Ignore if not ready
        }
      }
    };

    const vid = videoRef.current;
    if (vid) {
      if (shouldPauseVisual) {
        vid.pause();
        setClipPlaying(false);
      } else {
        vid.muted = true;
        void vid.play().catch(() => {});
      }
    }
    const p = ytPlayerRef.current;
    if (p && resolvedSource.sourceKind === 'youtube_clip') {
      try {
        if (shouldPauseVisual) {
          p.pauseVideo();
          setClipPlaying(false);
        } else {
          p.mute();
          p.playVideo();
        }
      } catch {
        // Ignore if not ready
      }
    }

    if (shouldPauseVisual) return;
    const onGesture = () => kickPlayback();
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [shouldPauseVisual, resolvedSource.sourceKind, resolvedSource.videoUrl]);

  const updateOverride = (patch: TrackCanvasOverride) => {
    setOverride((prev) => {
      const next: TrackCanvasOverride = { ...(prev ?? {}), ...patch };
      saveTrackCanvasOverride(trackKey, next);
      return next;
    });
  };

  const handleSetMode = (mode: CanvasViewMode) => {
    if (mode === effectiveMode && canvasEnabled) return;
    if (!canvasEnabled && mode !== 'cover' && onToggleCanvasEnabled) {
      onToggleCanvasEnabled(true);
    }
    const nextPrefs: CanvasPreferences = { ...prefs, defaultMode: mode };
    setPrefs(nextPrefs);
    saveCanvasPreferences(nextPrefs);
    if (override?.mode) {
      const nextOverride = { ...override };
      delete nextOverride.mode;
      saveTrackCanvasOverride(trackKey, nextOverride);
      setOverride(Object.keys(nextOverride).length > 0 ? nextOverride : null);
    }
    setClipReady(false);
  };

  const MAX_LOCAL_CLIP_BYTES = 60 * 1024 * 1024;

  const handlePickLocalVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !file.type.startsWith('video/') || file.size === 0 || file.size > MAX_LOCAL_CLIP_BYTES) {
      return;
    }
    setVideoFailedUrl(null);
    setClipReady(false);
    const nextBlob = URL.createObjectURL(file);
    setLocalBlobUrl(nextBlob);
    setOverride((prev) => ({
      ...(prev ?? {}),
      mode: 'clip',
      localLabel: file.name.slice(0, 32),
    }));
    setMenuOpen(false);
  };

  const handleResetTrackCanvas = () => {
    clearTrackCanvasOverride(trackKey);
    setOverride(null);
    setSpotifyFailedUrl(null);
    setAppleFailedUrl(null);
    setAppleVideoFailedUrl(null);
    setDailymotionFailedUrl(null);
    setYtFailedIds([]);
    setVideoFailedUrl(null);
    setClipReady(false);
    setLocalBlobUrl(null);
  };

  const motionVariant = useMemo(() => getCanvasMotionVariant(trackKey), [trackKey]);
  const motionClass =
    effectiveMode !== 'cover' && !reduceMotion && (isPlaying || effectiveMode === 'motion')
      ? motionVariant === 'drift'
        ? 'vesper-canvas-drift'
        : motionVariant === 'zoom'
        ? 'vesper-canvas-zoom'
        : 'vesper-canvas-pan'
      : '';

  const isSpotifyCanvasActive = resolvedSource.sourceKind === 'spotify_canvas' && Boolean(resolvedSource.videoUrl);
  const isAppleMotionActive = resolvedSource.sourceKind === 'apple_motion' && Boolean(resolvedSource.videoUrl);
  const isAppleVideoActive = resolvedSource.sourceKind === 'apple_video' && Boolean(resolvedSource.videoUrl);
  const isDailymotionHlsActive = resolvedSource.sourceKind === 'dailymotion_hls' && Boolean(resolvedSource.videoUrl);
  const isHlsActive = isAppleMotionActive || isDailymotionHlsActive;
  const isDirectMp4Active =
    isSpotifyCanvasActive ||
    isAppleVideoActive ||
    resolvedSource.sourceKind === 'local_file' ||
    resolvedSource.sourceKind === 'custom_url' ||
    resolvedSource.sourceKind === 'stock_mp4';
  const isNativeVideoActive = isHlsActive || isDirectMp4Active;
  const isYouTubeClipActive = resolvedSource.sourceKind === 'youtube_clip' && Boolean(resolvedSource.youtubeVideoId);

  const displayTitle = formatDisplayTitle(track.title, track.artist);
  const modeIcon =
    effectiveMode === 'clip' ? (
      <Film className="h-3.5 w-3.5" aria-hidden="true" />
    ) : effectiveMode === 'motion' ? (
      <Layers className="h-3.5 w-3.5" aria-hidden="true" />
    ) : (
      <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
    );

  // Classic Square Cover layout (when user chooses Cover or disables clips in Settings)
  if (effectiveMode === 'cover') {
    return (
      <div className="space-y-4">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onClosePanel}
              aria-label="Hide Now Playing view"
              title="Hide Now Playing view"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#a2a2b0] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
            >
              <PanelRightClose className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
            <p className="min-w-0 truncate font-display text-[14.5px] font-bold tracking-tight text-[#FCFCFC]">
              {queueContextLabel || 'Now playing'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleSetMode('clip')}
            aria-label="Switch to clip view"
            title="Show clip"
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-white/[0.06] px-2.5 text-[11px] font-semibold text-[#B8B8C0] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC]"
          >
            <Film className="h-3 w-3" aria-hidden="true" />
            Clip
          </button>
        </div>

        <div className="aspect-square w-full overflow-hidden rounded-xl bg-[#111116] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.85)]">
          <Artwork
            artwork={track.artwork}
            alt={displayTitle}
            sizeClass="h-full w-full"
            roundedClass="rounded-xl"
            fallbackImageUrl={getTrackFallbackArtworkUrl(track)}
            onPrimaryFailed={(failedUrl) => reportBrokenTrackArtwork(track.id, failedUrl)}
            onImageExhausted={(failedUrl) => reportBrokenTrackArtwork(track.id, failedUrl)}
          />
        </div>

        <div className="flex items-start justify-between gap-3 pt-0.5">
          <div className="min-w-0 flex-1">
            <h2 className="line-clamp-2 font-display text-[20px] leading-[1.15] font-bold tracking-tight text-[#FCFCFC]">
              {displayTitle}
            </h2>
            <div className="mt-1 truncate text-[13.5px] font-medium text-[#A8A8B2]">
              {onOpenArtist && !track.isLive ? (
                <ArtistLinks artist={track.artist} onOpenArtist={onOpenArtist} />
              ) : (
                formatDisplayArtist(track.artist)
              )}
            </div>
          </div>

          <div className="mt-1 flex shrink-0 items-center gap-1.5">
            {onShareTrack && (
              <button
                type="button"
                onClick={() => onShareTrack(track)}
                aria-label={`Share ${track.title}`}
                title="Share song link"
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06] text-[#B8B8C0] transition-colors hover:bg-[#D01840]/20 hover:text-[#F06078]"
              >
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            {onMoreLikeThis && (
              <button
                type="button"
                onClick={onMoreLikeThis}
                aria-label="Queue more like this vibe"
                title="More like this vibe"
                className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06] text-[#B8B8C0] transition-colors hover:bg-[#D01840]/20 hover:text-[#F06078]"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            {onToggleLike && (
              <button
                type="button"
                onClick={onToggleLike}
                aria-pressed={isLiked}
                aria-label={isLiked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
                title={isLiked ? 'Saved to Liked Songs' : 'Add to Liked Songs'}
                className={`flex h-7 w-7 items-center justify-center rounded-full border transition-all duration-150 ${
                  isLiked
                    ? 'border-[#D01840] bg-[#D01840] text-[#FCFCFC] hover:bg-[#F06078] hover:border-[#F06078] hover:text-[#070709]'
                    : 'border-[#80808a] text-[#B8B8C0] hover:border-[#FCFCFC] hover:text-[#FCFCFC]'
                }`}
              >
                {isLiked ? (
                  <Check className="h-3.5 w-3.5 stroke-[2.75]" aria-hidden="true" />
                ) : (
                  <Plus className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Clean Spotify Canvas-style Vertical Portrait Card
  return (
    <div ref={menuContainerRef} className="relative">
      <div
        data-testid="now-playing-canvas-card"
        data-canvas-mode={effectiveMode}
        data-canvas-source={resolvedSource.sourceKind}
        data-canvas-clip-ready={clipReady ? 'true' : 'false'}
        data-canvas-clip-playing={clipPlaying ? 'true' : 'false'}
        className="group relative aspect-[3/4.05] w-full overflow-hidden rounded-xl bg-[#0e0e13] shadow-[0_22px_48px_-16px_rgba(0,0,0,0.92)] ring-1 ring-white/[0.06]"
      >
        {/* Layer 1: Instant Ambient Motion Artwork (pauses animation once active video covers it) */}
        <div className={`absolute inset-0 scale-[1.08] overflow-hidden will-change-transform ${clipReady && (isNativeVideoActive || isYouTubeClipActive) ? '' : motionClass}`}>
          <Artwork
            artwork={track.artwork}
            alt={displayTitle}
            sizeClass="h-full w-full"
            roundedClass="rounded-none"
            fallbackImageUrl={getTrackFallbackArtworkUrl(track)}
            onPrimaryFailed={(failedUrl) => reportBrokenTrackArtwork(track.id, failedUrl)}
            onImageExhausted={(failedUrl) => reportBrokenTrackArtwork(track.id, failedUrl)}
          />
        </div>

        {/* Layer 2A: Native <video> for HLS Motion/MV streams, Spotify Canvas, Local File, or MP4 */}
        {isNativeVideoActive && resolvedSource.videoUrl && (
          <video
            ref={videoRef}
            key={isHlsActive ? `hls:${resolvedSource.videoUrl}` : `mp4:${resolvedSource.videoUrl}`}
            src={isDirectMp4Active ? resolveApiUrl(resolvedSource.videoUrl) : undefined}
            muted
            loop
            playsInline
            autoPlay
            preload="auto"
            aria-hidden="true"
            onLoadedMetadata={(e) => {
              // Let official Spotify Canvas, Apple Motion, and short ambient loops play natively without seek cuts
              if (isAppleMotionActive || isSpotifyCanvasActive || resolvedSource.sourceKind === 'stock_mp4') return;
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 2) {
                setVideoDurationSec(Math.round(d));
                if (d > CANVAS_MAX_CLIP_SEC + 2) {
                  const win = computeCanvasLoopWindow(d, {
                    preset: effectivePreset,
                    clipDurationSec: effectiveClipLen,
                    customStartSec: override?.customStartSec,
                  });
                  e.currentTarget.currentTime = win.startSec;
                }
              }
            }}
            onLoadedData={(e) => {
              const v = e.currentTarget;
              if (!shouldPauseVisual && v.paused) {
                v.muted = true;
                void v.play().catch(() => {});
              } else if (shouldPauseVisual) {
                setClipReady(true);
              }
            }}
            onCanPlay={(e) => {
              const v = e.currentTarget;
              if (!shouldPauseVisual && v.paused) {
                v.muted = true;
                void v.play().catch(() => {});
              } else if (shouldPauseVisual) {
                setClipReady(true);
              }
            }}
            onPlaying={() => {
              setClipReady(true);
              setClipPlaying(true);
            }}
            onPause={() => {
              setClipPlaying(false);
            }}
            onEnded={(e) => {
              const v = e.currentTarget;
              v.currentTime = 0;
              if (!shouldPauseVisual) {
                v.muted = true;
                void v.play().catch(() => {});
              }
            }}
            onTimeUpdate={(e) => {
              if (isAppleMotionActive || isSpotifyCanvasActive || resolvedSource.sourceKind === 'stock_mp4') return;
              const v = e.currentTarget;
              const d = v.duration;
              if (Number.isFinite(d) && d > loopWindow.durationSec + 1.5) {
                if (v.currentTime >= loopWindow.endSec || v.currentTime < Math.max(0, loopWindow.startSec - 1)) {
                  v.currentTime = loopWindow.startSec;
                }
              }
            }}
            onError={() => {
              setClipReady(false);
              setClipPlaying(false);
              if (isSpotifyCanvasActive) {
                setSpotifyFailedUrl(resolvedSource.videoUrl ?? null);
              } else if (isAppleMotionActive) {
                setAppleFailedUrl(resolvedSource.videoUrl ?? null);
              } else if (isDailymotionHlsActive) {
                setDailymotionFailedUrl(resolvedSource.videoUrl ?? null);
              } else if (isAppleVideoActive) {
                setAppleVideoFailedUrl(resolvedSource.videoUrl ?? null);
              } else {
                setVideoFailedUrl(resolvedSource.videoUrl ?? null);
              }
            }}
            className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${
              clipReady ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {/* Layer 2B: Muted Cropped YouTube Official Video / Visualizer Fallback Loop */}
        {isYouTubeClipActive && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-500 ${
              clipReady ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <div
              ref={ytHostRef}
              className="pointer-events-none absolute top-1/2 left-1/2 h-[108%] w-[256%] -translate-x-1/2 -translate-y-1/2"
            />
          </div>
        )}

        {/* Top & bottom gradient scrims for crisp readable typography */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(to bottom, rgba(7,7,10,0.68) 0%, rgba(7,7,10,0.16) 22%, rgba(7,7,10,0.0) 48%, rgba(7,7,10,0.48) 74%, rgba(7,7,10,0.92) 100%)',
          }}
          aria-hidden="true"
        />

        {/* Minimal Top Header Overlay */}
        <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 px-3 pt-3">
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onClosePanel}
              aria-label="Hide Now Playing view"
              title="Hide Now Playing view"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black/25 text-white/85 backdrop-blur-sm transition-colors hover:bg-black/50 hover:text-white"
            >
              <PanelRightClose className="h-4 w-4" aria-hidden="true" />
            </button>
            <p className="min-w-0 truncate font-display text-[14.5px] font-bold tracking-tight text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)]">
              {queueContextLabel || 'Now playing'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-label="Clip options"
            title="Clip options"
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full backdrop-blur-md transition-all duration-150 ${
              menuOpen
                ? 'bg-[#D01840] text-white opacity-100'
                : 'bg-black/45 text-white/90 opacity-85 hover:bg-black/70 hover:text-white hover:opacity-100'
            }`}
          >
            {menuOpen ? <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" /> : modeIcon}
          </button>
        </div>

        {/* Simple, Clean Clip Options Popover */}
        {menuOpen && (
          <div
            role="dialog"
            aria-label="Clip options"
            data-testid="canvas-options-popover"
            className="absolute top-11 left-3 right-3 z-20 ml-auto max-w-[236px] space-y-2.5 rounded-xl border border-white/[0.12] bg-[#121218]/95 p-2.5 shadow-[0_16px_40px_rgba(0,0,0,0.75)] backdrop-blur-xl"
          >
            {/* 3-way view mode switch */}
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-white/[0.06] p-0.5" role="radiogroup" aria-label="Display mode">
              {CANVAS_MODE_OPTIONS.map((opt) => {
                const active = effectiveMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleSetMode(opt.value)}
                    className={`rounded-md py-1.5 text-[11.5px] font-semibold transition-colors ${
                      active ? 'bg-white/[0.16] text-white' : 'text-[#9a9aa8] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Source toggle — shown whenever two or more visual sources are available */}
            {effectiveMode === 'clip' &&
              [hasSpotifyCanvasOption, hasAppleOption, hasVideoAltOption].filter(Boolean).length >= 2 && (
                <div
                  className={`grid gap-1 rounded-lg bg-white/[0.05] p-0.5 ${
                    hasSpotifyCanvasOption && hasAppleOption && hasVideoAltOption
                      ? 'grid-cols-3'
                      : 'grid-cols-2'
                  }`}
                  role="radiogroup"
                  aria-label="Clip source"
                >
                  {hasSpotifyCanvasOption && (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={resolvedSource.sourceKind === 'spotify_canvas'}
                      onClick={() => updateOverride({ preferSource: 'spotify_canvas', videoId: undefined, mode: 'clip' })}
                      className={`rounded-md py-1 text-[11px] font-medium transition-colors ${
                        resolvedSource.sourceKind === 'spotify_canvas'
                          ? 'bg-[#D01840]/30 text-white'
                          : 'text-[#9a9aa8] hover:text-white'
                      }`}
                    >
                      Canvas
                    </button>
                  )}
                  {hasAppleOption && (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={resolvedSource.sourceKind === 'apple_motion'}
                      onClick={() => updateOverride({ preferSource: 'apple_motion', videoId: undefined, mode: 'clip' })}
                      className={`rounded-md py-1 text-[11px] font-medium transition-colors ${
                        resolvedSource.sourceKind === 'apple_motion'
                          ? 'bg-[#D01840]/30 text-white'
                          : 'text-[#9a9aa8] hover:text-white'
                      }`}
                    >
                      Motion art
                    </button>
                  )}
                  {hasVideoAltOption && (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={
                        resolvedSource.sourceKind === 'apple_video' ||
                        resolvedSource.sourceKind === 'dailymotion_hls' ||
                        resolvedSource.sourceKind === 'youtube_clip'
                      }
                      onClick={() => updateOverride({ preferSource: 'youtube_clip', videoId: undefined, mode: 'clip' })}
                      className={`rounded-md py-1 text-[11px] font-medium transition-colors ${
                        resolvedSource.sourceKind === 'apple_video' ||
                        resolvedSource.sourceKind === 'dailymotion_hls' ||
                        resolvedSource.sourceKind === 'youtube_clip'
                          ? 'bg-[#D01840]/30 text-white'
                          : 'text-[#9a9aa8] hover:text-white'
                      }`}
                    >
                      Video
                    </button>
                  )}
                </div>
              )}

            {/* Calm active clip source caption inside popover */}
            {effectiveMode === 'clip' && (
              <div className="flex items-center justify-between gap-2 px-1">
                <p className="flex min-w-0 items-center gap-1.5 truncate text-[10.5px] font-medium text-[#8a8a98]">
                  {!lookupDone && resolvedSource.sourceKind === 'artwork' ? (
                    <>
                      <span
                        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#F06078] animate-pulse motion-reduce:animate-none"
                        aria-hidden="true"
                      />
                      <span className="truncate">Finding clip...</span>
                    </>
                  ) : (
                    <span className="truncate">
                      {resolvedSource.sourceKind === 'spotify_canvas'
                        ? 'Source: Spotify Canvas'
                        : resolvedSource.sourceKind === 'apple_motion'
                        ? 'Source: Motion art'
                        : resolvedSource.sourceKind === 'apple_video' ||
                          resolvedSource.sourceKind === 'dailymotion_hls' ||
                          resolvedSource.sourceKind === 'youtube_clip'
                        ? 'Source: Music video'
                        : resolvedSource.sourceKind === 'stock_mp4'
                        ? `Source: ${resolvedSource.attribution || 'Ambient loop'}`
                        : resolvedSource.sourceKind === 'local_file'
                        ? 'Source: Local clip'
                        : resolvedSource.sourceKind === 'custom_url'
                        ? 'Source: Custom URL'
                        : 'Source: Animated cover'}
                    </span>
                  )}
                </p>
                {lookupDone &&
                  (resolvedSource.sourceKind === 'artwork' || resolvedSource.sourceKind === 'stock_mp4') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSpotifyFailedUrl(null);
                      setAppleFailedUrl(null);
                      setAppleVideoFailedUrl(null);
                      setDailymotionFailedUrl(null);
                      setYtFailedIds([]);
                      setVideoFailedUrl(null);
                      setClipReady(false);
                      setClipPlaying(false);
                      setLookupRetryNonce((n) => n + 1);
                    }}
                    className="shrink-0 text-[10.5px] font-semibold text-[#F06078] transition-colors hover:text-white"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            {/* Simple Hook / Chorus toggle for music video clips */}
            {effectiveMode === 'clip' && (isYouTubeClipActive || isAppleVideoActive || isDailymotionHlsActive) && (
              <div
                className="grid grid-cols-2 gap-1 rounded-lg bg-white/[0.05] p-0.5"
                role="radiogroup"
                aria-label="Music video loop section"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={effectivePreset !== 'chorus'}
                  onClick={() => updateOverride({ preset: 'hook' })}
                  className={`rounded-md py-1 text-[11px] font-medium transition-colors ${
                    effectivePreset !== 'chorus'
                      ? 'bg-white/[0.14] text-white'
                      : 'text-[#9a9aa8] hover:text-white'
                  }`}
                >
                  Hook
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={effectivePreset === 'chorus'}
                  onClick={() => updateOverride({ preset: 'chorus' })}
                  className={`rounded-md py-1 text-[11px] font-medium transition-colors ${
                    effectivePreset === 'chorus'
                      ? 'bg-white/[0.14] text-white'
                      : 'text-[#9a9aa8] hover:text-white'
                  }`}
                >
                  Chorus
                </button>
              </div>
            )}

            {/* Single clean upload action + optional reset */}
            <div className="flex items-center gap-1.5 border-t border-white/[0.08] pt-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                className="hidden"
                onChange={handlePickLocalVideo}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-white/[0.07] py-1.5 text-[11px] font-medium text-[#e4e4ec] transition-colors hover:bg-white/[0.14]"
              >
                <Upload className="h-3 w-3" aria-hidden="true" />
                Upload clip
              </button>
              {override && (
                <button
                  type="button"
                  onClick={handleResetTrackCanvas}
                  aria-label="Reset clip to automatic"
                  title="Reset"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-[#9a9aa8] transition-colors hover:bg-white/[0.14] hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Bottom Metadata Overlay (Spotify Canvas style) */}
        <div className="absolute inset-x-0 bottom-0 z-10 px-3.5 pb-3.5">
          <div className="flex items-end justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <h2
                title={displayTitle}
                className="truncate font-display text-[21px] leading-[1.14] font-bold tracking-[-0.02em] text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.7)]"
              >
                {displayTitle}
              </h2>
              <div className="mt-0.5 truncate text-[13.5px] font-medium text-white/80 drop-shadow-[0_1px_6px_rgba(0,0,0,0.75)]">
                {onOpenArtist && !track.isLive ? (
                  <ArtistLinks artist={track.artist} onOpenArtist={onOpenArtist} />
                ) : (
                  formatDisplayArtist(track.artist)
                )}
              </div>
            </div>

            <div className="mb-0.5 flex shrink-0 items-center gap-1.5">
              {onShareTrack && (
                <button
                  type="button"
                  onClick={() => onShareTrack(track)}
                  aria-label={`Share ${track.title}`}
                  title="Share song link"
                  className="hidden h-7 w-7 items-center justify-center rounded-full bg-black/40 text-white/90 backdrop-blur-sm transition-colors hover:bg-black/65 hover:text-white group-hover:flex focus-visible:flex"
                >
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
              {onMoreLikeThis && (
                <button
                  type="button"
                  onClick={onMoreLikeThis}
                  aria-label="Queue more like this vibe"
                  title="More like this vibe"
                  className="hidden h-7 w-7 items-center justify-center rounded-full bg-black/40 text-white/90 backdrop-blur-sm transition-colors hover:bg-black/65 hover:text-white group-hover:flex focus-visible:flex"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
              {onToggleLike && (
                <button
                  type="button"
                  onClick={onToggleLike}
                  aria-pressed={isLiked}
                  aria-label={isLiked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
                  title={isLiked ? 'Saved to Liked Songs' : 'Add to Liked Songs'}
                  className={`flex h-7 w-7 items-center justify-center rounded-full border transition-all duration-150 ${
                    isLiked
                      ? 'border-[#D01840] bg-[#D01840] text-white shadow-[0_2px_10px_rgba(208,24,64,0.45)] hover:bg-[#F06078] hover:border-[#F06078]'
                      : 'border-white/55 bg-black/30 text-white backdrop-blur-sm hover:border-white hover:bg-black/55'
                  }`}
                >
                  {isLiked ? (
                    <Check className="h-3.5 w-3.5 stroke-[2.75]" aria-hidden="true" />
                  ) : (
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
