import { useCallback, useEffect, useState } from 'react';
import { MiniPlayer } from './MiniPlayer';
import {
  closeDetachedMiniPlayerWindow,
  emitMiniPlayerAction,
  emitMiniPlayerReady,
  focusMainDesktopWindow,
  setDetachedMiniPlayerAlwaysOnTop,
  startNativeMiniPlayerDrag,
  startNativeMiniPlayerResize,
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
};

export function DetachedMiniPlayerWindow() {
  const [syncState, setSyncState] = useState<DesktopMiniPlayerStatePayload>(INITIAL_STATE);

  useEffect(() => {
    document.title = syncState.currentTrack
      ? `${syncState.currentTrack.title} · Vesper`
      : 'Vesper Mini Player';
  }, [syncState.currentTrack?.title]);

  useEffect(() => {
    let cancelled = false;
    let unlistenState: (() => void) | null = null;
    let unlistenTime: (() => void) | null = null;

    void (async () => {
      unlistenState = await subscribeToMiniPlayerState((next) => {
        if (!cancelled) setSyncState(next);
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
      if (!cancelled) {
        await emitMiniPlayerReady();
      }
    })();

    return () => {
      cancelled = true;
      unlistenState?.();
      unlistenTime?.();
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

  const handleThemeChange = useCallback((theme: MiniPlayerThemeId) => {
    setSyncState((prev) => ({ ...prev, miniPlayerTheme: theme }));
    void emitMiniPlayerAction({ type: 'set_theme', theme });
  }, []);

  const handlePlayFromQueue = useCallback((track: Track) => {
    void emitMiniPlayerAction({ type: 'play_from_queue', trackId: track.id });
  }, []);

  return (
    <div className="h-screen w-screen overflow-hidden bg-transparent">
      <MiniPlayer
        nativeWindow
        alwaysOnTop={syncState.alwaysOnTop}
        onToggleAlwaysOnTop={handleToggleAlwaysOnTop}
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
