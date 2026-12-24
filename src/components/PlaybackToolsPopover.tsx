import { AudioLines, Ban, Gauge, Headphones, Moon, Repeat, Shuffle, UserX, X } from 'lucide-react';
import type { Track } from '../types/music';
import { isCompoundArtistName, splitArtistCredits } from '../utils/artistMatch';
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
  backgroundPlayback?: boolean;
  onToggleBackgroundPlayback?: () => void;
  onSetSleepMinutes: (minutes: number | null) => void;
  onSetSleepEndOfTrack: () => void;
  onSetPlaybackRate: (rate: number) => void;
  onSetLoopA: (sec: number) => void;
  onSetLoopB: (sec: number) => void;
  onClearLoop: () => void;
  onSetShuffleMode: (mode: ShuffleMode) => void;
  onBlockCurrentTrack: () => void;
  onBlockCurrentArtist?: (artistName?: string) => void;
  onMoreLikeThis?: () => void;
  onClose: () => void;
  openDirection?: 'up' | 'down';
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
  backgroundPlayback = true,
  onToggleBackgroundPlayback,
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
  openDirection = 'up',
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

  const creditedArtists = (() => {
    if (!currentTrack) return [];
    const cleaned = formatDisplayArtist(currentTrack.artist).trim();
    if (!cleaned) return [];
    if (isCompoundArtistName(cleaned)) return [cleaned];
    const parts = splitArtistCredits(cleaned);
    const seen = new Set<string>();
    const unique: string[] = [];
    for (const part of parts) {
      const k = part.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      unique.push(part);
      if (unique.length >= 6) break;
    }
    return unique.length > 0 ? unique : [cleaned];
  })();

  const isSpeedActive = Math.abs(playbackRate - 1) > 0.01;
  const isSleepActive = sleepMode !== 'off';
  const isLoopActive = loopA !== null && loopB !== null;

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] md:hidden"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-label="Playback tools"
        className={`vesper-glass-popover fixed inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom))] z-50 max-h-[82dvh] overflow-y-auto rounded-2xl border border-white/[0.09] bg-[#121217] p-4 shadow-[0_24px_60px_-18px_rgba(0,0,0,0.88)] md:absolute md:inset-x-auto md:right-0 ${
          openDirection === 'down' ? 'md:top-11 md:bottom-auto' : 'md:bottom-11 md:top-auto'
        } md:z-50 md:max-h-none md:w-[340px] md:overflow-visible`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3">
          <div>
            <h3 className="font-display text-[14.5px] font-semibold tracking-[-0.01em] text-[#FCFCFC]">
              Playback tools
            </h3>
            <p className="mt-0.5 text-[11.5px] text-[#858594]">
              Timer, speed, loop, shuffle &amp; filters
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close playback tools"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#858594] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC] md:h-7 md:w-7"
          >
            <X className="h-4 w-4 md:h-3.5 md:w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Background Play */}
        {onToggleBackgroundPlayback && (
          <div className="flex items-center justify-between gap-3 border-t border-white/[0.07] py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <Headphones
                className={`h-4 w-4 shrink-0 transition-colors ${
                  backgroundPlayback ? 'text-[var(--vesper-accent)]' : 'text-[#858594]'
                }`}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-[12.5px] font-medium text-[#FCFCFC]">Background play</p>
                <p className="text-[11px] text-[#858594]">
                  Keep playing when locked
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={backgroundPlayback}
              aria-label="Toggle background playback"
              onClick={onToggleBackgroundPlayback}
              className={`relative h-[22px] w-10 shrink-0 rounded-full transition-colors duration-150 ${
                backgroundPlayback ? 'bg-[var(--vesper-accent-deep)]' : 'bg-white/[0.14]'
              }`}
            >
              <span
                className={`absolute top-[2px] left-[2px] h-[18px] w-[18px] rounded-full bg-[#FCFCFC] shadow-sm transition-transform duration-150 ${
                  backgroundPlayback ? 'translate-x-[18px]' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        )}

        {/* Sleep Timer */}
        <div className="border-t border-white/[0.07] py-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[12px] font-medium text-[#E4E4EC]">
              <Moon className="h-3.5 w-3.5 text-[#858594]" aria-hidden="true" />
              Sleep timer
            </span>
            <span
              className={`font-mono text-[11px] tabular-nums ${
                isSleepActive ? 'text-[var(--vesper-accent)]' : 'text-[#787886]'
              }`}
            >
              {sleepStatusLabel}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1 rounded-xl bg-white/[0.04] p-1">
            <button
              type="button"
              onClick={() => onSetSleepMinutes(null)}
              className={`min-h-[32px] whitespace-nowrap rounded-lg text-[11.5px] font-medium transition-colors md:min-h-[28px] ${
                sleepMode === 'off'
                  ? 'bg-[#FCFCFC] text-[#09090D]'
                  : 'text-[#A2A2B0] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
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
                  className={`min-h-[32px] whitespace-nowrap rounded-lg font-mono text-[11.5px] font-medium tabular-nums transition-colors md:min-h-[28px] ${
                    active
                      ? 'bg-[var(--vesper-accent-deep)] text-[#FCFCFC]'
                      : 'text-[#A2A2B0] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
                  }`}
                >
                  {mins}m
                </button>
              );
            })}
          </div>
          <button
            type="button"
            disabled={!currentTrack || isLive}
            onClick={onSetSleepEndOfTrack}
            className={`mt-1.5 flex min-h-[34px] w-full items-center justify-between rounded-lg px-2.5 text-[11.5px] font-medium transition-colors disabled:opacity-35 md:min-h-[30px] ${
              sleepMode === 'end_of_track'
                ? 'bg-[var(--vesper-accent-soft)] text-[var(--vesper-accent)]'
                : 'text-[#A2A2B0] hover:bg-white/[0.05] hover:text-[#FCFCFC]'
            }`}
          >
            <span>Pause at end of track</span>
            <span className="text-[10.5px] font-semibold">
              {sleepMode === 'end_of_track' ? 'Active' : 'Set'}
            </span>
          </button>
        </div>

        {/* Playback Speed */}
        <div className="border-t border-white/[0.07] py-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[12px] font-medium text-[#E4E4EC]">
              <Gauge className="h-3.5 w-3.5 text-[#858594]" aria-hidden="true" />
              Speed
            </span>
            <span
              className={`font-mono text-[11px] tabular-nums ${
                isSpeedActive ? 'text-[var(--vesper-accent)]' : 'text-[#787886]'
              }`}
            >
              {formatPlaybackRate(playbackRate)}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1 rounded-xl bg-white/[0.04] p-1">
            {PLAYBACK_SPEED_OPTIONS.map((rate) => {
              const active = Math.abs(playbackRate - rate) < 0.01;
              return (
                <button
                  key={rate}
                  type="button"
                  onClick={() => onSetPlaybackRate(rate)}
                  className={`min-h-[32px] whitespace-nowrap rounded-lg font-mono text-[11px] font-medium tabular-nums transition-colors md:min-h-[28px] ${
                    active
                      ? 'bg-[var(--vesper-accent-deep)] text-[#FCFCFC]'
                      : 'text-[#A2A2B0] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
                  }`}
                >
                  {formatPlaybackRate(rate)}
                </button>
              );
            })}
          </div>
        </div>

        {/* A-B Section Loop */}
        <div className="border-t border-white/[0.07] py-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[12px] font-medium text-[#E4E4EC]">
              <Repeat className="h-3.5 w-3.5 text-[#858594]" aria-hidden="true" />
              A–B loop
            </span>
            <span
              className={`font-mono text-[11px] tabular-nums ${
                isLoopActive ? 'text-[var(--vesper-accent)]' : 'text-[#787886]'
              }`}
            >
              {loopA !== null && loopB !== null
                ? `${formatTime(loopA)} → ${formatTime(loopB)}`
                : 'Off'}
            </span>
          </div>
          <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5">
            <button
              type="button"
              disabled={!canLoop}
              onClick={() => onSetLoopA(currentTimeSec)}
              className={`min-h-[34px] whitespace-nowrap rounded-lg px-2.5 font-mono text-[11px] font-medium tabular-nums transition-colors disabled:opacity-35 md:min-h-[30px] ${
                loopA !== null
                  ? 'bg-[var(--vesper-accent-soft)] text-[var(--vesper-accent)]'
                  : 'bg-white/[0.05] text-[#C8C8D4] hover:bg-white/[0.09] hover:text-[#FCFCFC]'
              }`}
            >
              {loopA !== null ? `A · ${formatTime(loopA)}` : 'Set A'}
            </button>
            <button
              type="button"
              disabled={!canLoop}
              onClick={() => onSetLoopB(currentTimeSec)}
              className={`min-h-[34px] whitespace-nowrap rounded-lg px-2.5 font-mono text-[11px] font-medium tabular-nums transition-colors disabled:opacity-35 md:min-h-[30px] ${
                loopB !== null
                  ? 'bg-[var(--vesper-accent-soft)] text-[var(--vesper-accent)]'
                  : 'bg-white/[0.05] text-[#C8C8D4] hover:bg-white/[0.09] hover:text-[#FCFCFC]'
              }`}
            >
              {loopB !== null ? `B · ${formatTime(loopB)}` : 'Set B'}
            </button>
            <button
              type="button"
              disabled={!hasLoop}
              onClick={onClearLoop}
              className="min-h-[34px] whitespace-nowrap rounded-lg bg-white/[0.05] px-2.5 text-[11px] font-medium text-[#A2A2B0] transition-colors hover:bg-white/[0.09] hover:text-[#FCFCFC] disabled:opacity-30 md:min-h-[30px]"
            >
              Clear
            </button>
          </div>
        </div>

        {/* Shuffle Mode */}
        <div className="border-t border-white/[0.07] py-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[12px] font-medium text-[#E4E4EC]">
              <Shuffle className="h-3.5 w-3.5 text-[#858594]" aria-hidden="true" />
              Shuffle mode
            </span>
            <span className="text-[11px] text-[#787886]">
              {shuffleMode === 'true' ? 'Pure random' : 'Artist spacing'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.04] p-1">
            <button
              type="button"
              onClick={() => onSetShuffleMode('smart')}
              className={`min-h-[32px] whitespace-nowrap rounded-lg text-[11.5px] font-medium transition-colors md:min-h-[28px] ${
                shuffleMode === 'smart'
                  ? 'bg-[#FCFCFC] text-[#09090D]'
                  : 'text-[#A2A2B0] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
              }`}
            >
              Smart
            </button>
            <button
              type="button"
              onClick={() => onSetShuffleMode('true')}
              className={`min-h-[32px] whitespace-nowrap rounded-lg text-[11.5px] font-medium transition-colors md:min-h-[28px] ${
                shuffleMode === 'true'
                  ? 'bg-[var(--vesper-accent-deep)] text-[#FCFCFC]'
                  : 'text-[#A2A2B0] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
              }`}
            >
              Random
            </button>
          </div>
        </div>

        {/* Track Actions */}
        {currentTrack && !isLive && (
          <div className="border-t border-white/[0.07] pt-2.5">
            {onMoreLikeThis && (
              <button
                type="button"
                onClick={() => {
                  onMoreLikeThis();
                  onClose();
                }}
                className="flex min-h-[36px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.07] md:min-h-[34px]"
              >
                <AudioLines className="h-4 w-4 shrink-0 text-[var(--vesper-accent)]" aria-hidden="true" />
                <span className="flex-1 truncate">More like this vibe</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onBlockCurrentTrack();
                onClose();
              }}
              className="flex min-h-[36px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[12.5px] font-medium text-[#f27c8e] transition-colors hover:bg-[#D01840]/15 hover:text-[#FCFCFC] md:min-h-[34px]"
            >
              <Ban className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="flex-1 truncate">Hide this song</span>
            </button>
            {onBlockCurrentArtist && creditedArtists.length <= 1 && creditedArtists[0] && (
              <button
                type="button"
                onClick={() => {
                  onBlockCurrentArtist(creditedArtists[0]);
                  onClose();
                }}
                className="flex min-h-[36px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[12.5px] font-medium text-[#C8C8D4] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC] md:min-h-[34px]"
              >
                <UserX className="h-4 w-4 shrink-0 text-[#858594]" aria-hidden="true" />
                <span className="flex-1 truncate">Hide artist: {creditedArtists[0]}</span>
              </button>
            )}
            {onBlockCurrentArtist && creditedArtists.length > 1 && (
              <div className="mt-1 space-y-1 px-2.5 pt-1 pb-0.5">
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-[#858594]">
                  <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hide artist</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {creditedArtists.map((artist) => (
                    <button
                      key={artist}
                      type="button"
                      onClick={() => {
                        onBlockCurrentArtist(artist);
                        onClose();
                      }}
                      className="max-w-full truncate rounded-lg bg-white/[0.06] px-2.5 py-1.5 text-[11.5px] font-medium text-[#D8D8E2] transition-colors hover:bg-[#D01840]/20 hover:text-[#FCFCFC]"
                    >
                      {artist}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
