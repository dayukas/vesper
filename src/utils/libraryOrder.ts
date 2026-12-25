export const LIBRARY_ORDER_STORAGE_KEY = 'vesper_library_order_v1';
export const LIKED_LIBRARY_KEY = 'liked';
export const OFFLINE_LIBRARY_KEY = 'offline';
export const PLAYLIST_LIBRARY_PREFIX = 'pl:';

export function toPlaylistLibraryKey(playlistId: string): string {
  return `${PLAYLIST_LIBRARY_PREFIX}${playlistId}`;
}

export function isPlaylistLibraryKey(key: string): boolean {
  return key.startsWith(PLAYLIST_LIBRARY_PREFIX);
}

export function extractPlaylistIdFromLibraryKey(key: string): string | null {
  if (!isPlaylistLibraryKey(key)) return null;
  const id = key.slice(PLAYLIST_LIBRARY_PREFIX.length);
  return id.length > 0 ? id : null;
}

/**
 * Reconciles a saved custom order for `Your Library` against the current playlist IDs.
 * - Preserves the user's exact drag order for `liked`, `offline`, and existing playlists.
 * - Drops duplicate keys and playlists that no longer exist.
 * - Appends missing built-ins (`liked`, `offline`) at their natural top positions if absent.
 * - Appends newly created/joined/imported playlists at the end in their provided order.
 */
export function reconcileLibraryOrder(
  savedOrder: readonly string[] | null | undefined,
  playlistIds: readonly string[]
): string[] {
  const validPlaylistKeys = new Set(playlistIds.filter(Boolean).map(toPlaylistLibraryKey));
  const result: string[] = [];
  const seen = new Set<string>();

  if (Array.isArray(savedOrder)) {
    for (const rawKey of savedOrder) {
      if (typeof rawKey !== 'string' || !rawKey || seen.has(rawKey)) continue;
      if (rawKey === LIKED_LIBRARY_KEY || rawKey === OFFLINE_LIBRARY_KEY) {
        seen.add(rawKey);
        result.push(rawKey);
      } else if (validPlaylistKeys.has(rawKey)) {
        seen.add(rawKey);
        result.push(rawKey);
      }
    }
  }

  // Ensure built-ins exist without disrupting custom order if already present
  if (!seen.has(OFFLINE_LIBRARY_KEY)) {
    result.unshift(OFFLINE_LIBRARY_KEY);
    seen.add(OFFLINE_LIBRARY_KEY);
  }
  if (!seen.has(LIKED_LIBRARY_KEY)) {
    result.unshift(LIKED_LIBRARY_KEY);
    seen.add(LIKED_LIBRARY_KEY);
  }

  for (const id of playlistIds) {
    if (!id) continue;
    const key = toPlaylistLibraryKey(id);
    if (!seen.has(key)) {
      seen.add(key);
      result.push(key);
    }
  }

  return result;
}

/**
 * Moves `fromKey` before or after `targetKey` inside `order`.
 * Returns `null` if the move would be invalid or a no-op.
 */
export function reorderLibraryOrder(
  order: readonly string[],
  fromKey: string,
  targetKey: string,
  position: 'before' | 'after'
): string[] | null {
  if (!fromKey || !targetKey || fromKey === targetKey) return null;
  const fromIndex = order.indexOf(fromKey);
  const targetIndex = order.indexOf(targetKey);
  if (fromIndex === -1 || targetIndex === -1) return null;

  const rawSlot = position === 'after' ? targetIndex + 1 : targetIndex;
  const adjustedIndex = fromIndex < rawSlot ? rawSlot - 1 : rawSlot;
  const clamped = Math.max(0, Math.min(order.length - 1, adjustedIndex));
  if (clamped === fromIndex) return null;

  const next = order.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(clamped, 0, moved);
  return next;
}

export function loadLibraryOrder(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [LIKED_LIBRARY_KEY, OFFLINE_LIBRARY_KEY];
    const raw = localStorage.getItem(LIBRARY_ORDER_STORAGE_KEY);
    if (!raw) return [LIKED_LIBRARY_KEY, OFFLINE_LIBRARY_KEY];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [LIKED_LIBRARY_KEY, OFFLINE_LIBRARY_KEY];
    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    return [LIKED_LIBRARY_KEY, OFFLINE_LIBRARY_KEY];
  }
}

export function saveLibraryOrder(order: readonly string[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LIBRARY_ORDER_STORAGE_KEY, JSON.stringify(order));
  } catch {
    // Ignore storage quota errors
  }
}
