import type { ProviderStatus } from '../types/music';

const DEFAULT_STATUS: ProviderStatus = {
  youtube: false,
  jamendo: false,
  audius: true,
  radioBrowser: true,
  deezer: true,
};

/**
 * Fetches server-side provider availability flags (booleans only — never exposes secret keys).
 * Ready to swap with a Tauri v2 `invoke('get_provider_status')` command.
 */
export async function fetchProviderStatus(signal?: AbortSignal): Promise<ProviderStatus> {
  try {
    const res = await fetch('/api/providers/status', {
      signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return DEFAULT_STATUS;
    const data = (await res.json()) as Partial<ProviderStatus>;
    return {
      youtube: Boolean(data.youtube),
      jamendo: Boolean(data.jamendo),
      audius: data.audius !== false,
      radioBrowser: data.radioBrowser !== false,
      deezer: data.deezer !== false,
    };
  } catch {
    return DEFAULT_STATUS;
  }
}
