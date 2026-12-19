import type { CacheStats } from '../types/music';

/**
 * 256-bucket (00–ff) FNV-1a content-addressed shard helper.
 * Mirrors the planned Rust/Tauri v2 disk cache layout (O(1) bucket lookup + strict LRU cap).
 */
export const CACHE_STORAGE_KEYS = [
  'vesper_online_cache_v1',
  'vesper_mb_cache_v1',
  'vesper_itunes_cache_v1',
  'vesper_lyrics_cache_v1',
  'vesper_audiodb_cache_v1',
] as const;

export const TOTAL_CACHE_BUCKETS = 256;

export function getCacheShardBucket(key: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash & 0xff).toString(16).padStart(2, '0');
}

function estimateUtf8Bytes(str: string): number {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

/** Compute real cache usage, entry counts, and active 00–ff shard spread from localStorage caches. */
export function computeLocalCacheStats(): CacheStats {
  if (typeof localStorage === 'undefined') {
    return { entries: 0, usedBytes: 0, usedMb: 0, activeBuckets: 0, totalBuckets: TOTAL_CACHE_BUCKETS };
  }

  let entries = 0;
  let usedBytes = 0;
  const buckets = new Set<string>();

  for (const storageKey of CACHE_STORAGE_KEYS) {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) continue;
      usedBytes += estimateUtf8Bytes(raw);
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        for (const k of Object.keys(parsed)) {
          entries++;
          buckets.add(getCacheShardBucket(`${storageKey}:${k}`));
        }
      }
    } catch {
      // Ignore malformed cache entries
    }
  }

  return {
    entries,
    usedBytes,
    usedMb: Number((usedBytes / (1024 * 1024)).toFixed(2)),
    activeBuckets: buckets.size,
    totalBuckets: TOTAL_CACHE_BUCKETS,
  };
}

export function formatCacheSize(stats: CacheStats): string {
  if (stats.usedBytes === 0) return '0 KB';
  if (stats.usedBytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(stats.usedBytes / 1024))} KB`;
  }
  return `${stats.usedMb.toFixed(2)} MB`;
}
