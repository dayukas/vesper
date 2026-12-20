import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  HardDriveDownload,
  Heart,
  Infinity as InfinityIcon,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  SquarePlay,
  Timer,
  Trash2,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { EQSettings, RepeatMode, RightPanelTab, Track } from '../types/music';
import { formatDisplayArtist, formatDisplayTitle, formatTime } from '../utils/formatters';
import {
  formatCountdown,
  formatPlaybackRate,
  type ShuffleMode,
  type SleepTimerMode,
} from '../utils/playbackTools';
import { Artwork } from './Artwork';
import { SourceTag } from './SourceTag';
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
  autoplay?: boolean;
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
  onToggleAutoplay?: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
  onToggleRightPanel: (tab: RightPanelTab) => void;
  onEqChange: (eq: EQSettings) => void;
  onOpenFullscreenLyrics?: () => void;
  onOpenArtist?: (artistName: string) => void;
  onOpenAlbum?: (track: Track) => void;
  videoMiniPlayerOpen?: boolean;
  onToggleVideoMiniPlayer?: () => void;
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
  onBlockCurrentArtist?: () => void;
  onMoreLikeThis?: () => void;
  onSaveTrackOffline?: (track: Track) => void;
  onRemoveOfflineTrack?: (trackId: string) => void;
  onDownloadTrackFile?: (track: Track) => void;
  downloadingTrackId?: string | null;
}

