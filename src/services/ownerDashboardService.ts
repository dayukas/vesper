import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type { CloudUserInfo } from '../utils/cloudSync';
import type { PublicPlaylistDoc } from '../utils/communityPlaylist';
import {
  APP_CONFIG_DOC_ID,
  buildOwnerAuditLogPayload,
  DEFAULT_GLOBAL_APP_CONFIG,
  isVerifiedAppOwner,
  OWNER_AUDIT_ACTIONS,
  OWNER_AUDIT_TARGET_TYPES,
  sanitizeGlobalAppConfig,
  type GlobalAppConfig,
  type OwnerAuditAction,
  type OwnerAuditLogEntry,
  type OwnerAuditTargetType,
} from '../utils/ownerAccess';
import { clearCommunityCache } from './communityPlaylistService';
import { db, handleFirestoreError, OperationType } from './firebaseService';

const COMMUNITY_COLLECTION = 'publicPlaylists';
const APP_CONFIG_COLLECTION = 'appConfig';
const AUDIT_LOG_COLLECTION = 'ownerAuditLogs';

const VALID_ACTIONS = new Set<string>(OWNER_AUDIT_ACTIONS);
const VALID_TARGETS = new Set<string>(OWNER_AUDIT_TARGET_TYPES);

export interface OwnerProviderDiagnostics {
  reachable: boolean;
  providers: Record<string, boolean>;
  checkedAtMs: number;
}

function assertVerifiedOwner(actor: CloudUserInfo | null | undefined): asserts actor is CloudUserInfo {
  if (!isVerifiedAppOwner(actor)) {
    throw new Error('Restricted action.');
  }
}

