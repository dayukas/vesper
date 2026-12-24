import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  getRedirectResult,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { Playlist, Track } from '../types/music';
import {
  buildCloudPlaylistPayload,
  buildCloudTrackPayload,
  buildUserPrivateAccountPayload,
  buildUserPublicProfilePayload,
  cloudPlaylistToPlaylist,
  cloudTrackToTrack,
  isTimestampLike,
  toSafeFirestoreId,
  type CloudUserInfo,
  type SerializedCloudLibraryState,
  type SerializedCloudPlaylist,
  type SerializedCloudTrack,
} from '../utils/cloudSync';
import { isDesktopAuthBridgeRequest } from '../utils/desktopAuth';
import {
  normalizeUsername,
  sanitizeAvatarChoice,
  validateDisplayName,
  validateUsername,
} from '../utils/userProfile';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined' && !isDesktopAuthBridgeRequest()) {
  void testConnection();
  void getRedirectResult(auth)
    .then(async (result) => {
      if (result?.user) {
        const info = toCloudUserInfo(result.user);
        if (info) {
          await ensureUserRootDocuments(info);
        }
      }
    })
    .catch((err) => {
      console.error('Redirect result error:', err?.code || err, err);
    });
}

export function toCloudUserInfo(user: User | null): CloudUserInfo | null {
  if (!user) return null;
  return {
    uid: user.uid,
    displayName: user.displayName || user.email?.split('@')[0] || 'Vesper Listener',
    email: user.email || '',
    photoUrl: user.photoURL || '',
    emailVerified: user.emailVerified,
  };
}

export function subscribeAuthState(
  onChange: (user: CloudUserInfo | null) => void
): () => void {
  return onAuthStateChanged(auth, (fbUser) => {
    onChange(toCloudUserInfo(fbUser));
  });
}

export async function signInWithGoogle(): Promise<CloudUserInfo | null> {
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    const info = toCloudUserInfo(cred.user);
    if (!info) {
      throw new Error('Google sign-in did not return an authenticated user.');
    }
    await ensureUserRootDocuments(info);
    return info;
  } catch (error: unknown) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
        ? error.code
        : error instanceof Error
        ? error.message
        : 'unknown';
    console.error('Google sign-in error code:', code, error);
    if (code === 'auth/popup-blocked') {
      console.log('Popup blocked, falling back to signInWithRedirect...');
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw error;
  }
}

export interface GoogleOAuthBridgeCredential {
  idToken: string | null;
  accessToken: string | null;
  displayName?: string;
}

/**
 * Signs in via Google popup on Vesper's authorized HTTPS web origin and extracts
 * the Google OAuth credential to hand back to the desktop app via loopback POST.
 * Never logs or persists raw tokens.
 */
export async function obtainGoogleOAuthCredentialForBridge(): Promise<GoogleOAuthBridgeCredential> {
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const idToken = credential?.idToken ?? null;
  const accessToken = credential?.accessToken ?? null;
  if (!idToken && !accessToken) {
    throw new Error('Google sign-in did not return an OAuth credential.');
  }
  return {
    idToken,
    accessToken,
    displayName: result.user.displayName || result.user.email?.split('@')[0] || undefined,
  };
}

/**
 * Popup-blocked fallback for the external browser sign-in bridge page.
 */
export async function startGoogleRedirectForBridge(): Promise<void> {
  await signInWithRedirect(auth, googleProvider);
}

/**
 * Completes a popup-blocked redirect flow on the external browser sign-in bridge page.
 */
export async function consumeGoogleRedirectCredentialForBridge(): Promise<GoogleOAuthBridgeCredential | null> {
  const result = await getRedirectResult(auth);
  if (!result) return null;
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const idToken = credential?.idToken ?? null;
  const accessToken = credential?.accessToken ?? null;
  if (!idToken && !accessToken) {
    throw new Error('Google redirect sign-in did not return an OAuth credential.');
  }
  return {
    idToken,
    accessToken,
    displayName: result.user.displayName || result.user.email?.split('@')[0] || undefined,
  };
}

/**
 * Exchanges a one-time Google OAuth credential handed off from the system browser
 * for a full persisted Firebase Auth session inside the Tauri desktop app.
 */
