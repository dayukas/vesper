import type { ProviderStatus } from '../types/music';

const DEFAULT_STATUS: ProviderStatus = {
  youtube: false,
  jamendo: false,
  audius: true,
  radioBrowser: true,
  internetArchive: true,
  deezer: true,
  itunes: true,
  musicBrainz: true,
  coverArtArchive: true,
  theAudioDb: true,
  lrclib: true,
  openverse: true,
  ccmixter: true,
  listenBrainz: true,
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
      internetArchive: data.internetArchive !== false,
      deezer: data.deezer !== false,
      itunes: data.itunes !== false,
      musicBrainz: data.musicBrainz !== false,
      coverArtArchive: data.coverArtArchive !== false,
      theAudioDb: data.theAudioDb !== false,
      lrclib: data.lrclib !== false,
      openverse: data.openverse !== false,
      ccmixter: data.ccmixter !== false,
      listenBrainz: data.listenBrainz !== false,
    };
  } catch {
    return DEFAULT_STATUS;
  }
}
