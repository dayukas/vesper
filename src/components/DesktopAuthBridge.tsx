import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  consumeGoogleRedirectCredentialForBridge,
  obtainGoogleOAuthCredentialForBridge,
  startGoogleRedirectForBridge,
} from '../services/firebaseService';
import {
  consumePendingDesktopAuthBridge,
  formatDesktopAuthError,
  formatDesktopAuthPairingCode,
  parseDesktopAuthBridgeParams,
  savePendingDesktopAuthBridge,
  type DesktopAuthBridgeContext,
} from '../utils/desktopAuth';

type BridgeStatus =
  | 'ready'
  | 'signing_in'
  | 'sending'
  | 'auto_submitting'
  | 'success'
  | 'cancelled'
  | 'invalid'
  | 'error';

interface PendingCredential {
  idToken: string | null;
  accessToken: string | null;
  displayName?: string;
}

function GoogleGlyph() {
  return (
    <svg className="h-[18px] w-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

function VesperBrandMark() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#D01840]">
        <svg className="h-[18px] w-[18px]" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M5 5.5 12 19l7-13.5"
            stroke="#FCFCFC"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <span className="font-display text-[17px] font-bold tracking-[-0.02em] text-[#FCFCFC]">
        Vesper
      </span>
    </div>
  );
}