export function PlayerBar({
  currentTrack,
  isPlaying,
  currentTimeSec,
  durationSec,
  volume,
  muted,
  smartShuffle,
  autoplay = true,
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
  onToggleAutoplay,
  onCycleRepeat,
  onToggleLike,
  onToggleRightPanel,
  onEqChange,
  onOpenFullscreenLyrics,
  onOpenArtist,
  onOpenAlbum,
  videoMiniPlayerOpen = false,
  onToggleVideoMiniPlayer,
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
}: PlayerBarProps) {
  const [eqOpen, setEqOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const popoversRef = useRef<HTMLDivElement>(null);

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
      className="vesper-ambient-bar relative z-30 flex h-[74px] shrink-0 items-center justify-between gap-2 border-t border-white/[0.06] px-3 backdrop-blur-md md:grid md:h-[80px] md:grid-cols-[minmax(0,1fr)_minmax(260px,520px)_minmax(0,1fr)] md:gap-3 md:px-4 lg:gap-4 lg:px-5"
      aria-label="Audio transport controls"
    >
      {/* Slim mobile progress line */}
      {currentTrack && (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-[#242428] md:hidden"
          aria-hidden="true"
        >
          <div
            className="h-full bg-gradient-to-r from-[#D01840] to-[#F06078] transition-[width] duration-150"
            style={{ width: `${progressPct}%` }}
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
      {/* Left: Now Playing Info */}
      <div className="flex min-w-0 flex-1 items-center gap-2.5 md:flex-none md:gap-3.5">
        {currentTrack ? (
          <>
            <button
              type="button"
              onClick={() => onOpenFullscreenLyrics?.()}
              aria-label="Open fullscreen lyrics"
              title="Fullscreen Now Playing & Lyrics"
              className="group relative shrink-0 overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F06078]"
            >
              <Artwork
                artwork={currentTrack.artwork}
                alt={`${currentTrack.album} cover`}
                sizeClass="h-11 w-11 md:h-[52px] md:w-[52px]"
                roundedClass="rounded-lg"
                priority
                targetPx={500}
                fallbackImageUrl={
                  currentTrack.youtubeVideoId
                    ? `https://i.ytimg.com/vi/${currentTrack.youtubeVideoId}/hqdefault.jpg`
                    : undefined
                }
              />
              {onOpenFullscreenLyrics && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover:opacity-100">
                  <Maximize2 className="h-4 w-4 text-[#FCFCFC]" aria-hidden="true" />
                </span>
              )}
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {onOpenAlbum && !currentTrack.isLive ? (
                  <button
                    type="button"
                    onClick={() => onOpenAlbum(currentTrack)}
                    title={currentTrack.album ? `Open album: ${currentTrack.album}` : 'Open details'}
                    className="block max-w-full truncate text-left font-display text-[14px] font-semibold text-[#FCFCFC] transition-colors hover:text-[#F06078] hover:underline"
                  >
                    {formatDisplayTitle(currentTrack.title, currentTrack.artist)}
                  </button>
                ) : (
                  <p className="truncate font-display text-[14px] font-semibold text-[#FCFCFC]">
                    {formatDisplayTitle(currentTrack.title, currentTrack.artist)}
                  </p>
                )}
              </div>
              <div className="flex min-w-0 items-center gap-1.5 text-[12px] text-[#B8B8C0]">
                {onOpenArtist && !currentTrack.isLive ? (
                  <button
                    type="button"
                    onClick={() => onOpenArtist(currentTrack.artist)}
                    title={`Open artist: ${formatDisplayArtist(currentTrack.artist)}`}
                    className="truncate transition-colors hover:text-[#FCFCFC] hover:underline"
                  >
                    {formatDisplayArtist(currentTrack.artist)}
                  </button>
                ) : (
                  <span className="truncate">{formatDisplayArtist(currentTrack.artist)}</span>
                )}
                {!currentTrack.isLive && currentTrack.album && onOpenAlbum && (
                  <>
                    <span className="hidden text-[#5c5c66] xl:inline" aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => onOpenAlbum(currentTrack)}
                      title={`Open album: ${currentTrack.album}`}
                      className="hidden truncate text-[#8a8a94] transition-colors hover:text-[#FCFCFC] hover:underline xl:inline"
                    >
                      {currentTrack.album}
                    </button>
                  </>
                )}
              </div>
              <div className="mt-0.5 hidden min-w-0 items-center gap-1.5 text-[11px] text-[#707070] sm:flex">
                <SourceTag source={currentTrack.source} playable={currentTrack.playable} className="shrink-0" />
                {currentTrack.formatLabel && (() => {
                  const cleanedFormat = currentTrack.formatLabel
                    .replace(/^(?:YouTube|Deezer|Audius|Jamendo|Openverse|ccMixter|Internet Archive|Preview)\s*[·-]\s*/i, '')
                    .trim();
                  if (!cleanedFormat) return null;
                  return (
                    <>
                      <span className="hidden text-[#52525c] lg:inline" aria-hidden="true">·</span>
                      <span className="hidden truncate lg:inline">{cleanedFormat}</span>
                    </>
                  );
                })()}
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleLike}
              aria-label={isLiked ? `Remove ${currentTrack.title} from Favorites` : `Add ${currentTrack.title} to Favorites`}
              aria-pressed={isLiked}
              className={`ml-0.5 shrink-0 rounded-full p-1.5 transition-colors md:ml-1 md:p-2 ${
                isLiked
                  ? 'text-[#F06078] hover:bg-[#242428]'
                  : 'text-[#707070] hover:bg-[#242428] hover:text-[#FCFCFC]'
              }`}
            >
              <Heart className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`} aria-hidden="true" />
            </button>
          </>
        ) : (
          <p className="text-[13px] text-[#707070]">Select a track to start listening.</p>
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
                ? 'text-[#F06078] hover:bg-[#242428]'
                : 'text-[#707070] hover:bg-[#242428] hover:text-[#FCFCFC]'
            }`}
          >
            <Shuffle className="h-4 w-4" aria-hidden="true" />
            {smartShuffle && (
              <span
                className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[#D01840]"
                aria-hidden="true"
              />
            )}
          </button>

          <button
            type="button"
            onClick={onPrev}
            disabled={!currentTrack}
            aria-label="Previous track"
            className="hidden rounded-full p-2 text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC] disabled:opacity-35 sm:inline-flex"
          >
            <SkipBack className="h-[18px] w-[18px] fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            disabled={!currentTrack}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className={`flex h-9 w-9 items-center justify-center rounded-full bg-[#FCFCFC] text-[#070709] transition-all duration-150 hover:scale-105 hover:bg-[#F06078] hover:text-[#FCFCFC] active:scale-95 disabled:opacity-35 md:h-10 md:w-10 ${
              isPlaying ? 'shadow-[0_0_20px_rgba(240,96,120,0.45)]' : ''
            }`}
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
            className="rounded-full p-2 text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC] disabled:opacity-35"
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
                ? 'text-[#F06078] hover:bg-[#242428]'
                : 'text-[#707070] hover:bg-[#242428] hover:text-[#FCFCFC]'
            }`}
          >
            {repeatMode === 'one' ? (
              <Repeat1 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Repeat className="h-4 w-4" aria-hidden="true" />
            )}
            {repeatMode !== 'off' && (
              <span
                className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[#D01840]"
                aria-hidden="true"
              />
            )}
          </button>
        </div>

        {/* Progress / Scrub Bar */}
        <div className="hidden w-full items-center gap-2.5 md:flex">
          <span className="w-10 text-right font-mono text-[11px] text-[#707070] tabular-nums">
            {isLive ? 'LIVE' : formatTime(currentTimeSec)}
          </span>
          <div className="group/range relative flex h-4 flex-1 items-center">
            <div className="relative h-1 w-full overflow-hidden rounded-full bg-[#242428]">
              {loopAPct !== null && loopBPct !== null && loopBPct > loopAPct && (
                <div
                  className="pointer-events-none absolute top-0 bottom-0 bg-[#F06078]/35"
                  style={{ left: `${loopAPct}%`, width: `${loopBPct - loopAPct}%` }}
                  aria-hidden="true"
                />
              )}
              <div
                className="relative h-full rounded-full transition-[width] duration-150"
                style={{
                  width: `${progressPct}%`,
                  background: isLive
                    ? 'linear-gradient(90deg, #D01840, #F85038)'
                    : 'linear-gradient(90deg, #D01840, #F06078)',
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

      {/* Right: Autoplay, Video Toggle, Lyrics, Queue, EQ, Volume */}
      <div className="relative flex shrink-0 items-center justify-end gap-0.5 md:gap-1.5">
        {onToggleAutoplay && (
          <button
            type="button"
            onClick={onToggleAutoplay}
            aria-pressed={autoplay}
            aria-label={autoplay ? 'Disable infinite autoplay' : 'Enable infinite autoplay'}
            title={autoplay ? 'Infinite Autoplay On (plays similar tracks when queue ends)' : 'Infinite Autoplay Off'}
            className={`relative hidden rounded-full p-2 transition-colors md:inline-flex ${
              autoplay
                ? 'text-[#F06078] hover:bg-[#242428]'
                : 'text-[#707070] hover:bg-[#242428] hover:text-[#FCFCFC]'
            }`}
          >
            <InfinityIcon className="h-4 w-4" aria-hidden="true" />
            {autoplay && (
              <span
                className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[#D01840]"
                aria-hidden="true"
              />
            )}
          </button>
        )}

        {currentTrack?.source === 'youtube' && currentTrack.youtubeVideoId && onToggleVideoMiniPlayer && (
          <button
            type="button"
            onClick={onToggleVideoMiniPlayer}
            aria-pressed={videoMiniPlayerOpen}
            aria-label={
              videoMiniPlayerOpen
                ? 'Hide video mini-player and keep playing audio'
                : 'Show YouTube video mini-player'
            }
            title={
              videoMiniPlayerOpen
                ? 'Hide video (audio keeps playing)'
                : 'Show video mini-player'
            }
            className={`hidden rounded-full p-2 transition-colors sm:inline-flex ${
              videoMiniPlayerOpen
                ? 'bg-[#242428] text-[#F06078]'
                : 'text-[#B8B8C0] hover:bg-[#242428] hover:text-[#FCFCFC]'
            }`}
          >
            {videoMiniPlayerOpen ? (
              <Video className="h-4 w-4" aria-hidden="true" />
            ) : (
              <VideoOff className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => onToggleRightPanel('now_playing')}
          aria-label="Show now playing view"
          title="Now playing view"
          className={`hidden rounded-full p-2 transition-colors md:inline-flex ${
            rightPanelOpen && rightPanelTab === 'now_playing'
              ? 'bg-[#242428] text-[#F06078]'
              : 'text-[#B8B8C0] hover:bg-[#242428] hover:text-[#FCFCFC]'
          }`}
        >
          <SquarePlay className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onToggleRightPanel('lyrics')}
          aria-label="Show lyrics"
          title="Synced lyrics"
          className={`rounded-full p-2 transition-colors ${
            rightPanelOpen && rightPanelTab === 'lyrics'
              ? 'bg-[#242428] text-[#F06078]'
              : 'text-[#B8B8C0] hover:bg-[#242428] hover:text-[#FCFCFC]'
          }`}
        >
          <Mic2 className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onToggleRightPanel('queue')}
          aria-label="Show queue"
          title="Play queue"
          className={`rounded-full p-2 transition-colors ${
            rightPanelOpen && rightPanelTab === 'queue'
              ? 'bg-[#242428] text-[#F06078]'
              : 'text-[#B8B8C0] hover:bg-[#242428] hover:text-[#FCFCFC]'
          }`}
        >
          <ListMusic className="h-4 w-4" aria-hidden="true" />
        </button>

        <div ref={popoversRef} className="hidden items-center gap-1.5 md:flex">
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
                }}
                aria-expanded={toolsOpen}
                aria-label="Open playback tools"
                title={toolsTooltip}
                className={`relative rounded-full p-2 transition-colors ${
                  toolsOpen || toolsActive
                    ? 'bg-[#242428] text-[#F06078]'
                    : 'text-[#B8B8C0] hover:bg-[#242428] hover:text-[#FCFCFC]'
                }`}
              >
                <Timer className="h-4 w-4" aria-hidden="true" />
                {toolsActive && (
                  <span
                    className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[#D01840]"
                    aria-hidden="true"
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
            title="Equalizer"
            className={`rounded-full p-2 transition-colors ${
              eqOpen
                ? 'bg-[#242428] text-[#F06078]'
                : 'text-[#B8B8C0] hover:bg-[#242428] hover:text-[#FCFCFC]'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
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
              className={`rounded-full p-2 transition-colors ${
                downloadMenuOpen
                  ? 'bg-[#242428] text-[#F06078]'
                  : currentTrack.offlineCached
                  ? 'text-[#70d69c] hover:bg-[#242428]'
                  : 'text-[#B8B8C0] hover:bg-[#242428] hover:text-[#FCFCFC]'
              }`}
            >
              {downloadingTrackId === currentTrack.id ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#F06078]" aria-hidden="true" />
              ) : currentTrack.offlineCached ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            {downloadMenuOpen && (
              <div
                className="absolute right-0 bottom-11 z-40 w-56 rounded-2xl border border-[#28282C] bg-[#141419] p-1.5 shadow-2xl"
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

        <div className="ml-1 hidden items-center gap-2 md:flex">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted || volume === 0 ? 'Unmute audio' : 'Mute audio'}
            className="rounded-full p-2 text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
          >
            {muted || volume === 0 ? (
              <VolumeX className="h-4 w-4 text-[#F85038]" aria-hidden="true" />
            ) : (
              <Volume2 className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <div className="group/range relative hidden h-4 w-[78px] items-center lg:flex lg:w-[96px]">
            <div className="h-1 w-full overflow-hidden rounded-full bg-[#242428]">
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
