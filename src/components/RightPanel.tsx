import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  GripVertical,
  ListPlus,
  Maximize2,
  Move,
  PanelRight,
  Play,
  Plus,
  Share2,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { ArtistProfile, LyricLine, RightPanelTab, Track } from '../types/music';
import { getActiveLyricIndex, sanitizeLyricsForDuration } from '../utils/lyrics';
import { formatLyricsOffset } from '../utils/playbackTools';
import { formatDisplayArtist, formatDisplayTitle, formatTime } from '../utils/formatters';
import { splitArtistCredits } from '../utils/artistMatch';
import { getAmbientRgbFromArtwork, sampleAmbientRgbFromImage } from '../utils/accentColor';
import { fetchArtistPortrait } from '../utils/officialArtwork';
import { theAudioDbService } from '../services/theAudioDbService';
import { ArtistLinks } from './ArtistLinks';
import { Artwork } from './Artwork';

const RIGHT_PANEL_STORAGE_KEY = 'vesper_right_panel_state_v1';
const DEFAULT_PANEL_WIDTH = 304;
const MIN_PANEL_WIDTH = 280;
const MAX_PANEL_WIDTH = 460;
const DEFAULT_FLOAT_HEIGHT = 580;
const MIN_FLOAT_HEIGHT = 340;

interface RightPanelLayoutState {
  width: number;
  floating: boolean;
  floatX: number;
  floatY: number;
  floatHeight: number;
}

function loadPanelLayout(): RightPanelLayoutState {
  const defaultX = typeof window !== 'undefined' ? Math.max(24, window.innerWidth - 356) : 900;
  const fallback: RightPanelLayoutState = {
    width: DEFAULT_PANEL_WIDTH,
    floating: false,
    floatX: defaultX,
    floatY: 72,
    floatHeight: DEFAULT_FLOAT_HEIGHT,
  };
  try {
    const raw = localStorage.getItem(RIGHT_PANEL_STORAGE_KEY);
    if (!raw) return fallback;
    const p = JSON.parse(raw) as Partial<RightPanelLayoutState>;
    const maxW = typeof window !== 'undefined' ? Math.min(MAX_PANEL_WIDTH, Math.max(MIN_PANEL_WIDTH, window.innerWidth - 80)) : MAX_PANEL_WIDTH;
    const width = typeof p.width === 'number' && Number.isFinite(p.width)
      ? Math.max(MIN_PANEL_WIDTH, Math.min(maxW, Math.round(p.width)))
      : DEFAULT_PANEL_WIDTH;
    const maxX = typeof window !== 'undefined' ? Math.max(12, window.innerWidth - width - 12) : 900;
    const maxY = typeof window !== 'undefined' ? Math.max(12, window.innerHeight - 200) : 400;
    return {
      width,
      floating: Boolean(p.floating),
      floatX: typeof p.floatX === 'number' ? Math.max(12, Math.min(maxX, Math.round(p.floatX))) : defaultX,
      floatY: typeof p.floatY === 'number' ? Math.max(12, Math.min(maxY, Math.round(p.floatY))) : 72,
      floatHeight: typeof p.floatHeight === 'number'
        ? Math.max(MIN_FLOAT_HEIGHT, Math.min(typeof window !== 'undefined' ? window.innerHeight - 108 : 760, Math.round(p.floatHeight)))
        : DEFAULT_FLOAT_HEIGHT,
    };
  } catch {
    return fallback;
  }
}

function isMutedBrownOrGrayRgb(rgbStr: string): boolean {
  const parts = rgbStr.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return true;
  const [r, g, b] = parts;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max > 0 ? (max - min) / max : 0;
  return sat < 0.28 || max < 65;
}

interface RightPanelProps {
  tab: RightPanelTab;
  currentTrack: Track | null;
  currentTimeSec: number;
  lyrics: LyricLine[];
  queueTracks: Track[];
  recentTracks?: Track[];
  queueContextLabel?: string;
  smartShuffle: boolean;
  isLiked?: boolean;
  onToggleLike?: () => void;
  onMoreLikeThis?: () => void;
  continuationStartIndex?: number | null;
  continuationLabel?: string | null;
  onOpenArtist?: (artistName: string) => void;
  onShareTrack?: (track: Track) => void;
  onTabChange: (tab: RightPanelTab) => void;
  onClose: () => void;
  onSeek: (sec: number) => void;
  onPlayFromQueue: (track: Track) => void;
  onPlayRecent?: (track: Track) => void;
  onMoveQueueItem: (index: number, direction: 'up' | 'down') => void;
  onReorderQueueItem: (fromIndex: number, toIndex: number) => void;
  onRemoveQueueItem: (index: number) => void;
  onClearQueue: () => void;
  onSaveQueueAsPlaylist?: () => void;
  lyricsOffsetSec?: number;
  onAdjustLyricsOffset?: (deltaSec: number) => void;
  onResetLyricsOffset?: () => void;
  onToggleSmartShuffle: () => void;
  onOpenFullscreenLyrics?: () => void;
}

