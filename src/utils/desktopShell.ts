import type { Track } from '../types/music';
import { sanitizePartyUrl } from './partySync';

export type DesktopTrayAction = 'show' | 'toggle_play' | 'next' | 'toggle_mini_click_through';

export const CLOSE_TO_TRAY_STORAGE_KEY = 'vesper_desktop_close_to_tray_v1';
export const DEFAULT_CLOSE_TO_TRAY = true;

interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadCloseToTrayPreference(storage?: StorageLike | null): boolean {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return DEFAULT_CLOSE_TO_TRAY;
  try {
    const raw = store.getItem(CLOSE_TO_TRAY_STORAGE_KEY);
    if (raw === 'false' || raw === '0') return false;
    if (raw === 'true' || raw === '1') return true;
    return DEFAULT_CLOSE_TO_TRAY;
  } catch {
    return DEFAULT_CLOSE_TO_TRAY;
  }
}

export function saveCloseToTrayPreference(
  enabled: boolean,
  storage?: StorageLike | null
): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(CLOSE_TO_TRAY_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function isValidTrayAction(value: unknown): value is DesktopTrayAction {
  return (
    value === 'show' ||
    value === 'toggle_play' ||
    value === 'next' ||
    value === 'toggle_mini_click_through'
  );
}

export function getTrayPlayPauseLabel(isPlaying: boolean): 'Pause' | 'Play' {
  return isPlaying ? 'Pause' : 'Play';
}

export function getTrayMiniClickThroughLabel(locked: boolean): string {
  return locked ? 'Unlock Lyrics (Click-Through)' : 'Lock Lyrics (Click-Through)';
}

export function formatTrayTooltip(info: {
  isPlaying: boolean;
  trackTitle?: string | null;
  trackArtist?: string | null;
}): string {
  const title = info.trackTitle?.trim() || '';
  const artist = info.trackArtist?.trim() || '';
  let full = 'Vesper';
  if (info.isPlaying && title) {
    full = artist ? `Vesper — ${title} · ${artist}` : `Vesper — ${title}`;
  }
  return full.length > 120 ? `${full.slice(0, 119).trimEnd()}…` : full;
}

export const DISCORD_RPC_STORAGE_KEY = 'vesper_desktop_discord_rpc_v1';
export const DEFAULT_DISCORD_RPC_ENABLED = true;

export function loadDiscordRpcPreference(storage?: StorageLike | null): boolean {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return DEFAULT_DISCORD_RPC_ENABLED;
  try {
    const raw = store.getItem(DISCORD_RPC_STORAGE_KEY);
    if (raw === 'false' || raw === '0') return false;
    if (raw === 'true' || raw === '1') return true;
    return DEFAULT_DISCORD_RPC_ENABLED;
  } catch {
    return DEFAULT_DISCORD_RPC_ENABLED;
  }
}

export type DiscordDisplayMode = 'track' | 'artist' | 'app';

export const DISCORD_DISPLAY_MODE_STORAGE_KEY = 'vesper_desktop_discord_display_mode_v1';
export const DEFAULT_DISCORD_DISPLAY_MODE: DiscordDisplayMode = 'track';

export function isValidDiscordDisplayMode(value: unknown): value is DiscordDisplayMode {
  return value === 'track' || value === 'artist' || value === 'app';
}

export function loadDiscordDisplayModePreference(
  storage?: StorageLike | null
): DiscordDisplayMode {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return DEFAULT_DISCORD_DISPLAY_MODE;
  try {
    const raw = store.getItem(DISCORD_DISPLAY_MODE_STORAGE_KEY);
    return isValidDiscordDisplayMode(raw) ? raw : DEFAULT_DISCORD_DISPLAY_MODE;
  } catch {
    return DEFAULT_DISCORD_DISPLAY_MODE;
  }
}

export function saveDiscordDisplayModePreference(
  mode: DiscordDisplayMode,
  storage?: StorageLike | null
): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(
      DISCORD_DISPLAY_MODE_STORAGE_KEY,
      isValidDiscordDisplayMode(mode) ? mode : DEFAULT_DISCORD_DISPLAY_MODE
    );
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export type DiscordPauseBehavior = 'clear' | 'show_paused';

export const DISCORD_PAUSE_BEHAVIOR_STORAGE_KEY = 'vesper_desktop_discord_pause_behavior_v1';
export const DEFAULT_DISCORD_PAUSE_BEHAVIOR: DiscordPauseBehavior = 'clear';

export function isValidDiscordPauseBehavior(value: unknown): value is DiscordPauseBehavior {
  return value === 'clear' || value === 'show_paused';
}

export function loadDiscordPauseBehaviorPreference(
  storage?: StorageLike | null
): DiscordPauseBehavior {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return DEFAULT_DISCORD_PAUSE_BEHAVIOR;
  try {
    const raw = store.getItem(DISCORD_PAUSE_BEHAVIOR_STORAGE_KEY);
    return isValidDiscordPauseBehavior(raw) ? raw : DEFAULT_DISCORD_PAUSE_BEHAVIOR;
  } catch {
    return DEFAULT_DISCORD_PAUSE_BEHAVIOR;
  }
}

export function saveDiscordPauseBehaviorPreference(
  behavior: DiscordPauseBehavior,
  storage?: StorageLike | null
): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(
      DISCORD_PAUSE_BEHAVIOR_STORAGE_KEY,
      isValidDiscordPauseBehavior(behavior) ? behavior : DEFAULT_DISCORD_PAUSE_BEHAVIOR
    );
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function saveDiscordRpcPreference(
  enabled: boolean,
  storage?: StorageLike | null
): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(DISCORD_RPC_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota / privacy errors
  }
}

