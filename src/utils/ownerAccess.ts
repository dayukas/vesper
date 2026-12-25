import { BLUEPRINT_ID_REGEX, type CloudUserInfo } from './cloudSync';

/**
 * Strict allowlist of verified application owner emails.
 * Must stay synchronized verbatim with `isAppOwner()` in `firestore.rules`.
 */
export const APP_OWNER_EMAILS: readonly string[] = [
  'fykemy7685@gmail.com',
  'kariboroto338@gmail.com',
] as const;

export const APP_CONFIG_DOC_ID = 'global';

export type AnnouncementLevel = 'info' | 'warn' | 'alert';

export interface GlobalAppConfig {
  configId: string;
  announcementEnabled: boolean;
  announcementText: string;
  announcementLevel: AnnouncementLevel;
  communityPublishEnabled: boolean;
  listenAlongEnabled: boolean;
  canvasClipsDefault: boolean;
  updatedByUid: string;
}

export const OWNER_CONFIG_LIMITS = {
  announcementTextMax: 240,
  summaryMax: 240,
  targetIdMax: 128,
  actionMax: 48,
  targetTypeMax: 32,
  actorEmailMax: 160,
} as const;

export const OWNER_AUDIT_ACTIONS = [
  'playlist_hide',
  'playlist_restore',
  'playlist_delete',
  'config_update',
] as const;
export type OwnerAuditAction = (typeof OWNER_AUDIT_ACTIONS)[number];

export const OWNER_AUDIT_TARGET_TYPES = [
  'public_playlist',
  'app_config',
] as const;
export type OwnerAuditTargetType = (typeof OWNER_AUDIT_TARGET_TYPES)[number];

export interface OwnerAuditLogEntry {
  logId: string;
  actorUid: string;
  actorEmail: string;
  action: OwnerAuditAction;
  targetType: OwnerAuditTargetType;
  targetId: string;
  summary: string;
  createdAtMs: number;
}

export const DEFAULT_GLOBAL_APP_CONFIG: GlobalAppConfig = {
  configId: APP_CONFIG_DOC_ID,
  announcementEnabled: false,
  announcementText: '',
  announcementLevel: 'info',
  communityPublishEnabled: true,
  listenAlongEnabled: true,
  canvasClipsDefault: true,
  updatedByUid: '',
};

const VALID_ANNOUNCEMENT_LEVELS = new Set<AnnouncementLevel>(['info', 'warn', 'alert']);
const VALID_AUDIT_ACTIONS = new Set<string>(OWNER_AUDIT_ACTIONS);
const VALID_AUDIT_TARGETS = new Set<string>(OWNER_AUDIT_TARGET_TYPES);

export function normalizeOwnerEmail(email: string | null | undefined): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

/**
 * Checks whether a signed-in user is one of the verified app owners.
 * Requires `emailVerified === true` to prevent email-claim spoofing.
 */
export function isVerifiedAppOwner(
  user: Pick<CloudUserInfo, 'email' | 'emailVerified'> | null | undefined
): boolean {
  if (!user || user.emailVerified !== true) return false;
  const normalized = normalizeOwnerEmail(user.email);
  if (!normalized) return false;
  return APP_OWNER_EMAILS.includes(normalized);
}

/**
 * Sanitizes GlobalAppConfig so every field strictly matches `firebase-blueprint.json`
 * and `firestore.rules` bounds before writing to Firestore or applying in the UI.
 */
export function sanitizeGlobalAppConfig(
  input: Partial<GlobalAppConfig> | null | undefined,
  updatedByUid?: string
): GlobalAppConfig {
  const rawText =
    typeof input?.announcementText === 'string' ? input.announcementText.trim() : '';
  const announcementText = rawText.slice(0, OWNER_CONFIG_LIMITS.announcementTextMax);
  const rawLevel = input?.announcementLevel;
  const announcementLevel: AnnouncementLevel =
    rawLevel && VALID_ANNOUNCEMENT_LEVELS.has(rawLevel) ? rawLevel : 'info';

  const rawUid = typeof updatedByUid === 'string'
    ? updatedByUid.trim()
    : typeof input?.updatedByUid === 'string'
      ? input.updatedByUid.trim()
      : '';
  const safeUid = BLUEPRINT_ID_REGEX.test(rawUid) ? rawUid.slice(0, 128) : '';

  return {
    configId: APP_CONFIG_DOC_ID,
    announcementEnabled: Boolean(input?.announcementEnabled) && announcementText.length > 0,
    announcementText,
    announcementLevel,
    communityPublishEnabled:
      typeof input?.communityPublishEnabled === 'boolean'
        ? input.communityPublishEnabled
        : DEFAULT_GLOBAL_APP_CONFIG.communityPublishEnabled,
    listenAlongEnabled:
      typeof input?.listenAlongEnabled === 'boolean'
        ? input.listenAlongEnabled
        : DEFAULT_GLOBAL_APP_CONFIG.listenAlongEnabled,
    canvasClipsDefault:
      typeof input?.canvasClipsDefault === 'boolean'
        ? input.canvasClipsDefault
        : DEFAULT_GLOBAL_APP_CONFIG.canvasClipsDefault,
    updatedByUid: safeUid,
  };
}

export function createOwnerAuditLogId(nowMs = Date.now()): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `aud_${nowMs.toString(36)}_${rand}`.slice(0, 64);
}

export interface OwnerAuditLogDraft {
  logId: string;
  actorUid: string;
  actorEmail: string;
  action: OwnerAuditAction;
  targetType: OwnerAuditTargetType;
  targetId: string;
  summary: string;
}

export function buildOwnerAuditLogPayload(params: {
  actor: Pick<CloudUserInfo, 'uid' | 'email' | 'emailVerified'>;
  action: OwnerAuditAction;
  targetType: OwnerAuditTargetType;
  targetId: string;
  summary: string;
  nowMs?: number;
}): OwnerAuditLogDraft | null {
  if (!isVerifiedAppOwner(params.actor)) return null;
  if (!BLUEPRINT_ID_REGEX.test(params.actor.uid)) return null;
  if (!VALID_AUDIT_ACTIONS.has(params.action)) return null;
  if (!VALID_AUDIT_TARGETS.has(params.targetType)) return null;

  const cleanTargetId = params.targetId.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, OWNER_CONFIG_LIMITS.targetIdMax);
  if (!cleanTargetId) return null;

  const cleanSummary = params.summary.trim().replace(/\s+/g, ' ').slice(0, OWNER_CONFIG_LIMITS.summaryMax);
  if (!cleanSummary) return null;

  return {
    logId: createOwnerAuditLogId(params.nowMs),
    actorUid: params.actor.uid,
    actorEmail: normalizeOwnerEmail(params.actor.email).slice(0, OWNER_CONFIG_LIMITS.actorEmailMax),
    action: params.action,
    targetType: params.targetType,
    targetId: cleanTargetId,
    summary: cleanSummary,
  };
}

export function formatOwnerAuditActionLabel(action: OwnerAuditAction): string {
  switch (action) {
    case 'playlist_hide':
      return 'Hidden';
    case 'playlist_restore':
      return 'Restored';
    case 'playlist_delete':
      return 'Deleted';
    case 'config_update':
      return 'Config';
  }
}
