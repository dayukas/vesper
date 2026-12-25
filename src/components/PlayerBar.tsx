import { memo, useEffect, useRef, useState } from 'react';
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
  PlaySquare,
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
import type { PlayerBarLayout, PlayerBarProgressPlacement } from '../utils/customization';
import { ArtistLinks } from './ArtistLinks';
import { Artwork } from './Artwork';
import { EqualizerPopover } from './EqualizerPopover';
import { PlaybackToolsPopover } from './PlaybackToolsPopover';
import {
  shouldSuppressClickAfterDrag,
  startPointerDragCandidate,
} from '../utils/pointerDrag';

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
  position?: 'bottom' | 'floating' | 'top';
  compact?: boolean;
  layout?: PlayerBarLayout;
  progressPlacement?: PlayerBarProgressPlacement;
  showAlbumArt?: boolean;
  showLike?: boolean;
  showShare?: boolean;
  showShuffleRepeat?: boolean;
  showLyrics?: boolean;
  showQueue?: boolean;
  showMiniPlayer?: boolean;
  showTools?: boolean;
  showEq?: boolean;
  showVolume?: boolean;
  showAmbientEdgeLine?: boolean;
}

export const PlayerBar = memo(function PlayerBar({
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
  position = 'bottom',
  compact = false,
  layout = 'standard',
  progressPlacement = 'inline',
  showAlbumArt = true,
  showLike = true,
  showShare = true,
  showShuffleRepeat = true,
  showLyrics = true,
  showQueue = true,
  showMiniPlayer = true,
  showTools = true,
  showEq = true,
  showVolume = true,
  showAmbientEdgeLine = true,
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

  const hasToolsPopover =
    showTools &&
    Boolean(
      onSetSleepMinutes &&
        onSetSleepEndOfTrack &&
        onSetPlaybackRate &&
        onSetLoopA &&
        onSetLoopB &&
        onClearLoop &&
        onSetShuffleMode &&
        onBlockCurrentTrack
    );
  const hasDownloadButton = Boolean(
    currentTrack && (onSaveTrackOffline || onRemoveOfflineTrack || onDownloadTrackFile)
  );
  const hasPanelGroup = showLyrics || showQueue || (showMiniPlayer && Boolean(onToggleMiniPlayer));
  const hasToolsGroup = hasToolsPopover || showEq || hasDownloadButton;
  const isEdgeProgress = progressPlacement === 'edge';
  const edgeOnBottom = position === 'top';
  const tooltipOffsetClass = position === 'top' ? '-bottom-7' : '-top-7';

  const handleEdgePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isLive || durationSec <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    setScrubHover({ pct: pct * 100, sec: pct * durationSec });
  };

  const trackCenterCapsule = layout === 'track-center';

  const startCurrentTrackDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (!currentTrack || currentTrack.isLive) return;
    startPointerDragCandidate(e, {
      kind: 'track',
      trackId: currentTrack.id,
      source: 'player',
      index: 0,
      label: formatDisplayTitle(currentTrack.title, currentTrack.artist),
      sublabel: formatDisplayArtist(currentTrack.artist),
      imageUrl: currentTrack.artwork?.imageUrl,
    });
  };

  const trackZone = (
    <div
      className={`flex min-w-0 flex-1 items-center gap-2.5 md:gap-3 ${
        trackCenterCapsule
          ? 'md:min-w-[130px] md:max-w-[460px] md:rounded-xl md:border md:border-white/[0.08] md:bg-white/[0.035] md:px-2.5 md:py-1.5 xl:w-full xl:justify-self-center'
          : layout === 'controls-right'
          ? 'md:min-w-[130px] md:max-w-[460px]'
          : 'md:min-w-[120px] xl:flex-none xl:w-auto xl:min-w-0'
      }`}
    >
      {currentTrack ? (
        <>
          {showAlbumArt && (
            <button
              type="button"
              draggable={false}
              onDragStart={(e) => e.preventDefault()}
              onPointerDown={startCurrentTrackDrag}
              onClick={() => {
                if (shouldSuppressClickAfterDrag()) return;
                onOpenFullscreenLyrics?.();
              }}
              aria-label="Open fullscreen now playing"
              title={
                currentTrack.isLive
                  ? 'Fullscreen Now Playing & Lyrics'
                  : 'Fullscreen Now Playing · Drag to a playlist, Liked Songs, or Offline'
              }
              className={`group relative shrink-0 select-none overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F06078] ${
                currentTrack.isLive ? '' : 'cursor-grab active:cursor-grabbing'
              }`}
            >
              <Artwork
                artwork={currentTrack.artwork}
                alt={`${currentTrack.album} cover`}
                sizeClass={
                  trackCenterCapsule
                    ? compact
                      ? 'h-9 w-9 md:h-9 md:w-9'
                      : 'h-10 w-10 md:h-[42px] md:w-[42px]'
                    : compact
                    ? 'h-9 w-9 md:h-[42px] md:w-[42px]'
                    : 'h-10 w-10 md:h-[52px] md:w-[52px]'
                }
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
          )}

          {/* Mobile: tap title/artist strip directly opens Fullscreen Now Playing */}
          <button
            type="button"
            draggable={false}
            onDragStart={(e) => e.preventDefault()}
            onPointerDown={startCurrentTrackDrag}
            onClick={() => {
              if (shouldSuppressClickAfterDrag()) return;
              onOpenFullscreenLyrics?.();
            }}
            aria-label={`Open now playing for ${formatDisplayTitle(currentTrack.title, currentTrack.artist)}`}
            className="min-w-0 flex-1 select-none text-left md:hidden"
          >
            <p className="truncate font-display text-[13.5px] font-semibold leading-tight text-[#FCFCFC]">
              {formatDisplayTitle(currentTrack.title, currentTrack.artist)}
            </p>
            <p className="truncate text-[11.5px] leading-tight text-[#B8B8C0]">
              {formatDisplayArtist(currentTrack.artist)}
            </p>
          </button>

          {/* Desktop: title + interactive artist links (drag title/blank area to add to any playlist) */}
          <div
            draggable={false}
            onDragStart={(e) => e.preventDefault()}
            onPointerDown={startCurrentTrackDrag}
            title={
              currentTrack.isLive
                ? undefined
                : 'Drag to a playlist, Liked Songs, or Offline'
            }
            className={`hidden min-w-0 flex-1 select-none md:block ${
              trackCenterCapsule ? 'text-center' : ''
            } ${currentTrack.isLive ? '' : 'cursor-grab active:cursor-grabbing'}`}
          >
            <div className={`flex items-center gap-2 ${trackCenterCapsule ? 'justify-center' : ''}`}>
              <p className="truncate font-display text-[13.5px] font-semibold text-[#FCFCFC] lg:text-[14px]">
                {formatDisplayTitle(currentTrack.title, currentTrack.artist)}
              </p>
            </div>
            <div
              className={`flex min-w-0 items-center gap-1.5 text-[11.5px] text-[#B8B8C0] lg:text-[12px] ${
                trackCenterCapsule ? 'justify-center' : ''
              }`}
            >
              {onOpenArtist && !currentTrack.isLive ? (
                <div className="min-w-0 truncate">
                  <ArtistLinks artist={currentTrack.artist} onOpenArtist={onOpenArtist} />
                </div>
              ) : (
                <span className="truncate">{formatDisplayArtist(currentTrack.artist)}</span>
              )}
            </div>
          </div>

          {showLike && (
            <button
              type="button"
              onClick={onToggleLike}
              aria-label={isLiked ? `Remove ${currentTrack.title} from Favorites` : `Add ${currentTrack.title} to Favorites`}
              aria-pressed={isLiked}
              className={`ml-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors md:ml-0 md:h-8 md:w-8 ${
                isLiked
                  ? 'text-[#F06078] hover:bg-[#242428]'
                  : 'text-[#707070] hover:bg-[#242428] hover:text-[#FCFCFC]'
              }`}
            >
              <Heart className={`h-[18px] w-[18px] md:h-4 md:w-4 ${isLiked ? 'fill-current' : ''}`} aria-hidden="true" />
            </button>
          )}
          {showShare && onShareTrack && (
            <button
              type="button"
              onClick={() => onShareTrack(currentTrack)}
              title="Share song link"
              aria-label={`Share ${currentTrack.title}`}
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#707070] transition-colors hover:bg-[#242428] hover:text-[#F06078] @[920px]/player:inline-flex"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </>
      ) : (
        <p className={`truncate text-[13px] text-[#707070] ${trackCenterCapsule ? 'mx-auto' : ''}`}>
          Select a track to start listening.
        </p>
      )}
    </div>
  );

  const inlineScrubBar = !isEdgeProgress ? (
    <div className="hidden w-full items-center gap-2 md:flex lg:gap-2.5">
      <span className="w-9 text-right font-mono text-[10.5px] text-[#707070] tabular-nums lg:w-10 lg:text-[11px]">
        {isLive ? 'LIVE' : formatTime(currentTimeSec)}
      </span>
      <div
        className="group/range relative flex h-4 flex-1 items-center"
        onPointerMove={handleEdgePointerMove}
        onPointerLeave={() => setScrubHover(null)}
      >
        {scrubHover && !isLive && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute ${tooltipOffsetClass} z-20 -translate-x-1/2 rounded-md border border-white/[0.12] bg-[#141419]/95 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#FCFCFC] shadow-lg backdrop-blur-md tabular-nums`}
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
      <span className="w-9 font-mono text-[10.5px] text-[#707070] tabular-nums lg:w-10 lg:text-[11px]">
        {isLive ? (
          <span className="font-sans text-[11px] font-medium text-[#F85038]">On Air</span>
        ) : (
          formatTime(durationSec)
        )}
      </span>
    </div>
  ) : null;

  const transportZone = (
    <div
      className={`flex shrink-0 flex-col gap-1.5 ${
        layout === 'track-center'
          ? 'items-center md:items-start xl:justify-self-start'
          : layout === 'controls-right'
          ? 'items-center md:items-end'
          : 'items-center xl:w-full xl:max-w-[500px] xl:justify-self-center'
      } ${
        !isEdgeProgress && layout !== 'standard'
          ? 'md:w-[196px] @[820px]/player:w-[240px] lg:w-[280px]'
          : !isEdgeProgress
          ? 'md:w-[200px] @[820px]/player:w-[250px] lg:w-[320px] xl:w-full'
          : ''
      }`}
    >
      <div className="flex items-center gap-0.5 md:gap-1 lg:gap-2">
        {showShuffleRepeat && (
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
            className={`relative hidden h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors md:inline-flex ${
              smartShuffle
                ? 'text-[#F06078] hover:bg-white/[0.07]'
                : 'text-[#848492] hover:bg-white/[0.07] hover:text-[#FCFCFC]'
            }`}
          >
            <Shuffle className="h-4 w-4" aria-hidden="true" />
          </button>
        )}

        <button
          type="button"
          onClick={onPrev}
          disabled={!currentTrack}
          aria-label="Previous track"
          className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC] disabled:opacity-35 md:inline-flex"
        >
          <SkipBack className="h-[17px] w-[17px] fill-current lg:h-[18px] lg:w-[18px]" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onTogglePlay}
          disabled={!currentTrack}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className={`flex shrink-0 items-center justify-center rounded-full bg-[#FCFCFC] text-[#070709] transition-all duration-150 hover:scale-105 hover:bg-[#F06078] hover:text-[#FCFCFC] active:scale-95 disabled:opacity-35 ${
            compact ? 'h-9 w-9 md:h-9 md:w-9' : 'h-10 w-10'
          }`}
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
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC] disabled:opacity-35 md:h-8 md:w-8"
        >
          <SkipForward className="h-[17px] w-[17px] fill-current lg:h-[18px] lg:w-[18px]" aria-hidden="true" />
        </button>

        {showShuffleRepeat && (
          <button
            type="button"
            onClick={onCycleRepeat}
            title={`Repeat: ${repeatMode}`}
            aria-label={`Repeat mode ${repeatMode}`}
            className={`relative hidden h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors md:inline-flex ${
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
        )}
      </div>

      {inlineScrubBar}

      {isEdgeProgress && currentTrack && !compact && (
        <span className="hidden font-mono text-[10.5px] leading-none text-[#787886] tabular-nums lg:inline-block">
          {isLive ? 'LIVE · On Air' : `${formatTime(currentTimeSec)} / ${formatTime(durationSec)}`}
        </span>
      )}
    </div>
  );

  const utilityZone = (
    <div
      className={`relative hidden shrink-0 items-center justify-end gap-0 md:flex lg:gap-0.5 ${
        layout === 'track-center' ? 'xl:justify-self-end' : ''
      }`}
    >
      {/* Group 1: View Panels & Mini Player */}
      {hasPanelGroup && (
        <div className="flex items-center gap-0 lg:gap-0.5" role="group" aria-label="Player panels">
          <button
            type="button"
            onClick={() => onToggleRightPanel('now_playing')}
            aria-label="Show Now Playing view"
            aria-pressed={rightPanelOpen && rightPanelTab === 'now_playing'}
            title="Now Playing"
            className={`relative inline-flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-full transition-colors lg:h-8 lg:w-8 ${
              rightPanelOpen && rightPanelTab === 'now_playing'
                ? 'text-[#F06078] hover:bg-white/[0.06]'
                : 'text-[#9e9eae] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
            }`}
          >
            <PlaySquare className="h-[16px] w-[16px] lg:h-[17px] lg:w-[17px]" aria-hidden="true" />
            {rightPanelOpen && rightPanelTab === 'now_playing' && (
              <span
                aria-hidden="true"
                className="absolute bottom-0.5 left-1/2 h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-[#F06078]"
              />
            )}
          </button>

          {showLyrics && (
            <button
              type="button"
              onClick={() => onToggleRightPanel('lyrics')}
              aria-label="Show lyrics"
              aria-pressed={rightPanelOpen && rightPanelTab === 'lyrics'}
              title="Lyrics"
              className={`relative inline-flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-full transition-colors lg:h-8 lg:w-8 ${
                rightPanelOpen && rightPanelTab === 'lyrics'
                  ? 'text-[#F06078] hover:bg-white/[0.06]'
                  : 'text-[#9e9eae] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
              }`}
            >
              <Mic2 className="h-[16px] w-[16px] lg:h-[17px] lg:w-[17px]" aria-hidden="true" />
              {rightPanelOpen && rightPanelTab === 'lyrics' && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0.5 left-1/2 h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-[#F06078]"
                />
              )}
            </button>
          )}

          {showQueue && (
            <button
              type="button"
              onClick={() => onToggleRightPanel('queue')}
              aria-label="Show queue"
              aria-pressed={rightPanelOpen && rightPanelTab === 'queue'}
              title="Queue"
              className={`relative inline-flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-full transition-colors lg:h-8 lg:w-8 ${
                rightPanelOpen && rightPanelTab === 'queue'
                  ? 'text-[#F06078] hover:bg-white/[0.06]'
                  : 'text-[#9e9eae] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
              }`}
            >
              <ListMusic className="h-[16px] w-[16px] lg:h-[17px] lg:w-[17px]" aria-hidden="true" />
              {rightPanelOpen && rightPanelTab === 'queue' && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0.5 left-1/2 h-[3px] w-[3px] -translate-x-1/2 rounded-full bg-[#F06078]"
                />
              )}
            </button>
          )}

          {showMiniPlayer && onToggleMiniPlayer && (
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
              className={`relative inline-flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-full transition-colors lg:h-8 lg:w-8 ${
                miniPlayerClickThrough
                  ? 'bg-[#F06078]/18 text-[#F06078] hover:bg-[#F06078]/28'
                  : miniPlayerOpen
                  ? 'text-[#F06078] hover:bg-white/[0.06]'
                  : 'text-[#9e9eae] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
              }`}
            >
              {miniPlayerClickThrough ? (
                <Ghost className="h-[16px] w-[16px] lg:h-[17px] lg:w-[17px]" aria-hidden="true" />
              ) : (
                <PictureInPicture2 className="h-[16px] w-[16px] lg:h-[17px] lg:w-[17px]" aria-hidden="true" />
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
      )}

      {hasPanelGroup && hasToolsGroup && (
        <span className="mx-1 hidden h-4 w-px bg-white/[0.08] lg:block" aria-hidden="true" />
      )}

      {/* Group 2: Tools, EQ & Download */}
      {hasToolsGroup && (
        <div ref={popoversRef} className="flex items-center gap-0 lg:gap-0.5">
          {hasToolsPopover && (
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
                className={`relative inline-flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-lg transition-colors duration-150 lg:h-8 lg:w-8 ${
                  toolsOpen
                    ? 'bg-white/[0.1] text-[var(--vesper-accent)]'
                    : toolsActive
                    ? 'text-[var(--vesper-accent)] hover:bg-white/[0.07]'
                    : 'text-[#9e9eae] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
                }`}
              >
                <Settings2 className="h-[16px] w-[16px] lg:h-[17px] lg:w-[17px]" aria-hidden="true" />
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
                  onSetSleepMinutes={onSetSleepMinutes!}
                  onSetSleepEndOfTrack={onSetSleepEndOfTrack!}
                  onSetPlaybackRate={onSetPlaybackRate!}
                  onSetLoopA={onSetLoopA!}
                  onSetLoopB={onSetLoopB!}
                  onClearLoop={onClearLoop!}
                  onSetShuffleMode={onSetShuffleMode!}
                  onBlockCurrentTrack={onBlockCurrentTrack!}
                  onBlockCurrentArtist={onBlockCurrentArtist}
                  onMoreLikeThis={onMoreLikeThis}
                  onClose={() => setToolsOpen(false)}
                  openDirection={position === 'top' ? 'down' : 'up'}
                />
              )}
            </div>
          )}

          {showEq && (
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
                className={`relative inline-flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-lg transition-colors duration-150 lg:h-8 lg:w-8 ${
                  eqOpen
                    ? 'bg-white/[0.1] text-[var(--vesper-accent)]'
                    : eqActive
                    ? 'text-[var(--vesper-accent)] hover:bg-white/[0.07]'
                    : 'text-[#9e9eae] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
                }`}
              >
                <SlidersHorizontal className="h-[16px] w-[16px] lg:h-[17px] lg:w-[17px]" aria-hidden="true" />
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
                  openDirection={position === 'top' ? 'down' : 'up'}
                />
              )}
            </div>
          )}

          {hasDownloadButton && currentTrack && (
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
                className={`relative inline-flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-full transition-colors lg:h-8 lg:w-8 ${
                  downloadMenuOpen
                    ? 'text-[#F06078] hover:bg-white/[0.06]'
                    : currentTrack.offlineCached
                    ? 'text-[#70d69c] hover:bg-white/[0.06]'
                    : 'text-[#9e9eae] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
                }`}
              >
                {downloadingTrackId === currentTrack.id ? (
                  <Loader2 className="h-[16px] w-[16px] animate-spin text-[#F06078] lg:h-[17px] lg:w-[17px]" aria-hidden="true" />
                ) : currentTrack.offlineCached ? (
                  <Check className="h-[16px] w-[16px] lg:h-[17px] lg:w-[17px]" aria-hidden="true" />
                ) : (
                  <Download className="h-[16px] w-[16px] lg:h-[17px] lg:w-[17px]" aria-hidden="true" />
                )}
              </button>
              {downloadMenuOpen && (
                <div
                  className={`vesper-glass-popover absolute right-0 ${
                    position === 'top' ? 'top-11' : 'bottom-11'
                  } z-50 w-56 rounded-2xl border border-[#28282C] bg-[#141419] p-1.5 shadow-2xl`}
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
      )}

      {/* Group 3: Volume */}
      {showVolume && (
        <>
          {(hasPanelGroup || hasToolsGroup) && (
            <span className="mx-1 hidden h-4 w-px bg-white/[0.08] lg:block" aria-hidden="true" />
          )}

          <div className="flex items-center gap-1 lg:gap-1.5">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted || volume === 0 ? 'Unmute audio' : 'Mute audio'}
              className="inline-flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-full text-[#9e9eae] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC] lg:h-8 lg:w-8"
            >
              {muted || volume === 0 ? (
                <VolumeX className="h-[16px] w-[16px] text-[#F85038] lg:h-[17px] lg:w-[17px]" aria-hidden="true" />
              ) : (
                <Volume2 className="h-[16px] w-[16px] lg:h-[17px] lg:w-[17px]" aria-hidden="true" />
              )}
            </button>

            <div
              className="group/range relative hidden h-4 w-[50px] shrink-0 items-center @[780px]/player:flex lg:w-[70px] xl:w-[92px]"
              onPointerEnter={() => setVolumeHover(true)}
              onPointerLeave={() => setVolumeHover(false)}
            >
              {volumeHover && (
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute ${tooltipOffsetClass} left-1/2 z-20 -translate-x-1/2 rounded-md border border-white/[0.12] bg-[#141419]/95 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#FCFCFC] shadow-lg backdrop-blur-md tabular-nums`}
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
        </>
      )}
    </div>
  );

  const desktopGridClass =
    layout === 'controls-right'
      ? 'md:flex md:items-center md:justify-between md:gap-2.5 lg:gap-5'
      : 'md:flex md:items-center md:justify-between md:gap-2.5 lg:gap-4 xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(280px,460px)_minmax(0,1fr)]';

  return (
    <footer
      data-player-position={position}
      data-player-layout={layout}
      data-progress-placement={progressPlacement}
      className={`@container/player vesper-ambient-bar relative ${position === 'top' ? 'z-40' : 'z-30'} flex ${
        compact ? 'h-[52px] md:h-[60px]' : isEdgeProgress ? 'h-[58px] md:h-[70px]' : 'h-[58px] md:h-[80px]'
      } shrink-0 items-center justify-between gap-1.5 overflow-visible px-2.5 backdrop-blur-md md:px-4 lg:px-5 ${desktopGridClass} ${
        position === 'floating'
          ? 'vesper-player-floating'
          : position === 'top'
          ? 'vesper-player-top'
          : 'border-t border-white/[0.06]'
      }`}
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

      {/* Full-width edge interactive scrub bar (desktop) */}
      {isEdgeProgress && currentTrack && (
        <div
          className={`group/edge absolute inset-x-0 ${
            edgeOnBottom ? 'bottom-0 items-end' : 'top-0 items-start'
          } z-30 hidden h-2.5 cursor-pointer md:flex`}
          onPointerMove={handleEdgePointerMove}
          onPointerLeave={() => setScrubHover(null)}
        >
          {scrubHover && !isLive && (
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute ${
                edgeOnBottom ? '-bottom-7' : '-top-7'
              } z-40 -translate-x-1/2 rounded-md border border-white/[0.12] bg-[#141419]/95 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#FCFCFC] shadow-lg backdrop-blur-md tabular-nums`}
              style={{ left: `${Math.min(97, Math.max(3, scrubHover.pct))}%` }}
            >
              {formatTime(scrubHover.sec)}
            </span>
          )}
          <div className="relative h-[3px] w-full bg-white/[0.08] transition-[height] duration-150 group-hover/edge:h-[5px]">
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
              className="h-full transition-[width] duration-150"
              style={{
                width: `${progressPct}%`,
                background: isLive
                  ? 'linear-gradient(90deg, var(--vesper-accent-deep), #F85038)'
                  : 'linear-gradient(90deg, var(--vesper-accent-deep), var(--vesper-accent))',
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
              className="vesper-range absolute inset-0 h-full w-full opacity-0"
            />
          )}
        </div>
      )}

      {/* Dynamic subtle ambient edge glow derived from active track cover art */}
      {currentTrack && showAmbientEdgeLine && !isEdgeProgress && (
        <div
          className={`pointer-events-none absolute inset-x-0 ${
            position === 'top' ? 'bottom-0' : 'top-0'
          } hidden h-[1px] transition-opacity duration-500 md:block`}
          style={{
            opacity: isPlaying ? 0.9 : 0.35,
            background:
              'linear-gradient(90deg, transparent 4%, rgb(var(--vesper-ambient-rgb, 208, 24, 64)) 45%, transparent 94%)',
          }}
          aria-hidden="true"
        />
      )}

      {layout === 'track-center' ? (
        <>
          <div className="hidden shrink-0 md:flex">{transportZone}</div>
          {trackZone}
          <div className="flex shrink-0 md:hidden">{transportZone}</div>
          {utilityZone}
        </>
      ) : layout === 'controls-right' ? (
        <>
          {trackZone}
          {utilityZone}
          {transportZone}
        </>
      ) : (
        <>
          {trackZone}
          {transportZone}
          {utilityZone}
        </>
      )}
    </footer>
  );
});
