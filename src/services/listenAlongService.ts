import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import type { Track } from '../types/music';
import type { CloudUserInfo } from '../utils/cloudSync';
import {
  buildListenSessionHostPayload,
  generateListenSessionId,
  LISTEN_SESSION_COLLECTION,
  LISTEN_SESSION_MAX_LISTENERS,
  normalizeListenSessionId,
  sanitizeIncomingListenSession,
  trackToListenSessionTrack,
  type ListenSessionDoc,
} from '../utils/listenAlong';
import { auth, db, handleFirestoreError, OperationType } from './firebaseService';

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  const message = (err as { message?: unknown }).message;
  return (
    code === 'permission-denied' ||
    (typeof message === 'string' && message.toLowerCase().includes('missing or insufficient permissions'))
  );
}

export type ListenSessionWriteResult =
  | { ok: true; sessionId: string; doc: ListenSessionDoc }
  | {
      ok: false;
      reason: 'signed_out' | 'email_unverified' | 'unsupported_track' | 'permission_denied' | 'error';
      message: string;
    };

export async function startLiveListenSession(params: {
  user: CloudUserInfo | null;
  track: Track | null;
  isPlaying: boolean;
  positionSec: number;
  playbackRate: number;
}): Promise<ListenSessionWriteResult> {
  if (!params.user || !auth.currentUser) {
    return {
      ok: false,
      reason: 'signed_out',
      message: 'Sign in with Google to start a live Listen Along session.',
    };
  }
  if (!auth.currentUser.emailVerified && params.user.emailVerified !== true) {
    return {
      ok: false,
      reason: 'email_unverified',
      message: 'Verify your account email to broadcast live sessions.',
    };
  }
  const sessionTrack = trackToListenSessionTrack(params.track);
  if (!sessionTrack) {
    return {
      ok: false,
      reason: 'unsupported_track',
      message: 'Play a streamable online song first to go live (local files cannot be shared).',
    };
  }

  const sessionId = generateListenSessionId(8);
  const payload = buildListenSessionHostPayload({
    sessionId,
    user: params.user,
    track: sessionTrack,
    isPlaying: params.isPlaying,
    positionSec: params.positionSec,
    playbackRate: params.playbackRate,
    nowMs: Date.now(),
  });
  const path = `${LISTEN_SESSION_COLLECTION}/${sessionId}`;

  try {
    await setDoc(doc(db, LISTEN_SESSION_COLLECTION, sessionId), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ok: true, sessionId, doc: payload };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      return {
        ok: false,
        reason: 'permission_denied',
        message: 'Live Listen Along requires updated Firestore rules on this project. Direct time-synced links still work right now.',
      };
    }
    try {
      handleFirestoreError(err, OperationType.CREATE, path);
    } catch {
      // Fall through to clean UI error
    }
    return {
      ok: false,
      reason: 'error',
      message: 'Could not start live Listen Along session. Try again in a moment.',
    };
  }
}

export async function updateLiveListenSession(params: {
  sessionId: string;
  track?: Track | null;
  isPlaying: boolean;
  positionSec: number;
  playbackRate: number;
}): Promise<{ ok: boolean; permissionDenied?: boolean }> {
  if (!auth.currentUser) return { ok: false };
  const code = normalizeListenSessionId(params.sessionId);
  if (!code) return { ok: false };

  const patch: Record<string, unknown> = {
    active: true,
    isPlaying: Boolean(params.isPlaying),
    positionSec: Math.max(0, Math.round((Number.isFinite(params.positionSec) ? params.positionSec : 0) * 10) / 10),
    playbackRate: Math.max(0.5, Math.min(2, Math.round((Number.isFinite(params.playbackRate) ? params.playbackRate : 1) * 100) / 100)),
    anchorMs: Date.now(),
    updatedAt: serverTimestamp(),
  };

  if (params.track) {
    const converted = trackToListenSessionTrack(params.track);
    if (converted) {
      patch.track = converted;
    }
  }

  try {
    await updateDoc(doc(db, LISTEN_SESSION_COLLECTION, code), patch);
    return { ok: true };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      return { ok: false, permissionDenied: true };
    }
    return { ok: false };
  }
}

export async function endLiveListenSession(sessionId: string): Promise<void> {
  if (!auth.currentUser) return;
  const code = normalizeListenSessionId(sessionId);
  if (!code) return;
  try {
    await updateDoc(doc(db, LISTEN_SESSION_COLLECTION, code), {
      active: false,
      isPlaying: false,
      anchorMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal if session already deleted or offline
  }
}

export function subscribeToListenSession(
  sessionId: string,
  callbacks: {
    onUpdate: (session: ListenSessionDoc | null) => void;
    onPermissionDenied?: () => void;
    onError?: (err: unknown) => void;
  }
): Unsubscribe {
  const code = normalizeListenSessionId(sessionId);
  if (!code) {
    callbacks.onUpdate(null);
    return () => {};
  }
  const ref = doc(db, LISTEN_SESSION_COLLECTION, code);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        callbacks.onUpdate(null);
        return;
      }
      const clean = sanitizeIncomingListenSession(snap.data());
      callbacks.onUpdate(clean);
    },
    (err) => {
      if (isPermissionDeniedError(err)) {
        callbacks.onPermissionDenied?.();
        return;
      }
      callbacks.onError?.(err);
    }
  );
}

export function subscribeToListenSessionListeners(
  sessionId: string,
  onCount: (count: number) => void
): Unsubscribe {
  const code = normalizeListenSessionId(sessionId);
  if (!code || !auth.currentUser) return () => {};
  const q = query(
    collection(db, LISTEN_SESSION_COLLECTION, code, 'listeners'),
    limit(LISTEN_SESSION_MAX_LISTENERS + 5)
  );
  return onSnapshot(
    q,
    (snap) => {
      onCount(snap.size);
    },
    () => {
      // Ignore permission denials on optional presence counter
    }
  );
}

export async function joinListenerPresence(sessionId: string, user: CloudUserInfo | null): Promise<void> {
  if (!user || !auth.currentUser) return;
  const code = normalizeListenSessionId(sessionId);
  if (!code) return;
  const photoUrl =
    user.photoUrl && (user.photoUrl.startsWith('https://') || /^avatar:[a-z0-9_-]+$/.test(user.photoUrl))
      ? user.photoUrl.slice(0, 500)
      : '';
  try {
    await setDoc(doc(db, LISTEN_SESSION_COLLECTION, code, 'listeners', auth.currentUser.uid), {
      uid: auth.currentUser.uid,
      displayName: (user.displayName || 'Listener').slice(0, 80),
      photoUrl,
      joinedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: anonymous/guest listeners and restricted rules can still sync playback
  }
}

export async function leaveListenerPresence(sessionId: string, uid?: string | null): Promise<void> {
  const targetUid = uid || auth.currentUser?.uid;
  if (!targetUid || !auth.currentUser || auth.currentUser.uid !== targetUid) return;
  const code = normalizeListenSessionId(sessionId);
  if (!code) return;
  try {
    await deleteDoc(doc(db, LISTEN_SESSION_COLLECTION, code, 'listeners', targetUid));
  } catch {
    // Ignore disconnect cleanup failures
  }
}
