import { ArrowDown, ArrowUp, EyeOff, GripVertical, Plus } from 'lucide-react';
import {
  moveHomeShelf,
  reorderHomeShelf,
  toggleHomeShelf,
  type ArtworkStylePreset,
  type ContentWidthPreset,
  type CornerRadiusPreset,
  type HomeShelfColumnsPreset,
  type HomeShelfConfig,
  type HomeShelfId,
} from '../utils/customization';

const SHORT_SHELF_LABELS: Record<HomeShelfId, string> = {
  spotlight: 'Spotlight',
  recent: 'Recent',
  madeFor: 'Made For You',
  community: 'Community',
  topMixes: 'Top Mixes',
  stations: 'Stations',
  moreLike: 'More Like',
  trending: 'Trending',
  moods: 'Moods',
  artists: 'Artists',
};

const WIDTH_LABELS: Record<ContentWidthPreset, string> = {
  narrow: 'Narrow',
  standard: 'Standard',
  wide: 'Wide',
  full: 'Full',
};

function getArtRadiusClass(style: ArtworkStylePreset): string {
  if (style === 'square') return 'rounded-[2px]';
  if (style === 'soft') return 'rounded-md';
  return 'rounded-[4px]';
}

function getCardRadiusClass(radius: CornerRadiusPreset): string {
  if (radius === 'sharp') return 'rounded-[3px]';
  if (radius === 'soft') return 'rounded-lg';
  if (radius === 'pill') return 'rounded-xl';
  return 'rounded-md';
}

function getGridCount(cols: HomeShelfColumnsPreset): number {
  if (cols === '3') return 3;
  if (cols === '4') return 4;
  if (cols === '6') return 6;
  return 5;
}

