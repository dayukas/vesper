import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, ExternalLink, Loader2, LogIn } from 'lucide-react';
import {
  consumeGoogleRedirectCredentialForBridge,
  obtainGoogleOAuthCredentialForBridge,
  startGoogleRedirectForBridge,
} from '../services/firebaseService';
import {
  consumePendingDesktopAuthBridge,
  formatDesktopAuthError,
  parseDesktopAuthBridgeParams,
  savePendingDesktopAuthBridge,
  type DesktopAuthBridgeContext,
} from '../utils/desktopAuth';

type BridgeStatus =
  | 'ready'
  | 'signing_in'
  | 'sending'
  | 'success'
  | 'fallback'
  | 'cancelled'
  | 'invalid'
  | 'error';

interface PendingCredential {
  idToken: string | null;
  accessToken: string | null;
  displayName?: string;
}

/**
 * Lightweight web sign-in bridge opened in the user's default system browser by the
 * Vesper Tauri v2 desktop app. Signs in with Google on Vesper's authorized HTTPS origin
 * and posts the OAuth credential strictly via one-time loopback POST (never in URLs).
 */
export function DesktopAuthBridge() {
  const [context, setContext] = useState<DesktopAuthBridgeContext | null>(null);
  const [status, setStatus] = useState<BridgeStatus>('ready');
  const [accountName, setAccountName] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [fallbackCred, setFallbackCred] = useState<PendingCredential | null>(null);
  const initializedRef = useRef(false);
  const formSubmittedRef = useRef(false);

  const deliverCredential = async (
    ctx: DesktopAuthBridgeContext,
    cred: PendingCredential
  ) => {
    setStatus('sending');
    setAccountName(cred.displayName || '');
    setErrorMessage('');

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
      });

      if (!res.ok) {
        const msg =
          res.status === 403
            ? 'This sign-in link expired or was rejected. Click Sign in again in Vesper.'
            : 'Vesper could not accept the sign-in response. Click Sign in again in Vesper.';
        setFallbackCred(null);
        setErrorMessage(msg);
        setStatus('error');
        return;
      }

      // Wipe in-memory credential immediately after successful handoff
      setFallbackCred(null);
      setStatus('success');
    } catch {
      // Aggressive browser shields (e.g. Brave / strict privacy extensions) can block
      // cross-origin fetch to 127.0.0.1. Fall back to a top-level POST form submit,
      // which still keeps tokens completely out of the URL and browser history.
      setFallbackCred(cred);
      setStatus('fallback');
    }
  };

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
        'This desktop sign-in link is missing or expired. Return to Vesper and click Sign in again.'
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
        setStatus('error');
      });
  }, []);

  const handleContinueWithGoogle = async () => {
    if (!context) return;
    if (Date.now() > context.expiresAt) {
      setErrorMessage('This sign-in request expired. Return to Vesper and click Sign in again.');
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
          setErrorMessage('Could not redirect to Google sign-in. Allow popups and try again.');
          setStatus('error');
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

  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-[#070709] px-5 py-10 text-[#FCFCFC]">
      <div className="w-full max-w-[420px] rounded-2xl border border-[#222229] bg-[#101015] p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#F06078]/35 bg-[#D01840]/20 text-[18px] font-bold tracking-tight text-[#F06078]">
            V
          </div>
          <div>
            <h1 className="font-display text-[19px] font-bold leading-tight tracking-[-0.02em] text-[#FCFCFC]">
              Vesper Desktop Sign-In
            </h1>
            <p className="text-[12.5px] text-[#9696a4]">
              Connect your Google account safely
            </p>
          </div>
        </div>

        {(status === 'ready' || status === 'signing_in' || status === 'sending') && (
          <div className="space-y-5">
            <p className="text-[13.5px] leading-relaxed text-[#b4b4c0]">
              Sign in with Google here in your browser, then we&apos;ll send your session securely
              straight back to the Vesper desktop app.
            </p>

            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[#F85038]/35 bg-[#F85038]/10 px-3.5 py-2.5 text-[12.5px] text-[#ffaea0]"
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
              className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#D01840] px-5 text-[13.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-60"
            >
              {status === 'ready' ? (
                <>
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>Continue with Google</span>
                </>
              ) : (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>
                    {status === 'sending' ? 'Returning to Vesper…' : 'Completing Google sign-in…'}
                  </span>
                </>
              )}
            </button>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11.5px] text-[#787886]">
                One-time local handoff · no tokens in URL
              </span>
              {status === 'ready' && (
                <button
                  type="button"
                  onClick={() => void handleCancel()}
                  className="text-[12px] font-medium text-[#9696a4] transition-colors hover:text-[#FCFCFC]"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}

        {status === 'fallback' && context && fallbackCred && (
          <div className="space-y-4">
            <p className="text-[13.5px] leading-relaxed text-[#b4b4c0]">
              Google sign-in succeeded
              {fallbackCred.displayName ? ` as ${fallbackCred.displayName}` : ''}. Click below to
              finish sending your sign-in to Vesper Desktop.
            </p>
            <form
              method="POST"
              action={context.callbackUrl}
              onSubmit={() => {
                if (formSubmittedRef.current) return;
                formSubmittedRef.current = true;
              }}
            >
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
                className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#D01840] px-5 text-[13.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                <span>Send sign-in to Vesper</span>
              </button>
            </form>
            <p className="text-[11.5px] text-[#787886]">
              Your browser blocked background local requests, so this submits securely via POST to
              your local Vesper app.
            </p>
          </div>
        )}

        {status === 'success' && (
          <div className="space-y-3 text-center" data-testid="desktop-bridge-success">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F06078]/15 text-[#F06078]">
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="font-display text-[17px] font-semibold text-[#FCFCFC]">
              You&apos;re signed in
            </h2>
            <p className="text-[13.5px] leading-relaxed text-[#a2a2b0]">
              {accountName ? `Connected as ${accountName}. ` : ''}
              Vesper Desktop is bringing itself back to the front — you can safely close this tab.
            </p>
          </div>
        )}

        {status === 'cancelled' && (
          <div className="space-y-3 text-center">
            <h2 className="font-display text-[17px] font-semibold text-[#FCFCFC]">
              Sign-in cancelled
            </h2>
            <p className="text-[13.5px] leading-relaxed text-[#a2a2b0]">
              You can close this tab and return to the Vesper desktop app.
            </p>
          </div>
        )}

        {(status === 'invalid' || status === 'error') && (
          <div className="space-y-4">
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-[#F85038]/35 bg-[#F85038]/10 px-3.5 py-3 text-[13px] leading-relaxed text-[#ffaea0]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
            <p className="text-[12.5px] text-[#8d8d9b]">
              Close this tab, switch back to Vesper Desktop, and click Sign in to start a fresh
              session.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
