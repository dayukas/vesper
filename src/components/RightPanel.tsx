import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  ListMusic,
  Maximize2,
  Mic2,
  Play,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import type { LyricLine, RightPanelTab, Track } from '../types/music';
import { getActiveLyricIndex, sanitizeLyricsForDuration } from '../utils/lyrics';
import { formatTime } from '../utils/formatters';
import { Artwork } from './Artwork';
import { SourceTag } from './SourceTag';

interface RightPanelProps {
  tab: RightPanelTab;
  currentTrack: Track | null;
  currentTimeSec: number;
  lyrics: LyricLine[];
  queueTracks: Track[];
  smartShuffle: boolean;
  onTabChange: (tab: RightPanelTab) => void;
  onClose: () => void;
  onSeek: (sec: number) => void;
  onPlayFromQueue: (track: Track) => void;
  onMoveQueueItem: (index: number, direction: 'up' | 'down') => void;
  onReorderQueueItem: (fromIndex: number, toIndex: number) => void;
  onRemoveQueueItem: (index: number) => void;
  onClearQueue: () => void;
  onToggleSmartShuffle: () => void;
  onOpenFullscreenLyrics?: () => void;
}

export function RightPanel({
  tab,
  currentTrack,
  currentTimeSec,
  lyrics,
  queueTracks,
  smartShuffle,
  onTabChange,
  onClose,
  onSeek,
  onPlayFromQueue,
  onMoveQueueItem,
  onReorderQueueItem,
  onRemoveQueueItem,
  onClearQueue,
  onToggleSmartShuffle,
  onOpenFullscreenLyrics,
}: RightPanelProps) {
  const safeLyrics = useMemo(
    () => sanitizeLyricsForDuration(lyrics, currentTrack?.durationSec),
    [lyrics, currentTrack?.durationSec]
  );

  const activeLyricIdx = getActiveLyricIndex(safeLyrics, currentTimeSec);
  const lyricsScrollRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dropTargetIdx, setDropTargetIdx] = useState<number | null>(null);

  useEffect(() => {
    if (tab !== 'lyrics' || !activeLineRef.current || !lyricsScrollRef.current) return;
    const container = lyricsScrollRef.current;
    const el = activeLineRef.current;
    const targetTop = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  }, [activeLyricIdx, tab, currentTrack?.id]);

  const currentPinnedAtTop = Boolean(currentTrack && queueTracks[0]?.id === currentTrack.id);
  const upNext = currentPinnedAtTop ? queueTracks.slice(1) : queueTracks;
  const realOffset = currentPinnedAtTop ? 1 : 0;

  const handleDragStart = (e: React.DragEvent, realIndex: number) => {
    setDraggedIdx(realIndex);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(realIndex));
  };

  const handleDragOver = (e: React.DragEvent, realIndex: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dropTargetIdx !== realIndex) {
      setDropTargetIdx(realIndex);
    }
  };

  const handleDrop = (e: React.DragEvent, targetRealIndex: number) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData('text/plain');
    const sourceRealIndex = draggedIdx ?? (raw ? Number(raw) : NaN);
    if (Number.isInteger(sourceRealIndex) && sourceRealIndex !== targetRealIndex) {
      onReorderQueueItem(sourceRealIndex, targetRealIndex);
    }
    setDraggedIdx(null);
    setDropTargetIdx(null);
  };

  const handleDragEnd = () => {
    setDraggedIdx(null);
    setDropTargetIdx(null);
  };

  return (
    <aside
      className="fixed top-0 right-0 bottom-[84px] z-40 flex w-[304px] shrink-0 flex-col border-l border-white/[0.07] bg-[#09090E]/96 shadow-2xl backdrop-blur-xl xl:static xl:z-auto xl:w-[312px] xl:shadow-none xl:backdrop-blur-none"
      aria-label={tab === 'lyrics' ? 'Synced lyrics panel' : 'Play queue panel'}
    >
      {/* Subtle ambient glow tinted from active track artwork */}
      {currentTrack && (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-44 opacity-25"
          style={{
            background: `radial-gradient(ellipse at 50% 0%, ${currentTrack.artwork.palette[2] ?? '#D01840'} 0%, transparent 72%)`,
          }}
          aria-hidden="true"
        />
      )}
      {/* Panel Header */}
      <div className="flex h-[56px] shrink-0 items-center justify-between border-b border-[#202024] px-4">
        <div className="flex items-center gap-1 rounded-full bg-[#151519] p-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'lyrics'}
            onClick={() => onTabChange('lyrics')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
              tab === 'lyrics'
                ? 'bg-[#242428] text-[#FCFCFC]'
                : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
            }`}
          >
            <Mic2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Lyrics</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'queue'}
            onClick={() => onTabChange('queue')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
              tab === 'queue'
                ? 'bg-[#242428] text-[#FCFCFC]'
                : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
            }`}
          >
            <ListMusic className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Queue</span>
          </button>
        </div>

        <div className="flex items-center gap-0.5">
          {onOpenFullscreenLyrics && currentTrack && (
            <button
              type="button"
              onClick={onOpenFullscreenLyrics}
              aria-label="Open fullscreen lyrics"
              title="Fullscreen lyrics"
              className="rounded-full p-1.5 text-[#707070] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close side panel"
            className="rounded-full p-1.5 text-[#707070] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Lyrics View */}
      {tab === 'lyrics' && (
        <div ref={lyricsScrollRef} className="relative flex-1 overflow-y-auto px-5 py-5">
          {!currentTrack ? (
            <p className="py-12 text-center text-[13px] text-[#707070]">
              Play a track to view synced lyrics.
            </p>
          ) : safeLyrics.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Artwork
                artwork={currentTrack.artwork}
                alt={currentTrack.album}
                sizeClass="w-24 h-24"
                roundedClass="rounded-xl"
              />
              <p className="mt-4 font-display text-[15px] font-semibold text-[#FCFCFC]">
                {currentTrack.isLive ? 'Live Radio Broadcast' : 'Instrumental or no synced lyrics'}
              </p>
              <p className="mt-1.5 max-w-[230px] text-[12.5px] leading-relaxed text-[#707070]">
                {currentTrack.isLive
                  ? `${currentTrack.streamFrequency ?? 'Live stream'} · ${currentTrack.formatLabel}`
                  : 'Time-coded LRC lyrics are not available for this track yet.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="mb-4 border-b border-[#1c1c22] pb-3.5">
                <p className="truncate font-display text-[15.5px] font-semibold text-[#FCFCFC]">
                  {currentTrack.title}
                </p>
                <p className="mt-0.5 flex items-center gap-1.5 truncate text-[12px] text-[#707070]">
                  <span className="truncate">{currentTrack.artist}</span>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0 font-mono tabular-nums">
                    {formatTime(currentTrack.durationSec)}
                  </span>
                </p>
                <p className="mt-1 text-[11px] text-[#707070]">
                  Click any lyric line to seek
                </p>
              </div>

              <div className="space-y-2.5 pb-20">
                {safeLyrics.map((line, idx) => {
                  const isActive = idx === activeLyricIdx;
                  const isPast = activeLyricIdx !== -1 && idx < activeLyricIdx;
                  return (
                    <button
                      key={`${line.timeSec}-${idx}`}
                      ref={isActive ? activeLineRef : null}
                      type="button"
                      onClick={() => onSeek(line.timeSec)}
                      className={`group flex w-full items-baseline justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors duration-150 ${
                        isActive
                          ? 'bg-[#1a1216] text-[#FCFCFC]'
                          : isPast
                          ? 'text-[#707070] hover:bg-[#131318] hover:text-[#B8B8C0]'
                          : 'text-[#B8B8C0]/85 hover:bg-[#131318] hover:text-[#FCFCFC]'
                      }`}
                    >
                      <span
                        className={`font-display leading-snug ${
                          isActive
                            ? 'text-[17px] font-bold text-[#FCFCFC]'
                            : 'text-[14px] font-medium'
                        }`}
                      >
                        {line.text}
                      </span>
                      <span
                        className={`shrink-0 font-mono text-[10.5px] tabular-nums transition-opacity ${
                          isActive
                            ? 'text-[#F06078] opacity-100'
                            : 'text-[#707070] opacity-65 group-hover:opacity-100'
                        }`}
                      >
                        {formatTime(line.timeSec)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Queue View */}
      {tab === 'queue' && (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto px-4 py-4">
            {/* Now Playing Card */}
            {currentTrack && (
              <div className="mb-5">
                <p className="mb-2 text-[11.5px] font-semibold text-[#707070]">Now Playing</p>
                <div className="flex items-center gap-3 rounded-xl border border-[#F06078]/25 bg-gradient-to-r from-[#1d1116] to-[#131116] p-2.5 shadow-inner">
                  <div className="relative shrink-0">
                    <Artwork
                      artwork={currentTrack.artwork}
                      alt={currentTrack.album}
                      sizeClass="w-11 h-11"
                      roundedClass="rounded-lg"
                    />
                    <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/35">
                      <div className="flex h-3.5 items-end gap-[2px]" aria-hidden="true">
                        <span className="eq-bar-1 h-full w-[2.5px] rounded-full bg-[#FCFCFC]" />
                        <span className="eq-bar-2 h-full w-[2.5px] rounded-full bg-[#F06078]" />
                        <span className="eq-bar-3 h-full w-[2.5px] rounded-full bg-[#FCFCFC]" />
                      </div>
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-semibold text-[#F06078]">
                      {currentTrack.title}
                    </p>
                    <p className="truncate text-[12px] text-[#B8B8C0]">{currentTrack.artist}</p>
                    <SourceTag source={currentTrack.source} playable={currentTrack.playable} className="mt-0.5" />
                  </div>
                </div>
              </div>
            )}

            {/* Smart Shuffle Controls */}
            <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-[#202024] bg-[#121216] px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-[12.5px] font-semibold text-[#FCFCFC]">Smart Shuffle</p>
                <p className="truncate text-[11px] text-[#707070]">
                  {smartShuffle ? 'Separates artists & blends energy' : 'Standard queue order'}
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleSmartShuffle}
                aria-pressed={smartShuffle}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors whitespace-nowrap ${
                  smartShuffle
                    ? 'bg-[#D01840] text-[#FCFCFC]'
                    : 'bg-[#242428] text-[#B8B8C0] hover:text-[#FCFCFC]'
                }`}
              >
                <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{smartShuffle ? 'On' : 'Off'}</span>
              </button>
            </div>

            {/* Up Next List */}
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[11.5px] font-semibold text-[#707070]">
                Up Next · <span className="font-mono tabular-nums">{upNext.length}</span>
              </p>
              {upNext.length > 0 && (
                <button
                  type="button"
                  onClick={onClearQueue}
                  className="text-[11.5px] font-medium text-[#707070] transition-colors hover:text-[#F85038]"
                >
                  Clear queue
                </button>
              )}
            </div>

            {upNext.length === 0 ? (
              <p className="py-10 text-center text-[13px] text-[#707070]">
                Queue is empty. Play a playlist or click &ldquo;Play next&rdquo; on any track.
              </p>
            ) : (
              <div className="space-y-1">
                {upNext.map((track, idx) => {
                  const realIndex = idx + realOffset;
                  const isDragging = draggedIdx === realIndex;
                  const isDropTarget = dropTargetIdx === realIndex && draggedIdx !== realIndex;
                  return (
                    <div
                      key={`${track.id}-${idx}`}
                      draggable
                      onDragStart={(e) => handleDragStart(e, realIndex)}
                      onDragOver={(e) => handleDragOver(e, realIndex)}
                      onDrop={(e) => handleDrop(e, realIndex)}
                      onDragEnd={handleDragEnd}
                      className={`group flex items-center gap-2 rounded-xl px-1.5 py-2 transition-colors ${
                        isDragging
                          ? 'bg-[#1a1418] opacity-45'
                          : 'hover:bg-[#17171d]'
                      } ${
                        isDropTarget ? 'border-t-2 border-[#F06078]' : 'border-t-2 border-transparent'
                      }`}
                    >
                      <span
                        className="shrink-0 cursor-grab text-[#707070] opacity-45 transition-opacity active:cursor-grabbing group-hover:opacity-100"
                        title="Drag to reorder"
                        aria-hidden="true"
                      >
                        <GripVertical className="h-3.5 w-3.5" />
                      </span>

                      <Artwork
                        artwork={track.artwork}
                        alt={track.album}
                        sizeClass="w-8.5 h-8.5"
                        roundedClass="rounded-md"
                      />
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => onPlayFromQueue(track)}
                          className="block w-full truncate text-left text-[12.5px] font-medium text-[#FCFCFC] hover:text-[#F06078]"
                        >
                          {track.title}
                        </button>
                        <p className="truncate text-[11px] text-[#707070]">
                          {track.artist} · {track.isLive ? 'Live' : formatTime(track.durationSec)}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                        <button
                          type="button"
                          onClick={() => onPlayFromQueue(track)}
                          aria-label={`Play ${track.title} now`}
                          className="rounded-full p-1 text-[#B8B8C0] hover:bg-[#242428] hover:text-[#FCFCFC]"
                        >
                          <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => onMoveQueueItem(realIndex, 'up')}
                          aria-label={`Move ${track.title} up in queue`}
                          className="rounded-full p-1 text-[#B8B8C0] hover:bg-[#242428] hover:text-[#FCFCFC] disabled:opacity-25"
                        >
                          <ArrowUp className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === upNext.length - 1}
                          onClick={() => onMoveQueueItem(realIndex, 'down')}
                          aria-label={`Move ${track.title} down in queue`}
                          className="rounded-full p-1 text-[#B8B8C0] hover:bg-[#242428] hover:text-[#FCFCFC] disabled:opacity-25"
                        >
                          <ArrowDown className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveQueueItem(realIndex)}
                          aria-label={`Remove ${track.title} from queue`}
                          className="rounded-full p-1 text-[#B8B8C0] hover:bg-[#242428] hover:text-[#F85038]"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