export function sanitizeDiscordArtworkUrl(raw?: string | null): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > 256) return null;
  if (!trimmed.startsWith('https://')) return null;
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return null;
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('tauri.localhost') ||
    lower.startsWith('https://localhost') ||
    lower.startsWith('https://127.0.0.1')
  ) {
    return null;
  }
  return trimmed;
}

export const VESPER_DISCORD_WEB_URL = 'https://vesper.ds-yukas.workers.dev';
export const VESPER_DISCORD_LOGO_URL = `${VESPER_DISCORD_WEB_URL}/pwa-512x512.png`;

const DISCORD_IGNORED_ALBUMS = new Set([
  'single',
  'unknown album',
  'unknown',
  'vesper',
  'music',
  'youtube music',
  'youtube',
  'audius',
  'deezer',
  'jamendo',
  'soundcloud',
  'internet archive',
  'hearthis.at',
  'openverse',
  'ccmixter',
  'fma',
  'preview',
  'shared track',
  'listen along',
  'various artists',
]);

export function sanitizeDiscordAlbumForPresence(
  album?: string | null,
  title?: string | null,
  artist?: string | null
): string | null {
  const trimmed = String(album || '').trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (DISCORD_IGNORED_ALBUMS.has(lower)) return null;
  if (lower.endsWith(' - single') || lower.endsWith(' (single)')) return null;
  if (title && lower === title.trim().toLowerCase()) return null;
  if (artist && lower === artist.trim().toLowerCase()) return null;
  return trimmed;
}

export function buildDiscordPresenceText(info: {
  isPlaying: boolean;
  trackTitle?: string | null;
  trackArtist?: string | null;
  trackAlbum?: string | null;
  positionSec?: number | null;
  listenerName?: string | null;
}): { details: string; state: string; largeText: string | null } {
  const title = String(info.trackTitle || '').trim();
  const artist = String(info.trackArtist || '').trim();
  const listener = String(info.listenerName || '').trim();

  if (!title) {
    return {
      details: 'Browsing library',
      state: listener || 'Picking the next track',
      largeText: null,
    };
  }

  const album = sanitizeDiscordAlbumForPresence(info.trackAlbum, title, artist);
  const pausedStamp = formatSyncTimestamp(
    typeof info.positionSec === 'number' && Number.isFinite(info.positionSec) ? info.positionSec : 0
  );

  let state: string;
  let stateUsedAlbum = false;
  if (!info.isPlaying) {
    state = artist ? `${artist} · Paused at ${pausedStamp}` : `Paused at ${pausedStamp}`;
  } else if (artist) {
    state = artist;
  } else if (album) {
    state = album;
    stateUsedAlbum = true;
  } else {
    state = 'Picking a track';
  }

  return {
    details: title,
    state,
    largeText: album && !stateUsedAlbum ? album : null,
  };
}

const DISCORD_SOURCE_TO_CODE: Record<string, string> = {
  youtube: 'yt',
  audius: 'au',
  deezer: 'dz',
  preview: 'pv',
  jamendo: 'jm',
  archive: 'ar',
  openverse: 'ov',
  ccmixter: 'cc',
  hearthis: 'ht',
  fma: 'fm',
};

