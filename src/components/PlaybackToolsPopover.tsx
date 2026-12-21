import { Ban, Gauge, Moon, Repeat, Shuffle, Sparkles, UserX, X } from 'lucide-react';
import type { Track } from '../types/music';
import { formatDisplayArtist, formatTime } from '../utils/formatters';
import {
  formatCountdown,
  formatPlaybackRate,
  PLAYBACK_SPEED_OPTIONS,
  SLEEP_TIMER_PRESETS,
  type ShuffleMode,
  type SleepTimerMode,
} from '../utils/playbackTools';

interface PlaybackToolsPopoverProps {
  currentTrack: Track | null;
  currentTimeSec: number;
  durationSec: number;
  sleepMode: SleepTimerMode;
  sleepRemainingSec: number | null;
  playbackRate: number;
  loopA: number | null;
  loopB: number | null;
  shuffleMode: ShuffleMode;
  onSetSleepMinutes: (minutes: number | null) => void;
  onSetSleepEndOfTrack: () => void;
  onSetPlaybackRate: (rate: number) => void;
  onSetLoopA: (sec: number) => void;
  onSetLoopB: (sec: number) => void;
  onClearLoop: () => void;
  onSetShuffleMode: (mode: ShuffleMode) => void;
  onBlockCurrentTrack: () => void;
  onBlockCurrentArtist?: () => void;
  onMoreLikeThis?: () => void;
  onClose: () => void;
}