export async function signInWithGoogleCredential(
  idToken?: string | null,
  accessToken?: string | null
): Promise<CloudUserInfo> {
  const safeIdToken = idToken?.trim() || null;
  const safeAccessToken = accessToken?.trim() || null;
  if (!safeIdToken && !safeAccessToken) {
    throw new Error('Missing Google sign-in credential.');
  }
  const oauthCredential = GoogleAuthProvider.credential(safeIdToken, safeAccessToken);
  const cred = await signInWithCredential(auth, oauthCredential);
  const info = toCloudUserInfo(cred.user);
  if (!info) {
    throw new Error('Google sign-in did not return an authenticated user.');
  }
  void ensureUserRootDocuments(info).catch((err) => {
    console.warn('Deferred user profile sync after desktop sign-in:', err);
  });
  return info;
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

/**
 * Ensures both `/users/{uid}` and isolated `/users/{uid}/private/account` exist cleanly
 * so Master Gate checks in Firestore rules succeed for all child collections.
 * Preserves any user-customized displayName, username, or avatar photoUrl already saved.
 */
export async function ensureUserRootDocuments(user: CloudUserInfo): Promise<CloudUserInfo> {
  const uid = toSafeFirestoreId(user.uid, 'user');
  const rootPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/account`;
  let resolvedUser: CloudUserInfo = { ...user };

  try {
    const rootRef = doc(db, 'users', uid);
    const rootSnap = await getDoc(rootRef);
    const publicPayload = buildUserPublicProfilePayload(user);
    if (!rootSnap.exists()) {
      await setDoc(rootRef, {
        ...publicPayload,
        ...(user.username ? { username: normalizeUsername(user.username) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = rootSnap.data() as {
        displayName?: string;
        username?: string;
        photoUrl?: string;
        createdAt?: unknown;
      };
      const nextDisplayName =
        (typeof existingData.displayName === 'string' && existingData.displayName.trim()) ||
        publicPayload.displayName;
      const nextPhotoUrl =
        typeof existingData.photoUrl === 'string' && existingData.photoUrl.trim()
          ? sanitizeAvatarChoice(existingData.photoUrl) || existingData.photoUrl
          : publicPayload.photoUrl;
      const nextUsername =
        typeof existingData.username === 'string'
          ? normalizeUsername(existingData.username)
          : user.username
          ? normalizeUsername(user.username)
          : undefined;

      resolvedUser = {
        ...user,
        displayName: nextDisplayName,
        photoUrl: nextPhotoUrl,
        ...(nextUsername !== undefined ? { username: nextUsername } : {}),
      };

      const needsSeedUpdate =
        !existingData.displayName ||
        existingData.photoUrl === undefined ||
        (existingData.photoUrl === '' && publicPayload.photoUrl !== '');
      if (needsSeedUpdate) {
        await setDoc(
          rootRef,
          {
            uid,
            displayName: nextDisplayName,
            photoUrl: nextPhotoUrl,
            ...(nextUsername !== undefined ? { username: nextUsername } : {}),
            createdAt: existingData.createdAt ?? serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
    }

    const privRef = doc(db, 'users', uid, 'private', 'account');
    const privSnap = await getDoc(privRef);
    const privPayload = buildUserPrivateAccountPayload(user);
    if (!privSnap.exists()) {
      await setDoc(privRef, {
        ...privPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(
        privRef,
        {
          ...privPayload,
          createdAt: privSnap.data().createdAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
    return resolvedUser;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${rootPath} | ${privatePath}`);
  }
}

export interface SavedUserProfile {
  displayName: string;
  username: string;
  photoUrl: string;
}

