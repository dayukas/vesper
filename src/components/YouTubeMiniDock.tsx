import { useEffect, useRef, useState } from 'react';
import {
  AlignLeft,
  ArrowLeftRight,
  ExternalLink,
  EyeOff,
  GripHorizontal,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Youtube,
} from 'lucide-react';
import type { MiniPlayerCorner, Track, YouTubeMiniPlayerMode } from '../types/music';
import { youtubePlayerController } from '../services/youtubePlayerService';
import { formatTime } from '../utils/formatters';
import {
  clampMiniPlayerPosition,
  getMiniPlayerDimensions,
  MINI_PLAYER_EDGE_GAP_PX,
  PLAYER_BAR_HEIGHT_PX,
  RIGHT_PANEL_WIDTH_PX,
  type Point2D,
} from '../utils/miniPlayer';

interface YouTubeMiniDockProps {
  track: Track;
  isPlaying: boolean;
  currentTimeSec: number;
  durationSec: number;
  volume: number;
  muted: boolean;
  rightPanelOpen: boolean;
  mode: YouTubeMiniPlayerMode;
  corner: MiniPlayerCorner;
  onStateChange: (state: 'playing' | 'paused' | 'ended' | 'buffering') => void;
  onError: (message: string, code?: number) => void;
  onDuration: (durationSec: number) => void;
  onTogglePlay: () => void;
  onSeek: (sec: number) => void;
  onToggleMute: () => void;
  onModeChange: (mode: YouTubeMiniPlayerMode) => void;
  onCornerChange: (corner: MiniPlayerCorner) => void;
  onOpenLyricsOverlay?: () => void;
}

function getRightInsetPx(rightPanelOpen: boolean): number {
  if (!rightPanelOpen || typeof window === 'undefined') return 0;
  return window.innerWidth >= 1280 ? RIGHT_PANEL_WIDTH_PX : 0;
}

/**
 * Persistent YouTube IFrame Player host & optional floating mini-player.
 *
 * - In `'audio'` mode, keeps the YouTube IFrame silently mounted inside the viewport
 *   behind `opacity-0 pointer-events-none` so YouTube Music plays cleanly with zero
 *   visual clutter and zero reload when toggling video on or off.
 * - In `'compact'` / `'expanded'` mode, renders a sleek draggable obsidian PiP card
 *   with custom Vesper transport controls synced directly to the bottom PlayerBar.
 */