export function PlaybackToolsPopover({
  currentTrack,
  currentTimeSec,
  durationSec,
  sleepMode,
  sleepRemainingSec,
  playbackRate,
  loopA,
  loopB,
  shuffleMode,
  onSetSleepMinutes,
  onSetSleepEndOfTrack,
  onSetPlaybackRate,
  onSetLoopA,
  onSetLoopB,
  onClearLoop,
  onSetShuffleMode,
  onBlockCurrentTrack,
  onBlockCurrentArtist,
  onMoreLikeThis,
  onClose,
}: PlaybackToolsPopoverProps) {
  const isLive = Boolean(currentTrack?.isLive);
  const canLoop = Boolean(currentTrack && !isLive && durationSec > 1);
  const hasLoop = loopA !== null || loopB !== null;

  const sleepStatusLabel =
    sleepMode === 'end_of_track'
      ? 'End of track'
      : sleepMode === 'timer' && sleepRemainingSec !== null
      ? formatCountdown(sleepRemainingSec)
      : 'Off';

  return (
    <div
      role="dialog"
      aria-label="Playback Tools"
      className="vesper-glass-popover absolute right-0 bottom-12 z-40 w-[316px] rounded-2xl border border-[#28282C] bg-[#121216] p-4 shadow-2xl"
    >
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-display text-[14px] font-semibold text-[#FCFCFC]">Playback Tools</h3>
          <p className="text-[11px] text-[#707070]">Sleep timer, speed, loop &amp; shuffle</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close playback tools"
          className="rounded-full p-1 text-[#707070] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Sleep Timer */}
      <div className="mt-3.5 border-t border-white/[0.06] pt-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-[#FCFCFC]">
            <Moon className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
            Sleep Timer
          </span>
          <span className="font-mono text-[11px] text-[#F06078] tabular-nums">
            {sleepStatusLabel}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onSetSleepMinutes(null)}
            className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
              sleepMode === 'off'
                ? 'bg-[#FCFCFC] text-[#070709]'
                : 'bg-[#1d1d22] text-[#B8B8C0] hover:bg-[#28282C] hover:text-[#FCFCFC]'
            }`}
          >
            Off
          </button>
          {SLEEP_TIMER_PRESETS.map((mins) => {
            const active =
              sleepMode === 'timer' &&
              sleepRemainingSec !== null &&
              Math.ceil(sleepRemainingSec / 60) === mins;
            return (
              <button
                key={mins}
                type="button"
                onClick={() => onSetSleepMinutes(mins)}
                className={`rounded-full px-2.5 py-1 font-mono text-[11.5px] font-medium tabular-nums transition-colors ${
                  active
                    ? 'bg-[#D01840] text-[#FCFCFC]'
                    : 'bg-[#1d1d22] text-[#B8B8C0] hover:bg-[#28282C] hover:text-[#FCFCFC]'
                }`}
              >
                {mins}m
              </button>
            );
          })}
          <button
            type="button"
            disabled={!currentTrack || isLive}
            onClick={onSetSleepEndOfTrack}
            className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors disabled:opacity-35 ${
              sleepMode === 'end_of_track'
                ? 'bg-[#D01840] text-[#FCFCFC]'
                : 'bg-[#1d1d22] text-[#B8B8C0] hover:bg-[#28282C] hover:text-[#FCFCFC]'
            }`}
          >
            End of track
          </button>
        </div>
      </div>

      {/* Playback Speed */}
      <div className="mt-3.5 border-t border-white/[0.06] pt-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-[#FCFCFC]">
            <Gauge className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
            Music Speed
          </span>
          <span className="font-mono text-[11px] text-[#F06078] tabular-nums">
            {formatPlaybackRate(playbackRate)}
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {PLAYBACK_SPEED_OPTIONS.map((rate) => {
            const active = Math.abs(playbackRate - rate) < 0.01;
            return (
              <button
                key={rate}
                type="button"
                onClick={() => onSetPlaybackRate(rate)}
                className={`rounded-full py-1 font-mono text-[11px] font-medium tabular-nums transition-colors ${
                  active
                    ? 'bg-[#D01840] text-[#FCFCFC]'
                    : 'bg-[#1d1d22] text-[#B8B8C0] hover:bg-[#28282C] hover:text-[#FCFCFC]'
                }`}
              >
                {formatPlaybackRate(rate)}
              </button>
            );
          })}
        </div>
      </div>

      {/* A-B Section Loop */}
      <div className="mt-3.5 border-t border-white/[0.06] pt-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-[#FCFCFC]">
            <Repeat className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
            A–B Section Loop
          </span>
          <span className="font-mono text-[11px] text-[#707070] tabular-nums">
            {loopA !== null && loopB !== null
              ? `${formatTime(loopA)} → ${formatTime(loopB)}`
              : 'Inactive'}
          </span>
        </div>
        <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
          <button
            type="button"
            disabled={!canLoop}
            onClick={() => onSetLoopA(currentTimeSec)}
            className={`rounded-lg px-2.5 py-1.5 font-mono text-[11px] font-medium tabular-nums transition-colors disabled:opacity-35 ${
              loopA !== null
                ? 'bg-[#2a141c] text-[#F06078] ring-1 ring-[#F06078]/40'
                : 'bg-[#1d1d22] text-[#B8B8C0] hover:bg-[#28282C] hover:text-[#FCFCFC]'
            }`}
          >
            {loopA !== null ? `A · ${formatTime(loopA)}` : 'Set A'}
          </button>
          <button
            type="button"
            disabled={!canLoop}
            onClick={() => onSetLoopB(currentTimeSec)}
            className={`rounded-lg px-2.5 py-1.5 font-mono text-[11px] font-medium tabular-nums transition-colors disabled:opacity-35 ${
              loopB !== null
                ? 'bg-[#2a141c] text-[#F06078] ring-1 ring-[#F06078]/40'
                : 'bg-[#1d1d22] text-[#B8B8C0] hover:bg-[#28282C] hover:text-[#FCFCFC]'
            }`}
          >
            {loopB !== null ? `B · ${formatTime(loopB)}` : 'Set B'}
          </button>
          <button
            type="button"
            disabled={!hasLoop}
            onClick={onClearLoop}
            className="rounded-lg bg-[#1d1d22] px-2.5 py-1.5 text-[11px] font-medium text-[#B8B8C0] transition-colors hover:bg-[#28282C] hover:text-[#FCFCFC] disabled:opacity-35"
          >
            Clear
          </button>
        </div>
      </div>

      {/* Shuffle Algorithm */}
      <div className="mt-3.5 border-t border-white/[0.06] pt-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[12px] font-medium text-[#FCFCFC]">
            <Shuffle className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
            Shuffle Engine
          </span>
          <span className="text-[10.5px] text-[#707070]">
            {shuffleMode === 'true' ? 'Unbiased random' : 'Artist spacing'}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 rounded-full bg-[#1a1a20] p-1">
          <button
            type="button"
            onClick={() => onSetShuffleMode('smart')}
            className={`rounded-full py-1 text-[11.5px] font-medium transition-colors ${
              shuffleMode === 'smart'
                ? 'bg-[#FCFCFC] text-[#070709]'
                : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
            }`}
          >
            Smart
          </button>
          <button
            type="button"
            onClick={() => onSetShuffleMode('true')}
            className={`rounded-full py-1 text-[11.5px] font-medium transition-colors ${
              shuffleMode === 'true'
                ? 'bg-[#D01840] text-[#FCFCFC]'
                : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
            }`}
          >
            True Random
          </button>
        </div>
      </div>

      {/* Vibe Boost ("More like this") + Global Song & Artist Block */}
      {currentTrack && !isLive && (
        <div className="mt-3.5 border-t border-white/[0.06] pt-3 space-y-1.5">
          {onMoreLikeThis && (
            <button
              type="button"
              onClick={() => {
                onMoreLikeThis();
                onClose();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#F06078]/35 bg-[#24111a] px-3 py-2 text-[12px] font-semibold text-[#FCFCFC] transition-colors hover:border-[#F06078]/65 hover:bg-[#321521]"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
              <span>More like this vibe</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onBlockCurrentTrack();
              onClose();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#F85038]/25 bg-[#1b1215] px-3 py-2 text-[12px] font-medium text-[#F06078] transition-colors hover:border-[#F85038]/50 hover:bg-[#271419] hover:text-[#FCFCFC]"
          >
            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Never play this song again</span>
          </button>
          {onBlockCurrentArtist && (
            <button
              type="button"
              onClick={() => {
                onBlockCurrentArtist();
                onClose();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/[0.07] bg-[#16161d] px-3 py-1.5 text-[11.5px] font-medium text-[#B8B8C0] transition-colors hover:border-[#F85038]/40 hover:bg-[#22161b] hover:text-[#FCFCFC]"
            >
              <UserX className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="truncate">
                Hide artist: {formatDisplayArtist(currentTrack.artist).split(/\s*(?:,|&|\bfeat\.?|\bft\.?)\s*/i)[0]}
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
