import type { Track } from '../types/music';
import type { CloudUserInfo } from './cloudSync';
import { sanitizePartyUrl } from './partySync';
import { VESPER_DISCORD_WEB_URL } from './desktopShell';

export const LISTEN_SESSION_COLLECTION = 'listenSessions';
export const LISTEN_SESSION_MAX_AGE_MS = 6 * 60 * 60 * 1000;
export const LISTEN_SESSION_MAX_LISTENERS = 25;
export const LISTEN_DRIFT_SEEK_SEC = 2.4;
export const LISTEN_FORCE_SEEK_SEC = 0.8;

const LISTEN_ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LISTEN_ID_REGEX = /^[A-Z0-9]{6,12}$/;
const YT_ID_REGEX = /^[a-zA-Z0-9_-]{6,24}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

const ALLOWED_SOURCES = new Set<Track['source']>([
  'youtube',
  'audius',
  'hearthis',
  'deezer',
  'preview',
  'jamendo',
  'archive',
  'fma',
  'openverse',
  'ccmixter',
]);

export type ListenAlongRole = 'idle' | 'host' | 'listener';
export type ListenAlongStatus =
  | 'idle'
  | 'connecting'
  | 'live'
  | 'ended'
  | 'permission_denied'
  | 'error';

export interface ListenSessionTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  source: Track['source'];
  youtubeVideoId: string;
  streamUrl: string;
  isPreview: boolean;
  artworkUrl: string;
  palette: [string, string, string];
}

export interface ListenSessionDoc {
  sessionId: string;
  hostUid: string;
  hostName: string;
  hostUsername: string;
  hostPhotoUrl: string;
  active: boolean;
  track: ListenSessionTrack;
  isPlaying: boolean;
  positionSec: number;
  playbackRate: number;
  anchorMs: number;
  updatedAt?: unknown;
  createdAt?: unknown;
}

export interface ListenSessionListenerDoc {
  uid: string;
  displayName: string;
  photoUrl: string;
  joinedAt?: unknown;
}

function cleanText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || fallback).slice(0, maxLen);
}

function sanitizePalette(raw: unknown): [string, string, string] {
  if (!Array.isArray(raw) || raw.length < 3) {
    return ['#141418', '#3a0d1c', '#D01840'];
  }
  return [
    typeof raw[0] === 'string' && HEX_COLOR_RE.test(raw[0].trim()) ? raw[0].trim() : '#141418',
    typeof raw[1] === 'string' && HEX_COLOR_RE.test(raw[1].trim()) ? raw[1].trim() : '#3a0d1c',
    typeof raw[2] === 'string' && HEX_COLOR_RE.test(raw[2].trim()) ? raw[2].trim() : '#D01840',
  ];
}

function sanitizeAvatarUrl(raw: unknown): string {
  const val = cleanText(raw, 500, '');
  if (!val) return '';
  if (/^avatar:[a-z0-9_-]+$/.test(val)) return val;
  if (val.startsWith('https://')) return val;
  return '';
}

function sanitizeSafeId(raw: unknown, fallback = 'tr-live'): string {
  const cleaned = cleanText(raw, 128, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  return cleaned || fallback;
}

export function normalizeListenSessionId(raw?: string | null): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}

export function isValidListenSessionId(raw?: string | null): boolean {
  const normalized = normalizeListenSessionId(raw);
  return LISTEN_ID_REGEX.test(normalized) && normalized === String(raw || '').trim().toUpperCase();
}

export function generateListenSessionId(length = 8): string {
  const safeLen = Math.max(6, Math.min(12, Math.floor(length)));
  let out = '';
  const cryptoObj = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObj?.getRandomValues) {
    const bytes = new Uint8Array(safeLen);
    cryptoObj.getRandomValues(bytes);
    for (let i = 0; i < safeLen; i += 1) {
      out += LISTEN_ID_ALPHABET[bytes[i] % LISTEN_ID_ALPHABET.length];
    }
    return out;
  }
  for (let i = 0; i < safeLen; i += 1) {
    out += LISTEN_ID_ALPHABET[Math.floor(Math.random() * LISTEN_ID_ALPHABET.length)];
  }
  return out;
}

