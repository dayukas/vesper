import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { Playlist, Track } from '../types/music';
import type { CloudUserInfo } from '../utils/cloudSync';
import {
  buildPublicPlaylistId,
  buildPublicPlaylistPayload,
  buildPublicPlaylistTrackPayload,
  COMMUNITY_LIMITS,
  filterPublishableTracks,
  getPublishAuthStatus,
  publicPlaylistTrackDocToTrack,
  sortCommunityPlaylists,
  type PublicPlaylistDoc,
  type PublicPlaylistTrackDoc,
} from '../utils/communityPlaylist';
import { isVerifiedAppOwner } from '../utils/ownerAccess';
import { auth, db, handleFirestoreError, OperationType } from './firebaseService';

const COMMUNITY_COLLECTION = 'publicPlaylists';
const LIST_CACHE_TTL_MS = 5 * 60 * 1000;

let cachedList: { items: PublicPlaylistDoc[]; fetchedAt: number } | null = null;
const cachedTracks = new Map<string, { docs: PublicPlaylistTrackDoc[]; fetchedAt: number }>();

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  const message = (err as { message?: unknown }).message;
  return (
    code === 'permission-denied' ||
    (typeof message === 'string' && message.toLowerCase().includes('missing or insufficient permissions'))
  );
}

export function clearCommunityCache(): void {
  cachedList = null;
  cachedTracks.clear();
}

export async function fetchPublicPlaylists(options?: {
  forceRefresh?: boolean;
}): Promise<{ items: PublicPlaylistDoc[]; permissionUnavailable?: boolean }> {
  const forceRefresh = Boolean(options?.forceRefresh);
  if (!forceRefresh && cachedList && Date.now() - cachedList.fetchedAt < LIST_CACHE_TTL_MS) {
    return { items: cachedList.items };
  }

  try {
    const q = query(
      collection(db, COMMUNITY_COLLECTION),
      where('isPublic', '==', true),
      limit(COMMUNITY_LIMITS.listLimit)
    );
    const snap = await getDocs(q);
    const raw: PublicPlaylistDoc[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as PublicPlaylistDoc;
      if (data && data.publicId && data.isPublic === true) {
        raw.push(data);
      }
    });
    const sorted = sortCommunityPlaylists(raw);
    cachedList = { items: sorted, fetchedAt: Date.now() };
    return { items: sorted };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      return { items: cachedList?.items ?? [], permissionUnavailable: true };
    }
    handleFirestoreError(err, OperationType.LIST, COMMUNITY_COLLECTION);
    return { items: cachedList?.items ?? [] };
  }
}

export async function fetchPublicPlaylistTracks(
  publicId: string,
  options?: { forceRefresh?: boolean }
): Promise<{ tracks: Track[]; docs: PublicPlaylistTrackDoc[] }> {
  const forceRefresh = Boolean(options?.forceRefresh);
  const existing = cachedTracks.get(publicId);
  if (!forceRefresh && existing && Date.now() - existing.fetchedAt < LIST_CACHE_TTL_MS) {
    return {
      docs: existing.docs,
      tracks: existing.docs.map(publicPlaylistTrackDocToTrack),
    };
  }

  const subPath = `${COMMUNITY_COLLECTION}/${publicId}/tracks`;
  try {
    const q = query(collection(db, subPath), limit(COMMUNITY_LIMITS.maxTracks));
    const snap = await getDocs(q);
    const docs: PublicPlaylistTrackDoc[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as PublicPlaylistTrackDoc;
      if (data && data.trackId && data.title) {
        docs.push(data);
      }
    });
    docs.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    cachedTracks.set(publicId, { docs, fetchedAt: Date.now() });
    return {
      docs,
      tracks: docs.map(publicPlaylistTrackDocToTrack),
    };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      return { tracks: [], docs: [] };
    }
    handleFirestoreError(err, OperationType.LIST, subPath);
    throw err;
  }
}

