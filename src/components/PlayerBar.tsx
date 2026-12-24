import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  Ghost,
  HardDriveDownload,
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  Repeat1,
  Settings2,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { EQSettings, RepeatMode, RightPanelTab, Track } from '../types/music';
import { formatDisplayArtist, formatDisplayTitle, formatTime } from '../utils/formatters';
import { getTrackFallbackArtworkUrl, reportBrokenTrackArtwork } from '../utils/artworkCandidates';
import {
  formatCountdown,
  formatPlaybackRate,
  type ShuffleMode,
  type SleepTimerMode,
} from '../utils/playbackTools';
import { ArtistLinks } from './ArtistLinks';
import { Artwork } from './Artwork';
import { EqualizerPopover } from './EqualizerPopover';
import { PlaybackToolsPopover } from './PlaybackToolsPopover';

interface PlayerBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  currentTimeSec: number;
  durationSec: number;
  volume: number;
  muted: boolean;
  smartShuffle: boolean;
  repeatMode: RepeatMode;
  isLiked: boolean;
  rightPanelOpen: boolean;
  rightPanelTab: RightPanelTab;
  eq: EQSettings;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onToggleSmartShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
  onToggleRightPanel: (tab: RightPanelTab) => void;
  onEqChange: (eq: EQSettings) => void;
  onOpenFullscreenLyrics?: () => void;
  onOpenArtist?: (artistName: string) => void;
  onShareTrack?: (track: Track) => void;
  miniPlayerOpen?: boolean;
  miniPlayerClickThrough?: boolean;
  onToggleMiniPlayer?: () => void;
  onUnlockMiniPlayerClickThrough?: () => void;
  sleepMode?: SleepTimerMode;
  sleepRemainingSec?: number | null;
  playbackRate?: number;
  loopA?: number | null;
  loopB?: number | null;
  shuffleMode?: ShuffleMode;
  onSetSleepMinutes?: (minutes: number | null) => void;
  onSetSleepEndOfTrack?: () => void;
  onSetPlaybackRate?: (rate: number) => void;
  onSetLoopA?: (sec: number) => void;
  onSetLoopB?: (sec: number) => void;
  onClearLoop?: () => void;
  onSetShuffleMode?: (mode: ShuffleMode) => void;
  onBlockCurrentTrack?: () => void;
  onBlockCurrentArtist?: (artistName?: string) => void;
  onMoreLikeThis?: () => void;
  onSaveTrackOffline?: (track: Track) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onDownloadTrackFile?: (track: Track) => void;
  downloadingTrackId?: string | null;
  backgroundPlayback?: boolean;
  onToggleBackgroundPlayback?: () => void;
}