export function extractListenSessionIdFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('la');
    if (!raw) return null;
    const normalized = normalizeListenSessionId(raw);
    return LISTEN_ID_REGEX.test(normalized) ? normalized : null;
  } catch {
    return null;
  }
}

export function trackToListenSessionTrack(track: Track | null | undefined): ListenSessionTrack | null {
  if (!track || !track.playable || track.isLive) return null;
  if (!ALLOWED_SOURCES.has(track.source)) return null;

  const ytId =
    typeof track.youtubeVideoId === 'string' && YT_ID_REGEX.test(track.youtubeVideoId.trim())
      ? track.youtubeVideoId.trim()
      : '';
  const streamUrl = sanitizePartyUrl(track.streamUrl) || '';

  if (track.source === 'youtube' && !ytId) return null;
  if (track.source !== 'youtube' && !streamUrl) return null;

  const durationRaw = Number(track.durationSec);
  const durationSec =
    Number.isFinite(durationRaw) && durationRaw > 0 ? Math.min(36000, Math.round(durationRaw)) : 180;

  const artworkUrl = sanitizePartyUrl(track.artwork?.imageUrl) || '';
  const safeArt = artworkUrl.startsWith('https://') ? artworkUrl.slice(0, 600) : '';

  return {
    id: sanitizeSafeId(track.id),
    title: cleanText(track.title, 180, 'Unknown Title'),
    artist: cleanText(track.artist, 180, 'Unknown Artist'),
    album: cleanText(track.album, 180, ''),
    durationSec,
    source: track.source,
    youtubeVideoId: ytId,
    streamUrl: track.source === 'youtube' ? '' : streamUrl.slice(0, 1200),
    isPreview: Boolean(track.isPreview),
    artworkUrl: safeArt,
    palette: sanitizePalette(track.artwork?.palette),
  };
}

export function listenSessionTrackToTrack(st: ListenSessionTrack): Track {
  const safeStream = sanitizePartyUrl(st.streamUrl);
  const safeArt = sanitizePartyUrl(st.artworkUrl);
  const sourceLabels: Record<string, string> = {
    youtube: 'YouTube Music',
    audius: 'Audius',
    hearthis: 'HearThis.at',
    deezer: 'Deezer',
    preview: 'Preview',
    jamendo: 'Jamendo',
    archive: 'Internet Archive',
    fma: 'FMA',
    openverse: 'Openverse',
    ccmixter: 'ccMixter',
  };
  return {
    id: sanitizeSafeId(st.id),
    title: cleanText(st.title, 180, 'Unknown Title'),
    artist: cleanText(st.artist, 180, 'Unknown Artist'),
    album: cleanText(st.album, 180, sourceLabels[st.source] || 'Listen Along'),
    durationSec: Number.isFinite(st.durationSec) && st.durationSec > 0 ? st.durationSec : 180,
    source: ALLOWED_SOURCES.has(st.source) ? st.source : 'youtube',
    playable: true,
    youtubeVideoId: YT_ID_REGEX.test(st.youtubeVideoId || '') ? st.youtubeVideoId : undefined,
    streamUrl: st.source === 'youtube' ? undefined : safeStream,
    isPreview: Boolean(st.isPreview),
    formatLabel: sourceLabels[st.source] || 'Stream',
    genre: 'Music',
    plays: 0,
    addedAt: new Date().toISOString().slice(0, 10),
    artwork: {
      imageUrl: safeArt,
      palette: sanitizePalette(st.palette),
      motif: 'waves',
    },
  };
}

