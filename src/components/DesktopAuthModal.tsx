import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  formatDesktopAuthCountdown,
  type DesktopAuthSessionInfo,
} from '../utils/desktopAuth';

export type DesktopAuthModalPhase =
  | 'opening'
  | 'waiting'
  | 'connecting'
  | 'success'
  | 'error';

interface DesktopAuthModalProps {
  open: boolean;
  phase: DesktopAuthModalPhase;
  session: DesktopAuthSessionInfo | null;
  connectedName?: string;
  errorMessage?: string;
  onReopenBrowser: () => void;
  onCopyLink: () => Promise<boolean>;
  onCancel: () => void;
  onRetry: () => void;
  onDismiss: () => void;
}

/**
 * In-app waiting modal for Tauri desktop browser sign-in (matching Spotify, Discord,
 * and VS Code desktop auth UX). Prevents the stuck spinning "Sign in" button by always
 * offering clear progress, a matching pairing code, Reopen browser, Copy link, and Cancel.
 */
export function DesktopAuthModal({
  open,
  phase,
  session,
  connectedName,
  errorMessage,
  onReopenBrowser,
  onCopyLink,
  onCancel,
  onRetry,
  onDismiss,
}: DesktopAuthModalProps) {
  const [secondsLeft, setSecondsLeft] = useState(180);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !session || (phase !== 'waiting' && phase !== 'opening')) {
      return;
    }
    const update = () => {
      const remaining = Math.ceil((session.expiresAt - Date.now()) / 1000);
      setSecondsLeft(Math.max(0, remaining));
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [open, phase, session]);

  useEffect(() => {
    if (!open) {
      setCopied(false);
    }
  }, [open]);

  if (!open) return null;

  const isActiveWait = phase === 'opening' || phase === 'waiting' || phase === 'connecting';

  const handleCopy = async () => {
    const ok = await onCopyLink();
    if (!ok) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/72 px-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="desktop-auth-modal-title"
      data-testid="desktop-auth-modal"
    >
      <div className="w-full max-w-[430px] rounded-[20px] border border-white/[0.08] bg-[#101015] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#D01840]/18 text-[#F06078]">
              {phase === 'success' ? (
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              ) : phase === 'error' ? (
                <AlertCircle className="h-5 w-5 text-[#F85038]" aria-hidden="true" />
              ) : (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              )}
            </div>
            <div>
              <h2
                id="desktop-auth-modal-title"
                className="font-display text-[17px] font-bold leading-tight tracking-[-0.02em] text-[#FCFCFC]"
              >
                {phase === 'success'
                  ? 'Connected to Google'
                  : phase === 'error'
                    ? 'Sign-in interrupted'
                    : phase === 'connecting'
                      ? 'Connecting your account'
                      : 'Sign in with your browser'}
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[#8c8c9a]">
                {phase === 'success'
                  ? 'Your Vesper library will sync automatically'
                  : phase === 'error'
                    ? 'You can start a fresh link anytime'
                    : 'Waiting for Google sign-in confirmation'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={isActiveWait ? onCancel : onDismiss}
            aria-label={isActiveWait ? 'Cancel sign-in' : 'Close dialog'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#8c8c9a] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5">
          {isActiveWait && (
            <div className="space-y-4">
              <p className="text-[13.5px] leading-relaxed text-[#a8a8b5]">
                {phase === 'opening'
                  ? 'Launching your default browser to Vesper’s sign-in page…'
                  : phase === 'connecting'
                    ? 'Finishing sign-in inside Vesper Desktop. Just a moment.'
                    : 'Complete Google sign-in in the browser tab we opened. This window will close and connect automatically.'}
              </p>

              {session?.pairingCode && (
                <div className="flex items-center justify-between rounded-xl bg-white/[0.04] px-4 py-3">
                  <div className="flex items-center gap-2 text-[12.5px] text-[#9696a4]">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-[#F06078]" aria-hidden="true" />
                    <span>Session code</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      data-testid="desktop-auth-modal-code"
                      className="font-mono text-[13.5px] font-medium tracking-[0.06em] text-[#FCFCFC] tabular-nums"
                    >
                      {session.pairingCode}
                    </span>
                    <span className="font-mono text-[12px] text-[#7e7e8c] tabular-nums">
                      {formatDesktopAuthCountdown(secondsLeft)}
                    </span>
                  </div>
                </div>
              )}

              {session && (phase === 'waiting' || phase === 'opening') && (
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={onReopenBrowser}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-[#FCFCFC] px-4 text-[13px] font-semibold text-[#070709] transition-colors hover:bg-[#e6e6ec] whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Open browser</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.04] px-4 text-[13px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.09] whitespace-nowrap"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Copy link</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between border-t border-white/[0.06] pt-3.5 text-[12px] text-[#7e7e8c]">
                <span>No tokens shared in URLs</span>
                <button
                  type="button"
                  onClick={onCancel}
                  data-testid="desktop-auth-cancel-btn"
                  className="font-medium text-[#a8a8b5] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
                >
                  Cancel sign-in
                </button>
              </div>
            </div>
          )}

          {phase === 'success' && (
            <p className="text-[14px] leading-relaxed text-[#a8a8b5]">
              {connectedName
                ? `Welcome back, ${connectedName}. Your playlists and settings are now connected.`
                : 'Your Google account is connected and ready to sync.'}
            </p>
          )}

          {phase === 'error' && (
            <div className="space-y-4">
              <p className="text-[13.5px] leading-relaxed text-[#ffaea0]">
                {errorMessage || 'Could not complete browser sign-in. Please try again.'}
              </p>
              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={onDismiss}
                  className="inline-flex h-10 items-center justify-center rounded-full bg-white/[0.06] px-4 text-[13px] font-medium text-[#d0d0d8] transition-colors hover:bg-white/[0.11] whitespace-nowrap"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={onRetry}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-[#D01840] px-4.5 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Try again</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