const DISCORD_CODE_TO_SOURCE: Record<string, Track['source']> = Object.fromEntries(
  Object.entries(DISCORD_SOURCE_TO_CODE).map(([src, code]) => [code, src as Track['source']])
) as Record<string, Track['source']>;

const DISCORD_SOURCE_LABELS: Record<string, string> = {
  youtube: 'YouTube Music',
  audius: 'Audius',
  deezer: 'Deezer',
  preview: 'Preview',
  jamendo: 'Jamendo',
  archive: 'Internet Archive',
  openverse: 'Openverse',
  ccmixter: 'ccMixter',
  hearthis: 'HearThis.at',
  fma: 'FMA',
};

const DISCORD_YT_ID_RE = /^[a-zA-Z0-9_-]{6,24}$/;
const DISCORD_LISTEN_ID_RE = /^[A-Z0-9]{6,12}$/;
// Reserve space inside Discord's 512-byte button URL limit so appended `&at=...&listen=1` never truncates.
const MAX_DISCORD_BASE_TRACK_URL_LEN = 480;

export function sanitizeDiscordButtonUrl(raw?: string | null): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > 512) return null;
  if (!trimmed.startsWith('https://')) return null;
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return null;
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('tauri.localhost') ||
    lower.startsWith('https://localhost') ||
    lower.startsWith('https://127.0.0.1')
  ) {
    return null;
  }
  if (
    lower !== VESPER_DISCORD_WEB_URL &&
    !lower.startsWith(`${VESPER_DISCORD_WEB_URL}/`) &&
    !lower.startsWith(`${VESPER_DISCORD_WEB_URL}?`) &&
    !lower.startsWith(`${VESPER_DISCORD_WEB_URL}#`)
  ) {
    return null;
  }
  return trimmed;
}

function buildCompactTrackQueryParams(info: {
  trackTitle?: string | null;
  trackArtist?: string | null;
  source?: Track['source'] | null;
  youtubeVideoId?: string | null;
  streamUrl?: string | null;
  durationSec?: number | null;
  artworkUrl?: string | null;
  isPreview?: boolean;
}): URLSearchParams | null {
  const title = String(info.trackTitle || '').trim();
  if (!title) return null;
  const artist = String(info.trackArtist || '').trim();
  const dur =
    typeof info.durationSec === 'number' && Number.isFinite(info.durationSec) && info.durationSec > 0
      ? Math.round(info.durationSec)
      : 0;
  const ytId =
    typeof info.youtubeVideoId === 'string' && DISCORD_YT_ID_RE.test(info.youtubeVideoId.trim())
      ? info.youtubeVideoId.trim()
      : null;

  // Fast direct YouTube playback path: zero search delay when friends click Play Track / Listen Along.
  if (ytId) {
    const candidates: Array<{ ti: number; ar: number; includeArt: boolean }> = [
      { ti: 72, ar: 56, includeArt: true },
      { ti: 64, ar: 48, includeArt: false },
      { ti: 40, ar: 30, includeArt: false },
      { ti: 20, ar: 16, includeArt: false },
    ];
    for (const cfg of candidates) {
      const p = new URLSearchParams();
      p.set('v', ytId);
      const shortTi = title.slice(0, cfg.ti);
      const shortAr = artist.slice(0, cfg.ar);
      if (shortTi) p.set('ti', shortTi);
      if (shortAr) p.set('ar', shortAr);
      if (dur > 0) p.set('du', String(dur));
      if (cfg.includeArt && info.artworkUrl && info.artworkUrl.startsWith('https://')) {
        p.set('im', info.artworkUrl);
      }
      if (`${VESPER_DISCORD_WEB_URL}/?${p.toString()}`.length <= MAX_DISCORD_BASE_TRACK_URL_LEN) {
        return p;
      }
    }
    const minimal = new URLSearchParams();
    minimal.set('v', ytId);
    if (dur > 0) minimal.set('du', String(dur));
    return minimal;
  }

  // Direct non-YouTube HTTPS stream playback path when URL fits cleanly under Discord's limit.
  const sourceCode = info.source ? DISCORD_SOURCE_TO_CODE[info.source] : undefined;
  const safeStream = sanitizePartyUrl(info.streamUrl ?? undefined);
  if (sourceCode && sourceCode !== 'yt' && safeStream && safeStream.startsWith('https://')) {
    const p = new URLSearchParams();
    p.set('s', sourceCode);
    p.set('su', safeStream);
    p.set('ti', title.slice(0, 64));
    if (artist) p.set('ar', artist.slice(0, 48));
    if (dur > 0) p.set('du', String(dur));
    if (info.isPreview) p.set('pv', '1');
    if (`${VESPER_DISCORD_WEB_URL}/?${p.toString()}`.length <= MAX_DISCORD_BASE_TRACK_URL_LEN) {
      return p;
    }
  }

  // Fallback legacy query URL (still resolves silently in background without jumping to Search view).
  return null;
}