export async function loadUserProfile(uidRaw: string): Promise<SavedUserProfile | null> {
  const uid = toSafeFirestoreId(uidRaw, 'user');
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as {
      displayName?: string;
      username?: string;
      photoUrl?: string;
    };
    return {
      displayName: typeof data.displayName === 'string' ? data.displayName.trim() : '',
      username: typeof data.username === 'string' ? normalizeUsername(data.username) : '',
      photoUrl: typeof data.photoUrl === 'string' ? sanitizeAvatarChoice(data.photoUrl) : '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserProfile(
  user: CloudUserInfo,
  updates: {
    displayName: string;
    username: string;
    photoUrl: string;
  }
): Promise<SavedUserProfile> {
  const uid = toSafeFirestoreId(user.uid, 'user');
  const path = `users/${uid}`;
  const nameCheck = validateDisplayName(updates.displayName);
  if (!nameCheck.valid) {
    throw new Error(nameCheck.error || 'Display name is invalid.');
  }
  const usernameCheck = validateUsername(updates.username);
  if (!usernameCheck.valid) {
    throw new Error(usernameCheck.error || 'Username is invalid.');
  }
  const cleanPhotoUrl = sanitizeAvatarChoice(updates.photoUrl);

  try {
    const rootRef = doc(db, 'users', uid);
    const snap = await getDoc(rootRef);
    const createdAt = snap.exists() ? snap.data().createdAt ?? serverTimestamp() : serverTimestamp();
    await setDoc(
      rootRef,
      {
        uid,
        displayName: nameCheck.cleaned,
        username: usernameCheck.normalized,
        photoUrl: cleanPhotoUrl,
        createdAt,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return {
      displayName: nameCheck.cleaned,
      username: usernameCheck.normalized,
      photoUrl: cleanPhotoUrl,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface LoadedCloudSnapshot {
  libraryState: SerializedCloudLibraryState | null;
  playlists: Playlist[];
  tracks: Track[];
}

export async function loadCloudSnapshot(uidRaw: string): Promise<LoadedCloudSnapshot> {
  const uid = toSafeFirestoreId(uidRaw, 'user');
  const libPath = `users/${uid}/library/state`;
  const playlistsPath = `users/${uid}/playlists`;
  const tracksPath = `users/${uid}/tracks`;

  let libraryState: SerializedCloudLibraryState | null = null;
  let playlists: Playlist[] = [];
  let tracks: Track[] = [];

  try {
    const libSnap = await getDoc(doc(db, 'users', uid, 'library', 'state'));
    if (libSnap.exists()) {
      libraryState = libSnap.data() as SerializedCloudLibraryState;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, libPath);
  }

  try {
    const plQuery = query(
      collection(db, playlistsPath),
      where('ownerId', '==', uid),
      limit(100)
    );
    const plSnaps = await getDocs(plQuery);
    playlists = plSnaps.docs.map((d) =>
      cloudPlaylistToPlaylist(d.data() as SerializedCloudPlaylist)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, playlistsPath);
  }

  try {
    const trkQuery = query(
      collection(db, tracksPath),
      where('ownerId', '==', uid),
      limit(250)
    );
    const trkSnaps = await getDocs(trkQuery);
    tracks = trkSnaps.docs.map((d) =>
      cloudTrackToTrack(d.data() as SerializedCloudTrack)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, tracksPath);
  }

  return { libraryState, playlists, tracks };
}

export async function saveCloudLibraryState(
  statePayload: SerializedCloudLibraryState,
  createdAtCache?: unknown
): Promise<unknown> {
  const uid = statePayload.ownerId;
  const path = `users/${uid}/library/state`;
  const ref = doc(db, 'users', uid, 'library', 'state');
  try {
    let existingCreated: unknown = isTimestampLike(createdAtCache) ? createdAtCache : undefined;
    if (!existingCreated) {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const rawCreated = snap.data().createdAt;
        if (isTimestampLike(rawCreated)) {
          existingCreated = rawCreated;
        }
      }
    }
    await setDoc(ref, {
      ...statePayload,
      createdAt: existingCreated ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    // Return only a real Timestamp-like value; never return boolean `true`
    // because Firestore rules require `createdAt is timestamp` on every update.
    return existingCreated ?? null;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncCloudPlaylistsAndTracks(params: {
  uid: string;
  playlists: Playlist[];
  tracks: Track[];
  deletedPlaylistIds?: string[];
}): Promise<void> {
  const uid = toSafeFirestoreId(params.uid, 'user');
  const playlistsPath = `users/${uid}/playlists`;
  const tracksPath = `users/${uid}/tracks`;

  // Persist playlist documents + any tracks referenced in user playlists or custom saved tracks
  const referencedIds = new Set<string>();
  for (const pl of params.playlists) {
    for (const tid of pl.trackIds) referencedIds.add(tid);
  }

  const syncTracks = params.tracks.filter(
    (t) =>
      t.source !== 'radio' &&
      (referencedIds.has(t.id) || t.source === 'youtube' || t.source === 'imported')
  ).slice(0, 180);

  try {
    const existingPlSnaps = await getDocs(
      query(collection(db, playlistsPath), where('ownerId', '==', uid), limit(100))
    );
    const plCreatedMap = new Map<string, unknown>();
    existingPlSnaps.forEach((d) => plCreatedMap.set(d.id, d.data().createdAt));

    const existingTrkSnaps = await getDocs(
      query(collection(db, tracksPath), where('ownerId', '==', uid), limit(250))
    );
    const trkCreatedMap = new Map<string, unknown>();
    existingTrkSnaps.forEach((d) => trkCreatedMap.set(d.id, d.data().createdAt));

    const batch = writeBatch(db);
    let ops = 0;

    for (const pl of params.playlists.slice(0, 60)) {
      const payload = buildCloudPlaylistPayload(uid, pl);
      const ref = doc(db, 'users', uid, 'playlists', payload.playlistId);
      const createdAt = plCreatedMap.get(payload.playlistId) ?? serverTimestamp();
      batch.set(ref, {
        ...payload,
        createdAt,
        updatedAt: serverTimestamp(),
      });
      ops += 1;
      if (ops >= 420) break;
    }

    for (const delId of params.deletedPlaylistIds ?? []) {
      const safeId = toSafeFirestoreId(delId, 'pl');
      if (plCreatedMap.has(safeId) && ops < 450) {
        batch.delete(doc(db, 'users', uid, 'playlists', safeId));
        ops += 1;
      }
    }

    for (const trk of syncTracks) {
      if (ops >= 480) break;
      const payload = buildCloudTrackPayload(uid, trk);
      const ref = doc(db, 'users', uid, 'tracks', payload.trackId);
      const createdAt = trkCreatedMap.get(payload.trackId) ?? serverTimestamp();
      batch.set(ref, {
        ...payload,
        createdAt,
        updatedAt: serverTimestamp(),
      });
      ops += 1;
    }

    if (ops > 0) {
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${playlistsPath} | ${tracksPath}`);
  }
}

export async function deleteCloudPlaylist(uidRaw: string, playlistIdRaw: string): Promise<void> {
  const uid = toSafeFirestoreId(uidRaw, 'user');
  const pid = toSafeFirestoreId(playlistIdRaw, 'pl');
  const path = `users/${uid}/playlists/${pid}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'playlists', pid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