export function buildListenSessionHostPayload(params: {
  sessionId: string;
  user: CloudUserInfo;
  track: ListenSessionTrack;
  isPlaying: boolean;
  positionSec: number;
  playbackRate: number;
  nowMs?: number;
}): Omit<ListenSessionDoc, 'createdAt' | 'updatedAt'> {
  const nowMs = Number.isFinite(params.nowMs) ? Number(params.nowMs) : Date.now();
  const safeDur = params.track.durationSec > 0 ? params.track.durationSec : 3600;
  const safePos = Number.isFinite(params.positionSec)
    ? Math.max(0, Math.min(safeDur, Math.round(params.positionSec * 10) / 10))
    : 0;
  const safeRate = Number.isFinite(params.playbackRate)
    ? Math.max(0.5, Math.min(2, Math.round(params.playbackRate * 100) / 100))
    : 1;
  const username = cleanText(params.user.username || '', 24, '')
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '');
  const validUsername = username.length >= 3 ? username : '';

  return {
    sessionId: normalizeListenSessionId(params.sessionId),
    hostUid: sanitizeSafeId(params.user.uid, 'user'),
    hostName: cleanText(params.user.displayName, 80, 'Vesper Host'),
    hostUsername: validUsername,
    hostPhotoUrl: sanitizeAvatarUrl(params.user.photoUrl),
    active: true,
    track: params.track,
    isPlaying: Boolean(params.isPlaying),
    positionSec: safePos,
    playbackRate: safeRate,
    anchorMs: Math.round(nowMs),
  };
}

export function computeListenSessionPosition(
  session: Pick<ListenSessionDoc, 'isPlaying' | 'positionSec' | 'playbackRate' | 'anchorMs' | 'track'>,
  nowMs: number = Date.now()
): number {
  const base = Number.isFinite(session.positionSec) ? Math.max(0, session.positionSec) : 0;
  const dur =
    typeof session.track?.durationSec === 'number' &&
    Number.isFinite(session.track.durationSec) &&
    session.track.durationSec > 0
      ? session.track.durationSec
      : null;

  if (!session.isPlaying) {
    return dur !== null ? Math.min(dur, base) : base;
  }

  const rate =
    typeof session.playbackRate === 'number' && Number.isFinite(session.playbackRate)
      ? Math.max(0.5, Math.min(2, session.playbackRate))
      : 1;
  const elapsedSec =
    typeof session.anchorMs === 'number' && Number.isFinite(session.anchorMs)
      ? Math.max(0, (nowMs - session.anchorMs) / 1000)
      : 0;
  const computed = base + elapsedSec * rate;
  return dur !== null ? Math.min(Math.max(0, dur - 1), computed) : computed;
}

export function shouldSeekForListenSync(
  localSec: number,
  targetSec: number,
  options?: { force?: boolean; driftThresholdSec?: number }
): boolean {
  if (!Number.isFinite(localSec) || !Number.isFinite(targetSec)) return false;
  const threshold = options?.force
    ? LISTEN_FORCE_SEEK_SEC
    : options?.driftThresholdSec ?? LISTEN_DRIFT_SEEK_SEC;
  return Math.abs(localSec - targetSec) > threshold;
}

export function isListenSessionStale(
  session: Pick<ListenSessionDoc, 'active' | 'anchorMs'> | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!session || !session.active) return true;
  if (!Number.isFinite(session.anchorMs)) return false;
  return nowMs - session.anchorMs > LISTEN_SESSION_MAX_AGE_MS;
}

