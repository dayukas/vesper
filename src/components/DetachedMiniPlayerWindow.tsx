import { useCallback, useEffect, useRef, useState } from 'react';
import { MiniPlayer } from './MiniPlayer';
import {
  captureMiniPlayerReturnTarget,
  closeDetachedMiniPlayerWindow,
  emitMiniPlayerAction,
  emitMiniPlayerReady,
  focusMainDesktopWindow,
  resizeDetachedMiniPlayerWindow,
  restoreMiniPlayerReturnTarget,
  setDetachedMiniPlayerAlwaysOnTop,
  setDetachedMiniPlayerClickThrough,
  startNativeMiniPlayerDrag,
  startNativeMiniPlayerResize,
  subscribeToMiniPlayerClickThrough,
  subscribeToMiniPlayerState,
  subscribeToMiniPlayerTime,
} from '../services/desktopMiniPlayerService';
import type { DesktopMiniPlayerStatePayload } from '../utils/desktopMiniPlayer';
import { DEFAULT_MINI_PLAYER_THEME } from '../utils/theme';
import type { MiniPlayerThemeId, Track } from '../types/music';

const INITIAL_STATE: DesktopMiniPlayerStatePayload = {
  currentTrack: null,
  isPlaying: false,
  currentTimeSec: 0,
  durationSec: 0,
  lyrics: [],
  queueTracks: [],
  smartShuffle: false,
  repeatMode: 'off',
  continuationStartIndex: null,
  continuationLabel: null,
  lyricsOffsetSec: 0,
  miniPlayerTheme: DEFAULT_MINI_PLAYER_THEME,
  alwaysOnTop: true,
  clickThrough: false,
  isLiked: false,
  volume: 0.72,
  muted: false,
};