export function RightPanel({
  tab,
  currentTrack,
  currentTimeSec,
  lyrics,
  queueTracks,
  recentTracks = [],
  queueContextLabel,
  smartShuffle,
  isLiked = false,
  onToggleLike,
  onMoreLikeThis,
  continuationStartIndex = null,
  continuationLabel = null,
  onOpenArtist,
  onShareTrack,
  onTabChange,
  onClose,
  onSeek,
  onPlayFromQueue,
  onPlayRecent,
  onMoveQueueItem,
  onReorderQueueItem,
  onRemoveQueueItem,
  onClearQueue,
  onSaveQueueAsPlaylist,
  lyricsOffsetSec = 0,
  onAdjustLyricsOffset,
  onResetLyricsOffset,
  onToggleSmartShuffle,
  onOpenFullscreenLyrics,
}: RightPanelProps) {
  const safeLyrics = useMemo(
    () => sanitizeLyricsForDuration(lyrics, currentTrack?.durationSec),
    [lyrics, currentTrack?.durationSec]
  );

  const activeLyricIdx = getActiveLyricIndex(safeLyrics, currentTimeSec + lyricsOffsetSec);
  const lyricsScrollRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  const [queueSubTab, setQueueSubTab] = useState<'upnext' | 'recent'>('upnext');
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const [dropTargetIdx, setDropTargetIdx] = useState<number | null>(null);
  const [lyricsCardRgb, setLyricsCardRgb] = useState<string>('158, 18, 44');
  const [artistProfile, setArtistProfile] = useState<ArtistProfile | null>(null);
  const [artistPhotoUrl, setArtistPhotoUrl] = useState<string | null>(null);
  const [layout, setLayout] = useState<RightPanelLayoutState>(loadPanelLayout);
  const [isResizing, setIsResizing] = useState(false);
  const [isMoving, setIsMoving] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(RIGHT_PANEL_STORAGE_KEY, JSON.stringify(layout));
    } catch {
      // Ignore storage quota issues
    }
  }, [layout]);

  // Keep floating panel inside viewport on window resize
  useEffect(() => {
    const onResize = () => {
      setLayout((prev) => {
        if (!prev.floating) return prev;
        const maxX = Math.max(12, window.innerWidth - prev.width - 12);
        const maxY = Math.max(12, window.innerHeight - 200);
        const maxH = Math.max(MIN_FLOAT_HEIGHT, window.innerHeight - 108);
        return {
          ...prev,
          floatX: Math.min(prev.floatX, maxX),
          floatY: Math.min(prev.floatY, maxY),
          floatHeight: Math.min(prev.floatHeight, maxH),
        };
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const startEdgeResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = layout.width;
    setIsResizing(true);

    const onMove = (ev: PointerEvent) => {
      const delta = startX - ev.clientX; // dragging left widens panel
      const maxW = Math.min(MAX_PANEL_WIDTH, Math.max(MIN_PANEL_WIDTH, window.innerWidth - 360));
      const nextWidth = Math.max(MIN_PANEL_WIDTH, Math.min(maxW, Math.round(startWidth + delta)));
      setLayout((prev) => ({ ...prev, width: nextWidth }));
    };

    const onUp = () => {
      setIsResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startHeaderDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!layout.floating) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const originX = layout.floatX;
    const originY = layout.floatY;
    setIsMoving(true);

    const onMove = (ev: PointerEvent) => {
      const maxX = Math.max(12, window.innerWidth - layout.width - 12);
      const maxY = Math.max(12, window.innerHeight - 160);
      const nextX = Math.max(12, Math.min(maxX, Math.round(originX + (ev.clientX - startX))));
      const nextY = Math.max(12, Math.min(maxY, Math.round(originY + (ev.clientY - startY))));
      setLayout((prev) => ({ ...prev, floatX: nextX, floatY: nextY }));
    };

    const onUp = () => {
      setIsMoving(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startCornerResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = layout.width;
    const startH = layout.floatHeight;
    setIsResizing(true);

    const onMove = (ev: PointerEvent) => {
      const maxW = Math.min(480, Math.max(MIN_PANEL_WIDTH, window.innerWidth - layout.floatX - 12));
      const maxH = Math.max(MIN_FLOAT_HEIGHT, window.innerHeight - layout.floatY - 96);
      const nextW = Math.max(MIN_PANEL_WIDTH, Math.min(maxW, Math.round(startW + (ev.clientX - startX))));
      const nextH = Math.max(MIN_FLOAT_HEIGHT, Math.min(maxH, Math.round(startH + (ev.clientY - startY))));
      setLayout((prev) => ({ ...prev, width: nextW, floatHeight: nextH }));
    };

    const onUp = () => {
      setIsResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const toggleFloating = () => {
    setLayout((prev) => {
      if (prev.floating) return { ...prev, floating: false };
      const maxX = Math.max(12, window.innerWidth - prev.width - 24);
      return {
        ...prev,
        floating: true,
        floatX: Math.min(prev.floatX, maxX),
        floatY: Math.max(16, Math.min(prev.floatY, 76)),
        floatHeight: Math.min(prev.floatHeight, Math.max(MIN_FLOAT_HEIGHT, window.innerHeight - 168)),
      };
    });
  };

  const primaryArtistName = useMemo(() => {
    if (!currentTrack?.artist) return '';
    const display = formatDisplayArtist(currentTrack.artist);
    return splitArtistCredits(display)[0]?.trim() || display;
  }, [currentTrack?.artist]);

  useEffect(() => {
    if (!currentTrack) {
      setLyricsCardRgb('158, 18, 44');
      return;
    }
    const fallback = getAmbientRgbFromArtwork(currentTrack.artwork);
    setLyricsCardRgb(isMutedBrownOrGrayRgb(fallback) ? '148, 22, 48' : fallback);
    if (!currentTrack.artwork?.imageUrl) return;
    const controller = new AbortController();
    void sampleAmbientRgbFromImage(currentTrack.artwork.imageUrl, controller.signal).then((rgb) => {
      if (!controller.signal.aborted && rgb && !isMutedBrownOrGrayRgb(rgb)) {
        setLyricsCardRgb(rgb);
      }
    });
    return () => controller.abort();
  }, [currentTrack?.id, currentTrack?.artwork?.imageUrl]);

  useEffect(() => {
    if (tab !== 'now_playing' || !primaryArtistName) {
      setArtistProfile(null);
      setArtistPhotoUrl(null);
      return;
    }
    const controller = new AbortController();
    setArtistProfile(null);
    setArtistPhotoUrl(null);

    void fetchArtistPortrait(primaryArtistName).then((deezerUrl) => {
      if (!controller.signal.aborted && deezerUrl) {
        setArtistPhotoUrl(deezerUrl);
      }
    });

    void theAudioDbService
      .fetchArtistProfile(primaryArtistName, controller.signal)
      .then(({ artist }) => {
        if (controller.signal.aborted || !artist) return;
        setArtistProfile(artist);
        const adbUrl = artist.fanartUrl || artist.bannerUrl || artist.thumbUrl;
        if (adbUrl) {
          setArtistPhotoUrl((prev) => prev || adbUrl);
        }
      })
      .catch(() => {
        // Optional enrichment; degrade gracefully
      });

    return () => controller.abort();
  }, [tab, primaryArtistName]);

  const previewLyricsLines = useMemo(() => {
    if (safeLyrics.length === 0) return [];
    const startIdx = activeLyricIdx >= 0 ? Math.max(0, activeLyricIdx) : 0;
    return safeLyrics.slice(startIdx, startIdx + 4);
  }, [safeLyrics, activeLyricIdx]);

  useEffect(() => {
    if (tab !== 'lyrics' || !activeLineRef.current || !lyricsScrollRef.current) return;
    const container = lyricsScrollRef.current;
    const el = activeLineRef.current;
    const targetTop = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
    container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
  }, [activeLyricIdx, tab, currentTrack?.id]);

  // Show tracks strictly AFTER the currently playing track inside queueTracks
  const currentIdx = currentTrack ? queueTracks.findIndex((t) => t.id === currentTrack.id) : -1;
  const upNext = currentIdx >= 0 ? queueTracks.slice(currentIdx + 1) : queueTracks;
  const realOffset = currentIdx >= 0 ? currentIdx + 1 : 0;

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

  const asideStyle: React.CSSProperties = layout.floating
    ? {
        width: `${layout.width}px`,
        height: `${layout.floatHeight}px`,
        left: `${layout.floatX}px`,
        top: `${layout.floatY}px`,
      }
    : {
        width: `${layout.width}px`,
      };

  return (
    <aside
      style={asideStyle}
      className={
        layout.floating
          ? `fixed z-40 flex flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-[#09090E]/96 shadow-[0_28px_80px_-16px_rgba(0,0,0,0.95)] backdrop-blur-xl ${
              isMoving || isResizing ? 'select-none' : ''
            }`
          : `fixed top-0 right-0 bottom-[84px] z-40 flex shrink-0 flex-col border-l border-white/[0.07] bg-[#09090E] shadow-2xl md:relative md:top-auto md:right-auto md:bottom-auto md:z-auto md:shadow-none ${
              isResizing ? 'select-none' : ''
            }`
      }
      aria-label={
        tab === 'now_playing'
          ? 'Now playing panel'
          : tab === 'lyrics'
          ? 'Synced lyrics panel'
          : 'Play queue panel'
      }
    >
      {/* Draggable Left-Edge Resize Handle when docked */}
      {!layout.floating && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize now playing panel"
          aria-valuenow={layout.width}
          aria-valuemin={MIN_PANEL_WIDTH}
          aria-valuemax={MAX_PANEL_WIDTH}
          tabIndex={0}
          title="Drag to resize · Double-click to reset width"
          onPointerDown={startEdgeResize}
          onDoubleClick={() => setLayout((prev) => ({ ...prev, width: DEFAULT_PANEL_WIDTH }))}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault();
              setLayout((prev) => ({
                ...prev,
                width: Math.min(MAX_PANEL_WIDTH, prev.width + 16),
              }));
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              setLayout((prev) => ({
                ...prev,
                width: Math.max(MIN_PANEL_WIDTH, prev.width - 16),
              }));
            }
          }}
          className="group absolute inset-y-0 -left-1 z-30 hidden w-2 cursor-col-resize items-center justify-center md:flex"
        >
          <span
            className={`h-full w-[2px] transition-colors ${
              isResizing
                ? 'bg-[#D01840]'
                : 'bg-transparent group-hover:bg-[#F06078]/65 group-focus-visible:bg-[#F06078]'
            }`}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Subtle ambient glow tinted from active track artwork */}
      {currentTrack && (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-44 opacity-25 transition-all duration-700"
          style={{
            background: `radial-gradient(ellipse at 50% 0%, rgb(${lyricsCardRgb}) 0%, transparent 72%)`,
          }}
          aria-hidden="true"
        />
      )}

      {/* Clean Underline Header (doubles as drag handle when floating) */}
      <div
        onPointerDown={startHeaderDrag}
        className={`relative z-10 flex h-[54px] shrink-0 items-center justify-between border-b border-white/[0.06] px-3.5 ${
          layout.floating ? (isMoving ? 'cursor-grabbing' : 'cursor-grab') : ''
        }`}
      >
        <div className="flex min-w-0 shrink-0 items-center gap-3.5" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'now_playing'}
            onClick={() => onTabChange('now_playing')}
            className={`relative py-4 text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
              tab === 'now_playing' ? 'text-[#FCFCFC]' : 'text-[#80808a] hover:text-[#FCFCFC]'
            }`}
          >
            Now
            {tab === 'now_playing' && (
              <span
                className="absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-[#D01840]"
                aria-hidden="true"
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'queue'}
            onClick={() => onTabChange('queue')}
            className={`relative py-4 text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
              tab === 'queue' ? 'text-[#FCFCFC]' : 'text-[#80808a] hover:text-[#FCFCFC]'
            }`}
          >
            Queue
            {tab === 'queue' && (
              <span
                className="absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-[#D01840]"
                aria-hidden="true"
              />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'lyrics'}
            onClick={() => onTabChange('lyrics')}
            className={`relative py-4 text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
              tab === 'lyrics' ? 'text-[#FCFCFC]' : 'text-[#80808a] hover:text-[#FCFCFC]'
            }`}
          >
            Lyrics
            {tab === 'lyrics' && (
              <span
                className="absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-[#D01840]"
                aria-hidden="true"
              />
            )}
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-0.5 pl-2">
          <button
            type="button"
            onClick={toggleFloating}
            aria-label={layout.floating ? 'Dock panel to side' : 'Float and move panel'}
            title={layout.floating ? 'Dock back to right side' : 'Undock to move & resize freely'}
            className={`hidden rounded-full p-1.5 transition-colors md:inline-flex ${
              layout.floating
                ? 'bg-[#D01840]/20 text-[#F06078] hover:bg-[#D01840]/35'
                : 'text-[#707070] hover:bg-[#1e1e26] hover:text-[#FCFCFC]'
            }`}
          >
            {layout.floating ? (
              <PanelRight className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Move className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
          {(tab === 'lyrics' || tab === 'now_playing') && onOpenFullscreenLyrics && currentTrack && (
            <button
              type="button"
              onClick={onOpenFullscreenLyrics}
              aria-label="Open fullscreen lyrics"
              title="Fullscreen lyrics"
              className="rounded-full p-1.5 text-[#707070] transition-colors hover:bg-[#1e1e26] hover:text-[#FCFCFC]"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close side panel"
            className="rounded-full p-1.5 text-[#707070] transition-colors hover:bg-[#1e1e26] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Spotify-style Now Playing View */}
      {tab === 'now_playing' && (
        <div className="relative flex-1 overflow-y-auto px-4 py-4 pb-8">
          {!currentTrack ? (
            <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
              <p className="font-display text-[14px] font-semibold text-[#d4d4de]">Nothing playing yet</p>
              <p className="mt-1.5 max-w-[22ch] text-[12.5px] leading-relaxed text-[#7c7c8a]">
                Pick a track to view artwork, synced lyrics, and artist notes.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Playing from context label */}
              {queueContextLabel && (
                <p className="truncate font-display text-[13.5px] font-bold tracking-tight text-[#FCFCFC]">
                  {queueContextLabel}
                </p>
              )}

              {/* Large Square Cover Artwork */}
              <div className="aspect-square w-full overflow-hidden rounded-xl bg-[#111116] shadow-[0_18px_40px_-14px_rgba(0,0,0,0.85)]">
                <Artwork
                  artwork={currentTrack.artwork}
                  alt={formatDisplayTitle(currentTrack.title, currentTrack.artist)}
                  sizeClass="h-full w-full"
                  roundedClass="rounded-xl"
                />
              </div>

              {/* Track Title, Artist & Favorite Toggle */}
              <div className="flex items-start justify-between gap-3 pt-0.5">
                <div className="min-w-0 flex-1">
                  <h2 className="line-clamp-2 font-display text-[20px] leading-[1.15] font-bold tracking-tight text-[#FCFCFC]">
                    {formatDisplayTitle(currentTrack.title, currentTrack.artist)}
                  </h2>
                  <div className="mt-1 truncate text-[13.5px] font-medium text-[#A8A8B2]">
                    {onOpenArtist && !currentTrack.isLive ? (
                      <ArtistLinks artist={currentTrack.artist} onOpenArtist={onOpenArtist} />
                    ) : (
                      formatDisplayArtist(currentTrack.artist)
                    )}
                  </div>
                </div>

                <div className="mt-1 flex shrink-0 items-center gap-1.5">
                  {onShareTrack && (
                    <button
                      type="button"
                      onClick={() => onShareTrack(currentTrack)}
                      aria-label={`Share ${currentTrack.title}`}
                      title="Share song link"
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06] text-[#B8B8C0] transition-colors hover:bg-[#D01840]/20 hover:text-[#F06078]"
                    >
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {onMoreLikeThis && (
                    <button
                      type="button"
                      onClick={onMoreLikeThis}
                      aria-label="Queue more like this vibe"
                      title="More like this vibe"
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06] text-[#B8B8C0] transition-colors hover:bg-[#D01840]/20 hover:text-[#F06078]"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                  {onToggleLike && (
                    <button
                      type="button"
                      onClick={onToggleLike}
                      aria-pressed={isLiked}
                      aria-label={isLiked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
                      title={isLiked ? 'Saved to Liked Songs' : 'Add to Liked Songs'}
                      className={`flex h-7 w-7 items-center justify-center rounded-full border transition-all duration-150 ${
                        isLiked
                          ? 'border-[#D01840] bg-[#D01840] text-[#FCFCFC] hover:bg-[#F06078] hover:border-[#F06078] hover:text-[#070709]'
                          : 'border-[#80808a] text-[#B8B8C0] hover:border-[#FCFCFC] hover:text-[#FCFCFC]'
                      }`}
                    >
                      {isLiked ? (
                        <Check className="h-3.5 w-3.5 stroke-[2.75]" aria-hidden="true" />
                      ) : (
                        <Plus className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* Dynamic Dominant-Color Lyrics Preview Card */}
              <div
                className="group relative overflow-hidden rounded-xl transition-transform duration-150 hover:scale-[1.01]"
                style={{
                  background: `linear-gradient(155deg, rgba(${lyricsCardRgb}, 0.82) 0%, rgba(${lyricsCardRgb}, 0.5) 100%)`,
                }}
              >
                <button
                  type="button"
                  onClick={() => onTabChange('lyrics')}
                  aria-label="Open full synced lyrics"
                  className="block w-full p-4 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                >
                  <div className="mb-3 pr-8">
                    <span className="text-[12.5px] font-bold tracking-tight text-[#FCFCFC]">
                      Lyrics preview
                    </span>
                  </div>

                  {previewLyricsLines.length > 0 ? (
                    <div
                      className="space-y-1.5 pb-1"
                      style={{
                        WebkitMaskImage: 'linear-gradient(to bottom, #000 50%, transparent 100%)',
                        maskImage: 'linear-gradient(to bottom, #000 50%, transparent 100%)',
                      }}
                    >
                      {previewLyricsLines.map((line, i) => (
                        <p
                          key={`${line.timeSec}-${i}`}
                          className={`font-display text-[17.5px] leading-[1.28] font-bold tracking-tight ${
                            i === 0
                              ? 'text-[#FCFCFC]'
                              : i === 1
                              ? 'text-[#FCFCFC]/92'
                              : i === 2
                              ? 'text-[#FCFCFC]/68'
                              : 'text-[#FCFCFC]/45'
                          }`}
                        >
                          {line.text}
                        </p>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[13px] font-medium text-[#FCFCFC]/75">
                      Tap to check full lyrics for this track.
                    </p>
                  )}
                </button>

                {onOpenFullscreenLyrics && previewLyricsLines.length > 0 && (
                  <button
                    type="button"
                    onClick={onOpenFullscreenLyrics}
                    aria-label="Expand lyrics fullscreen"
                    className="absolute top-3.5 right-3.5 rounded-full bg-black/25 p-1.5 text-[#FCFCFC]/85 transition-colors hover:bg-black/45 hover:text-[#FCFCFC]"
                  >
                    <Maximize2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* About the Artist Card */}
              {primaryArtistName && (
                <div
                  role={onOpenArtist ? 'button' : undefined}
                  tabIndex={onOpenArtist ? 0 : undefined}
                  onClick={() => onOpenArtist?.(primaryArtistName)}
                  onKeyDown={(e) => {
                    if (onOpenArtist && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      onOpenArtist(primaryArtistName);
                    }
                  }}
                  className={`overflow-hidden rounded-xl bg-white/[0.035] transition-colors ${
                    onOpenArtist ? 'cursor-pointer hover:bg-white/[0.06]' : ''
                  }`}
                >
                  <div className="relative h-36 w-full overflow-hidden bg-[#0c0c10]">
                    {artistPhotoUrl || currentTrack.artwork.imageUrl ? (
                      <img
                        src={artistPhotoUrl || currentTrack.artwork.imageUrl}
                        alt={primaryArtistName}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover object-top"
                      />
                    ) : (
                      <div
                        className="h-full w-full"
                        style={{
                          background: `linear-gradient(135deg, rgba(${lyricsCardRgb}, 0.45) 0%, #131318 100%)`,
                        }}
                        aria-hidden="true"
                      />
                    )}
                    <div
                      className="pointer-events-none absolute inset-0"
                      style={{
                        background:
                          'linear-gradient(to bottom, rgba(7,7,9,0.68) 0%, rgba(7,7,9,0.08) 48%, rgba(19,19,24,0.96) 100%)',
                      }}
                      aria-hidden="true"
                    />
                    <span className="absolute top-3 left-3.5 text-[12.5px] font-bold tracking-tight text-[#FCFCFC]">
                      About the artist
                    </span>
                  </div>

                  <div className="space-y-1.5 px-3.5 pt-2.5 pb-3.5">
                    <p className="truncate font-display text-[15.5px] font-bold text-[#FCFCFC]">
                      {primaryArtistName}
                    </p>
                    {(artistProfile?.genre || artistProfile?.country || artistProfile?.formedYear || currentTrack.genre) && (
                      <p className="truncate text-[12px] text-[#9898a2]">
                        {[
                          artistProfile?.genre || currentTrack.genre,
                          artistProfile?.country,
                          artistProfile?.formedYear ? `Est. ${artistProfile.formedYear}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    {artistProfile?.bio && (
                      <p className="line-clamp-3 pt-1 text-[12px] leading-relaxed text-[#9898a2]">
                        {artistProfile.bio}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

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
                Instrumental or no synced lyrics
              </p>
              <p className="mt-1.5 max-w-[230px] text-[12.5px] leading-relaxed text-[#707070]">
                Time-coded LRC lyrics are not available for this track yet.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="mb-4 border-b border-white/[0.06] pb-3.5">
                <p className="truncate font-display text-[15.5px] font-semibold text-[#FCFCFC]">
                  {currentTrack.title}
                </p>
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5 truncate text-[12px] text-[#7e7e88]">
                    <span className="min-w-0 truncate">
                      {onOpenArtist && !currentTrack.isLive ? (
                        <ArtistLinks artist={currentTrack.artist} onOpenArtist={onOpenArtist} />
                      ) : (
                        currentTrack.artist
                      )}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0 font-mono tabular-nums">
                      {formatTime(currentTrack.durationSec)}
                    </span>
                  </div>
                  {onAdjustLyricsOffset && (
                    <div
                      className="flex shrink-0 items-center gap-0.5 rounded-full bg-[#16161d] px-1 py-0.5"
                      title="Nudge synced lyrics timing if early or late"
                    >
                      <button
                        type="button"
                        onClick={() => onAdjustLyricsOffset(-0.5)}
                        aria-label="Shift lyrics 0.5 seconds earlier"
                        className="rounded-full px-1.5 py-0.5 font-mono text-[10px] text-[#B8B8C0] hover:bg-[#24242d] hover:text-[#FCFCFC]"
                      >
                        −
                      </button>
                      <button
                        type="button"
                        onClick={() => onResetLyricsOffset?.()}
                        title="Click to reset timing offset"
                        className={`px-1 font-mono text-[10px] tabular-nums ${
                          Math.abs(lyricsOffsetSec) >= 0.05 ? 'text-[#F06078]' : 'text-[#707070]'
                        }`}
                      >
                        {formatLyricsOffset(lyricsOffsetSec)}
                      </button>
                      <button
                        type="button"
                        onClick={() => onAdjustLyricsOffset(0.5)}
                        aria-label="Shift lyrics 0.5 seconds later"
                        className="rounded-full px-1.5 py-0.5 font-mono text-[10px] text-[#B8B8C0] hover:bg-[#24242d] hover:text-[#FCFCFC]"
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>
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
                      className={`group flex w-full items-baseline justify-between gap-2.5 rounded-md px-1.5 py-1.5 text-left transition-all duration-200 ${
                        isActive
                          ? 'text-[#FCFCFC]'
                          : isPast
                          ? 'text-[#6c6c78] hover:text-[#B8B8C0]'
                          : 'text-[#a2a2b0] hover:text-[#FCFCFC]'
                      }`}
                    >
                      <span
                        className={`font-display leading-snug transition-all duration-200 ${
                          isActive
                            ? 'text-[18.5px] font-bold tracking-[-0.02em] text-[#FCFCFC]'
                            : 'text-[14.5px] font-medium'
                        }`}
                      >
                        {line.text}
                      </span>
                      <span
                        className={`shrink-0 font-mono text-[10.5px] tabular-nums transition-opacity ${
                          isActive
                            ? 'text-[#F06078] opacity-100'
                            : 'text-[#707070] opacity-0 group-hover:opacity-100'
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
        <div className="flex-1 overflow-y-auto px-3.5 py-3.5">
          {/* Sub-tab switch between Up Next and Recently Played */}
          <div className="mb-4 flex items-center gap-1 rounded-full bg-white/[0.045] p-1">
            <button
              type="button"
              onClick={() => setQueueSubTab('upnext')}
              className={`flex-1 rounded-full py-1.5 text-[12px] font-semibold transition-colors ${
                queueSubTab === 'upnext'
                  ? 'bg-white/[0.12] text-[#FCFCFC]'
                  : 'text-[#848492] hover:text-[#FCFCFC]'
              }`}
            >
              Up Next
            </button>
            <button
              type="button"
              onClick={() => setQueueSubTab('recent')}
              className={`flex-1 rounded-full py-1.5 text-[12px] font-semibold transition-colors ${
                queueSubTab === 'recent'
                  ? 'bg-white/[0.12] text-[#FCFCFC]'
                  : 'text-[#848492] hover:text-[#FCFCFC]'
              }`}
            >
              Recent
            </button>
          </div>

          {queueSubTab === 'upnext' && (
          <>
          {/* Now Playing */}
          {currentTrack && (
            <div className="mb-6">
              <p className="mb-2 px-1.5 text-[13.5px] font-bold text-[#FCFCFC]">Now playing</p>
              <div className="flex items-center gap-3 rounded-lg px-1.5 py-1.5">
                <Artwork
                  artwork={currentTrack.artwork}
                  alt={currentTrack.album}
                  sizeClass="w-11 h-11 shrink-0"
                  roundedClass="rounded"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold text-[#F06078]">
                    {currentTrack.title}
                  </p>
                  <div className="truncate text-[12.5px] text-[#9898a2]">
                    {onOpenArtist && !currentTrack.isLive ? (
                      <ArtistLinks artist={currentTrack.artist} onOpenArtist={onOpenArtist} />
                    ) : (
                      currentTrack.artist
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Next from: {context} */}
          <div className="mb-2 flex items-center justify-between gap-2 px-1.5">
            <p className="truncate text-[13.5px] font-bold text-[#FCFCFC]">
              {queueContextLabel ? `Next from: ${queueContextLabel}` : 'Next in queue'}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onToggleSmartShuffle}
                aria-pressed={smartShuffle}
                title={smartShuffle ? 'Shuffle is on' : 'Turn on Shuffle'}
                className={`rounded-full p-1 transition-colors ${
                  smartShuffle ? 'text-[#F06078]' : 'text-[#707070] hover:text-[#FCFCFC]'
                }`}
              >
                <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              {onSaveQueueAsPlaylist && upNext.length > 0 && (
                <button
                  type="button"
                  onClick={onSaveQueueAsPlaylist}
                  title="Save current queue as a playlist"
                  aria-label="Save current queue as a playlist"
                  className="rounded-full p-1 text-[#80808a] transition-colors hover:text-[#F06078]"
                >
                  <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
              {upNext.length > 0 && (
                <button
                  type="button"
                  onClick={onClearQueue}
                  className="text-[11.5px] font-medium text-[#80808a] transition-colors hover:text-[#F85038]"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {upNext.length === 0 ? (
            <p className="px-1.5 py-10 text-center text-[13px] text-[#7e7e88]">
              Queue is empty. Play a song, artist, or playlist to fill it up.
            </p>
          ) : (
            <div className="space-y-0.5">
              {upNext.map((track, idx) => {
                const realIndex = idx + realOffset;
                const isDragging = draggedIdx === realIndex;
                const isDropTarget = dropTargetIdx === realIndex && draggedIdx !== realIndex;
                const showContinuationHeader =
                  continuationStartIndex !== null &&
                  continuationStartIndex >= 0 &&
                  idx === continuationStartIndex;
                return (
                  <div key={`${track.id}-${idx}`}>
                    {showContinuationHeader && (
                      <div className="mt-4 mb-2 flex items-center gap-2 border-t border-white/[0.06] px-1.5 pt-3.5">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
                        <p className="truncate text-[12px] font-semibold text-[#d4d4de]">
                          {continuationLabel || 'Continuing with the same vibe'}
                        </p>
                      </div>
                    )}
                    <div
                    draggable
                    onDragStart={(e) => handleDragStart(e, realIndex)}
                    onDragOver={(e) => handleDragOver(e, realIndex)}
                    onDrop={(e) => handleDrop(e, realIndex)}
                    onDragEnd={handleDragEnd}
                    className={`group flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors ${
                      isDragging ? 'bg-[#1a1418] opacity-45' : 'hover:bg-[#17171f]'
                    } ${
                      isDropTarget ? 'border-t-2 border-[#F06078]' : 'border-t-2 border-transparent'
                    }`}
                  >
                    <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded">
                      <Artwork
                        artwork={track.artwork}
                        alt={track.album}
                        sizeClass="w-10 h-10"
                        roundedClass="rounded"
                      />
                      <button
                        type="button"
                        onClick={() => onPlayFromQueue(track)}
                        aria-label={`Play ${track.title} now`}
                        className="absolute inset-0 flex items-center justify-center bg-black/55 text-[#FCFCFC] opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                      >
                        <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onPlayFromQueue(track)}
                        className="block max-w-full cursor-pointer truncate text-left text-[13.5px] font-medium text-[#FCFCFC] transition-colors hover:text-[#F06078] hover:underline"
                      >
                        {track.title}
                      </button>
                      <div className="truncate text-[12px] text-[#80808a]">
                        {onOpenArtist && !track.isLive ? (
                          <ArtistLinks artist={track.artist} onOpenArtist={onOpenArtist} />
                        ) : (
                          track.artist
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <span
                        className="cursor-grab p-0.5 text-[#707070] active:cursor-grabbing"
                        title="Drag to reorder"
                        aria-hidden="true"
                      >
                        <GripVertical className="h-3.5 w-3.5" />
                      </span>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onMoveQueueItem(realIndex, 'up')}
                        aria-label={`Move ${track.title} up in queue`}
                        className="rounded p-1 text-[#9898a2] hover:bg-[#24242d] hover:text-[#FCFCFC] disabled:opacity-25"
                      >
                        <ArrowUp className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === upNext.length - 1}
                        onClick={() => onMoveQueueItem(realIndex, 'down')}
                        aria-label={`Move ${track.title} down in queue`}
                        className="rounded p-1 text-[#9898a2] hover:bg-[#24242d] hover:text-[#FCFCFC] disabled:opacity-25"
                      >
                        <ArrowDown className="h-3 w-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveQueueItem(realIndex)}
                        aria-label={`Remove ${track.title} from queue`}
                        className="rounded p-1 text-[#9898a2] hover:bg-[#24242d] hover:text-[#F85038]"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  </div>
                );
              })}
            </div>
          )}
          </>
          )}

          {/* Recently Played sub-view inside Queue */}
          {queueSubTab === 'recent' && (
            <div>
          {recentTracks.length === 0 ? (
            <p className="px-1.5 py-10 text-center text-[13px] text-[#7e7e88]">
              Nothing played yet. Play any track to see it here.
            </p>
          ) : (
            <div className="space-y-0.5">
              {recentTracks.map((track) => {
                const isCurrent = currentTrack?.id === track.id;
                return (
                  <div
                    key={track.id}
                    className="group relative flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left transition-colors hover:bg-[#17171f]"
                  >
                    <button
                      type="button"
                      onClick={() => (onPlayRecent ? onPlayRecent(track) : onPlayFromQueue(track))}
                      aria-label={`Play ${track.title}`}
                      className="absolute inset-0 z-0 cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                    />
                    <div className="pointer-events-none relative z-10 h-10 w-10 shrink-0 overflow-hidden rounded">
                      <Artwork
                        artwork={track.artwork}
                        alt={track.album}
                        sizeClass="w-10 h-10"
                        roundedClass="rounded"
                      />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-[#FCFCFC] opacity-0 transition-opacity group-hover:opacity-100">
                        <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      </span>
                    </div>
                    <div className="pointer-events-none relative z-10 min-w-0 flex-1">
                      <p
                        className={`truncate text-[13.5px] font-medium ${
                          isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC] group-hover:text-[#F06078]'
                        }`}
                      >
                        {track.title}
                      </p>
                      <div className="pointer-events-auto relative z-20 truncate text-[12px] text-[#80808a]">
                        {onOpenArtist && !track.isLive ? (
                          <ArtistLinks artist={track.artist} onOpenArtist={onOpenArtist} />
                        ) : (
                          track.artist
                        )}
                      </div>
                    </div>
                    <span className="pointer-events-none relative z-10 shrink-0 font-mono text-[11.5px] text-[#707070] tabular-nums">
                      {track.isLive ? 'Live' : formatTime(track.durationSec)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
            </div>
          )}
        </div>
      )}
      {/* Bottom-right corner resize grip when floating */}
      {layout.floating && (
        <div
          role="separator"
          aria-label="Resize floating panel"
          title="Drag to resize"
          onPointerDown={startCornerResize}
          className="absolute right-0 bottom-0 z-30 flex h-5 w-5 cursor-nwse-resize items-end justify-end p-1 text-[#80808a] transition-colors hover:text-[#F06078]"
        >
          <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden="true">
            <path d="M11 3L3 11M11 7L7 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </div>
      )}
    </aside>
  );
}
