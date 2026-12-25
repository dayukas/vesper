import type { Track } from '../types/music';
import { validatePublicHttpsUrlSyntax } from './serverSecurity';

type TrackSource = Track['source'];

export const PARTY_DISPLAY_NAME_STORAGE_KEY = 'vesper_party_display_name_v1';
export const PARTY_REACTIONS = ['🔥', '❤️', '🎵', '✨', '🙌', '😮'] as const;
export type PartyReactionEmoji = (typeof PARTY_REACTIONS)[number];

export interface PartyMember {
  id: string;
  name: string;
  color: string;
  isHost: boolean;
  joinedAt: number;
}

export interface PartyTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  source: TrackSource;
  youtubeVideoId?: string;
  streamUrl?: string;
  isPreview?: boolean;
  fullDurationSec?: number;
  isrc?: string;
  genre?: string;
  artworkUrl?: string;
  palette: [string, string, string];
  addedBy?: string;
  votes?: number;
  votedBy?: string[];
}

export interface PartyMessage {
  id: string;
  memberId: string;
  memberName: string;
  memberColor: string;
  text: string;
  timestamp: number;
  system?: boolean;
}

export interface PartyReaction {
  id: string;
  memberName: string;
  emoji: PartyReactionEmoji;
  timestamp: number;
}

export interface PartyRoomState {
  code: string;
  name: string;
  hostId: string;
  hostOnly: boolean;
  members: PartyMember[];
  currentTrack: PartyTrack | null;
  isPlaying: boolean;
  positionSec: number;
  stateUpdatedAt: number;
  playbackRate: number;
  queue: PartyTrack[];
  history: PartyTrack[];
  skipVotes: string[];
  messages: PartyMessage[];
  serverTime: number;
}

export interface PartySyncSnapshot {
  trackId: string | null;
  isPlaying: boolean;
  positionSec: number;
  stateUpdatedAt: number;
  playbackRate: number;
  serverTime: number;
}

export type PartyServerEvent =
  | { type: 'party:joined'; room: PartyRoomState; selfId: string }
  | { type: 'party:state'; room: PartyRoomState }
  | { type: 'party:sync'; sync: PartySyncSnapshot }
  | { type: 'party:reaction'; reaction: PartyReaction }
  | { type: 'party:pong'; clientTs: number; serverTime: number }
  | { type: 'party:error'; message: string };

export type PartyClientEvent =
  | {
      type: 'party:create';
      displayName: string;
      roomName?: string;
      hostOnly?: boolean;
      initialTrack?: PartyTrack | null;
      initialQueue?: PartyTrack[];
      positionSec?: number;
      isPlaying?: boolean;
      playbackRate?: number;
    }
  | { type: 'party:join'; roomCode: string; displayName: string }
  | { type: 'party:leave' }
  | { type: 'party:ping'; clientTs: number }
  | { type: 'party:play'; positionSec?: number }
  | { type: 'party:pause'; positionSec?: number }
  | { type: 'party:seek'; positionSec: number }
  | { type: 'party:setTrack'; track: PartyTrack; positionSec?: number; isPlaying?: boolean }
  | { type: 'party:setRate'; playbackRate: number }
  | { type: 'party:next' }
  | { type: 'party:prev' }
  | { type: 'party:queueAdd'; track: PartyTrack }
  | {
      type: 'party:queueBatch';
      tracks: PartyTrack[];
      mode: 'append' | 'replace' | 'play_now';
      playlistName?: string;
    }
  | { type: 'party:queueRemove'; index: number }
  | { type: 'party:queueVote'; index: number }
  | { type: 'party:queueMove'; fromIndex: number; toIndex: number }
  | { type: 'party:queueClear' }
  | { type: 'party:voteSkip' }
  | { type: 'party:rename'; name: string }
  | { type: 'party:transferHost'; targetMemberId: string }
  | { type: 'party:kick'; targetMemberId: string }
  | { type: 'party:chat'; text: string }
  | { type: 'party:reaction'; emoji: PartyReactionEmoji }
  | { type: 'party:setHostOnly'; hostOnly: boolean };