export function YouTubeMiniDock({
  track,
  isPlaying,
  currentTimeSec,
  durationSec,
  volume,
  muted,
  rightPanelOpen,
  mode,
  corner,
  onStateChange,
  onError,
  onDuration,
  onTogglePlay,
  onSeek,
  onToggleMute,
  onModeChange,
  onCornerChange,
  onOpenLyricsOverlay,
}: YouTubeMiniDockProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  const dragOriginRef = useRef<{ pointerX: number; pointerY: number; startX: number; startY: number } | null>(null);
  const [customPos, setCustomPos] = useState<Point2D | null>(null);
  const [dragging, setDragging] = useState(false);
  const [loadFailed, setLoadFailed] = useState<string | null>(null);
  const [buffering, setBuffering] = useState(false);

  const videoId = track.youtubeVideoId || '';
  const visible = mode !== 'audio';
  const isExpanded = mode === 'expanded';
  const dims = getMiniPlayerDimensions(mode);

  const callbacksRef = useRef({ onStateChange, onError, onDuration });
  callbacksRef.current = { onStateChange, onError, onDuration };
  const loadedVideoIdRef = useRef<string | null>(null);
  const currentTimeRef = useRef<number>(currentTimeSec);
  currentTimeRef.current = currentTimeSec;

  // Mount YouTube IFrame API player once while a YouTube track is active
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !videoId) return;

    let cancelled = false;
    setLoadFailed(null);

    youtubePlayerController.setCallbacks({
      onStateChange: (s) => {
        setBuffering(s === 'buffering');
        callbacksRef.current.onStateChange(s);
      },
      onError: (code, msg) => {
        setBuffering(false);
        callbacksRef.current.onError(msg, code);
      },
      onDuration: (d) => callbacksRef.current.onDuration(d),
    });

    const initialSame = youtubePlayerController.getPendingVideoId() === videoId;
    const initialStart = initialSame
      ? youtubePlayerController.getPendingStartSec()
      : Math.max(0, currentTimeRef.current);

    youtubePlayerController
      .mount(el, { videoId, startSec: initialStart, autoPlay: isPlaying })
      .then(() => {
        if (cancelled) return;
        youtubePlayerController.setVolume(volume);
        youtubePlayerController.setMuted(muted);
        if (isPlaying) {
          loadedVideoIdRef.current = videoId;
          if (youtubePlayerController.getActiveVideoId() === videoId) {
            youtubePlayerController.resume();
          } else {
            youtubePlayerController.loadAndPlay(videoId, initialStart);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadFailed('YouTube player could not load in this browser context.');
          callbacksRef.current.onError('YouTube player could not load.', -1);
        }
      });

    return () => {
      cancelled = true;
    };
    // Mount once while a YouTube track stays active
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load new video seamlessly when switching YouTube tracks, or resume without resetting to 0:00
  useEffect(() => {
    if (!videoId) return;
    setLoadFailed(null);
    if (!isPlaying) return;

    const alreadyLoaded =
      loadedVideoIdRef.current === videoId ||
      youtubePlayerController.getActiveVideoId() === videoId;

    if (alreadyLoaded) {
      youtubePlayerController.resume();
      return;
    }

    const queuedSame = youtubePlayerController.getPendingVideoId() === videoId;
    const startAt = queuedSame ? youtubePlayerController.getPendingStartSec() : 0;
    loadedVideoIdRef.current = videoId;
    youtubePlayerController.loadAndPlay(videoId, startAt);
  }, [videoId, isPlaying]);

  // Recover if WebView2 silently leaves YouTube stuck in UNSTARTED/BUFFERING/CUED at 0:00
  useEffect(() => {
    if (!isPlaying || !videoId || loadFailed) return;
    const startPos = Math.max(0, currentTimeRef.current);
    let kicked = false;
    const kickTimer = window.setTimeout(() => {
      if (kicked) return;
      kicked = true;
      const ytState = youtubePlayerController.getPlayerState();
      const ytTime = youtubePlayerController.getCurrentTime() ?? startPos;
      if (ytState !== 1 && ytTime <= startPos + 0.2) {
        youtubePlayerController.resume();
      }
    }, 3500);

    const stallTimer = window.setTimeout(() => {
      const ytState = youtubePlayerController.getPlayerState();
      const ytTime = youtubePlayerController.getCurrentTime() ?? startPos;
      if (ytState !== 1 && ytTime <= startPos + 0.25) {
        setBuffering(false);
        callbacksRef.current.onError('YouTube playback stalled — switching source.', -2);
      }
    }, 8500);

    return () => {
      window.clearTimeout(kickTimer);
      window.clearTimeout(stallTimer);
    };
  }, [videoId, isPlaying, loadFailed]);

  // Sync volume & mute
  useEffect(() => {
    youtubePlayerController.setVolume(volume);
    youtubePlayerController.setMuted(muted);
  }, [volume, muted]);

  // Tear down only when switching away from YouTube tracks or unmounting the app
  useEffect(() => {
    return () => {
      youtubePlayerController.destroy();
    };
  }, []);

  // Keep any dragged custom position inside viewport bounds on resize / mode change / right panel toggle
  useEffect(() => {
    if (!customPos || !visible) return;
    const clampCurrent = () => {
      const rightInset = getRightInsetPx(rightPanelOpen);
      setCustomPos((prev) =>
        prev
          ? clampMiniPlayerPosition(
              prev,
              { width: dims.width, height: dims.totalHeight },
              { width: window.innerWidth, height: window.innerHeight },
              rightInset
            )
          : prev
      );
    };
    clampCurrent();
    window.addEventListener('resize', clampCurrent);
    return () => window.removeEventListener('resize', clampCurrent);
  }, [customPos !== null, dims.width, dims.totalHeight, rightPanelOpen, visible]);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!visible) return;
    if ((e.target as HTMLElement).closest('button, a')) return;
    const el = dockRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragOriginRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      startX: rect.left,
      startY: rect.top,
    };
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    if (!origin) return;
    const rawPos: Point2D = {
      x: origin.startX + (e.clientX - origin.pointerX),
      y: origin.startY + (e.clientY - origin.pointerY),
    };
    const clamped = clampMiniPlayerPosition(
      rawPos,
      { width: dims.width, height: dims.totalHeight },
      { width: window.innerWidth, height: window.innerHeight },
      getRightInsetPx(rightPanelOpen)
    );
    setCustomPos(clamped);
  };

  const handleHeaderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOriginRef.current) return;
    dragOriginRef.current = null;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore release errors
    }
  };

  const handleToggleCorner = () => {
    setCustomPos(null);
    onCornerChange(corner === 'bottom-right' ? 'bottom-left' : 'bottom-right');
  };

  const handleToggleSize = () => {
    onModeChange(isExpanded ? 'compact' : 'expanded');
  };

  const handleHideToAudio = () => {
    onModeChange('audio');
  };

  const progressPct =
    durationSec > 0 ? Math.min(100, Math.max(0, (currentTimeSec / durationSec) * 100)) : 0;

  const youtubeUrl = videoId
    ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`
    : 'https://www.youtube.com';

  const mobileSafeBottom = PLAYER_BAR_HEIGHT_PX + 48;

  // Position styles: dragged coordinates vs snapped corner
  const positionedStyle: React.CSSProperties = !visible
    ? {
        width: dims.width,
        height: dims.videoHeight,
        bottom: PLAYER_BAR_HEIGHT_PX,
        right: 0,
      }
    : customPos
    ? {
        width: dims.width,
        left: customPos.x,
        top: customPos.y,
      }
    : corner === 'bottom-left'
    ? {
        width: dims.width,
        bottom:
          typeof window !== 'undefined' && window.innerWidth < 768
            ? mobileSafeBottom
            : PLAYER_BAR_HEIGHT_PX + MINI_PLAYER_EDGE_GAP_PX,
        left: undefined,
      }
    : {
        width: dims.width,
        bottom:
          typeof window !== 'undefined' && window.innerWidth < 768
            ? mobileSafeBottom
            : PLAYER_BAR_HEIGHT_PX + MINI_PLAYER_EDGE_GAP_PX,
        right: undefined,
      };

  const snapCornerClass =
    visible && !customPos
      ? corner === 'bottom-right'
        ? rightPanelOpen
          ? 'right-3 md:right-4 xl:right-[366px]'
          : 'right-3 md:right-4'
        : 'left-3 md:left-[236px] xl:left-[248px]'
      : '';

  return (
    <aside
      ref={dockRef}
      data-testid="youtube-mini-player"
      data-mode={mode}
      data-corner={corner}
      aria-label="YouTube mini-player"
      aria-hidden={!visible}
      style={positionedStyle}
      className={`fixed max-w-[calc(100vw-24px)] overflow-hidden ${snapCornerClass} ${
        visible
          ? `z-20 rounded-2xl border border-white/[0.12] bg-[#0b0b11]/95 shadow-[0_24px_60px_-14px_rgba(0,0,0,0.92)] backdrop-blur-xl ${
              dragging ? 'select-none transition-none ring-1 ring-[#F06078]/40' : 'transition-[width,opacity,transform] duration-200 ease-out'
            }`
          : 'pointer-events-none -z-10 opacity-0'
      }`}
    >
      {/* Sleek draggable header (only shown when visible) */}
      {visible && (
        <div
          onPointerDown={handleHeaderPointerDown}
          onPointerMove={handleHeaderPointerMove}
          onPointerUp={handleHeaderPointerUp}
          onPointerCancel={handleHeaderPointerUp}
          onDoubleClick={() => setCustomPos(null)}
          title="Drag to reposition · Double-click to snap back"
          className={`flex h-[40px] items-center gap-1.5 border-b border-white/[0.07] bg-[#0e0e15]/95 px-2.5 ${
            dragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <GripHorizontal className="h-3.5 w-3.5 shrink-0 text-[#5a5a64]" aria-hidden="true" />
          <Youtube className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
          <div className="min-w-0 flex-1 pr-1">
            <p className="truncate text-[11.5px] font-semibold leading-tight text-[#FCFCFC]">
              {track.title}
            </p>
            <p className="truncate text-[10px] leading-tight text-[#8b8b96]">{track.artist}</p>
          </div>

          {onOpenLyricsOverlay && (
            <button
              type="button"
              onClick={onOpenLyricsOverlay}
              aria-label="Open floating lyrics overlay"
              title="Open floating lyrics"
              className="rounded-full p-1 text-[#8b8b96] transition-colors hover:bg-[#242428] hover:text-[#F06078]"
            >
              <AlignLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleCorner}
            aria-label={corner === 'bottom-right' ? 'Snap mini-player to bottom left' : 'Snap mini-player to bottom right'}
            title={corner === 'bottom-right' ? 'Move to bottom left' : 'Move to bottom right'}
            className="rounded-full p-1 text-[#8b8b96] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={handleToggleSize}
            aria-label={isExpanded ? 'Switch to compact mini-player' : 'Expand mini-player'}
            title={isExpanded ? 'Compact size' : 'Expand size'}
            className="rounded-full p-1 text-[#8b8b96] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
          >
            {isExpanded ? (
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <a
            href={youtubeUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open track on YouTube"
            title="Watch on YouTube"
            className="rounded-full p-1 text-[#8b8b96] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>

          <button
            type="button"
            onClick={handleHideToAudio}
            aria-label="Hide video and keep playing audio"
            title="Hide video (keep playing)"
            className="rounded-full p-1 text-[#8b8b96] transition-colors hover:bg-[#242428] hover:text-[#F06078]"
          >
            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Clean video surface synced to Vesper transport */}
      <div className="group/video relative aspect-video w-full bg-[#070709]">
        {loadFailed ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
            <p className="text-[11.5px] text-[#B8B8C0]">{loadFailed}</p>
            <div className="flex items-center gap-2">
              <a
                href={youtubeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#D01840] px-3 py-1 text-[11px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
              >
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                <span>Open on YouTube</span>
              </a>
              <button
                type="button"
                onClick={handleHideToAudio}
                className="rounded-full border border-white/[0.12] bg-[#1b1b22] px-3 py-1 text-[11px] font-medium text-[#B8B8C0] hover:text-[#FCFCFC]"
              >
                Hide
              </button>
            </div>
          </div>
        ) : (
          <>
            <div
              ref={containerRef}
              className="h-full w-full"
              tabIndex={visible ? 0 : -1}
            />

            {/* Custom Vesper hover/paused scrim (replaces cluttered native YouTube controls) */}
            {visible && (
              <div
                className={`absolute inset-0 flex flex-col justify-between bg-gradient-to-t from-black/80 via-black/15 to-black/30 transition-opacity duration-150 ${
                  !isPlaying || buffering
                    ? 'opacity-100'
                    : 'opacity-0 group-hover/video:opacity-100 focus-within:opacity-100'
                }`}
              >
                {/* Clickable stage to play/pause */}
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'Pause video' : 'Play video'}
                  className="flex flex-1 items-center justify-center focus-visible:outline-none"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/65 text-[#FCFCFC] shadow-lg backdrop-blur-sm transition-transform duration-150 hover:scale-105 hover:bg-[#D01840]">
                    {isPlaying ? (
                      <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
                    )}
                  </span>
                </button>

                {/* Synced bottom bar */}
                <div className="space-y-1.5 px-2.5 pb-2">
                  <div className="relative flex h-2.5 items-center">
                    <div className="h-1 w-full overflow-hidden rounded-full bg-white/25">
                      <div
                        className="h-full rounded-full transition-[width] duration-150"
                        style={{
                          width: `${progressPct}%`,
                          background: 'linear-gradient(90deg, #D01840, #F06078)',
                        }}
                      />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(1, durationSec)}
                      step={0.5}
                      value={Math.min(currentTimeSec, Math.max(1, durationSec))}
                      onChange={(e) => onSeek(Number(e.target.value))}
                      aria-label="Seek video position"
                      className="vesper-range absolute inset-0 h-full w-full"
                    />
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-[#E4E4E8]">
                    <span className="font-mono tabular-nums text-white/80">
                      {formatTime(currentTimeSec)} / {formatTime(durationSec)}
                    </span>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => onSeek(Math.max(0, currentTimeSec - 10))}
                        aria-label="Back 10 seconds"
                        title="Back 10s"
                        className="rounded-full p-1 text-white/80 transition-colors hover:bg-white/15 hover:text-white"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onSeek(Math.min(durationSec, currentTimeSec + 10))}
                        aria-label="Forward 10 seconds"
                        title="Forward 10s"
                        className="rounded-full p-1 text-white/80 transition-colors hover:bg-white/15 hover:text-white"
                      >
                        <RotateCw className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={onToggleMute}
                        aria-label={muted || volume === 0 ? 'Unmute audio' : 'Mute audio'}
                        title={muted || volume === 0 ? 'Unmute' : 'Mute'}
                        className="rounded-full p-1 text-white/80 transition-colors hover:bg-white/15 hover:text-white"
                      >
                        {muted || volume === 0 ? (
                          <VolumeX className="h-3 w-3 text-[#F85038]" aria-hidden="true" />
                        ) : (
                          <Volume2 className="h-3 w-3" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
