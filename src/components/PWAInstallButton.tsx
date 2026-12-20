import { useState } from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="Install Vesper as an app"
        className={
          compact
            ? 'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-[#F06078]/35 bg-[#1c1318] px-3 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#D01840] whitespace-nowrap'
            : 'inline-flex h-9 items-center gap-2 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap'
        }
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span className={compact ? 'hidden xl:inline' : ''}>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#1e1e24] px-3 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#282830] whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
          <span className={compact ? 'hidden xl:inline' : ''}>Install iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl border border-[#28282C] bg-[#0e0e13] p-5 shadow-2xl">
              <h3 className="font-display text-[16px] font-bold text-[#FCFCFC]">
                Install Vesper on iPhone / iPad
              </h3>
              <p className="mt-2.5 text-[13px] leading-relaxed text-[#B8B8C0]">
                1. Tap the <strong className="text-[#FCFCFC]">Share</strong> button in Safari&apos;s toolbar.
                <br />
                2. Scroll down and tap <strong className="text-[#FCFCFC]">Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-full bg-[#242428] py-2 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#D01840]"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
