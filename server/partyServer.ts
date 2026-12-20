import crypto from 'node:crypto';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  PARTY_REACTIONS,
  computeExpectedPartyPosition,
  normalizeRoomCode,
  sanitizePartyDisplayName,
  sanitizePartyUrl,
  type PartyClientEvent,
  type PartyMember,
  type PartyMessage,
  type PartyReaction,
  type PartyReactionEmoji,
  type PartyRoomState,
  type PartyServerEvent,
  type PartyTrack,
} from '../src/utils/partySync.ts';

const MAX_ROOMS = 200;
const MAX_MEMBERS_PER_ROOM = 25;
const MAX_QUEUE_LENGTH = 50;
const MAX_MESSAGES = 80;
const EMPTY_ROOM_TTL_MS = 5 * 60 * 1000;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MEMBER_COLORS = [
  '#F06078',
  '#F85038',
  '#E070A0',
  '#F4A261',
  '#64B5F6',
  '#4DB6AC',
  '#BA68C8',
  '#FFD166',
];
const REACTION_SET = new Set<string>(PARTY_REACTIONS);
const ALLOWED_TRACK_SOURCES = new Set([
  'youtube',
  'audius',
  'deezer',
  'preview',
  'jamendo',
  'archive',
  'openverse',
  'ccmixter',
]);

interface ConnectedSocket {
  ws: WebSocket;
  memberId: string;
  roomCode: string | null;
  lastActionAt: number;
  lastChatAt: number;
  lastReactionAt: number;
}

interface InternalRoom {
  code: string;
  hostId: string;
  hostOnly: boolean;
  members: Map<string, PartyMember>;
  sockets: Map<string, ConnectedSocket>;
  currentTrack: PartyTrack | null;
  isPlaying: boolean;
  positionSec: number;
  stateUpdatedAt: number;
  playbackRate: number;
  queue: PartyTrack[];
  messages: PartyMessage[];
  emptySince: number | null;
}

const rooms = new Map<string, InternalRoom>();

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function sanitizeIncomingTrack(raw: unknown): PartyTrack | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;
  const source = typeof t.source === 'string' ? t.source : '';
  if (!ALLOWED_TRACK_SOURCES.has(source)) return null;

  const id = typeof t.id === 'string' ? t.id.trim().slice(0, 120) : '';
  const title = typeof t.title === 'string' ? t.title.trim().slice(0, 140) : '';
  const artist = typeof t.artist === 'string' ? t.artist.trim().slice(0, 140) : '';
  if (!id || !title || !artist) return null;

  const youtubeVideoId =
    typeof t.youtubeVideoId === 'string' && /^[a-zA-Z0-9_-]{6,24}$/.test(t.youtubeVideoId.trim())
      ? t.youtubeVideoId.trim()
      : undefined;
  const streamUrl = sanitizePartyUrl(typeof t.streamUrl === 'string' ? t.streamUrl : undefined);

  if (source === 'youtube' && !youtubeVideoId) return null;
  if (source !== 'youtube' && !streamUrl) return null;

  const durationRaw = Number(t.durationSec);
  const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? Math.min(36000, durationRaw) : 180;
  const fullRaw = Number(t.fullDurationSec);
  const fullDurationSec =
    Number.isFinite(fullRaw) && fullRaw > 0 ? Math.min(36000, fullRaw) : undefined;

  const rawPalette = Array.isArray(t.palette) ? t.palette : [];
  const hexRe = /^#[0-9a-fA-F]{3,8}$/;
  const palette: [string, string, string] = [
    typeof rawPalette[0] === 'string' && hexRe.test(rawPalette[0]) ? rawPalette[0] : '#070709',
    typeof rawPalette[1] === 'string' && hexRe.test(rawPalette[1]) ? rawPalette[1] : '#3a0d1c',
    typeof rawPalette[2] === 'string' && hexRe.test(rawPalette[2]) ? rawPalette[2] : '#D01840',
  ];

  return {
    id,
    title,
    artist,
    album: typeof t.album === 'string' ? t.album.trim().slice(0, 140) : '',
    durationSec,
    source: source as PartyTrack['source'],
    youtubeVideoId,
    streamUrl,
    isPreview: Boolean(t.isPreview),
    fullDurationSec,
    isrc: typeof t.isrc === 'string' ? t.isrc.trim().slice(0, 24) : undefined,
    genre: typeof t.genre === 'string' ? t.genre.trim().slice(0, 48) : undefined,
    artworkUrl: sanitizePartyUrl(typeof t.artworkUrl === 'string' ? t.artworkUrl : undefined),
    palette,
  };
}