function AuthStepIndicator({ status }: { status: BridgeStatus }) {
  const stepIndex =
    status === 'success'
      ? 3
      : status === 'sending' || status === 'auto_submitting'
        ? 2
        : status === 'signing_in'
          ? 1
          : 0;

  const steps = ['Browser verified', 'Google sign-in', 'Connected'];

  return (
    <ol className="mb-7 grid grid-cols-3 gap-2" aria-label="Sign-in progress">
      {steps.map((label, idx) => {
        const done = stepIndex > idx || (idx === 2 && status === 'success');
        const active = stepIndex === idx && status !== 'cancelled' && status !== 'invalid' && status !== 'error';
        return (
          <li key={label} className="flex flex-col gap-1.5">
            <div
              className={`h-[3px] w-full rounded-full transition-colors duration-200 ${
                done
                  ? 'bg-[#F06078]'
                  : active
                    ? 'bg-[#FCFCFC]/75'
                    : 'bg-white/[0.1]'
              }`}
              aria-hidden="true"
            />
            <span
              className={`flex items-center gap-1 text-[11.5px] leading-tight whitespace-nowrap ${
                done
                  ? 'font-medium text-[#F06078]'
                  : active
                    ? 'font-medium text-[#FCFCFC]'
                    : 'text-[#7e7e8c]'
              }`}
            >
              {done && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
              <span className="truncate">{label}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Dedicated web sign-in portal opened in the user's default system browser by the
 * Vesper Tauri v2 desktop app. Authenticates with Google on Vesper's authorized
 * HTTPS origin and auto-connects back via a one-time CSRF-protected loopback POST
 * (with automatic top-level POST form fallback when browser privacy shields block
 * background fetches to 127.0.0.1). Tokens never appear in URLs or history.
 */
export function DesktopAuthBridge() {
  const [context, setContext] = useState<DesktopAuthBridgeContext | null>(null);
  const [status, setStatus] = useState<BridgeStatus>('ready');
  const [accountName, setAccountName] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [fallbackCred, setFallbackCred] = useState<PendingCredential | null>(null);
  const [closeBlocked, setCloseBlocked] = useState(false);

  const initializedRef = useRef(false);
  const fallbackFormRef = useRef<HTMLFormElement>(null);
  const autoSubmitTriggeredRef = useRef(false);

  const pairingCode = useMemo(
    () => (context ? formatDesktopAuthPairingCode(context.state) : ''),
    [context]
  );

  const deliverCredential = useCallback(
    async (ctx: DesktopAuthBridgeContext, cred: PendingCredential) => {
      setStatus('sending');
      setAccountName(cred.displayName || '');
      setErrorMessage('');

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 4500);

      try {
        const res = await fetch(ctx.callbackUrl, {
          method: 'POST',
          mode: 'cors',
          credentials: 'omit',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            state: ctx.state,
            idToken: cred.idToken,
            accessToken: cred.accessToken,
          }),
          signal: controller.signal,
        });

        window.clearTimeout(timeoutId);

        if (!res.ok) {
          const msg =
            res.status === 403
              ? 'This sign-in link expired or was rejected. Return to Vesper and click Sign in again.'
              : 'Vesper could not accept the sign-in response. Return to Vesper and click Sign in again.';
          setFallbackCred(null);
          setErrorMessage(msg);
          setStatus('error');
          return;
        }

        // Wipe in-memory credential immediately after successful handoff
        setFallbackCred(null);
        setStatus('success');
      } catch {
        window.clearTimeout(timeoutId);
        // Browser privacy shields (e.g. Brave / Chrome Local Network Access) can block
        // background fetch() to 127.0.0.1. Automatically hand off via a top-level POST
        // form submission so Vesper still auto-connects without a second manual click,
        // while keeping OAuth tokens completely out of URLs and browser history.
        autoSubmitTriggeredRef.current = false;
        setFallbackCred(cred);
        setStatus('auto_submitting');
      }
    },
    []
  );

  // Automatically submit the top-level POST fallback once the form renders
  useEffect(() => {
    if (status !== 'auto_submitting' || !fallbackCred || !context) return;
    if (autoSubmitTriggeredRef.current) return;
    autoSubmitTriggeredRef.current = true;
    const timer = window.setTimeout(() => {
      try {
        fallbackFormRef.current?.submit();
      } catch {
        // User can still press the button manually if programmatic submit is blocked
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [context, fallbackCred, status]);

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    const fromQuery = parseDesktopAuthBridgeParams(window.location.search);
    if (fromQuery) {
      // Immediately strip handshake params from the browser URL bar/history
      try {
        window.history.replaceState({}, document.title, window.location.pathname || '/');
      } catch {
        // Ignore restricted history API errors
      }
      setContext(fromQuery);
      setStatus('ready');
      return;
    }

    const fromRedirect = consumePendingDesktopAuthBridge();
    if (!fromRedirect) {
      setStatus('invalid');
      setErrorMessage(
        'This desktop sign-in link is missing or expired. Return to Vesper Desktop and click Sign in again.'
      );
      return;
    }

    setContext(fromRedirect);
    setStatus('signing_in');

    void consumeGoogleRedirectCredentialForBridge()
      .then((cred) => {
        if (!cred) {
          setStatus('ready');
          return;
        }
        return deliverCredential(fromRedirect, cred);
      })
      .catch((err: unknown) => {
        const code =
          typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string'
            ? err.code
            : 'unknown';
        setErrorMessage(formatDesktopAuthError(code));
        setStatus('ready');
      });
  }, [deliverCredential]);

  const handleContinueWithGoogle = async () => {
    if (!context) return;
    if (Date.now() > context.expiresAt) {
      setErrorMessage('This sign-in link expired. Return to Vesper Desktop and click Sign in again.');
      setStatus('invalid');
      return;
    }

    setStatus('signing_in');
    setErrorMessage('');
    try {
      const cred = await obtainGoogleOAuthCredentialForBridge();
      await deliverCredential(context, cred);
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string'
          ? err.code
          : err instanceof Error
            ? err.message
            : 'unknown';
      if (code === 'auth/popup-blocked') {
        savePendingDesktopAuthBridge(context);
        try {
          await startGoogleRedirectForBridge();
          return;
        } catch {
          setErrorMessage(formatDesktopAuthError('auth/popup-blocked'));
          setStatus('ready');
          return;
        }
      }
      setErrorMessage(formatDesktopAuthError(code));
      setStatus('ready');
    }
  };

  const handleCancel = async () => {
    setFallbackCred(null);
    setStatus('cancelled');
    if (!context) return;
    try {
      await fetch(context.callbackUrl, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: context.state, error: 'cancelled' }),
      });
    } catch {
      // Best-effort cancellation notification
    }
  };

  const handleCloseTab = () => {
    window.close();
    window.setTimeout(() => setCloseBlocked(true), 200);
  };

  return (
    <div className="flex min-h-screen w-full flex-col items-center justify-center bg-[#070709] px-5 py-10 text-[#FCFCFC]">
      <div className="mb-7 flex w-full max-w-[460px] items-center justify-between px-1">
        <VesperBrandMark />
        <span className="text-[12.5px] text-[#8c8c9a]">Desktop Sign-In</span>
      </div>

      <main className="w-full max-w-[460px] rounded-[20px] border border-white/[0.08] bg-[#101015] p-8 shadow-2xl">
        <AuthStepIndicator status={status} />

        {(status === 'ready' || status === 'signing_in' || status === 'sending') && (
          <div>
            <h1 className="font-display text-[24px] font-bold leading-[1.2] tracking-[-0.025em] text-[#FCFCFC]">
              {status === 'sending'
                ? 'Connecting to Vesper'
                : status === 'signing_in'
                  ? 'Finish signing in'
                  : 'Connect your account'}
            </h1>
            <p className="mt-2 text-[14px] leading-relaxed text-[#a8a8b5]">
              {status === 'sending'
                ? 'Sending your Google session securely back to the Vesper desktop app.'
                : status === 'signing_in'
                  ? 'Choose your Google account in the popup window. Vesper will connect automatically right after.'
                  : 'Sign in with Google here to sync your playlists, Favorites, and settings with Vesper Desktop.'}
            </p>

            {pairingCode && (
              <div className="mt-5 flex items-center justify-between rounded-xl bg-white/[0.04] px-4 py-3">
                <div className="flex items-center gap-2 text-[12.5px] text-[#9696a4]">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#F06078]" aria-hidden="true" />
                  <span>Session code</span>
                </div>
                <span
                  data-testid="desktop-bridge-pairing-code"
                  className="font-mono text-[13.5px] font-medium tracking-[0.06em] text-[#FCFCFC] tabular-nums"
                >
                  {pairingCode}
                </span>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#F85038]/30 bg-[#F85038]/10 px-3.5 py-2.5 text-[13px] leading-snug text-[#ffaea0]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleContinueWithGoogle()}
              disabled={status !== 'ready'}
              data-testid="desktop-bridge-google-btn"
              className="mt-6 flex h-11 w-full items-center justify-center gap-2.5 rounded-full bg-[#FCFCFC] px-5 text-[14px] font-semibold text-[#070709] transition-colors duration-150 hover:bg-[#e8e8ee] disabled:cursor-wait disabled:opacity-75 whitespace-nowrap"
            >
              {status === 'ready' ? (
                <>
                  <GoogleGlyph />
                  <span>Continue with Google</span>
                </>
              ) : (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>
                    {status === 'sending' ? 'Connecting Vesper…' : 'Waiting for Google…'}
                  </span>
                </>
              )}
            </button>

            <div className="mt-6 flex items-center justify-between border-t border-white/[0.06] pt-4 text-[12px] text-[#7e7e8c]">
              <span>One-time local handoff · no tokens in URL</span>
              {status === 'ready' && (
                <button
                  type="button"
                  onClick={() => void handleCancel()}
                  className="font-medium text-[#a8a8b5] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}

        {status === 'auto_submitting' && context && fallbackCred && (
          <div className="space-y-4">
            <h1 className="font-display text-[22px] font-bold leading-tight tracking-[-0.02em] text-[#FCFCFC]">
              Finishing connection…
            </h1>
            <p className="text-[14px] leading-relaxed text-[#a8a8b5]">
              Google sign-in succeeded
              {fallbackCred.displayName ? ` as ${fallbackCred.displayName}` : ''}. Completing the
              secure handoff to Vesper Desktop now.
            </p>
            <form ref={fallbackFormRef} method="POST" action={context.callbackUrl}>
              <input type="hidden" name="state" value={context.state} />
              {fallbackCred.idToken && (
                <input type="hidden" name="idToken" value={fallbackCred.idToken} />
              )}
              {fallbackCred.accessToken && (
                <input type="hidden" name="accessToken" value={fallbackCred.accessToken} />
              )}
              <button
                type="submit"
                data-testid="desktop-bridge-post-fallback-btn"
                className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#D01840] px-5 text-[14px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap"
              >
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                <span>Open Vesper Desktop</span>
              </button>
            </form>
            <p className="text-[12px] text-[#7e7e8c]">
              If this tab doesn&apos;t redirect automatically, click the button above.
            </p>
          </div>
        )}

        {status === 'success' && (
          <div className="text-center" data-testid="desktop-bridge-success">
            <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#F06078]/35 bg-[#F06078]/12 text-[#F06078]">
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="font-display text-[22px] font-bold tracking-[-0.02em] text-[#FCFCFC]">
              You&apos;re signed in
            </h1>
            <p className="mt-2 text-[14px] leading-relaxed text-[#a8a8b5]">
              {accountName ? `Connected as ${accountName}. ` : ''}
              Vesper Desktop is bringing itself back to the front and syncing your library.
            </p>
            <button
              type="button"
              onClick={handleCloseTab}
              className="mt-6 inline-flex h-10 items-center justify-center gap-2 rounded-full bg-white/[0.08] px-5 text-[13.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.14] whitespace-nowrap"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              <span>Close this tab</span>
            </button>
            {closeBlocked && (
              <p className="mt-3 text-[12px] text-[#7e7e8c]">
                Your browser kept this tab open — you can safely close it manually.
              </p>
            )}
          </div>
        )}

        {status === 'cancelled' && (
          <div className="text-center">
            <h1 className="font-display text-[22px] font-bold tracking-[-0.02em] text-[#FCFCFC]">
              Sign-in cancelled
            </h1>
            <p className="mt-2 text-[14px] leading-relaxed text-[#a8a8b5]">
              Nothing was changed. Return to Vesper Desktop whenever you&apos;re ready to sign in.
            </p>
            <button
              type="button"
              onClick={handleCloseTab}
              className="mt-6 inline-flex h-10 items-center justify-center rounded-full bg-white/[0.08] px-5 text-[13.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.14] whitespace-nowrap"
            >
              Close this tab
            </button>
          </div>
        )}

        {(status === 'invalid' || status === 'error') && (
          <div className="space-y-4">
            <h1 className="font-display text-[22px] font-bold tracking-[-0.02em] text-[#FCFCFC]">
              Link expired or invalid
            </h1>
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-[#F85038]/30 bg-[#F85038]/10 px-3.5 py-3 text-[13px] leading-relaxed text-[#ffaea0]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
            <p className="text-[13px] text-[#8c8c9a]">
              Switch back to Vesper Desktop and click <strong className="text-[#FCFCFC]">Sign in</strong> to
              generate a fresh sign-in link.
            </p>
          </div>
        )}
      </main>

      <p className="mt-6 max-w-[460px] text-center text-[12px] text-[#686876]">
        Verify the session code above matches Vesper Desktop before continuing.
      </p>
    </div>
  );
}
