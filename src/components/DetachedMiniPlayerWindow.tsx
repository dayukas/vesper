import { useCallback, useEffect, useRef, useState } from 'react';
import { MiniPlayer } from './MiniPlayer';
import {
  closeDetachedMiniPlayerWindow,
  emitMiniPlayerAction,
  emitMiniPlayerReady,
  focusMainDesktopWindow,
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
};

export function DetachedMiniPlayerWindow() {
  const [syncState, setSyncState] = useState<DesktopMiniPlayerStatePayload>(INITIAL_STATE);
  const hasStateRef = useRef(false);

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
    void focusMainDesktopWindow();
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

  const handlePlayFromQueue = useCallback((track: Track) => {
    void emitMiniPlayerAction({ type: 'play_from_queue', trackId: track.id });
  }, []);

  return (
    <div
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
        onNativeFocusMain={handleFocusMain}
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
        onAdjustLyricsOffset={(deltaSec) =>
          void emitMiniPlayerAction({ type: 'adjust_lyrics_offset', deltaSec })
        }
        onResetLyricsOffset={() => void emitMiniPlayerAction({ type: 'reset_lyrics_offset' })}
        onTogglePlay={() => void emitMiniPlayerAction({ type: 'toggle_play' })}
        onPrev={() => void emitMiniPlayerAction({ type: 'prev' })}
        onNext={() => void emitMiniPlayerAction({ type: 'next' })}
        onSeek={(sec) => {
          setSyncState((prev) => ({ ...prev, currentTimeSec: sec }));
          void emitMiniPlayerAction({ type: 'seek', sec });
        }}
        onToggleSmartShuffle={() => void emitMiniPlayerAction({ type: 'toggle_smart_shuffle' })}
        onCycleRepeat={() => void emitMiniPlayerAction({ type: 'cycle_repeat' })}
        onPlayFromQueue={handlePlayFromQueue}
        onRemoveQueueItem={(index) =>
          void emitMiniPlayerAction({ type: 'remove_queue_item', index })
        }
        onClearQueue={() => void emitMiniPlayerAction({ type: 'clear_queue' })}
        onClose={handleClose}
      />
    </div>
  );
}