function ShelfSilhouette({
  id,
  accentHex,
  columns,
  artRadiusClass,
  cardRadiusClass,
}: {
  id: HomeShelfId;
  accentHex: string;
  columns: HomeShelfColumnsPreset;
  artRadiusClass: string;
  cardRadiusClass: string;
}) {
  const count = getGridCount(columns);

  if (id === 'spotlight') {
    return (
      <div
        className={`relative flex h-11 items-center gap-2.5 overflow-hidden border border-white/[0.08] px-2.5 ${cardRadiusClass}`}
        style={{
          background: `linear-gradient(105deg, ${accentHex}2a 0%, rgba(255,255,255,0.03) 62%, rgba(255,255,255,0.02) 100%)`,
        }}
        aria-hidden="true"
      >
        <div
          className={`h-7 w-7 shrink-0 border border-white/[0.12] ${artRadiusClass}`}
          style={{
            background: `linear-gradient(135deg, ${accentHex}88, rgba(255,255,255,0.12))`,
          }}
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="h-1.5 w-20 rounded-full bg-white/[0.45]" />
          <div className="h-1 w-28 max-w-[75%] rounded-full bg-white/[0.18]" />
        </div>
        <div
          className="h-5 w-5 shrink-0 rounded-full"
          style={{ backgroundColor: accentHex }}
        />
      </div>
    );
  }

  if (id === 'recent') {
    return (
      <div className="grid grid-cols-3 gap-1" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div
            key={idx}
            className="flex h-4.5 items-center gap-1.5 overflow-hidden rounded-[4px] bg-white/[0.05] pr-1.5"
          >
            <span
              className="h-full w-4 shrink-0"
              style={{
                background:
                  idx === 0
                    ? `linear-gradient(135deg, ${accentHex}66, ${accentHex}22)`
                    : `rgba(255,255,255,${0.08 + (idx % 3) * 0.03})`,
              }}
            />
            <span className="h-1 flex-1 rounded-full bg-white/[0.22]" />
          </div>
        ))}
      </div>
    );
  }

  if (id === 'trending') {
    return (
      <div className="space-y-1" aria-hidden="true">
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="flex h-3.5 items-center gap-2 rounded-[3px] bg-white/[0.03] px-1.5"
          >
            <span className="w-2 text-[8px] font-mono text-white/35 tabular-nums">
              {idx + 1}
            </span>
            <span className={`h-2.5 w-2.5 shrink-0 bg-white/[0.16] ${artRadiusClass}`} />
            <span className="h-1 w-16 rounded-full bg-white/[0.28]" />
            <span className="h-1 w-10 rounded-full bg-white/[0.12]" />
            <span className="ml-auto h-1 w-5 rounded-full bg-white/[0.14]" />
          </div>
        ))}
      </div>
    );
  }

  if (id === 'moods') {
    return (
      <div className="space-y-1.5" aria-hidden="true">
        <div className="flex items-center gap-1">
          {['w-8', 'w-10', 'w-7', 'w-9', 'w-8'].map((w, idx) => (
            <span
              key={idx}
              className={`h-2.5 rounded-full ${w}`}
              style={{
                backgroundColor: idx === 0 ? `${accentHex}55` : 'rgba(255,255,255,0.08)',
              }}
            />
          ))}
        </div>
        <div
          className="grid gap-1.5"
          style={{ gridTemplateColumns: `repeat(${Math.min(count, 5)}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: Math.min(count, 5) }).map((_, idx) => (
            <div key={idx} className="space-y-1">
              <div className={`h-5 w-full bg-white/[0.055] ${artRadiusClass}`} />
              <div className="h-1 w-3/4 rounded-full bg-white/[0.18]" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (id === 'artists') {
    return (
      <div
        className="grid gap-1.5"
        style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
        aria-hidden="true"
      >
        {Array.from({ length: count }).map((_, idx) => (
          <div key={idx} className="flex flex-col items-center gap-1">
            <div
              className="h-6.5 w-6.5 rounded-full border border-white/[0.09]"
              style={{
                background:
                  idx === 1
                    ? `radial-gradient(circle at 30% 30%, ${accentHex}55, rgba(255,255,255,0.06))`
                    : 'rgba(255,255,255,0.08)',
              }}
            />
            <div className="h-1 w-3/4 rounded-full bg-white/[0.18]" />
          </div>
        ))}
      </div>
    );
  }

  // Standard card shelves: madeFor, community, topMixes, stations, moreLike
  const cardTint =
    id === 'madeFor'
      ? `${accentHex}2e`
      : id === 'community'
      ? 'rgba(130, 175, 255, 0.14)'
      : id === 'topMixes'
      ? 'rgba(190, 140, 255, 0.12)'
      : 'rgba(255, 255, 255, 0.08)';

  return (
    <div
      className="grid gap-1.5"
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
      aria-hidden="true"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="min-w-0 space-y-1">
          <div
            className={`aspect-[5/3.3] w-full border border-white/[0.06] ${artRadiusClass}`}
            style={{
              background:
                idx === 0
                  ? `linear-gradient(145deg, ${cardTint}, rgba(255,255,255,0.04))`
                  : `rgba(255,255,255,${0.055 + (idx % 3) * 0.015})`,
            }}
          />
          <div className="h-1 w-4/5 rounded-full bg-white/[0.22]" />
        </div>
      ))}
    </div>
  );
}

interface HomeCanvasPreviewProps {
  shelves: HomeShelfConfig[];
  maxContentWidth: ContentWidthPreset;
  homeShelfColumns: HomeShelfColumnsPreset;
  cornerRadius: CornerRadiusPreset;
  artworkStyle: ArtworkStylePreset;
  accentHex: string;
  selected: boolean;
  showSidebar: boolean;
  topBarPosition: 'above' | 'below' | 'hidden';
  draggingShelfId: HomeShelfId | null;
  hoverShelfId: HomeShelfId | null;
  onSelectCanvas: () => void;
  onRestoreSidebar: () => void;
  onRestoreTopBar: () => void;
  onDraggingShelfChange: (id: HomeShelfId | null) => void;
  onHoverShelfChange: (id: HomeShelfId | null) => void;
  onUpdateShelves: (next: HomeShelfConfig[]) => void;
}

export function HomeCanvasPreview({
  shelves,
  maxContentWidth,
  homeShelfColumns,
  cornerRadius,
  artworkStyle,
  accentHex,
  selected,
  showSidebar,
  topBarPosition,
  draggingShelfId,
  hoverShelfId,
  onSelectCanvas,
  onRestoreSidebar,
  onRestoreTopBar,
  onDraggingShelfChange,
  onHoverShelfChange,
  onUpdateShelves,
}: HomeCanvasPreviewProps) {
  const visibleShelves = shelves.filter((s) => s.visible);
  const hiddenShelves = shelves.filter((s) => !s.visible);
  const artRadiusClass = getArtRadiusClass(artworkStyle);
  const cardRadiusClass = getCardRadiusClass(cornerRadius);

  const canvasWidthClass =
    maxContentWidth === 'narrow'
      ? 'mx-auto w-full max-w-[76%]'
      : maxContentWidth === 'standard'
      ? 'mx-auto w-full max-w-[89%]'
      : maxContentWidth === 'wide'
      ? 'mx-auto w-full max-w-[96%]'
      : 'w-full';

  return (
    <div
      role="button"
      tabIndex={0}
      data-testid="blueprint-region-canvas"
      onClick={onSelectCanvas}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelectCanvas();
        }
      }}
      className={`flex min-w-0 flex-1 flex-col border p-2.5 text-left transition-colors ${cardRadiusClass} ${
        selected
          ? 'border-[#F06078]/65 bg-white/[0.03]'
          : 'border-white/[0.08] bg-white/[0.015] hover:border-white/[0.18]'
      }`}
    >
      {/* Header row — clean unboxed metadata */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11.5px] font-semibold text-[#ececf4]">Home Canvas</span>
          <span className="text-[11px] text-[#8d8d9d] tabular-nums">
            {WIDTH_LABELS[maxContentWidth]} ·{' '}
            {homeShelfColumns === 'auto' ? 'Auto' : `${homeShelfColumns} cols`} ·{' '}
            {visibleShelves.length}/{shelves.length} shown
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {!showSidebar && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRestoreSidebar();
              }}
              className="cursor-pointer rounded-md bg-white/[0.09] px-2 py-0.5 text-[10.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.16]"
            >
              + Sidebar
            </button>
          )}
          {topBarPosition === 'hidden' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRestoreTopBar();
              }}
              className="cursor-pointer rounded-md bg-white/[0.09] px-2 py-0.5 text-[10.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.16]"
            >
              + Top Bar
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Miniature Home Screen Stack */}
      <div
        className={`max-h-[304px] overflow-y-auto pr-1 transition-all duration-150 ${canvasWidthClass}`}
      >
        {visibleShelves.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-white/[0.12] px-4 py-8 text-center">
            <p className="text-[12px] font-medium text-[#d4d4e0]">All Home sections are hidden</p>
            <p className="mt-0.5 text-[11px] text-[#8a8a9a]">
              Restore a section below to populate your Home screen.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {visibleShelves.map((shelf, visibleIdx) => {
              const isDragging = draggingShelfId === shelf.id;
              const isDropTarget = hoverShelfId === shelf.id && draggingShelfId !== shelf.id;
              const label = SHORT_SHELF_LABELS[shelf.id];
              return (
                <div
                  key={shelf.id}
                  draggable
                  data-testid={`blueprint-shelf-${shelf.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectCanvas();
                  }}
                  onDragStart={(e) => {
                    e.stopPropagation();
                    onDraggingShelfChange(shelf.id);
                    onSelectCanvas();
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', `shelf:${shelf.id}`);
                  }}
                  onDragOver={(e) => {
                    if (!draggingShelfId) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onHoverShelfChange(shelf.id);
                  }}
                  onDragLeave={() => {
                    if (hoverShelfId === shelf.id) onHoverShelfChange(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (draggingShelfId && draggingShelfId !== shelf.id) {
                      onUpdateShelves(reorderHomeShelf(shelves, draggingShelfId, shelf.id));
                    }
                    onDraggingShelfChange(null);
                    onHoverShelfChange(null);
                  }}
                  onDragEnd={() => {
                    onDraggingShelfChange(null);
                    onHoverShelfChange(null);
                  }}
                  className={`group relative cursor-grab rounded-lg px-2 py-1.5 transition-colors active:cursor-grabbing ${
                    isDragging
                      ? 'bg-white/[0.06] opacity-40'
                      : isDropTarget
                      ? 'bg-[#D01840]/14 ring-1 ring-inset ring-[#F06078]/70'
                      : 'bg-white/[0.02] hover:bg-white/[0.045]'
                  }`}
                >
                  {/* Shelf mini header with subtle hover actions */}
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1">
                      <GripVertical
                        className="h-3 w-3 shrink-0 text-[#686878] transition-colors group-hover:text-[#c8c8d6]"
                        aria-hidden="true"
                      />
                      <span className="truncate text-[10.5px] font-medium text-[#c4c4d2] group-hover:text-[#FCFCFC]">
                        {label}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5 opacity-75 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                      <button
                        type="button"
                        disabled={visibleIdx === 0}
                        aria-label={`Move ${label} up`}
                        title={`Move ${label} up`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectCanvas();
                          onUpdateShelves(moveHomeShelf(shelves, shelf.id, 'up'));
                        }}
                        className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[#9696a4] hover:bg-white/[0.1] hover:text-[#FCFCFC] disabled:cursor-not-allowed disabled:opacity-25"
                      >
                        <ArrowUp className="h-2.5 w-2.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={visibleIdx === visibleShelves.length - 1}
                        aria-label={`Move ${label} down`}
                        title={`Move ${label} down`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectCanvas();
                          onUpdateShelves(moveHomeShelf(shelves, shelf.id, 'down'));
                        }}
                        className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[#9696a4] hover:bg-white/[0.1] hover:text-[#FCFCFC] disabled:cursor-not-allowed disabled:opacity-25"
                      >
                        <ArrowDown className="h-2.5 w-2.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        data-testid={`blueprint-shelf-hide-${shelf.id}`}
                        aria-label={`Hide ${label}`}
                        title={`Hide ${label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectCanvas();
                          onUpdateShelves(toggleHomeShelf(shelves, shelf.id));
                        }}
                        className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[#9696a4] hover:bg-white/[0.1] hover:text-[#FCFCFC]"
                      >
                        <EyeOff className="h-2.5 w-2.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <ShelfSilhouette
                    id={shelf.id}
                    accentHex={accentHex}
                    columns={homeShelfColumns}
                    artRadiusClass={artRadiusClass}
                    cardRadiusClass={cardRadiusClass}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Clean Hidden Sections Tray */}
      {hiddenShelves.length > 0 && (
        <div
          className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2"
          data-testid="blueprint-hidden-shelves"
        >
          <span className="text-[10.5px] font-medium text-[#8a8a9a]">Hidden:</span>
          {hiddenShelves.map((shelf) => (
            <button
              key={shelf.id}
              type="button"
              data-testid={`blueprint-shelf-${shelf.id}`}
              onClick={(e) => {
                e.stopPropagation();
                onSelectCanvas();
                onUpdateShelves(toggleHomeShelf(shelves, shelf.id));
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-white/[0.05] px-2 py-0.5 text-[10.5px] font-medium text-[#b8b8c8] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC]"
            >
              <Plus className="h-2.5 w-2.5" aria-hidden="true" />
              <span>{SHORT_SHELF_LABELS[shelf.id]}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
