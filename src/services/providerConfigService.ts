import type { ProviderStatus } from '../types/music';

const DEFAULT_STATUS: ProviderStatus = {
  youtube: false,
  jamendo: false,
  audius: true,
  hearthis: true,
  internetArchive: true,
  fma: true,
  deezer: true,
  itunes: true,
  musicBrainz: true,
  coverArtArchive: true,
  theAudioDb: true,
  lrclib: true,
  openverse: true,
  ccmixter: true,
  wikimedia: true,
  phishin: true,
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
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return DEFAULT_STATUS;
    const data = (await res.json()) as Partial<ProviderStatus>;
    return {
      youtube: Boolean(data.youtube),
      jamendo: Boolean(data.jamendo),
      audius: data.audius !== false,
      hearthis: data.hearthis !== false,
      internetArchive: data.internetArchive !== false,
      fma: data.fma !== false,
      deezer: data.deezer !== false,
      itunes: data.itunes !== false,
      musicBrainz: data.musicBrainz !== false,
      coverArtArchive: data.coverArtArchive !== false,
      theAudioDb: data.theAudioDb !== false,
      lrclib: data.lrclib !== false,
      openverse: data.openverse !== false,
      ccmixter: data.ccmixter !== false,
      wikimedia: data.wikimedia !== false,
      phishin: data.phishin !== false,
      listenBrainz: data.listenBrainz !== false,
    };
  } catch {
    return DEFAULT_STATUS;
  }
}
