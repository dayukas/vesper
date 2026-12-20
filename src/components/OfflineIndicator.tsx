import { WifiOff } from 'lucide-react';

interface OfflineIndicatorProps {
  offlineMode: boolean;
  isOnline: boolean;
  offlineTrackCount: number;
  onDisableOfflineMode?: () => void;
}

export function OfflineIndicator({
  offlineMode,
  isOnline,
  offlineTrackCount,
  onDisableOfflineMode,
}: OfflineIndicatorProps) {
  if (isOnline && !offlineMode) return null;

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F06078]/25 bg-[#1b0f14] px-4 py-1.5 text-[12px] text-[#FCFCFC]"
    >
      <div className="flex items-center gap-2">
        <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
        <span>
          {!isOnline
            ? `No internet connection — playing ${offlineTrackCount} saved offline or local track${offlineTrackCount === 1 ? '' : 's'}.`
            : `Offline Mode active — network searches paused (${offlineTrackCount} saved offline).`}
        </span>
      </div>
      {isOnline && offlineMode && onDisableOfflineMode && (
        <button
          type="button"
          onClick={onDisableOfflineMode}
          className="rounded-full bg-[#D01840] px-2.5 py-0.5 text-[11px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
        >
          Go Online
        </button>
      )}
    </div>
  );
}