export function DetachedMiniPlayerWindow() {
  const [syncState, setSyncState] = useState<DesktopMiniPlayerStatePayload>(INITIAL_STATE);
  const hasStateRef = useRef(false);
  const returnTimerRef = useRef<number | null>(null);
  const suppressingReturnRef = useRef(false);

  const scheduleReturnFocus = useCallback(() => {
    if (suppressingReturnRef.current) return;
    if (returnTimerRef.current !== null) {
      window.clearTimeout(returnTimerRef.current);
      returnTimerRef.current = null;
    }
    void restoreMiniPlayerReturnTarget();
    // WebView2 can complete an async child-HWND focus pass right after click; follow up once cleanly.
    returnTimerRef.current = window.setTimeout(() => {
      returnTimerRef.current = null;
      if (!suppressingReturnRef.current) {
        void restoreMiniPlayerReturnTarget();
      }
    }, 36);
  }, []);

  useEffect(() => {
    return () => {
      if (returnTimerRef.current !== null) {
        window.clearTimeout(returnTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    document.title = syncState.currentTrack
      ? `${syncState.currentTrack.title} · Vesper`
      : 'Vesper Mini Player';
  }, [syncState.currentTrack?.title]);

  useEffect(() => {
    let cancelled = false;
    let unlistenState: (() => void) | null = null;
    let unlistenTime: (() => void) | null = null;
    let unlistenClickThrough: (() => void) | null = null;
    let retryTimer: number | null = null;
    let attempts = 0;

    const scheduleReadyRetry = () => {
      if (cancelled || hasStateRef.current || attempts >= 6) return;
      retryTimer = window.setTimeout(() => {
        if (cancelled || hasStateRef.current) return;
        attempts += 1;
        void emitMiniPlayerReady();
        scheduleReadyRetry();
      }, 450);
    };

    void (async () => {
      unlistenState = await subscribeToMiniPlayerState((next) => {
        if (!cancelled) {
          hasStateRef.current = true;
          if (retryTimer !== null) {
            window.clearTimeout(retryTimer);
            retryTimer = null;
          }
          setSyncState(next);
        }
      });
      unlistenTime = await subscribeToMiniPlayerTime((tick) => {
        if (!cancelled) {
          setSyncState((prev) => ({
            ...prev,
            isPlaying: tick.isPlaying,
            currentTimeSec: tick.currentTimeSec,
            durationSec: tick.durationSec,
          }));
        }
      });
      unlistenClickThrough = await subscribeToMiniPlayerClickThrough((enabled) => {
        if (!cancelled) {
          setSyncState((prev) => ({
            ...prev,
            clickThrough: enabled,
            alwaysOnTop: enabled ? true : prev.alwaysOnTop,
          }));
        }
      });
      if (!cancelled) {
        await emitMiniPlayerReady();
        scheduleReadyRetry();
      }
    })();

    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      unlistenState?.();
      unlistenTime?.();
      unlistenClickThrough?.();
    };
  }, []);

  const handleClose = useCallback(() => {
    void emitMiniPlayerAction({ type: 'close' });
    void closeDetachedMiniPlayerWindow();
  }, []);

  const handleFocusMain = useCallback(() => {
    suppressingReturnRef.current = true;
    if (returnTimerRef.current !== null) {
      window.clearTimeout(returnTimerRef.current);
      returnTimerRef.current = null;
    }
    void focusMainDesktopWindow();
    window.setTimeout(() => {
      suppressingReturnRef.current = false;
    }, 250);
  }, []);

  const handleToggleAlwaysOnTop = useCallback(() => {
    setSyncState((prev) => {
      const next = !prev.alwaysOnTop;
      void setDetachedMiniPlayerAlwaysOnTop(next);
      void emitMiniPlayerAction({ type: 'toggle_always_on_top' });
      return { ...prev, alwaysOnTop: next };
    });
  }, []);

  const handleToggleClickThrough = useCallback(() => {
    setSyncState((prev) => {
      const next = !prev.clickThrough;
      void setDetachedMiniPlayerClickThrough(next);
      void emitMiniPlayerAction({ type: 'set_click_through', enabled: next });
      return { ...prev, clickThrough: next, alwaysOnTop: next ? true : prev.alwaysOnTop };
    });
  }, []);

  const handleThemeChange = useCallback((theme: MiniPlayerThemeId) => {
    setSyncState((prev) => ({ ...prev, miniPlayerTheme: theme }));
    void emitMiniPlayerAction({ type: 'set_theme', theme });
  }, []);

  const handleToggleLike = useCallback(() => {
    setSyncState((prev) => ({ ...prev, isLiked: !prev.isLiked }));
    void emitMiniPlayerAction({ type: 'toggle_like' });
  }, []);

  const handleVolumeChange = useCallback((volume: number) => {
    const clamped = Math.max(0, Math.min(1, volume));
    setSyncState((prev) => ({ ...prev, volume: clamped, muted: clamped === 0 }));
    void emitMiniPlayerAction({ type: 'set_volume', volume: clamped });
  }, []);

  const handleToggleMute = useCallback(() => {
    setSyncState((prev) => ({ ...prev, muted: !prev.muted }));
    void emitMiniPlayerAction({ type: 'toggle_mute' });
  }, []);

  const handlePlayFromQueue = useCallback(
    (track: Track) => {
      void emitMiniPlayerAction({ type: 'play_from_queue', trackId: track.id });
      scheduleReturnFocus();
    },
    [scheduleReturnFocus]
  );

  return (
    <div
      onPointerEnter={() => {
        if (!syncState.clickThrough) {
          void captureMiniPlayerReturnTarget();
        }
      }}
      onPointerDownCapture={(e) => {
        if (syncState.clickThrough) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('[aria-label="Show main Vesper window"]')) {
          suppressingReturnRef.current = true;
          return;
        }
        suppressingReturnRef.current = false;
        void captureMiniPlayerReturnTarget();
      }}
      onPointerUpCapture={(e) => {
        if (syncState.clickThrough) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('[aria-label="Show main Vesper window"]')) {
          return;
        }
        scheduleReturnFocus();
      }}
      className={`h-screen w-screen overflow-hidden bg-transparent ${
        syncState.clickThrough ? 'pointer-events-none' : ''
      }`}
    >
      <MiniPlayer
        nativeWindow
        alwaysOnTop={syncState.alwaysOnTop}
        onToggleAlwaysOnTop={handleToggleAlwaysOnTop}
        clickThrough={Boolean(syncState.clickThrough)}
        onToggleClickThrough={handleToggleClickThrough}
        onNativeStartDrag={() => void startNativeMiniPlayerDrag()}
        onNativeStartResize={(edge) => void startNativeMiniPlayerResize(edge)}
        onNativeResizeWindow={(width, height) => void resizeDetachedMiniPlayerWindow(width, height)}
        onNativeFocusMain={handleFocusMain}
        onAfterInteract={scheduleReturnFocus}
        currentTrack={syncState.currentTrack}
        isPlaying={syncState.isPlaying}
        currentTimeSec={syncState.currentTimeSec}
        durationSec={syncState.durationSec}
        lyrics={syncState.lyrics}
        queueTracks={syncState.queueTracks}
        smartShuffle={syncState.smartShuffle}
        repeatMode={syncState.repeatMode}
        continuationStartIndex={syncState.continuationStartIndex}
        continuationLabel={syncState.continuationLabel}
        lyricsOffsetSec={syncState.lyricsOffsetSec}
        miniPlayerTheme={syncState.miniPlayerTheme}
        miniPlayerStyle={syncState.miniPlayerStyle}
        onMiniPlayerThemeChange={handleThemeChange}
        isLiked={Boolean(syncState.isLiked)}
        onToggleLike={handleToggleLike}
        volume={syncState.volume ?? 0.72}
        muted={Boolean(syncState.muted)}
        onVolumeChange={handleVolumeChange}
        onToggleMute={handleToggleMute}
        onAdjustLyricsOffset={(deltaSec) => {
          void emitMiniPlayerAction({ type: 'adjust_lyrics_offset', deltaSec });
          scheduleReturnFocus();
        }}
        onResetLyricsOffset={() => {
          void emitMiniPlayerAction({ type: 'reset_lyrics_offset' });
          scheduleReturnFocus();
        }}
        onTogglePlay={() => void emitMiniPlayerAction({ type: 'toggle_play' })}
        onPrev={() => void emitMiniPlayerAction({ type: 'prev' })}
        onNext={() => void emitMiniPlayerAction({ type: 'next' })}
        onSeek={(sec) => {
          setSyncState((prev) => ({ ...prev, currentTimeSec: sec }));
          void emitMiniPlayerAction({ type: 'seek', sec });
          scheduleReturnFocus();
        }}
        onToggleSmartShuffle={() => void emitMiniPlayerAction({ type: 'toggle_smart_shuffle' })}
        onCycleRepeat={() => void emitMiniPlayerAction({ type: 'cycle_repeat' })}
        onPlayFromQueue={handlePlayFromQueue}
        onRemoveQueueItem={(index) => {
          void emitMiniPlayerAction({ type: 'remove_queue_item', index });
          scheduleReturnFocus();
        }}
        onClearQueue={() => {
          void emitMiniPlayerAction({ type: 'clear_queue' });
          scheduleReturnFocus();
        }}
        onClose={handleClose}
      />
    </div>
  );
}
