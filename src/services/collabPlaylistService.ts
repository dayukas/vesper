import {
  Timestamp,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { ArtworkVariant, Playlist, Track } from '../types/music';
import {
  toSafeFirestoreId,
  truncateStr,
  sanitizeHttpUrlForCloud,
  BLUEPRINT_LIMITS,
  type CloudUserInfo,
} from '../utils/cloudSync';
import { decodeArtworkMotifFromCloud, encodeArtworkMotifForCloud } from '../utils/playlistBuilder';
import {
  COLLAB_INVITE_TTL_MS,
  COLLAB_MAX_MEMBERS,
  buildCollabPlaylistPayload,
  buildCollabTrackPayload,
  generateCollabInviteCode,
  isCollabShareableTrack,
  normalizeCollabInviteCode,
  type CollabInviteDoc,
  type CollabMemberDoc,
  type CollabPlaylistDoc,
  type CollabTrackDoc,
} from '../utils/collabPlaylist';
import { normalizeUsername, sanitizeAvatarChoice } from '../utils/userProfile';
import { db, handleFirestoreError, OperationType } from './firebaseService';

function makeExpiryTimestamp(): Timestamp {
  return Timestamp.fromDate(new Date(Date.now() + COLLAB_INVITE_TTL_MS));
}

export function subscribeMyCollabPlaylists(
  uidRaw: string,
  onUpdate: (items: CollabPlaylistDoc[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const uid = toSafeFirestoreId(uidRaw, 'user');
  const path = 'collabPlaylists';
  const q = query(
    collection(db, path),
    where('memberIds', 'array-contains', uid),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as CollabPlaylistDoc);
      onUpdate(list);
    },
    (error) => {
      console.error('Collab playlists listener error:', error);
      onError?.(error);
    }
  );
}

export function subscribeCollabDetails(
  collabIdRaw: string,
  onMembers: (members: CollabMemberDoc[]) => void,
  onTracks: (tracks: CollabTrackDoc[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const collabId = toSafeFirestoreId(collabIdRaw, 'collab');
  const membersQuery = query(collection(db, 'collabPlaylists', collabId, 'members'), limit(COLLAB_MAX_MEMBERS));
  const tracksQuery = query(collection(db, 'collabPlaylists', collabId, 'tracks'), limit(200));

  const unsubMembers = onSnapshot(
    membersQuery,
    (snap) => {
      const members = snap.docs
        .map((d) => d.data() as CollabMemberDoc)
        .sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : a.displayName.localeCompare(b.displayName)));
      onMembers(members);
    },
    (error) => {
      console.error('Collab members listener error:', error);
      onError?.(error);
    }
  );

  const unsubTracks = onSnapshot(
    tracksQuery,
    (snap) => {
      const tracks = snap.docs
        .map((d) => d.data() as CollabTrackDoc)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      onTracks(tracks);
    },
    (error) => {
      console.error('Collab tracks listener error:', error);
      onError?.(error);
    }
  );

  return () => {
    unsubMembers();
    unsubTracks();
  };
}

export async function fetchCollabTracksSnapshot(collabIdRaw: string): Promise<CollabTrackDoc[]> {
  const collabId = toSafeFirestoreId(collabIdRaw, 'collab');
  const tracksQuery = query(collection(db, 'collabPlaylists', collabId, 'tracks'), limit(200));
  const snap = await getDocs(tracksQuery);
  return snap.docs
    .map((d) => d.data() as CollabTrackDoc)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export async function createCollabPlaylist(params: {
  user: CloudUserInfo;
  playlist: Playlist;
  seedTracks: Track[];
}): Promise<CollabPlaylistDoc> {
  const uid = toSafeFirestoreId(params.user.uid, 'user');
  const collabId = toSafeFirestoreId(`collab_${params.playlist.id}`, 'collab');
  const inviteCode = generateCollabInviteCode(8);
  const path = `collabPlaylists/${collabId}`;

  const payload = buildCollabPlaylistPayload({
    collabId,
    ownerId: uid,
    ownerName: params.user.displayName,
    name: params.playlist.name,
    description: params.playlist.description,
    artwork: params.playlist.artwork,
    useAutoCollage: params.playlist.useAutoCollage,
    inviteCode,
    invitesEnabled: true,
    memberIds: [uid],
  });

  const ownerMember: Omit<CollabMemberDoc, 'joinedAt'> = {
    uid,
    displayName: truncateStr(params.user.displayName, BLUEPRINT_LIMITS.displayNameMax) || 'Vesper Listener',
    username: normalizeUsername(params.user.username),
    photoUrl: sanitizeAvatarChoice(params.user.photoUrl),
    role: 'owner',
  };

  const inviteDoc: Omit<CollabInviteDoc, 'createdAt' | 'expiresAt'> = {
    inviteCode: payload.inviteCode,
    collabId,
    ownerId: uid,
    ownerName: payload.ownerName,
    name: payload.name,
    description: payload.description,
    artworkImageUrl: payload.artworkImageUrl,
    artworkPalette: payload.artworkPalette,
    artworkMotif: payload.artworkMotif,
    artworkMonogram: payload.artworkMonogram,
    enabled: true,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'collabPlaylists', collabId), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'collabPlaylists', collabId, 'members', uid), {
      ...ownerMember,
      joinedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'collabInvites', payload.inviteCode), {
      ...inviteDoc,
      expiresAt: makeExpiryTimestamp(),
      createdAt: serverTimestamp(),
    });

    const baseOrder = Date.now();
    const seenTrackIds = new Set<string>();
    for (let i = 0; i < Math.min(params.seedTracks.length, 100); i++) {
      const t = params.seedTracks[i];
      if (!isCollabShareableTrack(t)) continue;
      const trackPayload = buildCollabTrackPayload({
        collabId,
        track: t,
        addedBy: {
          uid,
          displayName: params.user.displayName,
          username: params.user.username,
          photoUrl: params.user.photoUrl,
        },
        order: baseOrder + i,
      });
      if (seenTrackIds.has(trackPayload.trackId)) continue;
      seenTrackIds.add(trackPayload.trackId);
      batch.set(doc(db, 'collabPlaylists', collabId, 'tracks', trackPayload.trackId), {
        ...trackPayload,
        addedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchCollabInvitePreview(inviteCodeRaw: string): Promise<CollabInviteDoc | null> {
  const code = normalizeCollabInviteCode(inviteCodeRaw);
  if (!code) return null;
  const path = `collabInvites/${code}`;
  try {
    const snap = await getDoc(doc(db, 'collabInvites', code));
    if (!snap.exists()) return null;
    return snap.data() as CollabInviteDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function joinCollabPlaylist(params: {
  user: CloudUserInfo;
  invite: CollabInviteDoc;
}): Promise<string> {
  const uid = toSafeFirestoreId(params.user.uid, 'user');
  const collabId = toSafeFirestoreId(params.invite.collabId, 'collab');
  const path = `collabPlaylists/${collabId}`;

  if (!params.user.emailVerified) {
    throw new Error('Verify your Google email address before joining a collaborative playlist.');
  }

  const memberDoc: Omit<CollabMemberDoc, 'joinedAt'> = {
    uid,
    displayName: truncateStr(params.user.displayName, BLUEPRINT_LIMITS.displayNameMax) || 'Vesper Listener',
    username: normalizeUsername(params.user.username),
    photoUrl: sanitizeAvatarChoice(params.user.photoUrl),
    role: 'collaborator',
  };

  try {
    // If already a member (or owner), return straight away instead of failing permission check
    if (params.invite.ownerId === uid) {
      return collabId;
    }
    try {
      const existingMemberSnap = await getDoc(doc(db, 'collabPlaylists', collabId, 'members', uid));
      if (existingMemberSnap.exists()) {
        return collabId;
      }
    } catch {
      // Proceed to join batch if member probe isn't readable yet
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'collabPlaylists', collabId), {
      memberIds: arrayUnion(uid),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'collabPlaylists', collabId, 'members', uid), {
      ...memberDoc,
      joinedAt: serverTimestamp(),
    });
    await batch.commit();
    return collabId;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function leaveCollabPlaylist(params: {
  uid: string;
  collabId: string;
}): Promise<void> {
  const uid = toSafeFirestoreId(params.uid, 'user');
  const collabId = toSafeFirestoreId(params.collabId, 'collab');
  const path = `collabPlaylists/${collabId}`;
  try {
    const parentSnap = await getDoc(doc(db, 'collabPlaylists', collabId));
    if (parentSnap.exists() && parentSnap.data()?.ownerId === uid) {
      throw new Error('As the owner, delete the shared playlist instead of leaving.');
    }
    const batch = writeBatch(db);
    batch.update(doc(db, 'collabPlaylists', collabId), {
      memberIds: arrayRemove(uid),
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(db, 'collabPlaylists', collabId, 'members', uid));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeCollaboratorFromCollab(params: {
  collabId: string;
  memberUid: string;
}): Promise<void> {
  const collabId = toSafeFirestoreId(params.collabId, 'collab');
  const memberUid = toSafeFirestoreId(params.memberUid, 'user');
  const path = `collabPlaylists/${collabId}/members/${memberUid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'collabPlaylists', collabId), {
      memberIds: arrayRemove(memberUid),
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(db, 'collabPlaylists', collabId, 'members', memberUid));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateCollabInviteEnabled(params: {
  collabId: string;
  inviteCode: string;
  enabled: boolean;
}): Promise<void> {
  const collabId = toSafeFirestoreId(params.collabId, 'collab');
  const code = normalizeCollabInviteCode(params.inviteCode);
  if (!code) return;
  const path = `collabPlaylists/${collabId}`;
  try {
    const inviteRef = doc(db, 'collabInvites', code);
    const inviteSnap = await getDoc(inviteRef);
    const batch = writeBatch(db);
    batch.update(doc(db, 'collabPlaylists', collabId), {
      invitesEnabled: params.enabled,
      updatedAt: serverTimestamp(),
    });
    if (inviteSnap.exists()) {
      batch.update(inviteRef, {
        enabled: params.enabled,
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function regenerateCollabInviteCode(params: {
  collab: CollabPlaylistDoc;
}): Promise<string> {
  const collabId = toSafeFirestoreId(params.collab.collabId, 'collab');
  const oldCode = normalizeCollabInviteCode(params.collab.inviteCode);
  let newCode = generateCollabInviteCode(8);
  if (newCode === oldCode) {
    newCode = generateCollabInviteCode(9);
  }
  const path = `collabInvites/${newCode}`;

  const nextInvite: Omit<CollabInviteDoc, 'createdAt' | 'expiresAt'> = {
    inviteCode: newCode,
    collabId,
    ownerId: params.collab.ownerId,
    ownerName: params.collab.ownerName,
    name: params.collab.name,
    description: params.collab.description,
    artworkImageUrl: params.collab.artworkImageUrl,
    artworkPalette: params.collab.artworkPalette,
    artworkMotif: params.collab.artworkMotif,
    artworkMonogram: params.collab.artworkMonogram,
    enabled: true,
  };

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'collabPlaylists', collabId), {
      inviteCode: newCode,
      invitesEnabled: true,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'collabInvites', newCode), {
      ...nextInvite,
      expiresAt: makeExpiryTimestamp(),
      createdAt: serverTimestamp(),
    });
    if (oldCode) {
      batch.delete(doc(db, 'collabInvites', oldCode));
    }
    await batch.commit();
    return newCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function addTrackToCollabPlaylist(params: {
  user: CloudUserInfo;
  collabId: string;
  track: Track;
  order?: number;
}): Promise<void> {
  if (!isCollabShareableTrack(params.track)) {
    throw new Error('Only playable online songs can be added to a shared playlist.');
  }
  const collabId = toSafeFirestoreId(params.collabId, 'collab');
  const payload = buildCollabTrackPayload({
    collabId,
    track: params.track,
    addedBy: {
      uid: params.user.uid,
      displayName: params.user.displayName,
      username: params.user.username,
      photoUrl: params.user.photoUrl,
    },
    order: params.order ?? Date.now(),
  });
  const path = `collabPlaylists/${collabId}/tracks/${payload.trackId}`;
  try {
    await setDoc(doc(db, 'collabPlaylists', collabId, 'tracks', payload.trackId), {
      ...payload,
      addedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeTrackFromCollabPlaylist(params: {
  collabId: string;
  trackId: string;
}): Promise<void> {
  const collabId = toSafeFirestoreId(params.collabId, 'collab');
  const trackId = toSafeFirestoreId(params.trackId, 'trk');
  const path = `collabPlaylists/${collabId}/tracks/${trackId}`;
  try {
    await deleteDoc(doc(db, 'collabPlaylists', collabId, 'tracks', trackId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteCollabPlaylistCompletely(params: {
  collab: CollabPlaylistDoc;
  trackIds: string[];
}): Promise<void> {
  const collabId = toSafeFirestoreId(params.collab.collabId, 'collab');
  const path = `collabPlaylists/${collabId}`;
  try {
    // Query actual subcollection docs so deleting from Sidebar without opening never leaves orphans
    const trackIdSet = new Set<string>(params.trackIds.map((t) => toSafeFirestoreId(t, 'trk')));
    const memberIdSet = new Set<string>(params.collab.memberIds.map((m) => toSafeFirestoreId(m, 'user')));
    try {
      const [tracksSnap, membersSnap] = await Promise.all([
        getDocs(query(collection(db, 'collabPlaylists', collabId, 'tracks'), limit(200))),
        getDocs(query(collection(db, 'collabPlaylists', collabId, 'members'), limit(COLLAB_MAX_MEMBERS))),
      ]);
      tracksSnap.forEach((s) => trackIdSet.add(s.id));
      membersSnap.forEach((s) => memberIdSet.add(s.id));
    } catch {
      // Fall back to caller-provided lists
    }

    const allTrackIds = Array.from(trackIdSet);
    for (let i = 0; i < allTrackIds.length; i += 400) {
      const chunk = allTrackIds.slice(i, i + 400);
      if (chunk.length === 0) break;
      const trackBatch = writeBatch(db);
      for (const tid of chunk) {
        trackBatch.delete(doc(db, 'collabPlaylists', collabId, 'tracks', tid));
      }
      await trackBatch.commit();
    }

    const batch = writeBatch(db);
    for (const mid of memberIdSet) {
      batch.delete(doc(db, 'collabPlaylists', collabId, 'members', mid));
    }
    const code = normalizeCollabInviteCode(params.collab.inviteCode);
    if (code) {
      batch.delete(doc(db, 'collabInvites', code));
    }
    batch.delete(doc(db, 'collabPlaylists', collabId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateCollabPlaylistDetails(params: {
  collab: CollabPlaylistDoc;
  name: string;
  description: string;
  artwork?: ArtworkVariant;
  useAutoCollage?: boolean;
}): Promise<CollabPlaylistDoc> {
  const collabId = toSafeFirestoreId(params.collab.collabId, 'collab');
  const path = `collabPlaylists/${collabId}`;
  const cleanName = truncateStr(params.name, BLUEPRINT_LIMITS.playlistNameMax) || 'Shared Playlist';
  const cleanDescription = truncateStr(params.description, BLUEPRINT_LIMITS.playlistDescriptionMax);
  const nextArtworkImageUrl = sanitizeHttpUrlForCloud(
    params.artwork?.imageUrl,
    BLUEPRINT_LIMITS.artworkImageUrlMax
  );
  const nextPalette: [string, string, string] =
    Array.isArray(params.artwork?.palette) && params.artwork.palette.length >= 3
      ? [
          truncateStr(params.artwork.palette[0], 32) || '#121218',
          truncateStr(params.artwork.palette[1], 32) || '#2a111a',
          truncateStr(params.artwork.palette[2], 32) || '#D01840',
        ]
      : params.collab.artworkPalette;
  const decodedFallback = decodeArtworkMotifFromCloud(params.collab.artworkMotif);
  const nextArtworkMotif = encodeArtworkMotifForCloud(
    params.artwork?.motif ?? decodedFallback.motif,
    params.useAutoCollage ?? decodedFallback.useAutoCollage
  );
  const nextMonogram =
    truncateStr(
      params.artwork?.monogram || cleanName.slice(0, 2).toUpperCase(),
      BLUEPRINT_LIMITS.artworkMonogramMax
    ) || 'SP';

  try {
    const code = normalizeCollabInviteCode(params.collab.inviteCode);
    let inviteExists = false;
    if (code) {
      try {
        const inviteSnap = await getDoc(doc(db, 'collabInvites', code));
        inviteExists = inviteSnap.exists();
      } catch {
        inviteExists = false;
      }
    }
    const batch = writeBatch(db);
    batch.update(doc(db, 'collabPlaylists', collabId), {
      name: cleanName,
      description: cleanDescription,
      artworkImageUrl: nextArtworkImageUrl,
      artworkPalette: nextPalette,
      artworkMotif: nextArtworkMotif,
      artworkMonogram: nextMonogram,
      updatedAt: serverTimestamp(),
    });
    if (code && inviteExists) {
      batch.update(doc(db, 'collabInvites', code), {
        name: cleanName,
        description: cleanDescription,
        artworkImageUrl: nextArtworkImageUrl,
        artworkPalette: nextPalette,
        artworkMotif: nextArtworkMotif,
        artworkMonogram: nextMonogram,
      });
    }
    await batch.commit();
    return {
      ...params.collab,
      name: cleanName,
      description: cleanDescription,
      artworkImageUrl: nextArtworkImageUrl,
      artworkPalette: nextPalette,
      artworkMotif: nextArtworkMotif,
      artworkMonogram: nextMonogram,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reorderCollabTracks(params: {
  collabId: string;
  updates: Array<{ trackId: string; order: number }>;
}): Promise<void> {
  if (params.updates.length === 0) return;
  const collabId = toSafeFirestoreId(params.collabId, 'collab');
  const path = `collabPlaylists/${collabId}/tracks`;
  try {
    for (let i = 0; i < params.updates.length; i += 400) {
      const batch = writeBatch(db);
      for (const item of params.updates.slice(i, i + 400)) {
        const trackId = toSafeFirestoreId(item.trackId, 'trk');
        const safeOrder = Math.max(0, Math.min(10000000000000, Math.round(item.order)));
        batch.update(doc(db, 'collabPlaylists', collabId, 'tracks', trackId), {
          order: safeOrder,
        });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncMemberProfileAcrossCollabs(params: {
  user: CloudUserInfo;
  collabIds: string[];
}): Promise<void> {
  const uid = toSafeFirestoreId(params.user.uid, 'user');
  const cleanName = truncateStr(params.user.displayName, BLUEPRINT_LIMITS.displayNameMax) || 'Vesper Listener';
  const cleanUsername = normalizeUsername(params.user.username);
  const cleanPhotoUrl = sanitizeAvatarChoice(params.user.photoUrl);

  for (const rawCollabId of params.collabIds.slice(0, 15)) {
    const collabId = toSafeFirestoreId(rawCollabId, 'collab');
    try {
      await updateDoc(doc(db, 'collabPlaylists', collabId, 'members', uid), {
        displayName: cleanName,
        username: cleanUsername,
        photoUrl: cleanPhotoUrl,
      });
    } catch {
      // Non-fatal if user left or doc does not exist
    }
  }
}