function clampRate(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.max(0.75, Math.min(1.5, Math.round(n * 100) / 100));
}

function clampPosition(raw: unknown, durationSec?: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  if (typeof durationSec === 'number' && durationSec > 0) return Math.min(durationSec, n);
  return Math.min(36000, n);
}

function snapshotRoom(room: InternalRoom): PartyRoomState {
  return {
    code: room.code,
    hostId: room.hostId,
    hostOnly: room.hostOnly,
    members: Array.from(room.members.values()).sort((a, b) => a.joinedAt - b.joinedAt),
    currentTrack: room.currentTrack,
    isPlaying: room.isPlaying,
    positionSec: room.positionSec,
    stateUpdatedAt: room.stateUpdatedAt,
    playbackRate: room.playbackRate,
    queue: room.queue,
    messages: room.messages,
    serverTime: Date.now(),
  };
}

function sendJson(ws: WebSocket, payload: PartyServerEvent): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcast(room: InternalRoom, payload: PartyServerEvent): void {
  const encoded = JSON.stringify(payload);
  for (const sock of room.sockets.values()) {
    if (sock.ws.readyState === WebSocket.OPEN) {
      sock.ws.send(encoded);
    }
  }
}

function pushSystemMessage(room: InternalRoom, text: string): void {
  room.messages = [
    ...room.messages,
    {
      id: `sys-${crypto.randomUUID()}`,
      memberId: 'system',
      memberName: 'Vesper',
      memberColor: '#F06078',
      text,
      timestamp: Date.now(),
      system: true,
    },
  ].slice(-MAX_MESSAGES);
}

function canControl(room: InternalRoom, memberId: string): boolean {
  return !room.hostOnly || room.hostId === memberId;
}

function detachMemberFromRoom(sock: ConnectedSocket): void {
  if (!sock.roomCode) return;
  const room = rooms.get(sock.roomCode);
  sock.roomCode = null;
  if (!room) return;

  const member = room.members.get(sock.memberId);
  room.members.delete(sock.memberId);
  room.sockets.delete(sock.memberId);

  if (room.members.size === 0) {
    room.isPlaying = false;
    room.emptySince = Date.now();
    return;
  }

  if (member) {
    pushSystemMessage(room, `${member.name} left the party.`);
  }

  if (room.hostId === sock.memberId) {
    const nextHost = Array.from(room.members.values()).sort((a, b) => a.joinedAt - b.joinedAt)[0];
    if (nextHost) {
      room.hostId = nextHost.id;
      room.members.set(nextHost.id, { ...nextHost, isHost: true });
      pushSystemMessage(room, `${nextHost.name} is now the host.`);
    }
  }

  broadcast(room, { type: 'party:state', room: snapshotRoom(room) });
}

function advanceRoomTrack(room: InternalRoom, direction: 'next' | 'prev'): void {
  const now = Date.now();
  if (direction === 'prev') {
    room.positionSec = 0;
    room.stateUpdatedAt = now;
    return;
  }
  if (room.queue.length === 0) {
    room.isPlaying = false;
    room.positionSec = 0;
    room.stateUpdatedAt = now;
    return;
  }
  const [next, ...rest] = room.queue;
  room.currentTrack = next;
  room.queue = rest;
  room.positionSec = 0;
  room.isPlaying = true;
  room.stateUpdatedAt = now;
}

function isOriginAllowed(originHeader: string | undefined, hostHeader: string | undefined): boolean {
  if (!originHeader) return true; // Non-browser clients / CLI tests
  try {
    const originHost = new URL(originHeader).host.toLowerCase();
    const expectedHost = (hostHeader || '').split(',')[0].trim().toLowerCase();
    if (!expectedHost) return true;
    return originHost === expectedHost;
  } catch {
    return false;
  }
}

export function partyRoomExists(rawCode: string): boolean {
  const code = normalizeRoomCode(rawCode);
  return rooms.has(code);
}

