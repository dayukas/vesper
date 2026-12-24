export interface AvatarPreset {
  id: string;
  label: string;
  from: string;
  via: string;
  to: string;
  accent: string;
  glyph:
    | 'vinyl'
    | 'wave'
    | 'aurora'
    | 'prism'
    | 'ember'
    | 'midnight'
    | 'cobalt'
    | 'sage'
    | 'gold'
    | 'obsidian';
}

export const AVATAR_PRESETS: readonly AvatarPreset[] = [
  {
    id: 'obsidian',
    label: 'Obsidian',
    from: '#1e1018',
    via: '#6e142e',
    to: '#d01840',
    accent: '#fca5b7',
    glyph: 'obsidian',
  },
  {
    id: 'vinyl',
    label: 'Vinyl',
    from: '#141418',
    via: '#282834',
    to: '#4b4b60',
    accent: '#f06078',
    glyph: 'vinyl',
  },
  {
    id: 'wave',
    label: 'Soundwave',
    from: '#0d1b2a',
    via: '#1b3b6f',
    to: '#2f6690',
    accent: '#9bd1fa',
    glyph: 'wave',
  },
  {
    id: 'aurora',
    label: 'Aurora',
    from: '#092428',
    via: '#12545d',
    to: '#1f8a70',
    accent: '#8ef0d4',
    glyph: 'aurora',
  },
  {
    id: 'prism',
    label: 'Prism',
    from: '#1e1238',
    via: '#4b1d70',
    to: '#9d2d8e',
    accent: '#f0abfc',
    glyph: 'prism',
  },
  {
    id: 'ember',
    label: 'Ember',
    from: '#2b110d',
    via: '#7c2419',
    to: '#d9532f',
    accent: '#fdba74',
    glyph: 'ember',
  },
  {
    id: 'midnight',
    label: 'Midnight',
    from: '#0f1024',
    via: '#25265c',
    to: '#4d4fa3',
    accent: '#c7d2fe',
    glyph: 'midnight',
  },
  {
    id: 'cobalt',
    label: 'Cobalt',
    from: '#0a162e',
    via: '#17387a',
    to: '#2563eb',
    accent: '#bfdbfe',
    glyph: 'cobalt',
  },
  {
    id: 'sage',
    label: 'Sage',
    from: '#112119',
    via: '#234a36',
    to: '#3d825f',
    accent: '#bbf7d0',
    glyph: 'sage',
  },
  {
    id: 'gold',
    label: 'Gold',
    from: '#241b09',
    via: '#6b4d12',
    to: '#c79324',
    accent: '#fde68a',
    glyph: 'gold',
  },
] as const;

export const USERNAME_REGEX = /^[a-z0-9_.]{3,24}$/;
export const AVATAR_PRESET_URL_REGEX = /^avatar:[a-z0-9_-]+$/;
export const MAX_DISPLAY_NAME_LEN = 80;
export const MAX_USERNAME_LEN = 24;
export const MAX_AVATAR_URL_LEN = 500;
export const PROFILE_OVERRIDE_STORAGE_KEY = 'vesper_user_profile_override_v1';

export interface UserProfileOverride {
  uid: string;
  displayName?: string;
  username?: string;
  photoUrl?: string;
}

export function getAvatarPreset(value?: string | null): AvatarPreset | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith('avatar:')) return null;
  const id = trimmed.slice('avatar:'.length);
  return AVATAR_PRESETS.find((preset) => preset.id === id) ?? null;
}

export function toAvatarPresetUrl(presetId: string): string {
  const cleaned = String(presetId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  const match = AVATAR_PRESETS.find((preset) => preset.id === cleaned);
  return match ? `avatar:${match.id}` : '';
}

export function normalizeUsername(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_.]+/g, '')
    .slice(0, MAX_USERNAME_LEN);
}

export function validateUsername(raw: string): { valid: boolean; normalized: string; error?: string } {
  const trimmed = raw.trim().replace(/^@+/, '');
  if (!trimmed) {
    return { valid: true, normalized: '' };
  }
  const lower = trimmed.toLowerCase();
  if (lower.length < 3) {
    return { valid: false, normalized: lower, error: 'Username must be at least 3 characters.' };
  }
  if (lower.length > MAX_USERNAME_LEN) {
    return { valid: false, normalized: lower.slice(0, MAX_USERNAME_LEN), error: 'Username must be 24 characters or fewer.' };
  }
  if (!USERNAME_REGEX.test(lower)) {
    return {
      valid: false,
      normalized: lower,
      error: 'Use only lowercase letters, numbers, underscores, and dots.',
    };
  }
  return { valid: true, normalized: lower };
}

export function validateDisplayName(raw: string): { valid: boolean; cleaned: string; error?: string } {
  const cleaned = raw.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, MAX_DISPLAY_NAME_LEN);
  if (!cleaned) {
    return { valid: false, cleaned: '', error: 'Display name cannot be empty.' };
  }
  return { valid: true, cleaned };
}

export function sanitizeAvatarChoice(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_AVATAR_URL_LEN) return '';
  if (AVATAR_PRESET_URL_REGEX.test(trimmed)) {
    return getAvatarPreset(trimmed) ? trimmed : '';
  }
  if (
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:') ||
    /[\u0000-\u001f\u007f\\\s]/.test(trimmed)
  ) {
    return '';
  }
  if (!trimmed.startsWith('https://')) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return '';
    return parsed.toString().slice(0, MAX_AVATAR_URL_LEN);
  } catch {
    return '';
  }
}