function toTimestampMs(val: unknown): number {
  if (val && typeof val === 'object' && typeof (val as { toMillis?: unknown }).toMillis === 'function') {
    return Number((val as { toMillis: () => number }).toMillis()) || 0;
  }
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

async function appendOwnerAuditLog(params: {
  actor: CloudUserInfo;
  action: OwnerAuditAction;
  targetType: OwnerAuditTargetType;
  targetId: string;
  summary: string;
}): Promise<void> {
  const draft = buildOwnerAuditLogPayload(params);
  if (!draft) return;
  const logRef = doc(db, AUDIT_LOG_COLLECTION, draft.logId);
  try {
    await setDoc(logRef, {
      ...draft,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `${AUDIT_LOG_COLLECTION}/${draft.logId}`);
  }
}

export async function fetchGlobalAppConfig(): Promise<GlobalAppConfig> {
  const path = `${APP_CONFIG_COLLECTION}/${APP_CONFIG_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, path));
    if (!snap.exists()) return { ...DEFAULT_GLOBAL_APP_CONFIG };
    const data = snap.data() as Partial<GlobalAppConfig>;
    return sanitizeGlobalAppConfig(data, data.updatedByUid);
  } catch {
    return { ...DEFAULT_GLOBAL_APP_CONFIG };
  }
}

export async function saveGlobalAppConfig(
  actor: CloudUserInfo | null | undefined,
  nextConfig: Partial<GlobalAppConfig>
): Promise<GlobalAppConfig> {
  assertVerifiedOwner(actor);
  const sanitized = sanitizeGlobalAppConfig(nextConfig, actor.uid);
  const path = `${APP_CONFIG_COLLECTION}/${APP_CONFIG_DOC_ID}`;
  try {
    await setDoc(doc(db, path), {
      ...sanitized,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }

  const summary = `Updated app controls (banner: ${
    sanitized.announcementEnabled ? `on/${sanitized.announcementLevel}` : 'off'
  }, community: ${sanitized.communityPublishEnabled ? 'on' : 'off'}, listen along: ${
    sanitized.listenAlongEnabled ? 'on' : 'off'
  }, clips: ${sanitized.canvasClipsDefault ? 'on' : 'off'})`;

  await appendOwnerAuditLog({
    actor,
    action: 'config_update',
    targetType: 'app_config',
    targetId: APP_CONFIG_DOC_ID,
    summary,
  }).catch(() => {});

  return sanitized;
}

export async function fetchAllPublicPlaylistsForOwner(
  actor: CloudUserInfo | null | undefined,
  maxItems = 100
): Promise<PublicPlaylistDoc[]> {
  assertVerifiedOwner(actor);
  const safeLimit = Math.max(1, Math.min(100, Math.floor(maxItems)));
  try {
    const q = query(collection(db, COMMUNITY_COLLECTION), limit(safeLimit));
    const snap = await getDocs(q);
    const items: PublicPlaylistDoc[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as PublicPlaylistDoc;
      if (data && data.publicId) {
        items.push(data);
      }
    });
    items.sort((a, b) => toTimestampMs(b.updatedAt) - toTimestampMs(a.updatedAt));
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, COMMUNITY_COLLECTION);
  }
}

export async function setPublicPlaylistVisibilityForOwner(params: {
  actor: CloudUserInfo | null | undefined;
  publicId: string;
  name: string;
  isPublic: boolean;
}): Promise<void> {
  assertVerifiedOwner(params.actor);
  const path = `${COMMUNITY_COLLECTION}/${params.publicId}`;
  try {
    await updateDoc(doc(db, path), {
      isPublic: params.isPublic,
      updatedAt: serverTimestamp(),
    });
    clearCommunityCache();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  await appendOwnerAuditLog({
    actor: params.actor,
    action: params.isPublic ? 'playlist_restore' : 'playlist_hide',
    targetType: 'public_playlist',
    targetId: params.publicId,
    summary: `${params.isPublic ? 'Restored' : 'Hidden'} community playlist "${params.name}"`,
  }).catch(() => {});
}

export async function deletePublicPlaylistForOwner(params: {
  actor: CloudUserInfo | null | undefined;
  publicId: string;
  name: string;
}): Promise<void> {
  assertVerifiedOwner(params.actor);
  const playlistPath = `${COMMUNITY_COLLECTION}/${params.publicId}`;
  const tracksPath = `${playlistPath}/tracks`;
  try {
    const trackSnap = await getDocs(query(collection(db, tracksPath), limit(100)));
    const batch = writeBatch(db);
    trackSnap.forEach((d) => {
      batch.delete(d.ref);
    });
    batch.delete(doc(db, playlistPath));
    await batch.commit();
    clearCommunityCache();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, playlistPath);
  }

  await appendOwnerAuditLog({
    actor: params.actor,
    action: 'playlist_delete',
    targetType: 'public_playlist',
    targetId: params.publicId,
    summary: `Deleted community playlist "${params.name}"`,
  }).catch(() => {});
}

export async function fetchOwnerAuditLogs(
  actor: CloudUserInfo | null | undefined,
  maxItems = 50
): Promise<OwnerAuditLogEntry[]> {
  assertVerifiedOwner(actor);
  const safeLimit = Math.max(1, Math.min(100, Math.floor(maxItems)));
  try {
    const q = query(
      collection(db, AUDIT_LOG_COLLECTION),
      orderBy('createdAt', 'desc'),
      limit(safeLimit)
    );
    const snap = await getDocs(q);
    const entries: OwnerAuditLogEntry[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      const action = typeof data.action === 'string' && VALID_ACTIONS.has(data.action)
        ? (data.action as OwnerAuditAction)
        : 'config_update';
      const targetType = typeof data.targetType === 'string' && VALID_TARGETS.has(data.targetType)
        ? (data.targetType as OwnerAuditTargetType)
        : 'app_config';
      entries.push({
        logId: typeof data.logId === 'string' ? data.logId : docSnap.id,
        actorUid: typeof data.actorUid === 'string' ? data.actorUid : '',
        actorEmail: typeof data.actorEmail === 'string' ? data.actorEmail : '',
        action,
        targetType,
        targetId: typeof data.targetId === 'string' ? data.targetId : '',
        summary: typeof data.summary === 'string' ? data.summary : '',
        createdAtMs: toTimestampMs(data.createdAt),
      });
    });
    return entries;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, AUDIT_LOG_COLLECTION);
  }
}

export async function fetchOwnerProviderDiagnostics(): Promise<OwnerProviderDiagnostics> {
  const checkedAtMs = Date.now();
  try {
    const res = await fetch('/api/providers/status', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return { reachable: false, providers: {}, checkedAtMs };
    }
    const json = (await res.json()) as Record<string, unknown>;
    const providers: Record<string, boolean> = {};
    for (const [key, val] of Object.entries(json)) {
      if (typeof val === 'boolean') {
        providers[key] = val;
      }
    }
    return { reachable: true, providers, checkedAtMs };
  } catch {
    return { reachable: false, providers: {}, checkedAtMs };
  }
}
