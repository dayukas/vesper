import { useEffect, useState } from 'react';
import { GripVertical, Heart, Download, ListPlus, Music2 } from 'lucide-react';
import {
  subscribePointerDragState,
  type ActivePointerDragState,
} from '../utils/pointerDrag';

export function DragGhost() {
  const [drag, setDrag] = useState<ActivePointerDragState | null>(null);
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);

  useEffect(() => subscribePointerDragState(setDrag), []);

  if (!drag) return null;

  const { payload, clientX, clientY, target } = drag;
  const showImage = Boolean(payload.imageUrl && payload.imageUrl !== failedImageUrl);
  const isAssign = payload.kind === 'track' && target?.action === 'assign';
  const assignHint = isAssign
    ? target?.key === 'liked'
      ? 'Add to Liked Songs'
      : target?.key === 'offline'
      ? 'Save offline'
      : 'Add to playlist'
    : null;

  const left = Math.min(window.innerWidth - 240, Math.max(12, clientX + 14));
  const top = Math.min(window.innerHeight - 64, Math.max(12, clientY - 22));

  return (
    <div
      aria-hidden="true"
      style={{ transform: `translate3d(${left}px, ${top}px, 0)` }}
      className="pointer-events-none fixed top-0 left-0 z-[200] flex max-w-[230px] items-center gap-2.5 rounded-xl border border-white/[0.16] bg-[#14141d]/95 px-3 py-2 text-[#FCFCFC] shadow-[0_18px_44px_-8px_rgba(0,0,0,0.92)] backdrop-blur-md"
    >
      {showImage ? (
        <img
          src={payload.imageUrl}
          alt=""
          onError={() => setFailedImageUrl(payload.imageUrl ?? null)}
          className="h-7 w-7 shrink-0 rounded-md object-cover"
          draggable={false}
        />
      ) : (
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/[0.08] text-[#F06078]">
          {isAssign && target?.key === 'liked' ? (
            <Heart className="h-3.5 w-3.5 fill-current" />
          ) : isAssign && target?.key === 'offline' ? (
            <Download className="h-3.5 w-3.5 text-[#5eead4]" />
          ) : isAssign ? (
            <ListPlus className="h-3.5 w-3.5" />
          ) : payload.kind === 'library-item' ? (
            <GripVertical className="h-3.5 w-3.5" />
          ) : (
            <Music2 className="h-3.5 w-3.5" />
          )}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12.5px] font-semibold leading-tight text-[#FCFCFC]">
          {payload.label}
        </p>
        {(assignHint || payload.sublabel) && (
          <p
            className={`mt-0.5 truncate text-[11px] leading-tight ${
              isAssign ? 'font-medium text-[#F06078]' : 'text-[#9696a6]'
            }`}
          >
            {assignHint || payload.sublabel}
          </p>
        )}
      </div>
    </div>
  );
}