export function attachPartyWebSocketServer(httpServer: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws/party',
    maxPayload: 64 * 1024,
    verifyClient: ({ req }: { req: IncomingMessage }) => {
      const hostHeader = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
      return isOriginAllowed(req.headers.origin, hostHeader);
    },
  });

  // Periodic lightweight clock sync + empty-room garbage collection
  const syncInterval = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      if (room.members.size === 0) {
        if (room.emptySince && now - room.emptySince > EMPTY_ROOM_TTL_MS) {
          rooms.delete(code);
        }
        continue;
      }
      if (room.isPlaying && room.currentTrack) {
        const expected = computeExpectedPartyPosition(
          {
            isPlaying: room.isPlaying,
            positionSec: room.positionSec,
            stateUpdatedAt: room.stateUpdatedAt,
            playbackRate: room.playbackRate,
            durationSec: room.currentTrack.durationSec,
          },
          now
        );
        broadcast(room, {
          type: 'party:sync',
          sync: {
            trackId: room.currentTrack.id,
            isPlaying: room.isPlaying,
            positionSec: expected,
            stateUpdatedAt: now,
            playbackRate: room.playbackRate,
            serverTime: now,
          },
        });
        room.positionSec = expected;
        room.stateUpdatedAt = now;
      }
    }
  }, 4000);
  syncInterval.unref?.();

  wss.on('close', () => {
    clearInterval(syncInterval);
  });

  wss.on('connection', (ws: WebSocket) => {
    const sock: ConnectedSocket = {
      ws,
      memberId: crypto.randomUUID(),
      roomCode: null,
      lastActionAt: 0,
      lastChatAt: 0,
      lastReactionAt: 0,
    };

    ws.on('message', (rawBuf) => {
      let msg: PartyClientEvent;
      try {
        msg = JSON.parse(rawBuf.toString('utf8')) as PartyClientEvent;
      } catch {
        sendJson(ws, { type: 'party:error', message: 'Invalid party message.' });
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      const now = Date.now();

      if (msg.type === 'party:ping') {
        sendJson(ws, {
          type: 'party:pong',
          clientTs: Number(msg.clientTs) || now,
          serverTime: now,
        });
        return;
      }

      if (msg.type === 'party:create') {
        if (rooms.size >= MAX_ROOMS) {
          sendJson(ws, { type: 'party:error', message: 'Server party limit reached. Try again shortly.' });
          return;
        }
        detachMemberFromRoom(sock);

        const code = generateRoomCode();
        const displayName = sanitizePartyDisplayName(msg.displayName);
        const color = MEMBER_COLORS[crypto.randomInt(MEMBER_COLORS.length)];
        const member: PartyMember = {
          id: sock.memberId,
          name: displayName,
          color,
          isHost: true,
          joinedAt: now,
        };

        const initialTrack = sanitizeIncomingTrack(msg.initialTrack);
        const initialQueue = Array.isArray(msg.initialQueue)
          ? msg.initialQueue
              .map(sanitizeIncomingTrack)
              .filter((t): t is PartyTrack => Boolean(t))
              .filter((t) => !initialTrack || t.id !== initialTrack.id)
              .slice(0, MAX_QUEUE_LENGTH)
          : [];

        const room: InternalRoom = {
          code,
          hostId: member.id,
          hostOnly: Boolean(msg.hostOnly),
          members: new Map([[member.id, member]]),
          sockets: new Map([[member.id, sock]]),
          currentTrack: initialTrack,
          isPlaying: Boolean(initialTrack && msg.isPlaying),
          positionSec: clampPosition(msg.positionSec, initialTrack?.durationSec),
          stateUpdatedAt: now,
          playbackRate: clampRate(msg.playbackRate),
          queue: initialQueue,
          messages: [],
          emptySince: null,
        };

        pushSystemMessage(room, `${displayName} started the listening party.`);
        rooms.set(code, room);
        sock.roomCode = code;
        sendJson(ws, { type: 'party:joined', room: snapshotRoom(room), selfId: sock.memberId });
        return;
      }

      if (msg.type === 'party:join') {
        const code = normalizeRoomCode(typeof msg.roomCode === 'string' ? msg.roomCode : '');
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: 'party:error', message: `Party "${code || '?'}" was not found.` });
          return;
        }
        if (room.members.size >= MAX_MEMBERS_PER_ROOM) {
          sendJson(ws, { type: 'party:error', message: 'This listening party is full (max 25).' });
          return;
        }
        detachMemberFromRoom(sock);

        const displayName = sanitizePartyDisplayName(msg.displayName);
        const color = MEMBER_COLORS[room.members.size % MEMBER_COLORS.length];
        const isHost = room.members.size === 0;
        const member: PartyMember = {
          id: sock.memberId,
          name: displayName,
          color,
          isHost,
          joinedAt: now,
        };
        if (isHost) room.hostId = member.id;
        room.emptySince = null;
        room.members.set(member.id, member);
        room.sockets.set(member.id, sock);
        sock.roomCode = code;

        // Refresh position snapshot before sending to late joiner
        if (room.isPlaying && room.currentTrack) {
          room.positionSec = computeExpectedPartyPosition(
            {
              isPlaying: room.isPlaying,
              positionSec: room.positionSec,
              stateUpdatedAt: room.stateUpdatedAt,
              playbackRate: room.playbackRate,
              durationSec: room.currentTrack.durationSec,
            },
            now
          );
          room.stateUpdatedAt = now;
        }

        pushSystemMessage(room, `${displayName} joined the party.`);
        sendJson(ws, { type: 'party:joined', room: snapshotRoom(room), selfId: sock.memberId });
        broadcast(room, { type: 'party:state', room: snapshotRoom(room) });
        return;
      }

      if (msg.type === 'party:leave') {
        detachMemberFromRoom(sock);
        return;
      }

      // All remaining events require being inside an active room
      if (!sock.roomCode) return;
      const room = rooms.get(sock.roomCode);
      if (!room) return;
      const member = room.members.get(sock.memberId);
      if (!member) return;

      if (msg.type === 'party:chat') {
        if (now - sock.lastChatAt < 300) return;
        const text = typeof msg.text === 'string' ? msg.text.replace(/\s+/g, ' ').trim().slice(0, 240) : '';
        if (!text) return;
        sock.lastChatAt = now;
        room.messages = [
          ...room.messages,
          {
            id: `msg-${crypto.randomUUID()}`,
            memberId: member.id,
            memberName: member.name,
            memberColor: member.color,
            text,
            timestamp: now,
          },
        ].slice(-MAX_MESSAGES);
        broadcast(room, { type: 'party:state', room: snapshotRoom(room) });
        return;
      }

      if (msg.type === 'party:reaction') {
        if (now - sock.lastReactionAt < 250) return;
        if (typeof msg.emoji !== 'string' || !REACTION_SET.has(msg.emoji)) return;
        sock.lastReactionAt = now;
        const reaction: PartyReaction = {
          id: `rx-${crypto.randomUUID()}`,
          memberName: member.name,
          emoji: msg.emoji as PartyReactionEmoji,
          timestamp: now,
        };
        broadcast(room, { type: 'party:reaction', reaction });
        return;
      }

      if (msg.type === 'party:setHostOnly') {
        if (room.hostId !== member.id) {
          sendJson(ws, { type: 'party:error', message: 'Only the host can change control permissions.' });
          return;
        }
        room.hostOnly = Boolean(msg.hostOnly);
        pushSystemMessage(
          room,
          room.hostOnly ? 'Host enabled host-only playback controls.' : 'Everyone can control playback now.'
        );
        broadcast(room, { type: 'party:state', room: snapshotRoom(room) });
        return;
      }

      // Queue additions are allowed for all members even when hostOnly is enabled
      if (msg.type === 'party:queueAdd') {
        if (now - sock.lastActionAt < 120) return;
        const track = sanitizeIncomingTrack(msg.track);
        if (!track) {
          sendJson(ws, { type: 'party:error', message: 'Only playable online tracks can be added to a party.' });
          return;
        }
        sock.lastActionAt = now;
        if (!room.currentTrack) {
          room.currentTrack = track;
          room.isPlaying = true;
          room.positionSec = 0;
          room.stateUpdatedAt = now;
          pushSystemMessage(room, `${member.name} started "${track.title}".`);
        } else if (!room.queue.some((q) => q.id === track.id)) {
          room.queue = [...room.queue, track].slice(0, MAX_QUEUE_LENGTH);
          pushSystemMessage(room, `${member.name} queued "${track.title}".`);
        }
        broadcast(room, { type: 'party:state', room: snapshotRoom(room) });
        return;
      }

      // Playback & queue removal respect hostOnly mode
      if (!canControl(room, member.id)) {
        sendJson(ws, { type: 'party:error', message: 'Only the host can control playback right now.' });
        return;
      }
      if (now - sock.lastActionAt < 80) return;
      sock.lastActionAt = now;

      if (msg.type === 'party:queueRemove') {
        const idx = Math.floor(Number(msg.index));
        if (Number.isFinite(idx) && idx >= 0 && idx < room.queue.length) {
          room.queue = room.queue.filter((_, i) => i !== idx);
          broadcast(room, { type: 'party:state', room: snapshotRoom(room) });
        }
        return;
      }

      if (msg.type === 'party:setTrack') {
        const track = sanitizeIncomingTrack(msg.track);
        if (!track) {
          sendJson(ws, { type: 'party:error', message: 'Local-only tracks cannot be shared in a party.' });
          return;
        }
        room.currentTrack = track;
        room.queue = room.queue.filter((q) => q.id !== track.id);
        room.positionSec = clampPosition(msg.positionSec ?? 0, track.durationSec);
        room.isPlaying = msg.isPlaying !== false;
        room.stateUpdatedAt = now;
        broadcast(room, { type: 'party:state', room: snapshotRoom(room) });
        return;
      }

      if (msg.type === 'party:play') {
        if (!room.currentTrack) return;
        const pos =
          msg.positionSec !== undefined
            ? clampPosition(msg.positionSec, room.currentTrack.durationSec)
            : computeExpectedPartyPosition(
                {
                  isPlaying: room.isPlaying,
                  positionSec: room.positionSec,
                  stateUpdatedAt: room.stateUpdatedAt,
                  playbackRate: room.playbackRate,
                  durationSec: room.currentTrack.durationSec,
                },
                now
              );
        room.positionSec = pos;
        room.isPlaying = true;
        room.stateUpdatedAt = now;
        broadcast(room, { type: 'party:state', room: snapshotRoom(room) });
        return;
      }

      if (msg.type === 'party:pause') {
        if (!room.currentTrack) return;
        const pos =
          msg.positionSec !== undefined
            ? clampPosition(msg.positionSec, room.currentTrack.durationSec)
            : computeExpectedPartyPosition(
                {
                  isPlaying: room.isPlaying,
                  positionSec: room.positionSec,
                  stateUpdatedAt: room.stateUpdatedAt,
                  playbackRate: room.playbackRate,
                  durationSec: room.currentTrack.durationSec,
                },
                now
              );
        room.positionSec = pos;
        room.isPlaying = false;
        room.stateUpdatedAt = now;
        broadcast(room, { type: 'party:state', room: snapshotRoom(room) });
        return;
      }

      if (msg.type === 'party:seek') {
        if (!room.currentTrack) return;
        room.positionSec = clampPosition(msg.positionSec, room.currentTrack.durationSec);
        room.stateUpdatedAt = now;
        broadcast(room, { type: 'party:state', room: snapshotRoom(room) });
        return;
      }

      if (msg.type === 'party:setRate') {
        if (room.currentTrack) {
          room.positionSec = computeExpectedPartyPosition(
            {
              isPlaying: room.isPlaying,
              positionSec: room.positionSec,
              stateUpdatedAt: room.stateUpdatedAt,
              playbackRate: room.playbackRate,
              durationSec: room.currentTrack.durationSec,
            },
            now
          );
        }
        room.playbackRate = clampRate(msg.playbackRate);
        room.stateUpdatedAt = now;
        broadcast(room, { type: 'party:state', room: snapshotRoom(room) });
        return;
      }

      if (msg.type === 'party:next') {
        advanceRoomTrack(room, 'next');
        broadcast(room, { type: 'party:state', room: snapshotRoom(room) });
        return;
      }

      if (msg.type === 'party:prev') {
        advanceRoomTrack(room, 'prev');
        broadcast(room, { type: 'party:state', room: snapshotRoom(room) });
        return;
      }
    });

    ws.on('close', () => {
      detachMemberFromRoom(sock);
    });

    ws.on('error', () => {
      detachMemberFromRoom(sock);
    });
  });

  return wss;
}