export function formatUserHandle(user: {
  username?: string | null;
  displayName?: string | null;
}): string {
  const normalized = normalizeUsername(user.username);
  if (normalized && USERNAME_REGEX.test(normalized)) {
    return `@${normalized}`;
  }
  return (user.displayName || '').trim() || 'Listener';
}

export function getInitials(displayName?: string | null): string {
  const cleaned = String(displayName || '').trim();
  if (!cleaned) return 'V';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return cleaned.slice(0, 1).toUpperCase();
}

interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem?: (key: string) => void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadLocalProfileOverride(
  uid: string,
  storage?: StorageLike | null
): UserProfileOverride | null {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store || !uid) return null;
  try {
    const raw = store.getItem(PROFILE_OVERRIDE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserProfileOverride>;
    if (!parsed || parsed.uid !== uid) return null;
    const override: UserProfileOverride = { uid };
    if (typeof parsed.displayName === 'string' && parsed.displayName.trim()) {
      override.displayName = parsed.displayName.trim().slice(0, MAX_DISPLAY_NAME_LEN);
    }
    if (typeof parsed.username === 'string') {
      const check = validateUsername(parsed.username);
      if (check.valid) override.username = check.normalized;
    }
    if (typeof parsed.photoUrl === 'string') {
      override.photoUrl = sanitizeAvatarChoice(parsed.photoUrl);
    }
    return override;
  } catch {
    return null;
  }
}

export function saveLocalProfileOverride(
  override: UserProfileOverride,
  storage?: StorageLike | null
): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store || !override.uid) return;
  try {
    store.setItem(
      PROFILE_OVERRIDE_STORAGE_KEY,
      JSON.stringify({
        uid: override.uid,
        ...(typeof override.displayName === 'string'
          ? { displayName: override.displayName.trim().slice(0, MAX_DISPLAY_NAME_LEN) }
          : {}),
        ...(typeof override.username === 'string'
          ? { username: normalizeUsername(override.username) }
          : {}),
        ...(typeof override.photoUrl === 'string'
          ? { photoUrl: sanitizeAvatarChoice(override.photoUrl) }
          : {}),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function clearLocalProfileOverride(storage?: StorageLike | null): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;
  try {
    store.removeItem?.(PROFILE_OVERRIDE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export const LOCAL_AVATAR_STORAGE_PREFIX = 'vesper_local_avatar_v1_';
export const MAX_LOCAL_AVATAR_DATA_URL_LEN = 180_000;
export const ALLOWED_LOCAL_AVATAR_MIME_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export function getLocalAvatarStorageKey(uid: string): string {
  const safeUid = String(uid || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return `${LOCAL_AVATAR_STORAGE_PREFIX}${safeUid}`;
}

/**
 * Validates a resized device-local profile photo data URL strictly for local UI rendering
 * and localStorage. Never sent to Firestore (firestore.rules rejects data:/blob: URLs).
 */
export function isValidLocalAvatarDataUrl(raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_LOCAL_AVATAR_DATA_URL_LEN) return false;
  return ALLOWED_LOCAL_AVATAR_MIME_RE.test(trimmed);
}

export function loadLocalAvatarDataUrl(
  uid: string,
  storage?: StorageLike | null
): string | null {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store || !uid) return null;
  try {
    const raw = store.getItem(getLocalAvatarStorageKey(uid));
    if (!raw || !isValidLocalAvatarDataUrl(raw)) return null;
    return raw.trim();
  } catch {
    return null;
  }
}

export function saveLocalAvatarDataUrl(
  uid: string,
  dataUrl: string,
  storage?: StorageLike | null
): boolean {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store || !uid || !isValidLocalAvatarDataUrl(dataUrl)) return false;
  try {
    store.setItem(getLocalAvatarStorageKey(uid), dataUrl.trim());
    return true;
  } catch {
    return false;
  }
}

export function clearLocalAvatarDataUrl(
  uid: string,
  storage?: StorageLike | null
): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store || !uid) return;
  try {
    store.removeItem?.(getLocalAvatarStorageKey(uid));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Center-crops and resizes a local image file to a compact square data URL suitable for
 * crisp 256×256 avatar display without exceeding localStorage limits.
 */
export async function resizeImageFileToDataUrl(
  file: File,
  options?: { size?: number; quality?: number }
): Promise<string> {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Please choose a valid PNG, JPG, or WebP image file.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Image is too large (max 15 MB).');
  }
  const size = Math.max(64, Math.min(512, Math.round(options?.size ?? 256)));
  const initialQuality = Math.max(0.45, Math.min(0.95, options?.quality ?? 0.86));

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image file.'));
      el.src = objectUrl;
    });

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) {
      throw new Error('Image dimensions could not be read.');
    }

    const side = Math.min(natW, natH);
    const sx = Math.max(0, Math.floor((natW - side) / 2));
    const sy = Math.max(0, Math.floor((natH - side) / 2));

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image compression is unavailable in this browser.');
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#101015';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

    const mimeCandidates: Array<{ mime: string; quality: number }> = [
      { mime: 'image/webp', quality: initialQuality },
      { mime: 'image/jpeg', quality: initialQuality },
      { mime: 'image/webp', quality: 0.72 },
      { mime: 'image/jpeg', quality: 0.72 },
      { mime: 'image/jpeg', quality: 0.56 },
    ];

    for (const candidate of mimeCandidates) {
      const encoded = canvas.toDataURL(candidate.mime, candidate.quality);
      if (isValidLocalAvatarDataUrl(encoded)) {
        return encoded;
      }
    }
    throw new Error('Compressed image exceeded local storage limit. Try a simpler image.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