export function buildListenAlongInviteUrl(
  sessionId: string,
  track?: Track | null,
  options?: {
    baseUrl?: string;
    isPlaying?: boolean;
    positionSec?: number;
    nowSec?: number;
  }
): string | null {
  const code = normalizeListenSessionId(sessionId);
  if (!LISTEN_ID_REGEX.test(code)) return null;
  const base = (options?.baseUrl || VESPER_DISCORD_WEB_URL).replace(/\/+$/, '');
  const nowSec = Number.isFinite(options?.nowSec) ? Number(options?.nowSec) : Math.floor(Date.now() / 1000);

  const params = new URLSearchParams();
  params.set('la', code);
  params.set('listen', '1');

  if (track?.youtubeVideoId && YT_ID_REGEX.test(track.youtubeVideoId.trim())) {
    params.set('v', track.youtubeVideoId.trim());
    const ti = track.title.trim().slice(0, 60);
    const ar = track.artist.trim().slice(0, 48);
    if (ti) params.set('ti', ti);
    if (ar) params.set('ar', ar);
    if (Number.isFinite(track.durationSec) && track.durationSec > 0) {
      params.set('du', String(Math.round(track.durationSec)));
    }
  } else if (track?.title) {
    params.set('ti', track.title.trim().slice(0, 60));
    if (track.artist) params.set('ar', track.artist.trim().slice(0, 48));
  }

  const pos = Number.isFinite(options?.positionSec) ? Math.max(0, Math.round(Number(options?.positionSec))) : 0;
  if (options?.isPlaying) {
    params.set('at', String(Math.max(1, Math.round(nowSec) - pos)));
  } else if (pos > 0) {
    params.set('t', String(pos));
  }

  const candidate = `${base}/?${params.toString()}`;
  if (candidate.length <= 512) return candidate;

  // Compact fallback strictly preserving la= and v=
  const minimal = new URLSearchParams();
  minimal.set('la', code);
  minimal.set('listen', '1');
  if (track?.youtubeVideoId && YT_ID_REGEX.test(track.youtubeVideoId.trim())) {
    minimal.set('v', track.youtubeVideoId.trim());
  }
  return `${base}/?${minimal.toString()}`;
}

export function sanitizeIncomingListenSession(raw: unknown): ListenSessionDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const sessionId = normalizeListenSessionId(typeof obj.sessionId === 'string' ? obj.sessionId : '');
  if (!LISTEN_ID_REGEX.test(sessionId)) return null;
  const hostUid = typeof obj.hostUid === 'string' ? obj.hostUid.trim() : '';
  if (!hostUid) return null;
  const rawTrack = obj.track;
  if (!rawTrack || typeof rawTrack !== 'object') return null;
  const t = rawTrack as Record<string, unknown>;
  const source = typeof t.source === 'string' ? (t.source as Track['source']) : 'youtube';
  if (!ALLOWED_SOURCES.has(source)) return null;

  const ytId =
    typeof t.youtubeVideoId === 'string' && YT_ID_REGEX.test(t.youtubeVideoId.trim())
      ? t.youtubeVideoId.trim()
      : '';
  const streamUrl = sanitizePartyUrl(typeof t.streamUrl === 'string' ? t.streamUrl : undefined) || '';
  if (source === 'youtube' && !ytId) return null;
  if (source !== 'youtube' && !streamUrl) return null;

  const durationRaw = Number(t.durationSec);
  const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? Math.min(36000, durationRaw) : 180;
  const artRaw = sanitizePartyUrl(typeof t.artworkUrl === 'string' ? t.artworkUrl : undefined) || '';
  const posRaw = Number(obj.positionSec);
  const rateRaw = Number(obj.playbackRate);
  const anchorRaw = Number(obj.anchorMs);

  return {
    sessionId,
    hostUid: sanitizeSafeId(hostUid),
    hostName: cleanText(obj.hostName, 80, 'Vesper Host'),
    hostUsername: cleanText(obj.hostUsername, 24, ''),
    hostPhotoUrl: sanitizeAvatarUrl(obj.hostPhotoUrl),
    active: obj.active !== false,
    track: {
      id: sanitizeSafeId(t.id),
      title: cleanText(t.title, 180, 'Unknown Title'),
      artist: cleanText(t.artist, 180, 'Unknown Artist'),
      album: cleanText(t.album, 180, ''),
      durationSec,
      source,
      youtubeVideoId: ytId,
      streamUrl: source === 'youtube' ? '' : streamUrl,
      isPreview: Boolean(t.isPreview),
      artworkUrl: artRaw.startsWith('https://') ? artRaw : '',
      palette: sanitizePalette(t.palette),
    },
    isPlaying: Boolean(obj.isPlaying),
    positionSec: Number.isFinite(posRaw) && posRaw >= 0 ? Math.min(durationSec, posRaw) : 0,
    playbackRate: Number.isFinite(rateRaw) ? Math.max(0.5, Math.min(2, rateRaw)) : 1,
    anchorMs: Number.isFinite(anchorRaw) && anchorRaw > 0 ? anchorRaw : Date.now(),
    updatedAt: obj.updatedAt,
    createdAt: obj.createdAt,
  };
}