const ALLOWED_SOURCES = new Set<TrackSource>([
  'youtube',
  'audius',
  'deezer',
  'preview',
  'jamendo',
  'archive',
  'openverse',
  'ccmixter',
]);

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export function isValidRoomCode(raw: string): boolean {
  const code = normalizeRoomCode(raw);
  return /^[A-Z0-9]{4,8}$/.test(code) && code === raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function sanitizePartyDisplayName(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').replace(/[<>]/g, '').trim().slice(0, 24);
  return cleaned || 'Listener';
}

export function sanitizeRoomName(raw: string): string {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').replace(/[<>]/g, '').trim().slice(0, 40);
  return cleaned || 'Vesper Party';
}

export function computeSkipVoteThreshold(memberCount: number): number {
  const safeCount = Number.isFinite(memberCount) ? Math.max(1, Math.floor(memberCount)) : 1;
  if (safeCount <= 2) return safeCount;
  return Math.ceil(safeCount / 2);
}

export function reorderPartyQueue(
  queue: PartyTrack[],
  fromIndex: number,
  toIndex: number
): PartyTrack[] {
  if (
    !Array.isArray(queue) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= queue.length ||
    toIndex >= queue.length ||
    fromIndex === toIndex
  ) {
    return queue;
  }
  const copy = [...queue];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

export function sortPartyQueueByVotes(queue: PartyTrack[]): PartyTrack[] {
  return queue
    .map((track, idx) => ({ track, idx }))
    .sort((a, b) => {
      const votesA = a.track.votes ?? 0;
      const votesB = b.track.votes ?? 0;
      if (votesB !== votesA) return votesB - votesA;
      return a.idx - b.idx;
    })
    .map((entry) => entry.track);
}

export function filterAppendablePartyTracks(
  existingQueue: PartyTrack[],
  currentTrackId: string | null | undefined,
  incomingTracks: PartyTrack[],
  maxQueueLength = 50
): PartyTrack[] {
  const remainingSlots = Math.max(0, maxQueueLength - existingQueue.length);
  if (remainingSlots === 0) return [];
  const seen = new Set<string>(existingQueue.map((t) => t.id));
  if (currentTrackId) seen.add(currentTrackId);
  const accepted: PartyTrack[] = [];
  for (const t of incomingTracks) {
    if (!t?.id || seen.has(t.id)) continue;
    seen.add(t.id);
    accepted.push(t);
    if (accepted.length >= remainingSlots) break;
  }
  return accepted;
}

export function sanitizePartyUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1500 || /[\u0000-\u001f\u007f\\]/.test(trimmed)) {
    return undefined;
  }
  // Allow same-origin relative API proxy routes (e.g. /api/jamendo/stream/123 or /api/ccmixter/stream?...)
  if (
    trimmed.startsWith('/api/') &&
    !trimmed.startsWith('//') &&
    !trimmed.includes('..') &&
    !/%2e/i.test(trimmed)
  ) {
    return trimmed;
  }
  try {
    const parsed = validatePublicHttpsUrlSyntax(trimmed);
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function computeExpectedPartyPosition(
  state: {
    isPlaying: boolean;
    positionSec: number;
    stateUpdatedAt: number;
    playbackRate?: number;
    durationSec?: number;
  },
  nowServerMs: number
): number {
  const base = Number.isFinite(state.positionSec) ? Math.max(0, state.positionSec) : 0;
  const rate =
    typeof state.playbackRate === 'number' && Number.isFinite(state.playbackRate)
      ? Math.max(0.5, Math.min(2, state.playbackRate))
      : 1;
  const elapsedSec = state.isPlaying ? Math.max(0, (nowServerMs - state.stateUpdatedAt) / 1000) : 0;
  const raw = base + elapsedSec * rate;
  if (typeof state.durationSec === 'number' && state.durationSec > 0) {
    return Math.min(state.durationSec, raw);
  }
  return raw;
}

export function shouldResyncPosition(
  localSec: number,
  expectedSec: number,
  thresholdSec = 1.6
): boolean {
  if (!Number.isFinite(localSec) || !Number.isFinite(expectedSec)) return false;
  return Math.abs(localSec - expectedSec) > thresholdSec;
}

export function trackToPartyTrack(track: Track | null | undefined): PartyTrack | null {
  if (!track || !track.playable) return null;
  if (!ALLOWED_SOURCES.has(track.source)) return null;
  if (track.source === 'youtube' && !track.youtubeVideoId) return null;
  const safeStream = sanitizePartyUrl(track.streamUrl);
  if (track.source !== 'youtube' && !safeStream) return null;

  return {
    id: String(track.id).slice(0, 120),
    title: String(track.title).slice(0, 140),
    artist: String(track.artist).slice(0, 140),
    album: String(track.album || '').slice(0, 140),
    durationSec: Number.isFinite(track.durationSec) && track.durationSec > 0 ? Math.min(36000, track.durationSec) : 180,
    source: track.source,
    youtubeVideoId: track.youtubeVideoId ? String(track.youtubeVideoId).slice(0, 32) : undefined,
    streamUrl: safeStream,
    isPreview: Boolean(track.isPreview),
    fullDurationSec:
      typeof track.fullDurationSec === 'number' && Number.isFinite(track.fullDurationSec)
        ? Math.min(36000, track.fullDurationSec)
        : undefined,
    isrc: track.isrc ? String(track.isrc).slice(0, 24) : undefined,
    genre: track.genre ? String(track.genre).slice(0, 48) : undefined,
    artworkUrl: sanitizePartyUrl(track.artwork?.imageUrl),
    palette:
      Array.isArray(track.artwork?.palette) && track.artwork.palette.length === 3
        ? [String(track.artwork.palette[0]), String(track.artwork.palette[1]), String(track.artwork.palette[2])]
        : ['#070709', '#3a0d1c', '#D01840'],
  };
}

export function partyTrackToTrack(pt: PartyTrack): Track {
  const safeStream = sanitizePartyUrl(pt.streamUrl);
  const safeArt = sanitizePartyUrl(pt.artworkUrl);
  const labelMap: Record<string, string> = {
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
    id: pt.id,
    title: pt.title,
    artist: pt.artist,
    album: pt.album || labelMap[pt.source] || 'Listening Party',
    durationSec: pt.durationSec > 0 ? pt.durationSec : 180,
    source: pt.source,
    playable: true,
    youtubeVideoId: pt.youtubeVideoId,
    streamUrl: safeStream,
    isPreview: pt.isPreview,
    fullDurationSec: pt.fullDurationSec,
    isrc: pt.isrc,
    formatLabel: labelMap[pt.source] || 'Stream',
    genre: pt.genre || 'Music',
    plays: 0,
    addedAt: new Date().toISOString().slice(0, 10),
    artwork: {
      imageUrl: safeArt,
      palette: pt.palette,
      motif: 'waves',
    },
  };
}

export function buildPartyInviteUrl(origin: string, code: string): string {
  const cleanCode = normalizeRoomCode(code);
  try {
    const url = new URL(origin);
    url.pathname = `/j/${encodeURIComponent(cleanCode)}`;
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    const cleanBase = String(origin || '').replace(/[?#].*$/, '').replace(/\/+$/, '');
    return `${cleanBase}/j/${encodeURIComponent(cleanCode)}`;
  }
}

export function extractPartyCodeFromPath(pathname: string): string | null {
  try {
    const match = String(pathname || '').match(/^\/(?:j|party)\/([A-Za-z0-9-]+)\/?$/);
    if (!match) return null;
    const code = normalizeRoomCode(match[1]);
    return /^[A-Z0-9]{4,8}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

export function extractPartyCodeFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const raw = params.get('party');
    if (!raw) return null;
    const code = normalizeRoomCode(raw);
    return /^[A-Z0-9]{4,8}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

export function extractPartyCodeFromLocation(loc: { pathname?: string; search?: string }): string | null {
  return (
    extractPartyCodeFromPath(loc.pathname || '') ||
    extractPartyCodeFromSearch(loc.search || '')
  );
}

export function loadPartyDisplayName(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(PARTY_DISPLAY_NAME_STORAGE_KEY) ?? '').slice(0, 24);
  } catch {
    return '';
  }
}

export function savePartyDisplayName(name: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PARTY_DISPLAY_NAME_STORAGE_KEY, sanitizePartyDisplayName(name));
  } catch {
    // Ignore storage quota errors
  }
}
