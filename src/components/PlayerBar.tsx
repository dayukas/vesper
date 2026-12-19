import { useState } from 'react';
import {
  Heart,
  ListMusic,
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
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { EQSettings, RepeatMode, RightPanelTab, Track } from '../types/music';
import { formatTime } from '../utils/formatters';
import { Artwork } from './Artwork';
import { SourceTag } from './SourceTag';
import { EqualizerPopover } from './EqualizerPopover';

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
  videoMiniPlayerOpen?: boolean;
  onToggleVideoMiniPlayer?: () => void;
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
  videoMiniPlayerOpen = false,
  onToggleVideoMiniPlayer,
}: PlayerBarProps) {
  const [eqOpen, setEqOpen] = useState(false);

  const isLive = Boolean(currentTrack?.isLive);
  const progressPct = isLive
    ? 100
    : durationSec > 0
    ? Math.min(100, Math.max(0, (currentTimeSec / durationSec) * 100))
    : 0;
  const volumePct = muted ? 0 : Math.round(volume * 100);

  return (
    <footer
      className="relative z-30 grid h-[84px] shrink-0 grid-cols-[minmax(0,1fr)_minmax(260px,520px)_minmax(0,1fr)] items-center gap-3 border-t border-white/[0.07] bg-[#09090E]/96 px-4 backdrop-blur-md lg:gap-4 lg:px-5"
      aria-label="Audio transport controls"
    >
      {/* Ambient hairline glow derived from active track */}
      {currentTrack && isPlaying && (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[1px] opacity-75"
          style={{
            background: `linear-gradient(90deg, transparent 8%, ${currentTrack.artwork.palette[2] ?? '#F06078'} 50%, transparent 92%)`,
          }}
          aria-hidden="true"
        />
      )}
      {/* Left: Now Playing Info */}
      <div className="flex min-w-0 items-center gap-3">
        {currentTrack ? (
          <>
            <button
              type="button"
              onClick={() => onOpenFullscreenLyrics?.()}
              aria-label="Open fullscreen lyrics"
              title="Fullscreen Now Playing & Lyrics"
              className="group relative shrink-0 overflow-hidden rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F06078]"
            >
              <Artwork
                artwork={currentTrack.artwork}
                alt={`${currentTrack.album} cover`}
                sizeClass="w-[50px] h-[50px]"
                roundedClass="rounded-md"
              />
              {onOpenFullscreenLyrics && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 transition-opacity group-hover:opacity-100">
                  <Maximize2 className="h-4 w-4 text-[#FCFCFC]" aria-hidden="true" />
                </span>
              )}
            </button>
            <div className="min-w-0">
              <p className="truncate font-display text-[13.5px] font-semibold text-[#FCFCFC]">
                {currentTrack.title}
              </p>
              <p className="truncate text-[12px] text-[#B8B8C0]">{currentTrack.artist}</p>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#707070]">
                <SourceTag source={currentTrack.source} playable={currentTrack.playable} />
                <span aria-hidden="true">·</span>
                <span className="truncate">{currentTrack.formatLabel}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleLike}
              aria-label={isLiked ? `Remove ${currentTrack.title} from Favorites` : `Add ${currentTrack.title} to Favorites`}
              aria-pressed={isLiked}
              className={`ml-0.5 shrink-0 rounded-md p-2 transition-colors ${
                isLiked
                  ? 'text-[#F06078] hover:bg-white/[0.06]'
                  : 'text-[#707070] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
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
      <div className="flex flex-col items-center gap-1.5">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleSmartShuffle}
            aria-pressed={smartShuffle}
            title={smartShuffle ? 'Smart Shuffle On (artist spacing & energy flow)' : 'Smart Shuffle Off'}
            aria-label={smartShuffle ? 'Disable smart shuffle' : 'Enable smart shuffle'}
            className={`relative rounded-md p-2 transition-colors ${
              smartShuffle
                ? 'text-[#F06078] hover:bg-white/[0.06]'
                : 'text-[#707070] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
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
            className="rounded-md p-2 text-[#B8B8C0] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC] disabled:opacity-35"
          >
            <SkipBack className="h-[18px] w-[18px] fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            disabled={!currentTrack}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className={`flex h-9 w-9 items-center justify-center rounded-full bg-[#FCFCFC] text-[#070709] transition-all duration-150 hover:scale-105 hover:bg-[#F06078] hover:text-[#FCFCFC] active:scale-95 disabled:opacity-35 ${
              isPlaying ? 'shadow-[0_0_18px_rgba(240,96,120,0.35)]' : ''
            }`}
          >
            {isPlaying ? (
              <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            disabled={!currentTrack}
            aria-label="Next track"
            className="rounded-md p-2 text-[#B8B8C0] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC] disabled:opacity-35"
          >
            <SkipForward className="h-[18px] w-[18px] fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onCycleRepeat}
            title={`Repeat: ${repeatMode}`}
            aria-label={`Repeat mode ${repeatMode}`}
            className={`relative rounded-md p-2 transition-colors ${
              repeatMode !== 'off'
                ? 'text-[#F06078] hover:bg-white/[0.06]'
                : 'text-[#707070] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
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
        <div className="flex w-full items-center gap-2.5">
          <span className="w-10 text-right font-mono text-[11px] text-[#707070] tabular-nums">
            {isLive ? 'LIVE' : formatTime(currentTimeSec)}
          </span>
          <div className="group/range relative flex h-4 flex-1 items-center">
            <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/[0.12]">
              <div
                className="h-full rounded-full transition-[width] duration-150"
                style={{
                  width: `${progressPct}%`,
                  background: isLive
                    ? 'linear-gradient(90deg, #D01840, #F85038)'
                    : 'linear-gradient(90deg, #D01840, #F06078)',
                }}
              />
            </div>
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

      {/* Right: Video Toggle, Lyrics, Queue, EQ, Volume */}
      <div className="relative flex items-center justify-end gap-1.5">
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
            className={`rounded-md p-2 transition-colors ${
              videoMiniPlayerOpen
                ? 'bg-white/[0.08] text-[#F06078]'
                : 'text-[#B8B8C0] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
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
          onClick={() => onToggleRightPanel('lyrics')}
          aria-pressed={rightPanelOpen && rightPanelTab === 'lyrics'}
          aria-label="Show lyrics"
          title="Synced lyrics (L)"
          className={`rounded-md p-2 transition-colors ${
            rightPanelOpen && rightPanelTab === 'lyrics'
              ? 'bg-white/[0.08] text-[#F06078]'
              : 'text-[#B8B8C0] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
          }`}
        >
          <Mic2 className="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => onToggleRightPanel('queue')}
          aria-pressed={rightPanelOpen && rightPanelTab === 'queue'}
          aria-label="Show queue"
          title="Play queue (Q)"
          className={`rounded-md p-2 transition-colors ${
            rightPanelOpen && rightPanelTab === 'queue'
              ? 'bg-white/[0.08] text-[#F06078]'
              : 'text-[#B8B8C0] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
          }`}
        >
          <ListMusic className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setEqOpen((o) => !o)}
            aria-expanded={eqOpen}
            aria-label="Open equalizer"
            title="Equalizer"
            className={`rounded-md p-2 transition-colors ${
              eqOpen
                ? 'bg-white/[0.08] text-[#F06078]'
                : 'text-[#B8B8C0] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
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

        <div className="ml-1 flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted || volume === 0 ? 'Unmute audio' : 'Mute audio'}
            className="rounded-md p-2 text-[#B8B8C0] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
          >
            {muted || volume === 0 ? (
              <VolumeX className="h-4 w-4 text-[#F85038]" aria-hidden="true" />
            ) : (
              <Volume2 className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <div className="group/range relative hidden h-4 w-[78px] items-center lg:flex lg:w-[96px]">
            <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/[0.12]">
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
