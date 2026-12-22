import { ArrowDownToLine, Loader2, X } from 'lucide-react';
import {
  formatUpdateNotesPreview,
  type DesktopUpdateState,
} from '../utils/desktopUpdater';

interface UpdatePromptProps {
  state: DesktopUpdateState;
  dismissedVersion: string | null;
  onInstall: () => void;
  onDismiss: (version: string) => void;
}

export function UpdatePrompt({
  state,
  dismissedVersion,
  onInstall,
  onDismiss,
}: UpdatePromptProps) {
  const update = state.availableUpdate;
  if (!update) return null;

  const isBusy = state.status === 'downloading' || state.status === 'installing';
  const showBanner =
    isBusy ||
    (state.status === 'available' && dismissedVersion !== update.version);

  if (!showBanner) return null;

  const notes = formatUpdateNotesPreview(update.body, 110);
  const progressPct = state.progressPct;

  return (
    <aside
      role="status"
      aria-live="polite"
      aria-label="Desktop update available"
      className="fixed right-5 bottom-[96px] z-40 w-[min(320px,calc(100vw-2.5rem))] overflow-hidden rounded-2xl border border-[#2d2028] bg-[#131217]/95 p-3.5 text-[#FCFCFC] shadow-2xl backdrop-blur-xl"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#D01840]/18 text-[#F06078]">
          {isBusy ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-[13px] font-semibold tracking-tight text-[#FCFCFC]">
              {state.status === 'installing'
                ? 'Installing update…'
                : state.status === 'downloading'
                  ? `Downloading v${update.version}${progressPct !== null ? ` · ${progressPct}%` : '…'}`
                  : `Update available · v${update.version}`}
            </p>
            {!isBusy && (
              <button
                type="button"
                aria-label="Dismiss update notification"
                onClick={() => onDismiss(update.version)}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#707078] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {!isBusy && notes && (
            <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-[#9898A2]">
              {notes}
            </p>
          )}

          {isBusy ? (
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#D01840] to-[#F06078] transition-[width] duration-200"
                style={{ width: `${state.status === 'installing' ? 100 : (progressPct ?? 30)}%` }}
              />
            </div>
          ) : (
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                onClick={onInstall}
                className="inline-flex h-7.5 items-center gap-1.5 rounded-full bg-[#D01840] px-3.5 text-[11.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e11d48]"
              >
                <span>Update &amp; Restart</span>
              </button>
              <button
                type="button"
                onClick={() => onDismiss(update.version)}
                className="inline-flex h-7.5 items-center rounded-full px-2.5 text-[11.5px] font-medium text-[#9898A2] transition-colors hover:text-[#FCFCFC]"
              >
                Later
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