export async function publishPublicPlaylist(params: {
  user: CloudUserInfo;
  playlist: Playlist;
  tracks: Track[];
  overrideName?: string;
  overrideDescription?: string;
  overrideGenre?: string;
  existingPublicId?: string;
}): Promise<{
  doc: PublicPlaylistDoc;
  tracks: Track[];
  skippedLocal: number;
  skippedUnplayable: number;
  truncatedCount: number;
}> {
  const { user, playlist } = params;
  const authCheck = getPublishAuthStatus(user, auth.currentUser?.uid ?? null);
  if (!authCheck.allowed) {
    throw new Error(authCheck.message || 'Sign in with Google to publish a playlist.');
  }

  const filtered = filterPublishableTracks(params.tracks);
  if (filtered.tracks.length === 0) {
    throw new Error('Add at least one playable online song before publishing to Darbe.');
  }

  const publicId = params.existingPublicId || buildPublicPlaylistId(user.uid, playlist.id);
  const docPath = `${COMMUNITY_COLLECTION}/${publicId}`;
  const parentRef = doc(db, COMMUNITY_COLLECTION, publicId);

  let existingSnapExists = false;
  let existingCreatedAt: unknown = null;
  let existingGenre = '';
  const existingTrackIds = new Set<string>();

  try {
    const parentSnap = await getDoc(parentRef);
    if (parentSnap.exists()) {
      const pData = parentSnap.data();
      existingSnapExists = true;
      existingCreatedAt = pData?.createdAt ?? null;
      existingGenre = typeof pData?.genre === 'string' ? pData.genre : '';
      const tracksSnap = await getDocs(
        query(collection(db, COMMUNITY_COLLECTION, publicId, 'tracks'), limit(COMMUNITY_LIMITS.maxTracks))
      );
      tracksSnap.forEach((s) => existingTrackIds.add(s.id));
    }
  } catch (err) {
    if (!isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.GET, docPath);
    }
    throw new Error('Community publishing rules are not active yet on the database.');
  }

  const ownerIsVerifiedAppOwner = isVerifiedAppOwner(user);
  const fullParentPayload = buildPublicPlaylistPayload({
    publicId,
    sourcePlaylistId: playlist.id,
    ownerId: user.uid,
    ownerName: user.displayName,
    ownerUsername: user.username,
    ownerPhotoUrl: user.photoUrl,
    isAppOwner: ownerIsVerifiedAppOwner,
    name: params.overrideName ?? playlist.name,
    description: params.overrideDescription ?? playlist.description,
    genre: params.overrideGenre !== undefined ? params.overrideGenre : existingGenre,
    artwork: playlist.artwork,
    publishableTracks: filtered.tracks,
  });

  // Only include ownerBadge field when publishing as a verified owner so standard users remain compatible with older rules too.
  const buildCommitPayload = (includeOwnerBadge: boolean) => {
    const { ownerBadge, ...rest } = fullParentPayload;
    if (includeOwnerBadge && ownerBadge === 'owner') {
      return { ...rest, ownerBadge: 'owner' as const };
    }
    return rest;
  };

  const commitBatch = async (includeOwnerBadge: boolean) => {
    const payload = buildCommitPayload(includeOwnerBadge);
    const batch = writeBatch(db);
    if (existingSnapExists) {
      const {
        publicId: _pid,
        sourcePlaylistId: _sid,
        ownerId: _oid,
        ...updatableFields
      } = payload;
      void _pid;
      void _sid;
      void _oid;
      batch.update(parentRef, {
        ...updatableFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(parentRef, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const nextTrackDocsLocal: PublicPlaylistTrackDoc[] = [];
    const nextTrackIdSet = new Set<string>();

    filtered.tracks.forEach((track, index) => {
      const trackPayload = buildPublicPlaylistTrackPayload({
        publicId,
        track,
        order: index,
      });
      nextTrackIdSet.add(trackPayload.trackId);
      const trackRef = doc(db, COMMUNITY_COLLECTION, publicId, 'tracks', trackPayload.trackId);
      batch.set(trackRef, {
        ...trackPayload,
        addedAt: serverTimestamp(),
      });
      nextTrackDocsLocal.push({
        ...trackPayload,
        addedAt: Date.now(),
      });
    });

    existingTrackIds.forEach((oldId) => {
      if (!nextTrackIdSet.has(oldId)) {
        batch.delete(doc(db, COMMUNITY_COLLECTION, publicId, 'tracks', oldId));
      }
    });

    await batch.commit();
    return { payload, nextTrackDocsLocal };
  };

  let committedPayload: ReturnType<typeof buildCommitPayload>;
  let nextTrackDocs: PublicPlaylistTrackDoc[];
  try {
    const res = await commitBatch(ownerIsVerifiedAppOwner);
    committedPayload = res.payload;
    nextTrackDocs = res.nextTrackDocsLocal;
  } catch (err) {
    if (ownerIsVerifiedAppOwner && isPermissionDeniedError(err)) {
      // Fallback cleanly if updated firestore.rules with ownerBadge haven't been deployed yet.
      try {
        const retryRes = await commitBatch(false);
        committedPayload = retryRes.payload;
        nextTrackDocs = retryRes.nextTrackDocsLocal;
      } catch (retryErr) {
        if (isPermissionDeniedError(retryErr)) {
          throw new Error('Could not publish right now — check Firestore rules and your verified account.');
        }
        handleFirestoreError(retryErr, OperationType.WRITE, docPath);
        throw retryErr;
      }
    } else if (isPermissionDeniedError(err)) {
      throw new Error('Could not publish right now — check Firestore rules and your verified account.');
    } else {
      handleFirestoreError(err, OperationType.WRITE, docPath);
      throw err;
    }
  }

  const nowMs = Date.now();
  const savedDoc: PublicPlaylistDoc = {
    ...committedPayload,
    createdAt: existingCreatedAt ?? nowMs,
    updatedAt: nowMs,
  };

  // Update in-memory caches immediately for crisp UX
  const prevItems = cachedList?.items ?? [];
  cachedList = {
    items: sortCommunityPlaylists([
      savedDoc,
      ...prevItems.filter((item) => item.publicId !== savedDoc.publicId),
    ]),
    fetchedAt: nowMs,
  };
  cachedTracks.set(savedDoc.publicId, { docs: nextTrackDocs, fetchedAt: nowMs });

  return {
    doc: savedDoc,
    tracks: nextTrackDocs.map(publicPlaylistTrackDocToTrack),
    skippedLocal: filtered.skippedLocal,
    skippedUnplayable: filtered.skippedUnplayable,
    truncatedCount: filtered.truncatedCount,
  };
}

export async function unpublishPublicPlaylist(publicId: string): Promise<void> {
  const docPath = `${COMMUNITY_COLLECTION}/${publicId}`;
  const batch = writeBatch(db);

  try {
    const tracksSnap = await getDocs(
      query(collection(db, COMMUNITY_COLLECTION, publicId, 'tracks'), limit(COMMUNITY_LIMITS.maxTracks))
    );
    tracksSnap.forEach((trackSnap) => {
      batch.delete(doc(db, COMMUNITY_COLLECTION, publicId, 'tracks', trackSnap.id));
    });
    batch.delete(doc(db, COMMUNITY_COLLECTION, publicId));
    await batch.commit();
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      throw new Error('Only the playlist owner can unpublish this playlist.');
    }
    handleFirestoreError(err, OperationType.DELETE, docPath);
    throw err;
  }

  cachedTracks.delete(publicId);
  if (cachedList) {
    cachedList = {
      items: cachedList.items.filter((item) => item.publicId !== publicId),
      fetchedAt: Date.now(),
    };
  }
}