export function PlayerBar({
  currentTrack,
  isPlaying,
  currentTimeSec,
  durationSec,
  volume,
  muted,
  smartShuffle,
  repeatMode,
  isLiked,
  rightPanelOpen,
  rightPanelTab,
  eq,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleSmartShuffle,
  onCycleRepeat,
  onToggleLike,
  onToggleRightPanel,
  onEqChange,
  onOpenFullscreenLyrics,
  onOpenArtist,
  onShareTrack,
  miniPlayerOpen = false,
  miniPlayerClickThrough = false,
  onToggleMiniPlayer,
  onUnlockMiniPlayerClickThrough,
  sleepMode = 'off',
  sleepRemainingSec = null,
  playbackRate = 1,
  loopA = null,
  loopB = null,
  shuffleMode = 'smart',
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
  onSaveTrackOffline,
  onRemoveOfflineTrack,
  onDownloadTrackFile,
  downloadingTrackId = null,
  backgroundPlayback = true,
  onToggleBackgroundPlayback,
}: PlayerBarProps) {
  const [eqOpen, setEqOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const [scrubHover, setScrubHover] = useState<{ pct: number; sec: number } | null>(null);
  const [volumeHover, setVolumeHover] = useState(false);
  const popoversRef = useRef<HTMLDivElement>(null);

  const eqActive =
    eq.enabled && (Math.abs(eq.bassDb) > 0.05 || Math.abs(eq.midDb) > 0.05 || Math.abs(eq.trebleDb) > 0.05);

  useEffect(() => {
    if (!eqOpen && !toolsOpen && !downloadMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (popoversRef.current && !popoversRef.current.contains(e.target as Node)) {
        setEqOpen(false);
        setToolsOpen(false);
        setDownloadMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEqOpen(false);
        setToolsOpen(false);
        setDownloadMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [eqOpen, toolsOpen, downloadMenuOpen]);

  const toolsActive =
    sleepMode !== 'off' ||
    Math.abs(playbackRate - 1) > 0.01 ||
    (loopA !== null && loopB !== null);

  const toolsTooltipParts: string[] = [];
  if (sleepMode === 'end_of_track') toolsTooltipParts.push('Sleep: End of track');
  else if (sleepMode === 'timer' && sleepRemainingSec !== null) {
    toolsTooltipParts.push(`Sleep: ${formatCountdown(sleepRemainingSec)}`);
  }
  if (Math.abs(playbackRate - 1) > 0.01) {
    toolsTooltipParts.push(`Speed: ${formatPlaybackRate(playbackRate)}`);
  }
  if (loopA !== null && loopB !== null) {
    toolsTooltipParts.push(`Loop: ${formatTime(loopA)}–${formatTime(loopB)}`);
  }
  const toolsTooltip =
    toolsTooltipParts.length > 0
      ? `Playback tools (${toolsTooltipParts.join(' · ')})`
      : 'Playback tools (Sleep timer, speed, A–B loop, shuffle)';

  const loopAPct =
    !currentTrack?.isLive && durationSec > 0 && loopA !== null
      ? Math.min(100, Math.max(0, (loopA / durationSec) * 100))
      : null;
  const loopBPct =
    !currentTrack?.isLive && durationSec > 0 && loopB !== null
      ? Math.min(100, Math.max(0, (loopB / durationSec) * 100))
      : null;

  const isLive = Boolean(currentTrack?.isLive);
  const progressPct = isLive
    ? 100
    : durationSec > 0
    ? Math.min(100, Math.max(0, (currentTimeSec / durationSec) * 100))
    : 0;
  const volumePct = muted ? 0 : Math.round(volume * 100);

  return (
    <footer
      className="vesper-ambient-bar relative z-30 flex h-[58px] shrink-0 items-center justify-between gap-1.5 border-t border-white/[0.06] px-2.5 backdrop-blur-md md:grid md:h-[80px] md:grid-cols-[minmax(0,1fr)_minmax(260px,520px)_minmax(0,1fr)] md:gap-3 md:px-4 lg:gap-4 lg:px-5"
      aria-label="Audio transport controls"
    >
      {/* Slim mobile progress line */}
      {currentTrack && (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-[#242428] md:hidden"
          aria-hidden="true"
        >
          <div
            className="h-full transition-[width] duration-150"
            style={{
              width: `${progressPct}%`,
              background: 'linear-gradient(90deg, var(--vesper-accent-deep), var(--vesper-accent))',
            }}
          />
        </div>
      )}
      {/* Dynamic subtle ambient edge glow derived from active track cover art */}
      {currentTrack && (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 hidden h-[1px] transition-opacity duration-500 md:block"
          style={{
            opacity: isPlaying ? 0.9 : 0.35,
            background:
              'linear-gradient(90deg, transparent 4%, rgb(var(--vesper-ambient-rgb, 208, 24, 64)) 45%, transparent 94%)',
          }}
          aria-hidden="true"
        />
      )}
      {/* Left: Now Playing Info (tappable track title/cover opens fullscreen mobile Now Playing) */}
      <div className="flex min-w-0 flex-1 items-center gap-2.5 md:flex-none md:gap-3.5">
        {currentTrack ? (
          <>
            <button
              type="button"
              onClick={() => onOpenFullscreenLyrics?.()}
              aria-label="Open fullscreen now playing"
              title="Fullscreen Now Playing & Lyrics"
              className="group relative shrink-0 overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F06078]"
            >
              <Artwork
                artwork={currentTrack.artwork}
                alt={`${currentTrack.album} cover`}
                sizeClass="h-10 w-10 md:h-[52px] md:w-[52px]"
                roundedClass="rounded-lg"
                priority
                targetPx={500}
                fallbackImageUrl={getTrackFallbackArtworkUrl(currentTrack)}
                onPrimaryFailed={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
                onImageExhausted={(failedUrl) => reportBrokenTrackArtwork(currentTrack.id, failedUrl)}
              />
              {onOpenFullscreenLyrics && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
                  <Maximize2 className="h-4 w-4 text-[#FCFCFC]" aria-hidden="true" />
                </span>
              )}
            </button>

            {/* Mobile: tap title/artist strip directly opens Fullscreen Now Playing */}
            <button
              type="button"
              onClick={() => onOpenFullscreenLyrics?.()}
              aria-label={`Open now playing for ${formatDisplayTitle(currentTrack.title, currentTrack.artist)}`}
              className="min-w-0 flex-1 text-left md:hidden"
            >
              <p className="truncate font-display text-[13.5px] font-semibold leading-tight text-[#FCFCFC]">
                {formatDisplayTitle(currentTrack.title, currentTrack.artist)}
              </p>
              <p className="truncate text-[11.5px] leading-tight text-[#B8B8C0]">
                {formatDisplayArtist(currentTrack.artist)}
              </p>
            </button>

            {/* Desktop: title + interactive artist links */}
            <div className="hidden min-w-0 md:block">
              <div className="flex items-center gap-2">
                <p className="truncate font-display text-[14px] font-semibold text-[#FCFCFC]">
                  {formatDisplayTitle(currentTrack.title, currentTrack.artist)}
                </p>
              </div>
              <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-[#B8B8C0]">
                {onOpenArtist && !currentTrack.isLive ? (
                  <div className="min-w-0 truncate">
                    <ArtistLinks artist={currentTrack.artist} onOpenArtist={onOpenArtist} />
                  </div>
                ) : (
                  <span className="truncate">{formatDisplayArtist(currentTrack.artist)}</span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onToggleLike}
              aria-label={isLiked ? `Remove ${currentTrack.title} from Favorites` : `Add ${currentTrack.title} to Favorites`}
              aria-pressed={isLiked}
              className={`ml-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors md:ml-1 md:h-auto md:w-auto md:p-2 ${
                isLiked
                  ? 'text-[#F06078] hover:bg-[#242428]'
                  : 'text-[#707070] hover:bg-[#242428] hover:text-[#FCFCFC]'
              }`}
            >
              <Heart className={`h-[18px] w-[18px] md:h-4 md:w-4 ${isLiked ? 'fill-current' : ''}`} aria-hidden="true" />
            </button>
            {onShareTrack && (
              <button
                type="button"
                onClick={() => onShareTrack(currentTrack)}
                title="Share song link"
                aria-label={`Share ${currentTrack.title}`}
                className="hidden shrink-0 rounded-full p-1.5 text-[#707070] transition-colors hover:bg-[#242428] hover:text-[#F06078] lg:inline-flex md:p-2"
              >
                <Share2 className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </>
        ) : (
          <p className="truncate text-[13px] text-[#707070]">Select a track to start listening.</p>
        )}
      </div>

      {/* Center: Transport & Scrub Bar */}
      <div className="flex shrink-0 flex-col items-center gap-1.5 md:shrink">
        <div className="flex items-center gap-1 md:gap-3">
          <button
            type="button"
            onClick={onToggleSmartShuffle}
            aria-pressed={smartShuffle}
            title={
              smartShuffle
                ? shuffleMode === 'true'
                  ? 'True Random Shuffle On (Fisher-Yates)'
                  : 'Smart Shuffle On (artist spacing & energy flow)'
                : shuffleMode === 'true'
                ? 'True Random Shuffle Off'
                : 'Smart Shuffle Off'
            }
            aria-label={
              smartShuffle
                ? shuffleMode === 'true'
                  ? 'Disable true random shuffle'
                  : 'Disable smart shuffle'
                : shuffleMode === 'true'
                ? 'Enable true random shuffle'
                : 'Enable smart shuffle'
            }
            className={`relative hidden rounded-full p-2 transition-colors md:inline-flex ${
              smartShuffle
                ? 'text-[#F06078] hover:bg-white/[0.07]'
                : 'text-[#848492] hover:bg-white/[0.07] hover:text-[#FCFCFC]'
            }`}
          >
            <Shuffle className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onPrev}
            disabled={!currentTrack}
            aria-label="Previous track"
            className="hidden rounded-full p-2 text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC] disabled:opacity-35 md:inline-flex"
          >
            <SkipBack className="h-[18px] w-[18px] fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            disabled={!currentTrack}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className={`flex h-10 w-10 items-center justify-center rounded-full bg-[#FCFCFC] text-[#070709] transition-all duration-150 hover:scale-105 hover:bg-[#F06078] hover:text-[#FCFCFC] active:scale-95 disabled:opacity-35`}
            style={
              isPlaying
                ? { boxShadow: '0 0 20px rgba(var(--vesper-accent-rgb), 0.45)' }
                : undefined
            }
          >
            {isPlaying ? (
              <Pause className="h-[18px] w-[18px] fill-current" aria-hidden="true" />
            ) : (
              <Play className="ml-0.5 h-[18px] w-[18px] fill-current" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            disabled={!currentTrack}
            aria-label="Next track"
            className="flex h-10 w-10 items-center justify-center rounded-full text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC] disabled:opacity-35 md:h-auto md:w-auto md:p-2"
          >
            <SkipForward className="h-[18px] w-[18px] fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onCycleRepeat}
            title={`Repeat: ${repeatMode}`}
            aria-label={`Repeat mode ${repeatMode}`}
            className={`relative hidden rounded-full p-2 transition-colors md:inline-flex ${
              repeatMode !== 'off'
                ? 'text-[#F06078] hover:bg-white/[0.07]'
                : 'text-[#848492] hover:bg-white/[0.07] hover:text-[#FCFCFC]'
            }`}
          >
            {repeatMode === 'one' ? (
              <Repeat1 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Repeat className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Progress / Scrub Bar */}
        <div className="hidden w-full items-center gap-2.5 md:flex">
          <span className="w-10 text-right font-mono text-[11px] text-[#707070] tabular-nums">
            {isLive ? 'LIVE' : formatTime(currentTimeSec)}
          </span>
          <div
            className="group/range relative flex h-4 flex-1 items-center"
            onPointerMove={(e) => {
              if (isLive || durationSec <= 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width <= 0) return;
              const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
              setScrubHover({ pct: pct * 100, sec: pct * durationSec });
            }}
            onPointerLeave={() => setScrubHover(null)}
          >
            {scrubHover && !isLive && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -top-7 z-20 -translate-x-1/2 rounded-md border border-white/[0.12] bg-[#141419]/95 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#FCFCFC] shadow-lg backdrop-blur-md tabular-nums"
                style={{ left: `${Math.min(96, Math.max(4, scrubHover.pct))}%` }}
              >
                {formatTime(scrubHover.sec)}
              </span>
            )}
            <div className="relative h-1 w-full overflow-hidden rounded-full bg-[#242428] transition-[height] duration-150 group-hover/range:h-[5px]">
              {loopAPct !== null && loopBPct !== null && loopBPct > loopAPct && (
                <div
                  className="pointer-events-none absolute top-0 bottom-0 opacity-35"
                  style={{
                    left: `${loopAPct}%`,
                    width: `${loopBPct - loopAPct}%`,
                    backgroundColor: 'var(--vesper-accent)',
                  }}
                  aria-hidden="true"
                />
              )}
              <div
                className="relative h-full rounded-full transition-[width] duration-150"
                style={{
                  width: `${progressPct}%`,
                  background: isLive
                    ? 'linear-gradient(90deg, var(--vesper-accent-deep), #F85038)'
                    : 'linear-gradient(90deg, var(--vesper-accent-deep), var(--vesper-accent))',
                }}
              />
            </div>
            {loopAPct !== null && (
              <span
                className="pointer-events-none absolute top-1/2 h-2.5 w-[2px] -translate-y-1/2 rounded-full bg-[#FCFCFC]"
                style={{ left: `${loopAPct}%` }}
                aria-hidden="true"
              />
            )}
            {loopBPct !== null && (
              <span
                className="pointer-events-none absolute top-1/2 h-2.5 w-[2px] -translate-y-1/2 rounded-full bg-[#F06078]"
                style={{ left: `${loopBPct}%` }}
                aria-hidden="true"
              />
            )}
            {!isLive && (
              <input
                type="range"
                min={0}
                max={Math.max(1, durationSec)}
                step={0.5}
                value={Math.min(currentTimeSec, durationSec)}
                onChange={(e) => onSeek(Number(e.target.value))}
                aria-label="Seek track position"
                className="vesper-range absolute inset-0 h-full w-full"
              />
            )}
          </div>
          <span className="w-10 font-mono text-[11px] text-[#707070] tabular-nums">
            {isLive ? (
              <span className="font-sans text-[11px] font-medium text-[#F85038]">On Air</span>
            ) : (
              formatTime(durationSec)
            )}
          </span>
        </div>
      </div>

      {/* Right: Clean grouped controls — View panels | Tools & EQ | Volume */}
      <div className="relative hidden shrink-0 items-center justify-end gap-0.5 md:flex md:gap-1">
        {/* Group 1: View Panels & Mini Player */}
        <div className="flex items-center gap-0.5" role="group" aria-label="Player panels">
          <button
            type="button"
            onClick={() => onToggleRightPanel('lyrics')}
            aria-label="Show lyrics"
            aria-pressed={rightPanelOpen && rightPanelTab === 'lyrics'}
            title="Lyrics"
            className={`relative inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
              rightPanelOpen && rightPanelTab === 'lyrics'
                ? 'text-[#F06078] hover:bg-white/[0.06]'
                : 'text-[#9e9eae] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
            }`}
          >
            <Mic2 className="h-[17px] w-[17px]" aria-hidden="true" />
            {rightPanelOpen && rightPanelTab === 'lyrics' && (
              <span
                aria-hidden="true"
                className="absolute bottom-0.5 left-1/2 h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-[#F06078]"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => onToggleRightPanel('queue')}
            aria-label="Show queue"
            aria-pressed={rightPanelOpen && rightPanelTab === 'queue'}
            title="Queue"
            className={`relative inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
              rightPanelOpen && rightPanelTab === 'queue'
                ? 'text-[#F06078] hover:bg-white/[0.06]'
                : 'text-[#9e9eae] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
            }`}
          >
            <ListMusic className="h-[17px] w-[17px]" aria-hidden="true" />
            {rightPanelOpen && rightPanelTab === 'queue' && (
              <span
                aria-hidden="true"
                className="absolute bottom-0.5 left-1/2 h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-[#F06078]"
              />
            )}
          </button>

          {onToggleMiniPlayer && (
            <button
              type="button"
              onClick={() => {
                if (miniPlayerClickThrough && onUnlockMiniPlayerClickThrough) {
                  onUnlockMiniPlayerClickThrough();
                  return;
                }
                onToggleMiniPlayer();
              }}
              aria-label={
                miniPlayerClickThrough
                  ? 'Unlock click-through lyrics overlay'
                  : miniPlayerOpen
                  ? 'Close mini player'
                  : 'Open mini player'
              }
              aria-pressed={miniPlayerOpen}
              title={
                miniPlayerClickThrough
                  ? 'Click-through lyrics active — click to unlock (Ctrl+Shift+L)'
                  : miniPlayerOpen
                  ? 'Close mini player'
                  : 'Open mini player (lyrics & queue)'
              }
              className={`relative inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                miniPlayerClickThrough
                  ? 'bg-[#F06078]/18 text-[#F06078] hover:bg-[#F06078]/28'
                  : miniPlayerOpen
                  ? 'text-[#F06078] hover:bg-white/[0.06]'
                  : 'text-[#9e9eae] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
              }`}
            >
              {miniPlayerClickThrough ? (
                <Ghost className="h-[17px] w-[17px]" aria-hidden="true" />
              ) : (
                <PictureInPicture2 className="h-[17px] w-[17px]" aria-hidden="true" />
              )}
              {miniPlayerOpen && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0.5 left-1/2 h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-[#F06078]"
                />
              )}
            </button>
          )}
        </div>

        {/* Hairline group separator */}
        <span className="mx-1 hidden h-4 w-px bg-white/[0.08] md:block" aria-hidden="true" />

        {/* Group 2: Tools, EQ & Download */}
        <div ref={popoversRef} className="hidden items-center gap-0.5 md:flex">
          {onSetSleepMinutes &&
            onSetSleepEndOfTrack &&
            onSetPlaybackRate &&
            onSetLoopA &&
            onSetLoopB &&
            onClearLoop &&
            onSetShuffleMode &&
            onBlockCurrentTrack && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen((o) => !o);
                    setEqOpen(false);
                    setDownloadMenuOpen(false);
                  }}
                  aria-expanded={toolsOpen}
                  aria-label="Open playback tools"
                  title={toolsTooltip}
                  className={`relative inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors duration-150 ${
                    toolsOpen
                      ? 'bg-white/[0.1] text-[var(--vesper-accent)]'
                      : toolsActive
                      ? 'text-[var(--vesper-accent)] hover:bg-white/[0.07]'
                      : 'text-[#9e9eae] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
                  }`}
                >
                  <Settings2 className="h-[17px] w-[17px]" aria-hidden="true" />
                  {toolsActive && !toolsOpen && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-[var(--vesper-accent)]"
                    />
                  )}
                </button>
                {toolsOpen && (
                  <PlaybackToolsPopover
                    currentTrack={currentTrack}
                    currentTimeSec={currentTimeSec}
                    durationSec={durationSec}
                    sleepMode={sleepMode}
                    sleepRemainingSec={sleepRemainingSec}
                    playbackRate={playbackRate}
                    loopA={loopA}
                    loopB={loopB}
                    shuffleMode={shuffleMode}
                    backgroundPlayback={backgroundPlayback}
                    onToggleBackgroundPlayback={onToggleBackgroundPlayback}
                    onSetSleepMinutes={onSetSleepMinutes}
                    onSetSleepEndOfTrack={onSetSleepEndOfTrack}
                    onSetPlaybackRate={onSetPlaybackRate}
                    onSetLoopA={onSetLoopA}
                    onSetLoopB={onSetLoopB}
                    onClearLoop={onClearLoop}
                    onSetShuffleMode={onSetShuffleMode}
                    onBlockCurrentTrack={onBlockCurrentTrack}
                    onBlockCurrentArtist={onBlockCurrentArtist}
                    onMoreLikeThis={onMoreLikeThis}
                    onClose={() => setToolsOpen(false)}
                  />
                )}
              </div>
            )}

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setEqOpen((o) => !o);
                setToolsOpen(false);
                setDownloadMenuOpen(false);
              }}
              aria-expanded={eqOpen}
              aria-label="Open equalizer"
              title={eqActive ? `Equalizer (${eq.preset})` : 'Equalizer'}
              className={`relative inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors duration-150 ${
                eqOpen
                  ? 'bg-white/[0.1] text-[var(--vesper-accent)]'
                  : eqActive
                  ? 'text-[var(--vesper-accent)] hover:bg-white/[0.07]'
                  : 'text-[#9e9eae] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
              }`}
            >
              <SlidersHorizontal className="h-[17px] w-[17px]" aria-hidden="true" />
              {eqActive && !eqOpen && (
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-[var(--vesper-accent)]"
                />
              )}
            </button>
            {eqOpen && (
              <EqualizerPopover
                eq={eq}
                onChange={onEqChange}
                onClose={() => setEqOpen(false)}
              />
            )}
          </div>

          {currentTrack && (onSaveTrackOffline || onRemoveOfflineTrack || onDownloadTrackFile) && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setDownloadMenuOpen((o) => !o);
                  setEqOpen(false);
                  setToolsOpen(false);
                }}
                aria-expanded={downloadMenuOpen}
                aria-label="Download or save track offline"
                title={currentTrack.offlineCached ? 'Saved offline — Download options' : 'Save offline or download file'}
                className={`relative inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                  downloadMenuOpen
                    ? 'text-[#F06078] hover:bg-white/[0.06]'
                    : currentTrack.offlineCached
                    ? 'text-[#70d69c] hover:bg-white/[0.06]'
                    : 'text-[#9e9eae] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
                }`}
              >
                {downloadingTrackId === currentTrack.id ? (
                  <Loader2 className="h-[17px] w-[17px] animate-spin text-[#F06078]" aria-hidden="true" />
                ) : currentTrack.offlineCached ? (
                  <Check className="h-[17px] w-[17px]" aria-hidden="true" />
                ) : (
                  <Download className="h-[17px] w-[17px]" aria-hidden="true" />
                )}
              </button>
              {downloadMenuOpen && (
                <div
                  className="vesper-glass-popover absolute right-0 bottom-11 z-40 w-56 rounded-2xl border border-[#28282C] bg-[#141419] p-1.5 shadow-2xl"
                  role="menu"
                >
                  <p className="px-2.5 py-1.5 text-[11px] font-medium text-[#707070]">
                    Download &amp; Offline
                  </p>
                  {currentTrack.offlineCached && onRemoveOfflineTrack ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onRemoveOfflineTrack(currentTrack.id);
                        setDownloadMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#F85038]"
                    >
                      <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Remove offline copy</span>
                    </button>
                  ) : onSaveTrackOffline && !currentTrack.offlineCached ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onSaveTrackOffline(currentTrack);
                        setDownloadMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                    >
                      <HardDriveDownload className="h-4 w-4 shrink-0 text-[#F06078]" aria-hidden="true" />
                      <span>Save in app (Offline)</span>
                    </button>
                  ) : null}
                  {onDownloadTrackFile && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onDownloadTrackFile(currentTrack);
                        setDownloadMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] text-[#FCFCFC] transition-colors hover:bg-[#242428]"
                    >
                      <Download className="h-4 w-4 shrink-0 text-[#70d69c]" aria-hidden="true" />
                      <span>Download file to device</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Hairline group separator */}
        <span className="mx-1 hidden h-4 w-px bg-white/[0.08] md:block" aria-hidden="true" />

        {/* Group 3: Volume */}
        <div className="hidden items-center gap-1.5 md:flex">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted || volume === 0 ? 'Unmute audio' : 'Mute audio'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#9e9eae] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
          >
            {muted || volume === 0 ? (
              <VolumeX className="h-[17px] w-[17px] text-[#F85038]" aria-hidden="true" />
            ) : (
              <Volume2 className="h-[17px] w-[17px]" aria-hidden="true" />
            )}
          </button>

          <div
            className="group/range relative hidden h-4 w-[78px] items-center lg:flex lg:w-[96px]"
            onPointerEnter={() => setVolumeHover(true)}
            onPointerLeave={() => setVolumeHover(false)}
          >
            {volumeHover && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -top-7 left-1/2 z-20 -translate-x-1/2 rounded-md border border-white/[0.12] bg-[#141419]/95 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#FCFCFC] shadow-lg backdrop-blur-md tabular-nums"
              >
                {volumePct}%
              </span>
            )}
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.12] transition-[height] duration-150 group-hover/range:h-[5px]">
              <div
                className="h-full rounded-full bg-[#FCFCFC] transition-[width] duration-75 group-hover/range:bg-[#F06078]"
                style={{ width: `${volumePct}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={muted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              aria-label="Volume"
              className="vesper-range absolute inset-0 h-full w-full"
            />
          </div>
        </div>
      </div>
    </footer>
  );
}