export function buildDiscordTrackUrl(info: {
  trackTitle?: string | null;
  trackArtist?: string | null;
  trackId?: string | null;
  source?: Track['source'] | null;
  youtubeVideoId?: string | null;
  streamUrl?: string | null;
  durationSec?: number | null;
  artworkUrl?: string | null;
  isPreview?: boolean;
}): string | null {
  const title = String(info.trackTitle || '').trim();
  if (!title) return null;

  const directParams = buildCompactTrackQueryParams(info);
  if (directParams) {
    const directUrl = `${VESPER_DISCORD_WEB_URL}/?${directParams.toString()}`;
    const sanitized = sanitizeDiscordButtonUrl(directUrl);
    if (sanitized) return sanitized;
  }

  const artist = String(info.trackArtist || '').trim();
  const query = artist ? `${title} ${artist}` : title;
  const url = `${VESPER_DISCORD_WEB_URL}/?q=${encodeURIComponent(query.slice(0, 120))}`;
  return sanitizeDiscordButtonUrl(url);
}

export function buildDiscordListenAlongUrl(info: {
  listenSessionId?: string | null;
  trackTitle?: string | null;
  trackArtist?: string | null;
  source?: Track['source'] | null;
  youtubeVideoId?: string | null;
  streamUrl?: string | null;
  durationSec?: number | null;
  isPlaying?: boolean;
  positionSec?: number | null;
  nowSec?: number;
}): string | null {
  const cleanedSession = String(info.listenSessionId || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
  if (!DISCORD_LISTEN_ID_RE.test(cleanedSession)) return null;

  const nowSec = Number.isFinite(info.nowSec) ? Math.floor(Number(info.nowSec)) : Math.floor(Date.now() / 1000);
  const pos =
    typeof info.positionSec === 'number' && Number.isFinite(info.positionSec) && info.positionSec > 0
      ? Math.round(info.positionSec)
      : 0;

  const p = new URLSearchParams();
  p.set('la', cleanedSession);
  p.set('listen', '1');
  if (typeof info.youtubeVideoId === 'string' && DISCORD_YT_ID_RE.test(info.youtubeVideoId.trim())) {
    p.set('v', info.youtubeVideoId.trim());
  }
  const ti = String(info.trackTitle || '').trim().slice(0, 56);
  const ar = String(info.trackArtist || '').trim().slice(0, 44);
  if (ti) p.set('ti', ti);
  if (ar) p.set('ar', ar);
  if (typeof info.durationSec === 'number' && Number.isFinite(info.durationSec) && info.durationSec > 0) {
    p.set('du', String(Math.round(info.durationSec)));
  }
  if (info.isPlaying) {
    p.set('at', String(Math.max(1, nowSec - pos)));
  } else if (pos > 0) {
    p.set('t', String(pos));
  }

  const candidate = sanitizeDiscordButtonUrl(`${VESPER_DISCORD_WEB_URL}/?${p.toString()}`);
  if (candidate) return candidate;

  const fallback = new URLSearchParams();
  fallback.set('la', cleanedSession);
  fallback.set('listen', '1');
  if (typeof info.youtubeVideoId === 'string' && DISCORD_YT_ID_RE.test(info.youtubeVideoId.trim())) {
    fallback.set('v', info.youtubeVideoId.trim());
  }
  return sanitizeDiscordButtonUrl(`${VESPER_DISCORD_WEB_URL}/?${fallback.toString()}`);
}

export function buildDiscordPartyUrl(partyCode?: string | null): string | null {
  const cleaned = String(partyCode || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  if (!/^[A-Z0-9]{4,8}$/.test(cleaned)) return null;
  return sanitizeDiscordButtonUrl(`${VESPER_DISCORD_WEB_URL}/?party=${encodeURIComponent(cleaned)}`);
}

export function buildDiscordArtistUrl(artistName?: string | null): string | null {
  const artist = String(artistName || '').trim();
  if (!artist) return null;
  const primaryArtist = artist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]?.trim() || artist;
  const url = `${VESPER_DISCORD_WEB_URL}/?q=${encodeURIComponent(primaryArtist.slice(0, 100))}`;
  return sanitizeDiscordButtonUrl(url);
}

export interface DiscordPresenceSnapshot {
  key: string;
  isPlaying: boolean;
  positionSec: number;
  sentAtMs: number;
}

export function buildDiscordPresenceKey(info: {
  isPlaying: boolean;
  trackId?: string | null;
  trackTitle?: string | null;
  trackArtist?: string | null;
  trackAlbum?: string | null;
  artworkUrl?: string | null;
  trackUrl?: string | null;
  artistUrl?: string | null;
  partyUrl?: string | null;
  partyId?: string | null;
  partySize?: number | null;
  partyMax?: number | null;
  listenerName?: string | null;
  displayMode?: DiscordDisplayMode | null;
  pauseBehavior?: DiscordPauseBehavior | null;
  durationSec?: number | null;
}): string {
  return JSON.stringify([
    info.isPlaying ? 1 : 0,
    info.trackId || '',
    info.trackTitle || '',
    info.trackArtist || '',
    info.trackAlbum || '',
    info.artworkUrl || '',
    info.trackUrl || '',
    info.artistUrl || '',
    info.partyUrl || '',
    info.partyId || '',
    Number.isFinite(info.partySize) ? Number(info.partySize) : 0,
    Number.isFinite(info.partyMax) ? Number(info.partyMax) : 0,
    info.listenerName || '',
    info.displayMode || DEFAULT_DISCORD_DISPLAY_MODE,
    info.pauseBehavior || DEFAULT_DISCORD_PAUSE_BEHAVIOR,
    Math.round(Number.isFinite(info.durationSec) ? Number(info.durationSec) : 0),
  ]);
}

export interface DiscordDeepLink {
  query: string;
  listenAlong: boolean;
  autoplay: boolean;
  startAtSec: number | null;
  targetPositionSec: number | null;
  directTrack?: Track | null;
  listenSessionId?: string | null;
}

const MAX_DEEP_LINK_AGE_SEC = 1800;
const MAX_DEEP_LINK_SEEK_SEC = 3600;

function parseDirectDiscordTrack(params: URLSearchParams): Track | null {
  const rawYt = (params.get('v') || '').trim();
  const title = (params.get('ti') || '').trim().slice(0, 120);
  const artist = (params.get('ar') || '').trim().slice(0, 100) || 'Unknown Artist';
  const rawDur = Number(params.get('du'));
  const durationSec = Number.isFinite(rawDur) && rawDur > 0 ? Math.min(36000, Math.round(rawDur)) : 180;
  const rawArt = sanitizePartyUrl(params.get('im') || undefined);
  const safeArt = rawArt && rawArt.startsWith('https://') ? rawArt : undefined;
  const today = new Date().toISOString().slice(0, 10);

  if (rawYt && DISCORD_YT_ID_RE.test(rawYt)) {
    return {
      id: `yt-${rawYt}`,
      title: title || 'YouTube Track',
      artist,
      album: 'YouTube Music',
      durationSec,
      source: 'youtube',
      playable: true,
      youtubeVideoId: rawYt,
      formatLabel: 'YouTube Music',
      genre: 'Music',
      plays: 0,
      addedAt: today,
      artwork: {
        imageUrl: safeArt || `https://i.ytimg.com/vi/${rawYt}/hqdefault.jpg`,
        palette: ['#141418', '#3a0d1c', '#D01840'],
        motif: 'waves',
      },
    };
  }

  const rawSourceCode = (params.get('s') || '').trim().toLowerCase();
  const mappedSource = DISCORD_CODE_TO_SOURCE[rawSourceCode];
  const rawStream = sanitizePartyUrl(params.get('su') || undefined);
  if (mappedSource && mappedSource !== 'youtube' && rawStream && rawStream.startsWith('https://')) {
    const safeSlug = rawStream.replace(/[^a-zA-Z0-9]/g, '').slice(-16) || 'stream';
    return {
      id: `dl-${rawSourceCode}-${safeSlug}`,
      title: title || 'Shared Track',
      artist,
      album: DISCORD_SOURCE_LABELS[mappedSource] || 'Shared Track',
      durationSec,
      source: mappedSource,
      playable: true,
      streamUrl: rawStream,
      isPreview: params.get('pv') === '1',
      formatLabel: DISCORD_SOURCE_LABELS[mappedSource] || 'Stream',
      genre: 'Music',
      plays: 0,
      addedAt: today,
      artwork: {
        imageUrl: safeArt,
        palette: ['#141418', '#3a0d1c', '#D01840'],
        motif: 'waves',
      },
    };
  }

  return null;
}

export function parseDiscordDeepLink(
  search: string,
  nowSec: number = Date.now() / 1000
): DiscordDeepLink | null {
  try {
    const params = new URLSearchParams(search);
    const directTrack = parseDirectDiscordTrack(params);
    const rawLa = (params.get('la') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    const listenSessionId = DISCORD_LISTEN_ID_RE.test(rawLa) ? rawLa : null;

    const rawQuery = (params.get('q') || '').trim().slice(0, 120);
    const query =
      rawQuery ||
      (directTrack ? `${directTrack.title} ${directTrack.artist}`.trim().slice(0, 120) : '');

    if (!query && !directTrack && !listenSessionId) return null;

    const listenAlong = params.get('listen') === '1' || Boolean(listenSessionId);
    const autoplay = params.get('autoplay') === '1' || Boolean(directTrack && !listenAlong);

    let startAtSec: number | null = null;
    const rawAt = params.get('at');
    if (rawAt && /^\d+$/.test(rawAt)) {
      const parsedAt = Number(rawAt);
      const ageSec = nowSec - parsedAt;
      if (Number.isFinite(parsedAt) && parsedAt > 0 && ageSec >= -5 && ageSec <= MAX_DEEP_LINK_AGE_SEC) {
        startAtSec = parsedAt;
      }
    }

    let targetPositionSec: number | null = null;
    const rawT = params.get('t');
    if (rawT && /^\d+$/.test(rawT)) {
      const parsedT = Number(rawT);
      if (Number.isFinite(parsedT) && parsedT >= 0 && parsedT <= MAX_DEEP_LINK_SEEK_SEC) {
        targetPositionSec = parsedT;
      }
    }

    const result: DiscordDeepLink = {
      query,
      listenAlong,
      autoplay,
      startAtSec,
      targetPositionSec,
    };
    if (directTrack) result.directTrack = directTrack;
    if (listenSessionId) result.listenSessionId = listenSessionId;
    return result;
  } catch {
    return null;
  }
}

export function computeDiscordDeepLinkSeekSec(
  deepLink: Pick<DiscordDeepLink, 'startAtSec' | 'targetPositionSec'>,
  durationSec?: number | null,
  nowSec: number = Date.now() / 1000
): number {
  const safeDuration =
    typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
      ? durationSec
      : null;

  let desired = 0;
  if (deepLink.startAtSec !== null && Number.isFinite(deepLink.startAtSec)) {
    desired = Math.max(0, Math.floor(nowSec - deepLink.startAtSec));
  } else if (deepLink.targetPositionSec !== null && Number.isFinite(deepLink.targetPositionSec)) {
    desired = Math.max(0, Math.floor(deepLink.targetPositionSec));
  }

  if (safeDuration !== null) {
    const maxSeek = Math.max(0, Math.floor(safeDuration) - 2);
    // If the live song has already ended by the time a friend clicks, restart cleanly at 0:00.
    if (deepLink.startAtSec !== null && desired >= maxSeek) {
      return 0;
    }
    return Math.min(desired, maxSeek);
  }
  return Math.min(desired, MAX_DEEP_LINK_SEEK_SEC);
}

export function formatSyncTimestamp(sec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

/**
 * Returns true when Discord IPC should be refreshed:
 * - first update or metadata/play-state changed
 * - playback seek drifted >= 3s from the wall-clock position predicted from the last update
 * - paused seek jumped >= 3s (updates the Listen Along ?t= link without spamming when idle)
 */
export function shouldPushDiscordPresenceUpdate(
  prev: DiscordPresenceSnapshot | null,
  next: { key: string; isPlaying: boolean; positionSec: number; nowMs: number },
  driftThresholdSec = 3
): boolean {
  if (!prev || prev.key !== next.key) return true;
  if (!next.isPlaying) {
    return Math.abs(next.positionSec - prev.positionSec) >= driftThresholdSec;
  }
  const elapsedSec = Math.max(0, (next.nowMs - prev.sentAtMs) / 1000);
  const predictedPos = prev.positionSec + elapsedSec;
  return Math.abs(next.positionSec - predictedPos) >= driftThresholdSec;
}
