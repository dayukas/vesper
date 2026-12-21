// server.ts
import "dotenv/config";
import express from "express";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import dns from "node:dns/promises";
import { fileURLToPath } from "node:url";
import crypto2 from "node:crypto";
import { Innertube } from "youtubei.js";

// server/partyServer.ts
import crypto from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";

// src/utils/partySync.ts
var PARTY_REACTIONS = ["\u{1F525}", "\u2764\uFE0F", "\u{1F3B5}", "\u2728", "\u{1F64C}", "\u{1F62E}"];
function normalizeRoomCode(raw) {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}
function sanitizePartyDisplayName(raw) {
  const cleaned = raw.replace(/\s+/g, " ").replace(/[<>]/g, "").trim().slice(0, 24);
  return cleaned || "Listener";
}
function sanitizeRoomName(raw) {
  const cleaned = String(raw || "").replace(/\s+/g, " ").replace(/[<>]/g, "").trim().slice(0, 40);
  return cleaned || "Vesper Party";
}
function computeSkipVoteThreshold(memberCount) {
  const safeCount = Number.isFinite(memberCount) ? Math.max(1, Math.floor(memberCount)) : 1;
  if (safeCount <= 2) return safeCount;
  return Math.ceil(safeCount / 2);
}
function reorderPartyQueue(queue, fromIndex, toIndex) {
  if (!Array.isArray(queue) || fromIndex < 0 || toIndex < 0 || fromIndex >= queue.length || toIndex >= queue.length || fromIndex === toIndex) {
    return queue;
  }
  const copy = [...queue];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}
function sortPartyQueueByVotes(queue) {
  return queue.map((track, idx) => ({ track, idx })).sort((a, b) => {
    const votesA = a.track.votes ?? 0;
    const votesB = b.track.votes ?? 0;
    if (votesB !== votesA) return votesB - votesA;
    return a.idx - b.idx;
  }).map((entry) => entry.track);
}
function filterAppendablePartyTracks(existingQueue, currentTrackId, incomingTracks, maxQueueLength = 50) {
  const remainingSlots = Math.max(0, maxQueueLength - existingQueue.length);
  if (remainingSlots === 0) return [];
  const seen = new Set(existingQueue.map((t) => t.id));
  if (currentTrackId) seen.add(currentTrackId);
  const accepted = [];
  for (const t of incomingTracks) {
    if (!t?.id || seen.has(t.id)) continue;
    seen.add(t.id);
    accepted.push(t);
    if (accepted.length >= remainingSlots) break;
  }
  return accepted;
}
function sanitizePartyUrl(raw) {
  if (!raw || typeof raw !== "string") return void 0;
  const trimmed = raw.trim();
  if (!trimmed) return void 0;
  if (trimmed.startsWith("/api/") && !trimmed.includes("..") && !trimmed.includes("\\")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return void 0;
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "::1" || host.startsWith("10.") || host.startsWith("192.168.") || host.startsWith("169.254.") || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) {
      return void 0;
    }
    return parsed.toString();
  } catch {
    return void 0;
  }
}
function computeExpectedPartyPosition(state, nowServerMs) {
  const base = Number.isFinite(state.positionSec) ? Math.max(0, state.positionSec) : 0;
  const rate = typeof state.playbackRate === "number" && Number.isFinite(state.playbackRate) ? Math.max(0.5, Math.min(2, state.playbackRate)) : 1;
  const elapsedSec = state.isPlaying ? Math.max(0, (nowServerMs - state.stateUpdatedAt) / 1e3) : 0;
  const raw = base + elapsedSec * rate;
  if (typeof state.durationSec === "number" && state.durationSec > 0) {
    return Math.min(state.durationSec, raw);
  }
  return raw;
}

// server/partyServer.ts
var MAX_ROOMS = 200;
var MAX_MEMBERS_PER_ROOM = 25;
var MAX_QUEUE_LENGTH = 50;
var MAX_HISTORY = 25;
var MAX_MESSAGES = 80;
var EMPTY_ROOM_TTL_MS = 5 * 60 * 1e3;
var ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
var MEMBER_COLORS = [
  "#F06078",
  "#F85038",
  "#E070A0",
  "#F4A261",
  "#64B5F6",
  "#4DB6AC",
  "#BA68C8",
  "#FFD166"
];
var REACTION_SET = new Set(PARTY_REACTIONS);
var ALLOWED_TRACK_SOURCES = /* @__PURE__ */ new Set([
  "youtube",
  "audius",
  "deezer",
  "preview",
  "jamendo",
  "archive",
  "openverse",
  "ccmixter"
]);
var rooms = /* @__PURE__ */ new Map();
function generateRoomCode() {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = "";
    for (let i = 0; i < 6; i++) {
      code += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}
function sanitizeIncomingTrack(raw) {
  if (!raw || typeof raw !== "object") return null;
  const t = raw;
  const source = typeof t.source === "string" ? t.source : "";
  if (!ALLOWED_TRACK_SOURCES.has(source)) return null;
  const id = typeof t.id === "string" ? t.id.trim().slice(0, 120) : "";
  const title = typeof t.title === "string" ? t.title.trim().slice(0, 140) : "";
  const artist = typeof t.artist === "string" ? t.artist.trim().slice(0, 140) : "";
  if (!id || !title || !artist) return null;
  const youtubeVideoId = typeof t.youtubeVideoId === "string" && /^[a-zA-Z0-9_-]{6,24}$/.test(t.youtubeVideoId.trim()) ? t.youtubeVideoId.trim() : void 0;
  const streamUrl = sanitizePartyUrl(typeof t.streamUrl === "string" ? t.streamUrl : void 0);
  if (source === "youtube" && !youtubeVideoId) return null;
  if (source !== "youtube" && !streamUrl) return null;
  const durationRaw = Number(t.durationSec);
  const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? Math.min(36e3, durationRaw) : 180;
  const fullRaw = Number(t.fullDurationSec);
  const fullDurationSec = Number.isFinite(fullRaw) && fullRaw > 0 ? Math.min(36e3, fullRaw) : void 0;
  const rawPalette = Array.isArray(t.palette) ? t.palette : [];
  const hexRe = /^#[0-9a-fA-F]{3,8}$/;
  const palette = [
    typeof rawPalette[0] === "string" && hexRe.test(rawPalette[0]) ? rawPalette[0] : "#070709",
    typeof rawPalette[1] === "string" && hexRe.test(rawPalette[1]) ? rawPalette[1] : "#3a0d1c",
    typeof rawPalette[2] === "string" && hexRe.test(rawPalette[2]) ? rawPalette[2] : "#D01840"
  ];
  return {
    id,
    title,
    artist,
    album: typeof t.album === "string" ? t.album.trim().slice(0, 140) : "",
    durationSec,
    source,
    youtubeVideoId,
    streamUrl,
    isPreview: Boolean(t.isPreview),
    fullDurationSec,
    isrc: typeof t.isrc === "string" ? t.isrc.trim().slice(0, 24) : void 0,
    genre: typeof t.genre === "string" ? t.genre.trim().slice(0, 48) : void 0,
    artworkUrl: sanitizePartyUrl(typeof t.artworkUrl === "string" ? t.artworkUrl : void 0),
    palette
  };
}
function clampRate(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 1;
  return Math.max(0.75, Math.min(1.5, Math.round(n * 100) / 100));
}
function clampPosition(raw, durationSec) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  if (typeof durationSec === "number" && durationSec > 0) return Math.min(durationSec, n);
  return Math.min(36e3, n);
}
function snapshotRoom(room) {
  return {
    code: room.code,
    name: room.name,
    hostId: room.hostId,
    hostOnly: room.hostOnly,
    members: Array.from(room.members.values()).sort((a, b) => a.joinedAt - b.joinedAt),
    currentTrack: room.currentTrack,
    isPlaying: room.isPlaying,
    positionSec: room.positionSec,
    stateUpdatedAt: room.stateUpdatedAt,
    playbackRate: room.playbackRate,
    queue: room.queue,
    history: room.history,
    skipVotes: Array.from(room.skipVotes),
    messages: room.messages,
    serverTime: Date.now()
  };
}
function sendJson(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}
function broadcast(room, payload) {
  const encoded = JSON.stringify(payload);
  for (const sock of room.sockets.values()) {
    if (sock.ws.readyState === WebSocket.OPEN) {
      sock.ws.send(encoded);
    }
  }
}
function pushSystemMessage(room, text) {
  room.messages = [
    ...room.messages,
    {
      id: `sys-${crypto.randomUUID()}`,
      memberId: "system",
      memberName: "Vesper",
      memberColor: "#F06078",
      text,
      timestamp: Date.now(),
      system: true
    }
  ].slice(-MAX_MESSAGES);
}
function canControl(room, memberId) {
  return !room.hostOnly || room.hostId === memberId;
}
function detachMemberFromRoom(sock, silent = false) {
  if (!sock.roomCode) return;
  const room = rooms.get(sock.roomCode);
  sock.roomCode = null;
  if (!room) return;
  const member = room.members.get(sock.memberId);
  room.members.delete(sock.memberId);
  room.sockets.delete(sock.memberId);
  room.skipVotes.delete(sock.memberId);
  if (room.members.size === 0) {
    room.isPlaying = false;
    room.emptySince = Date.now();
    return;
  }
  if (member && !silent) {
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
  broadcast(room, { type: "party:state", room: snapshotRoom(room) });
}
function advanceRoomTrack(room, direction) {
  const now = Date.now();
  if (direction === "prev") {
    const expected = room.currentTrack ? computeExpectedPartyPosition(
      {
        isPlaying: room.isPlaying,
        positionSec: room.positionSec,
        stateUpdatedAt: room.stateUpdatedAt,
        playbackRate: room.playbackRate,
        durationSec: room.currentTrack.durationSec
      },
      now
    ) : 0;
    if (expected <= 4 && room.history.length > 0) {
      const prevTrack = room.history[room.history.length - 1];
      room.history = room.history.slice(0, -1);
      if (room.currentTrack) {
        const returnedTrack = { ...room.currentTrack, votes: 0, votedBy: [] };
        room.queue = [returnedTrack, ...room.queue].slice(0, MAX_QUEUE_LENGTH);
      }
      room.currentTrack = prevTrack;
      room.positionSec = 0;
      room.isPlaying = true;
      room.stateUpdatedAt = now;
      room.skipVotes.clear();
      return;
    }
    room.positionSec = 0;
    room.stateUpdatedAt = now;
    return;
  }
  if (room.queue.length === 0) {
    room.isPlaying = false;
    room.positionSec = 0;
    room.stateUpdatedAt = now;
    room.skipVotes.clear();
    return;
  }
  if (room.currentTrack) {
    const archived = { ...room.currentTrack, votes: 0, votedBy: [] };
    room.history = [...room.history, archived].slice(-MAX_HISTORY);
  }
  const [next, ...rest] = room.queue;
  room.currentTrack = next;
  room.queue = rest;
  room.positionSec = 0;
  room.isPlaying = true;
  room.stateUpdatedAt = now;
  room.skipVotes.clear();
}
function isOriginAllowed(originHeader, hostHeader) {
  if (!originHeader) return true;
  try {
    const originHost = new URL(originHeader).host.toLowerCase();
    const expectedHost = (hostHeader || "").split(",")[0].trim().toLowerCase();
    if (!expectedHost) return true;
    return originHost === expectedHost;
  } catch {
    return false;
  }
}
function partyRoomExists(rawCode) {
  const code = normalizeRoomCode(rawCode);
  return rooms.has(code);
}
function attachPartyWebSocketServer(httpServer) {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 64 * 1024
  });
  httpServer.on("upgrade", (req, socket, head) => {
    const reqPath = (req.url || "").split("?")[0];
    if (reqPath !== "/ws/party") return;
    const hostHeader = req.headers["x-forwarded-host"] || req.headers.host;
    if (!isOriginAllowed(req.headers.origin, hostHeader)) {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });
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
            durationSec: room.currentTrack.durationSec
          },
          now
        );
        if (room.currentTrack.durationSec > 5 && expected >= room.currentTrack.durationSec - 0.5) {
          advanceRoomTrack(room, "next");
          broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        } else {
          broadcast(room, {
            type: "party:sync",
            sync: {
              trackId: room.currentTrack.id,
              isPlaying: room.isPlaying,
              positionSec: expected,
              stateUpdatedAt: now,
              playbackRate: room.playbackRate,
              serverTime: now
            }
          });
          room.positionSec = expected;
          room.stateUpdatedAt = now;
        }
      }
    }
  }, 4e3);
  syncInterval.unref?.();
  wss.on("close", () => {
    clearInterval(syncInterval);
  });
  wss.on("connection", (ws) => {
    const sock = {
      ws,
      memberId: crypto.randomUUID(),
      roomCode: null,
      lastActionAt: 0,
      lastChatAt: 0,
      lastReactionAt: 0
    };
    ws.on("message", (rawBuf) => {
      let msg;
      try {
        msg = JSON.parse(rawBuf.toString("utf8"));
      } catch {
        sendJson(ws, { type: "party:error", message: "Invalid party message." });
        return;
      }
      if (!msg || typeof msg.type !== "string") return;
      const now = Date.now();
      if (msg.type === "party:ping") {
        sendJson(ws, {
          type: "party:pong",
          clientTs: Number(msg.clientTs) || now,
          serverTime: now
        });
        return;
      }
      if (msg.type === "party:create") {
        if (rooms.size >= MAX_ROOMS) {
          sendJson(ws, { type: "party:error", message: "Server party limit reached. Try again shortly." });
          return;
        }
        detachMemberFromRoom(sock);
        const code = generateRoomCode();
        const displayName = sanitizePartyDisplayName(msg.displayName);
        const roomName = sanitizeRoomName(typeof msg.roomName === "string" ? msg.roomName : `${displayName}'s Party`);
        const color = MEMBER_COLORS[crypto.randomInt(MEMBER_COLORS.length)];
        const member2 = {
          id: sock.memberId,
          name: displayName,
          color,
          isHost: true,
          joinedAt: now
        };
        const rawInitialTrack = sanitizeIncomingTrack(msg.initialTrack);
        const initialTrack = rawInitialTrack ? { ...rawInitialTrack, addedBy: displayName, votes: 0, votedBy: [] } : null;
        const sanitizedQueueCandidates = Array.isArray(msg.initialQueue) ? msg.initialQueue.map(sanitizeIncomingTrack).filter((t) => Boolean(t)).map((t) => ({ ...t, addedBy: displayName, votes: 0, votedBy: [] })) : [];
        const initialQueue = filterAppendablePartyTracks(
          [],
          initialTrack?.id,
          sanitizedQueueCandidates,
          MAX_QUEUE_LENGTH
        );
        const room2 = {
          code,
          name: roomName,
          hostId: member2.id,
          hostOnly: Boolean(msg.hostOnly),
          members: /* @__PURE__ */ new Map([[member2.id, member2]]),
          sockets: /* @__PURE__ */ new Map([[member2.id, sock]]),
          currentTrack: initialTrack,
          isPlaying: Boolean(initialTrack && msg.isPlaying),
          positionSec: clampPosition(msg.positionSec, initialTrack?.durationSec),
          stateUpdatedAt: now,
          playbackRate: clampRate(msg.playbackRate),
          queue: initialQueue,
          history: [],
          skipVotes: /* @__PURE__ */ new Set(),
          messages: [],
          emptySince: null
        };
        pushSystemMessage(room2, `${displayName} started "${roomName}".`);
        rooms.set(code, room2);
        sock.roomCode = code;
        sendJson(ws, { type: "party:joined", room: snapshotRoom(room2), selfId: sock.memberId });
        return;
      }
      if (msg.type === "party:join") {
        const code = normalizeRoomCode(typeof msg.roomCode === "string" ? msg.roomCode : "");
        const room2 = rooms.get(code);
        if (!room2) {
          sendJson(ws, { type: "party:error", message: `Party "${code || "?"}" was not found.` });
          return;
        }
        if (room2.members.size >= MAX_MEMBERS_PER_ROOM) {
          sendJson(ws, { type: "party:error", message: "This listening party is full (max 25)." });
          return;
        }
        detachMemberFromRoom(sock);
        const displayName = sanitizePartyDisplayName(msg.displayName);
        const color = MEMBER_COLORS[room2.members.size % MEMBER_COLORS.length];
        const isHost = room2.members.size === 0;
        const member2 = {
          id: sock.memberId,
          name: displayName,
          color,
          isHost,
          joinedAt: now
        };
        if (isHost) room2.hostId = member2.id;
        room2.emptySince = null;
        room2.members.set(member2.id, member2);
        room2.sockets.set(member2.id, sock);
        sock.roomCode = code;
        if (room2.isPlaying && room2.currentTrack) {
          room2.positionSec = computeExpectedPartyPosition(
            {
              isPlaying: room2.isPlaying,
              positionSec: room2.positionSec,
              stateUpdatedAt: room2.stateUpdatedAt,
              playbackRate: room2.playbackRate,
              durationSec: room2.currentTrack.durationSec
            },
            now
          );
          room2.stateUpdatedAt = now;
        }
        pushSystemMessage(room2, `${displayName} joined the party.`);
        sendJson(ws, { type: "party:joined", room: snapshotRoom(room2), selfId: sock.memberId });
        broadcast(room2, { type: "party:state", room: snapshotRoom(room2) });
        return;
      }
      if (msg.type === "party:leave") {
        detachMemberFromRoom(sock);
        return;
      }
      if (!sock.roomCode) return;
      const room = rooms.get(sock.roomCode);
      if (!room) return;
      const member = room.members.get(sock.memberId);
      if (!member) return;
      if (msg.type === "party:chat") {
        if (now - sock.lastChatAt < 300) return;
        const text = typeof msg.text === "string" ? msg.text.replace(/\s+/g, " ").trim().slice(0, 240) : "";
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
            timestamp: now
          }
        ].slice(-MAX_MESSAGES);
        broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        return;
      }
      if (msg.type === "party:reaction") {
        if (now - sock.lastReactionAt < 250) return;
        if (typeof msg.emoji !== "string" || !REACTION_SET.has(msg.emoji)) return;
        sock.lastReactionAt = now;
        const reaction = {
          id: `rx-${crypto.randomUUID()}`,
          memberName: member.name,
          emoji: msg.emoji,
          timestamp: now
        };
        broadcast(room, { type: "party:reaction", reaction });
        return;
      }
      if (msg.type === "party:setHostOnly") {
        if (room.hostId !== member.id) {
          sendJson(ws, { type: "party:error", message: "Only the host can change control permissions." });
          return;
        }
        room.hostOnly = Boolean(msg.hostOnly);
        pushSystemMessage(
          room,
          room.hostOnly ? "Host enabled host-only playback controls." : "Everyone can control playback now."
        );
        broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        return;
      }
      if (msg.type === "party:rename") {
        if (room.hostId !== member.id) {
          sendJson(ws, { type: "party:error", message: "Only the host can rename the party." });
          return;
        }
        const nextName = sanitizeRoomName(typeof msg.name === "string" ? msg.name : "");
        if (nextName !== room.name) {
          room.name = nextName;
          pushSystemMessage(room, `${member.name} renamed the party to "${nextName}".`);
          broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        }
        return;
      }
      if (msg.type === "party:transferHost") {
        if (room.hostId !== member.id) {
          sendJson(ws, { type: "party:error", message: "Only the host can transfer host controls." });
          return;
        }
        const targetId = typeof msg.targetMemberId === "string" ? msg.targetMemberId : "";
        const target = room.members.get(targetId);
        if (!target || target.id === member.id) return;
        room.members.set(member.id, { ...member, isHost: false });
        room.members.set(target.id, { ...target, isHost: true });
        room.hostId = target.id;
        pushSystemMessage(room, `${member.name} made ${target.name} the host.`);
        broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        return;
      }
      if (msg.type === "party:kick") {
        if (room.hostId !== member.id) {
          sendJson(ws, { type: "party:error", message: "Only the host can remove listeners." });
          return;
        }
        const targetId = typeof msg.targetMemberId === "string" ? msg.targetMemberId : "";
        if (!targetId || targetId === member.id) return;
        const targetMember = room.members.get(targetId);
        const targetSock = room.sockets.get(targetId);
        if (!targetMember || !targetSock) return;
        sendJson(targetSock.ws, {
          type: "party:error",
          message: "You were removed from the party by the host."
        });
        pushSystemMessage(room, `${targetMember.name} was removed from the party.`);
        detachMemberFromRoom(targetSock, true);
        try {
          targetSock.ws.close(4001, "Kicked");
        } catch {
        }
        return;
      }
      if (msg.type === "party:voteSkip") {
        if (!room.currentTrack) return;
        if (now - sock.lastActionAt < 120) return;
        sock.lastActionAt = now;
        if (room.skipVotes.has(member.id)) {
          room.skipVotes.delete(member.id);
        } else {
          room.skipVotes.add(member.id);
        }
        const needed = computeSkipVoteThreshold(room.members.size);
        if (room.skipVotes.size >= needed) {
          const skippedTitle = room.currentTrack.title;
          pushSystemMessage(
            room,
            `Vote to skip passed (${room.skipVotes.size}/${needed}). Skipping "${skippedTitle}".`
          );
          advanceRoomTrack(room, "next");
        }
        broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        return;
      }
      if (msg.type === "party:queueAdd") {
        if (now - sock.lastActionAt < 120) return;
        const rawTrack = sanitizeIncomingTrack(msg.track);
        if (!rawTrack) {
          sendJson(ws, { type: "party:error", message: "Only playable online tracks can be added to a party." });
          return;
        }
        const track = { ...rawTrack, addedBy: member.name, votes: 0, votedBy: [] };
        sock.lastActionAt = now;
        if (!room.currentTrack) {
          room.currentTrack = track;
          room.isPlaying = true;
          room.positionSec = 0;
          room.stateUpdatedAt = now;
          room.skipVotes.clear();
          pushSystemMessage(room, `${member.name} started "${track.title}".`);
        } else if (!room.queue.some((q) => q.id === track.id)) {
          room.queue = [...room.queue, track].slice(0, MAX_QUEUE_LENGTH);
          pushSystemMessage(room, `${member.name} queued "${track.title}".`);
        }
        broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        return;
      }
      if (msg.type === "party:queueBatch") {
        if (now - sock.lastActionAt < 180) return;
        const mode = msg.mode === "play_now" || msg.mode === "replace" ? msg.mode : "append";
        if ((mode === "play_now" || mode === "replace") && !canControl(room, member.id)) {
          sendJson(ws, { type: "party:error", message: "Only the host can replace party playback right now." });
          return;
        }
        const rawList = Array.isArray(msg.tracks) ? msg.tracks : [];
        const sanitizedTracks = rawList.map(sanitizeIncomingTrack).filter((t) => Boolean(t)).map((t) => ({ ...t, addedBy: member.name, votes: 0, votedBy: [] }));
        if (sanitizedTracks.length === 0) {
          sendJson(ws, { type: "party:error", message: "No playable online tracks found in that playlist." });
          return;
        }
        sock.lastActionAt = now;
        const label = typeof msg.playlistName === "string" && msg.playlistName.trim() ? sanitizeRoomName(msg.playlistName) : "a playlist";
        if (mode === "play_now" || mode === "replace") {
          const [first, ...rest] = sanitizedTracks;
          if (room.currentTrack && room.currentTrack.id !== first.id) {
            const archived = { ...room.currentTrack, votes: 0, votedBy: [] };
            room.history = [...room.history, archived].slice(-MAX_HISTORY);
          }
          room.currentTrack = first;
          room.queue = filterAppendablePartyTracks([], first.id, rest, MAX_QUEUE_LENGTH);
          room.positionSec = 0;
          room.isPlaying = true;
          room.stateUpdatedAt = now;
          room.skipVotes.clear();
          pushSystemMessage(
            room,
            `${member.name} started "${label}" (${1 + room.queue.length} ${1 + room.queue.length === 1 ? "track" : "tracks"}).`
          );
          broadcast(room, { type: "party:state", room: snapshotRoom(room) });
          return;
        }
        let tracksToQueue = sanitizedTracks;
        let startedFirst = false;
        if (!room.currentTrack) {
          const [first, ...rest] = sanitizedTracks;
          room.currentTrack = first;
          room.isPlaying = true;
          room.positionSec = 0;
          room.stateUpdatedAt = now;
          room.skipVotes.clear();
          tracksToQueue = rest;
          startedFirst = true;
        }
        const appendable = filterAppendablePartyTracks(
          room.queue,
          room.currentTrack?.id,
          tracksToQueue,
          MAX_QUEUE_LENGTH
        );
        room.queue = [...room.queue, ...appendable].slice(0, MAX_QUEUE_LENGTH);
        const totalAdded = appendable.length + (startedFirst ? 1 : 0);
        if (totalAdded > 0) {
          pushSystemMessage(
            room,
            `${member.name} queued ${totalAdded} ${totalAdded === 1 ? "track" : "tracks"} from "${label}".`
          );
          broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        } else {
          sendJson(ws, {
            type: "party:error",
            message: "Those playlist tracks are already in the party queue or the queue is full (50)."
          });
        }
        return;
      }
      if (msg.type === "party:queueVote") {
        if (now - sock.lastActionAt < 120) return;
        const idx = Math.floor(Number(msg.index));
        if (!Number.isFinite(idx) || idx < 0 || idx >= room.queue.length) return;
        sock.lastActionAt = now;
        const target = room.queue[idx];
        const prevVoted = Array.isArray(target.votedBy) ? target.votedBy : [];
        const hasVoted = prevVoted.includes(member.id);
        const nextVotedBy = hasVoted ? prevVoted.filter((id) => id !== member.id) : [...prevVoted, member.id];
        const updatedQueue = room.queue.map(
          (item, i) => i === idx ? {
            ...item,
            votedBy: nextVotedBy,
            votes: nextVotedBy.length
          } : item
        );
        room.queue = sortPartyQueueByVotes(updatedQueue);
        broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        return;
      }
      if (!canControl(room, member.id)) {
        sendJson(ws, { type: "party:error", message: "Only the host can control playback right now." });
        return;
      }
      if (now - sock.lastActionAt < 80) return;
      sock.lastActionAt = now;
      if (msg.type === "party:queueRemove") {
        const idx = Math.floor(Number(msg.index));
        if (Number.isFinite(idx) && idx >= 0 && idx < room.queue.length) {
          room.queue = room.queue.filter((_, i) => i !== idx);
          broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        }
        return;
      }
      if (msg.type === "party:queueMove") {
        const fromIdx = Math.floor(Number(msg.fromIndex));
        const toIdx = Math.floor(Number(msg.toIndex));
        if (Number.isFinite(fromIdx) && Number.isFinite(toIdx)) {
          room.queue = reorderPartyQueue(room.queue, fromIdx, toIdx);
          broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        }
        return;
      }
      if (msg.type === "party:queueClear") {
        if (room.queue.length > 0) {
          room.queue = [];
          pushSystemMessage(room, `${member.name} cleared the shared queue.`);
          broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        }
        return;
      }
      if (msg.type === "party:setTrack") {
        const rawTrack = sanitizeIncomingTrack(msg.track);
        if (!rawTrack) {
          sendJson(ws, { type: "party:error", message: "Local-only tracks cannot be shared in a party." });
          return;
        }
        const track = { ...rawTrack, addedBy: rawTrack.addedBy || member.name, votes: 0, votedBy: [] };
        if (room.currentTrack && room.currentTrack.id !== track.id) {
          const archived = { ...room.currentTrack, votes: 0, votedBy: [] };
          room.history = [...room.history, archived].slice(-MAX_HISTORY);
        }
        room.currentTrack = track;
        room.queue = room.queue.filter((q) => q.id !== track.id);
        room.positionSec = clampPosition(msg.positionSec ?? 0, track.durationSec);
        room.isPlaying = msg.isPlaying !== false;
        room.stateUpdatedAt = now;
        room.skipVotes.clear();
        broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        return;
      }
      if (msg.type === "party:play") {
        if (!room.currentTrack) return;
        const pos = msg.positionSec !== void 0 ? clampPosition(msg.positionSec, room.currentTrack.durationSec) : computeExpectedPartyPosition(
          {
            isPlaying: room.isPlaying,
            positionSec: room.positionSec,
            stateUpdatedAt: room.stateUpdatedAt,
            playbackRate: room.playbackRate,
            durationSec: room.currentTrack.durationSec
          },
          now
        );
        room.positionSec = pos;
        room.isPlaying = true;
        room.stateUpdatedAt = now;
        broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        return;
      }
      if (msg.type === "party:pause") {
        if (!room.currentTrack) return;
        const pos = msg.positionSec !== void 0 ? clampPosition(msg.positionSec, room.currentTrack.durationSec) : computeExpectedPartyPosition(
          {
            isPlaying: room.isPlaying,
            positionSec: room.positionSec,
            stateUpdatedAt: room.stateUpdatedAt,
            playbackRate: room.playbackRate,
            durationSec: room.currentTrack.durationSec
          },
          now
        );
        room.positionSec = pos;
        room.isPlaying = false;
        room.stateUpdatedAt = now;
        broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        return;
      }
      if (msg.type === "party:seek") {
        if (!room.currentTrack) return;
        room.positionSec = clampPosition(msg.positionSec, room.currentTrack.durationSec);
        room.stateUpdatedAt = now;
        broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        return;
      }
      if (msg.type === "party:setRate") {
        if (room.currentTrack) {
          room.positionSec = computeExpectedPartyPosition(
            {
              isPlaying: room.isPlaying,
              positionSec: room.positionSec,
              stateUpdatedAt: room.stateUpdatedAt,
              playbackRate: room.playbackRate,
              durationSec: room.currentTrack.durationSec
            },
            now
          );
        }
        room.playbackRate = clampRate(msg.playbackRate);
        room.stateUpdatedAt = now;
        broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        return;
      }
      if (msg.type === "party:next") {
        advanceRoomTrack(room, "next");
        broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        return;
      }
      if (msg.type === "party:prev") {
        advanceRoomTrack(room, "prev");
        broadcast(room, { type: "party:state", room: snapshotRoom(room) });
        return;
      }
    });
    ws.on("close", () => {
      detachMemberFromRoom(sock);
    });
    ws.on("error", () => {
      detachMemberFromRoom(sock);
    });
  });
  return wss;
}

// src/utils/playlistShare.ts
var SHARE_ID_REGEX = /^[a-zA-Z0-9_-]{6,32}$/;
var MAX_SHARED_PLAYLIST_TRACKS = 150;
var VALID_MOTIFS = /* @__PURE__ */ new Set([
  "rings",
  "waves",
  "grid",
  "horizon",
  "bars",
  "prism"
]);
var VALID_SOURCES = /* @__PURE__ */ new Set([
  "local",
  "audius",
  "hearthis",
  "jamendo",
  "archive",
  "fma",
  "openverse",
  "ccmixter",
  "youtube",
  "deezer",
  "imported",
  "radio",
  "preview"
]);
var HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
function sanitizePalette(raw) {
  if (!Array.isArray(raw) || raw.length < 3) {
    return ["#18080e", "#3c1423", "#D01840"];
  }
  return [
    typeof raw[0] === "string" && HEX_COLOR_RE.test(raw[0].trim()) ? raw[0].trim() : "#18080e",
    typeof raw[1] === "string" && HEX_COLOR_RE.test(raw[1].trim()) ? raw[1].trim() : "#3c1423",
    typeof raw[2] === "string" && HEX_COLOR_RE.test(raw[2].trim()) ? raw[2].trim() : "#D01840"
  ];
}
function sanitizeMotif(raw) {
  if (typeof raw === "string" && VALID_MOTIFS.has(raw)) {
    return raw;
  }
  return "rings";
}
function sanitizeText(raw, maxLen) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLen);
}
function sanitizeSharedPlaylistTrack(raw) {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw;
  const title = sanitizeText(obj.title, 160);
  const artist = sanitizeText(obj.artist, 160) || "Unknown Artist";
  if (!title) return null;
  const rawId = sanitizeText(obj.id, 120).replace(/[^a-zA-Z0-9_-]/g, "_");
  const id = rawId || `shr-${Date.now().toString(36)}`;
  const rawSource = typeof obj.source === "string" ? obj.source : "imported";
  let source = VALID_SOURCES.has(rawSource) ? rawSource : "imported";
  const youtubeVideoId = typeof obj.youtubeVideoId === "string" && /^[a-zA-Z0-9_-]{6,24}$/.test(obj.youtubeVideoId.trim()) ? obj.youtubeVideoId.trim() : void 0;
  const streamUrl = sanitizePartyUrl(typeof obj.streamUrl === "string" ? obj.streamUrl : void 0);
  const spotifyUri = typeof obj.spotifyUri === "string" && /^spotify:track:[a-zA-Z0-9]{10,32}$/.test(obj.spotifyUri.trim()) ? obj.spotifyUri.trim() : void 0;
  const isrc = typeof obj.isrc === "string" && /^[A-Za-z0-9]{8,20}$/.test(obj.isrc.trim()) ? obj.isrc.trim().toUpperCase() : void 0;
  let playable = Boolean(obj.playable);
  if (source === "local") {
    source = "imported";
    playable = false;
  } else if (source === "youtube" && !youtubeVideoId) {
    playable = false;
  } else if (source !== "youtube" && source !== "imported" && !streamUrl) {
    playable = false;
  }
  if (!playable) {
    source = "imported";
  }
  const durRaw = Number(obj.durationSec);
  const durationSec = Number.isFinite(durRaw) && durRaw > 0 ? Math.min(36e3, Math.round(durRaw)) : 180;
  const fullRaw = Number(obj.fullDurationSec);
  const fullDurationSec = Number.isFinite(fullRaw) && fullRaw > 0 ? Math.min(36e3, Math.round(fullRaw)) : void 0;
  const yearRaw = Number(obj.year);
  const year = Number.isFinite(yearRaw) && yearRaw >= 1900 && yearRaw <= 2100 ? Math.round(yearRaw) : void 0;
  return {
    id,
    title,
    artist,
    album: sanitizeText(obj.album, 160) || "Shared Playlist",
    durationSec,
    source,
    playable,
    youtubeVideoId,
    spotifyUri,
    isrc,
    streamUrl: playable ? streamUrl : void 0,
    isPreview: Boolean(obj.isPreview),
    fullDurationSec,
    formatLabel: sanitizeText(obj.formatLabel, 60) || (playable ? "Stream" : "Shared Metadata"),
    genre: sanitizeText(obj.genre, 60) || "Music",
    year,
    artworkUrl: sanitizePartyUrl(typeof obj.artworkUrl === "string" ? obj.artworkUrl : void 0),
    palette: sanitizePalette(obj.palette),
    motif: sanitizeMotif(obj.motif)
  };
}
function sanitizeSharedPlaylistInput(raw) {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw;
  const name = sanitizeText(obj.name, 120);
  if (!name) return null;
  const rawTracks = Array.isArray(obj.tracks) ? obj.tracks : [];
  const tracks = [];
  const seenIds = /* @__PURE__ */ new Set();
  for (const item of rawTracks) {
    const clean = sanitizeSharedPlaylistTrack(item);
    if (!clean || seenIds.has(clean.id)) continue;
    seenIds.add(clean.id);
    tracks.push(clean);
    if (tracks.length >= MAX_SHARED_PLAYLIST_TRACKS) break;
  }
  const coverUrl = sanitizePartyUrl(typeof obj.coverUrl === "string" ? obj.coverUrl : void 0) || tracks.find((t) => t.artworkUrl)?.artworkUrl;
  const sourceUrl = sanitizePartyUrl(typeof obj.sourceUrl === "string" ? obj.sourceUrl : void 0);
  return {
    name,
    description: sanitizeText(obj.description, 400),
    sharedBy: sanitizeText(obj.sharedBy, 40) || void 0,
    sourceUrl: sourceUrl && sourceUrl.includes("open.spotify.com/") ? sourceUrl : void 0,
    coverUrl,
    palette: sanitizePalette(obj.palette),
    motif: sanitizeMotif(obj.motif),
    tracks
  };
}
function sanitizeSharedPlaylistPayload(raw) {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw;
  const id = typeof obj.id === "string" ? obj.id.trim() : "";
  if (!SHARE_ID_REGEX.test(id)) return null;
  const body = sanitizeSharedPlaylistInput(raw);
  if (!body) return null;
  const createdAt = typeof obj.createdAt === "string" && obj.createdAt.trim() ? obj.createdAt.trim().slice(0, 40) : (/* @__PURE__ */ new Date()).toISOString();
  return {
    id,
    createdAt,
    ...body
  };
}
function sanitizeSharedTrackInput(raw) {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw;
  const track = sanitizeSharedPlaylistTrack(obj.track);
  if (!track) return null;
  return {
    sharedBy: sanitizeText(obj.sharedBy, 40) || void 0,
    track
  };
}
function sanitizeSharedTrackPayload(raw) {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw;
  const id = typeof obj.id === "string" ? obj.id.trim() : "";
  if (!SHARE_ID_REGEX.test(id)) return null;
  const body = sanitizeSharedTrackInput(raw);
  if (!body) return null;
  const createdAt = typeof obj.createdAt === "string" && obj.createdAt.trim() ? obj.createdAt.trim().slice(0, 40) : (/* @__PURE__ */ new Date()).toISOString();
  return {
    id,
    createdAt,
    ...body
  };
}

// src/utils/formatters.ts
function normalizeText(input) {
  return input.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\((feat\.?|ft\.?|remaster(?:ed)?|live|edit|version|bonus|mono|stereo)[^)]*\)/gi, " ").replace(/\[[^\]]*\]/g, " ").replace(/\b(feat\.?|ft\.?)\b.*$/i, " ").replace(/['’`´]/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}
function formatDisplayArtist(rawArtist) {
  if (!rawArtist) return "Unknown Artist";
  const cleaned = rawArtist.replace(/\s*[-—–]\s*Topic$/i, "").replace(/\s+VEVO$/i, "").replace(/VEVO$/i, (m, offset, str) => offset > 2 && /[a-z0-9]/.test(str[offset - 1]) ? "" : m).replace(/\s+Official(?:\s+Channel|\s+Music)?$/i, "").replace(/\s*\|\s*.*$/, "").replace(/\s{2,}/g, " ").replace(/^[,\s]+|[,\s]+$/g, "").trim();
  return cleaned || rawArtist.trim();
}

// src/utils/officialArtwork.ts
var NEGATIVE_CACHE_TTL_MS = 2 * 60 * 1e3;

// src/utils/artistMatch.ts
var NON_CLICKABLE_ARTIST_KEYS = /* @__PURE__ */ new Set([
  "unknown artist",
  "various artists",
  "various",
  "youtube music",
  "youtube",
  "spotify",
  "soundcloud",
  "independent artist"
]);
var COMPOUND_ARTISTS = /* @__PURE__ */ new Set([
  "earth wind & fire",
  "earth wind and fire",
  "tyler the creator",
  "simon & garfunkel",
  "simon and garfunkel",
  "hall & oates",
  "daryl hall & john oates",
  "above & beyond",
  "florence + the machine",
  "florence and the machine",
  "bob marley & the wailers",
  "bob marley and the wailers",
  "tom petty & the heartbreakers",
  "tom petty and the heartbreakers",
  "huey lewis & the news",
  "echo & the bunnymen",
  "nick cave & the bad seeds",
  "mumford & sons",
  "brooks & dunn",
  "belle & sebastian",
  "tegan & sara",
  "tegan and sara",
  "of monsters and men",
  "kool & the gang",
  "sly & the family stone",
  "crosby stills & nash",
  "crosby stills nash & young",
  "emerson lake & palmer",
  "peter paul and mary",
  "peter bjorn and john",
  "chase & status",
  "angus & julia stone",
  "portugal the man",
  "the mamas & the papas",
  "ike & tina turner",
  "sonny & cher",
  "captain & tennille",
  "tears for fears",
  "martha & the vandellas",
  "gladys knight & the pips",
  "siouxsie and the banshees",
  "florence + machine",
  "damon & naomi",
  "me and my",
  "christine and the queens"
]);
var BACKING_GROUP_SUFFIX_RE = /^(?:the\s+\p{L}[\p{L}\p{N}\s.'-]{1,36}|sons|friends|co\.?|company)$/iu;
function normalizeCompoundLookup(raw) {
  return raw.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’`´.,]/g, "").replace(/\s+/g, " ").trim();
}
function normalizeSingleArtistKey(raw) {
  const cleaned = formatDisplayArtist(raw).replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  return cleaned.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’`´]/g, "").replace(/[^\p{L}\p{N}\s&+]/gu, " ").replace(/\s+/g, " ").trim();
}
function isCompoundArtistName(raw) {
  const key = normalizeCompoundLookup(formatDisplayArtist(raw));
  if (!key) return false;
  if (COMPOUND_ARTISTS.has(key)) return true;
  if (/,\s*the\s+creator$/i.test(raw.trim())) return true;
  const ampMatch = formatDisplayArtist(raw).match(/^(.+?)\s+(?:&|\+|and)\s+(.+)$/i);
  if (ampMatch) {
    const right = ampMatch[2].trim();
    if (/^the\s+\p{L}/iu.test(right) && BACKING_GROUP_SUFFIX_RE.test(right)) {
      return true;
    }
  }
  return false;
}
function isClickableArtistCredit(raw) {
  const cleaned = formatDisplayArtist(raw).trim();
  if (!cleaned || cleaned.length < 2 || cleaned.length > 64) return false;
  const key = normalizeText(cleaned);
  if (!key || key.length < 2) return false;
  if (NON_CLICKABLE_ARTIST_KEYS.has(key)) return false;
  return true;
}
function parseArtistCreditParts(raw) {
  const cleaned = formatDisplayArtist(raw);
  if (!cleaned) return [];
  if (isCompoundArtistName(cleaned)) {
    return [
      {
        name: cleaned,
        separator: "",
        clickable: isClickableArtistCredit(cleaned)
      }
    ];
  }
  const unwrapped = cleaned.replace(/\s*[\(\[]\s*((?:feat\.?|ft\.?|featuring|with)\s+[^\)\]]+?)\s*[\)\]]/gi, " $1").replace(/\s{2,}/g, " ").trim();
  const splitRegex = /(\s+(?:feat\.?|ft\.?|featuring|with|vs\.?|x|&|\+)\s+|\s*[,;/]\s*)/gi;
  const segments = unwrapped.split(splitRegex).filter((s) => s !== void 0 && s !== "");
  if (segments.length <= 1) {
    return [
      {
        name: unwrapped,
        separator: "",
        clickable: isClickableArtistCredit(unwrapped)
      }
    ];
  }
  const merged = [];
  for (let i = 0; i < segments.length; i += 1) {
    const part = segments[i];
    if (i % 2 === 0 && i + 2 < segments.length) {
      const pair3 = `${part}${segments[i + 1]}${segments[i + 2]}`;
      if (i + 4 < segments.length) {
        const pair5 = `${pair3}${segments[i + 3]}${segments[i + 4]}`;
        if (isCompoundArtistName(pair5)) {
          merged.push(pair5);
          if (i + 5 < segments.length) merged.push(segments[i + 5]);
          i += 5;
          continue;
        }
      }
      if (isCompoundArtistName(pair3)) {
        merged.push(pair3);
        if (i + 3 < segments.length) merged.push(segments[i + 3]);
        i += 3;
        continue;
      }
    }
    merged.push(part);
  }
  const result = [];
  for (let i = 0; i < merged.length; i += 2) {
    const name = merged[i]?.trim();
    if (!name) continue;
    const rawSep = merged[i + 1] ?? "";
    const separator = i + 2 < merged.length ? /^[,;/]\s*$/.test(rawSep.trim()) ? `${rawSep.trim()} ` : ` ${rawSep.trim()} ` : "";
    result.push({
      name,
      separator,
      clickable: isClickableArtistCredit(name)
    });
  }
  return result;
}
function keysMatchStrictly(aKey, bKey) {
  if (!aKey || !bKey) return false;
  if (aKey === bKey) return true;
  const aNoThe = aKey.replace(/^the\s+/, "");
  const bNoThe = bKey.replace(/^the\s+/, "");
  if (aNoThe.length >= 3 && aNoThe === bNoThe && (aKey.startsWith("the ") || bKey.startsWith("the "))) {
    return true;
  }
  return false;
}
function matchesArtistName(creditedArtist, targetArtist) {
  const targetClean = formatDisplayArtist(targetArtist).trim();
  const creditedClean = formatDisplayArtist(creditedArtist).trim();
  if (!targetClean || !creditedClean) return false;
  const targetKey = normalizeSingleArtistKey(targetClean);
  const creditedFullKey = normalizeSingleArtistKey(creditedClean);
  if (keysMatchStrictly(creditedFullKey, targetKey)) return true;
  const targetNorm = normalizeText(targetClean);
  const creditedFullNorm = normalizeText(creditedClean);
  if (targetNorm && keysMatchStrictly(creditedFullNorm, targetNorm)) return true;
  const credits = parseArtistCreditParts(creditedClean);
  for (const part of credits) {
    if (!part.clickable) continue;
    const partKey = normalizeSingleArtistKey(part.name);
    const partNorm = normalizeText(part.name);
    if (keysMatchStrictly(partKey, targetKey) || targetNorm && keysMatchStrictly(partNorm, targetNorm)) {
      return true;
    }
  }
  return false;
}
function isAudioDbArtistMatch(candidateName, targetArtist) {
  if (!candidateName) return false;
  return matchesArtistName(candidateName, targetArtist);
}
function pickMatchingAudioDbArtist(artists, targetArtist) {
  if (!Array.isArray(artists) || artists.length === 0) return null;
  const targetNorm = normalizeSingleArtistKey(targetArtist);
  if (!targetNorm) return null;
  const exact = artists.find(
    (a) => typeof a?.strArtist === "string" && normalizeSingleArtistKey(a.strArtist) === targetNorm
  );
  if (exact) return exact;
  const strict = artists.find(
    (a) => typeof a?.strArtist === "string" && isAudioDbArtistMatch(a.strArtist, targetArtist)
  );
  return strict ?? null;
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var PORT = Number(process.env.PORT || 3e3);
var IS_PROD = process.env.NODE_ENV === "production";
var YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3";
var JAMENDO_API_BASE = "https://api.jamendo.com/v3.0";
var DEEZER_API_BASE = "https://api.deezer.com";
var AUDIODB_API_BASE = "https://www.theaudiodb.com/api/v1/json";
var ARCHIVE_API_BASE = "https://archive.org";
var MUSICBRAINZ_API_BASE = "https://musicbrainz.org/ws/2";
var OPENVERSE_API_BASE = "https://api.openverse.org/v1";
var CCMIXTER_API_BASE = "https://ccmixter.org/api/query";
var PHISHIN_API_BASE = "https://phish.in/api/v2";
var LISTENBRAINZ_API_BASE = "https://api.listenbrainz.org/1";
var AUDIUS_API_BASE = "https://api.audius.co/v1";
var WIKIMEDIA_API_BASE = "https://commons.wikimedia.org/w/api.php";
var ITUNES_API_BASE = "https://itunes.apple.com/search";
var HEARTHIS_API_BASE = "https://api-v2.hearthis.at";
var RADIO_BROWSER_FALLBACK_HOSTS = [
  "de1.api.radio-browser.info",
  "nl1.api.radio-browser.info",
  "at1.api.radio-browser.info"
];
var VESPER_USER_AGENT = "VesperMusicPlayer/1.0 (+https://vesper.local)";
var UPSTREAM_TIMEOUT_MS = 8e3;
var TtlCache = class {
  constructor(ttlMs, maxEntries) {
    this.store = /* @__PURE__ */ new Map();
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
  }
  get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }
  set(key, value) {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== void 0) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, { expiresAt: Date.now() + this.ttlMs, value });
  }
};
var youtubeCache = new TtlCache(1e3 * 60 * 60 * 6, 250);
var youtubeSimilarCache = new TtlCache(1e3 * 60 * 60 * 2, 200);
var jamendoCache = new TtlCache(1e3 * 60 * 30, 200);
var deezerCache = new TtlCache(1e3 * 60 * 30, 250);
var spotifyCache = new TtlCache(1e3 * 60 * 30, 150);
var audioDbCache = new TtlCache(1e3 * 60 * 60 * 24, 250);
var musicBrainzCache = new TtlCache(1e3 * 60 * 60 * 24, 250);
var archiveCache = new TtlCache(1e3 * 60 * 30, 200);
var fmaCache = new TtlCache(1e3 * 60 * 30, 150);
var hearthisCache = new TtlCache(1e3 * 60 * 25, 180);
var openverseCache = new TtlCache(1e3 * 60 * 30, 200);
var ccmixterCache = new TtlCache(1e3 * 60 * 20, 150);
var phishinCache = new TtlCache(1e3 * 60 * 30, 60);
var listenBrainzCache = new TtlCache(1e3 * 60 * 30, 40);
var audiusCache = new TtlCache(1e3 * 60 * 20, 200);
var wikimediaCache = new TtlCache(1e3 * 60 * 30, 150);
var radioCache = new TtlCache(1e3 * 60 * 15, 100);
var deezerCooldownUntil = 0;
var DEEZER_COOLDOWN_MS = 1e3 * 60 * 5;
var hearthisCooldownUntil = 0;
var HEARTHIS_COOLDOWN_MS = 1e3 * 60 * 2;
var openverseCooldownUntil = 0;
var OPENVERSE_COOLDOWN_MS = 1e3 * 60 * 2;
var radioHostsCache = { expiresAt: 0, hosts: [] };
var mbQueue = Promise.resolve();
var mbLastRequestAt = 0;
var innertubePromise = null;
var innertubeCooldownUntil = 0;
var INNERTUBE_COOLDOWN_MS = 1e3 * 20;
function getInnertube() {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({
      generate_session_locally: true,
      retrieve_player: false
    }).catch((err) => {
      innertubePromise = null;
      throw err;
    });
  }
  return innertubePromise;
}
function upgradeYouTubeMusicThumb(rawUrl) {
  if (!rawUrl || !rawUrl.startsWith("https://")) return void 0;
  return rawUrl.replace(/=w\d+-h\d+([^&]*)$/i, "=w544-h544$1");
}
function parseMmSsDuration(raw) {
  if (!raw || typeof raw !== "string") return 0;
  const parts = raw.trim().split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}
function primaryArtistKey(artist) {
  return artist.split(/[,&]| feat\.?| ft\.?/i)[0].trim().toLowerCase();
}
async function searchYouTubeMusicSongs(q, limit) {
  if (Date.now() < innertubeCooldownUntil) return [];
  const items = [];
  const seenIds = /* @__PURE__ */ new Set();
  const pushTrack = (videoId, title, artist, album, durationSec, imageUrl, formatLabel) => {
    if (!videoId || !title || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return;
    if (seenIds.has(videoId)) return;
    if (durationSec > 0 && durationSec < 25) return;
    seenIds.add(videoId);
    items.push({
      id: `yt-${videoId}`,
      title,
      artist: artist || "YouTube Music",
      album: album || "YouTube Music",
      durationSec: durationSec || 180,
      source: "youtube",
      playable: true,
      youtubeVideoId: videoId,
      formatLabel,
      genre: "YouTube Music",
      plays: 0,
      addedAt: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
      artwork: {
        imageUrl,
        palette: ["#180b12", "#D01840", "#F06078"],
        motif: deterministicMotif(videoId),
        monogram: (artist[0] || title[0] || "Y").toUpperCase()
      }
    });
  };
  try {
    const yt = await getInnertube();
    try {
      const songRes = await yt.music.search(q, { type: "song" });
      const shelves = Array.isArray(songRes.contents) ? songRes.contents : [];
      for (const shelf of shelves) {
        const contents = shelf?.contents;
        if (!Array.isArray(contents)) continue;
        for (const raw of contents) {
          const entry = raw;
          const videoId = String(entry?.id || "").trim();
          const title = String(entry?.title || "").trim();
          const artist = entry.artists?.map((a) => String(a?.name || "").trim()).filter(Boolean).join(", ") || "YouTube Music";
          const album = String(entry.album?.name || "").trim() || "YouTube Music";
          const durationSec = Math.round(
            Number(entry.duration?.seconds || parseMmSsDuration(entry.duration?.text) || 0)
          );
          const thumbs = Array.isArray(entry.thumbnail?.contents) ? entry.thumbnail.contents : [];
          const bestThumb = [...thumbs].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url;
          const imageUrl = upgradeYouTubeMusicThumb(bestThumb) || `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
          pushTrack(videoId, title, artist, album, durationSec, imageUrl, "YouTube Music \xB7 Studio");
          if (items.length >= limit) break;
        }
        if (items.length >= limit) break;
      }
    } catch {
    }
    const queryWords = q.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}\s]+/gu, " ").split(/\s+/).filter((w) => w.length >= 2 && !["official", "audio", "video", "original", "music", "lyrics", "lyric"].includes(w));
    const strongTier1Hits = queryWords.length === 0 ? items.length : items.filter((it) => {
      const hay = `${String(it.title || "")} ${String(it.artist || "")}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const hits = queryWords.filter((w) => hay.includes(w)).length;
      return hits >= Math.min(queryWords.length, Math.max(1, Math.ceil(queryWords.length * 0.65)));
    }).length;
    if (items.length < Math.min(3, limit) || strongTier1Hits < 2) {
      const targetLimit = strongTier1Hits < 2 ? Math.max(limit, items.length + 6) : limit;
      try {
        const vidRes = await yt.music.search(q, { type: "video" });
        const shelves = Array.isArray(vidRes.contents) ? vidRes.contents : [];
        for (const shelf of shelves) {
          const contents = shelf?.contents;
          if (!Array.isArray(contents)) continue;
          for (const raw of contents) {
            const entry = raw;
            const videoId = String(entry?.id || "").trim();
            const rawTitle = String(entry?.title || "").trim();
            const durationSec = Math.round(
              Number(entry.duration?.seconds || parseMmSsDuration(entry.duration?.text) || 0)
            );
            if (durationSec > 1200) continue;
            const rawChannel = entry.artists?.map((a) => String(a?.name || "").trim()).filter(Boolean).join(", ") || String(entry.author?.name || "").trim();
            const parsed = parseYouTubeTitle(rawTitle, rawChannel);
            const thumbs = Array.isArray(entry.thumbnail?.contents) ? entry.thumbnail.contents : [];
            const bestThumb = [...thumbs].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url;
            const imageUrl = upgradeYouTubeMusicThumb(bestThumb) || `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
            pushTrack(
              videoId,
              parsed.title,
              parsed.artist,
              "YouTube Music",
              durationSec,
              imageUrl,
              "YouTube Music \xB7 Video"
            );
            if (items.length >= targetLimit) break;
          }
          if (items.length >= targetLimit) break;
        }
      } catch {
      }
    }
    const strongCombinedHits = queryWords.length === 0 ? items.length : items.filter((it) => {
      const hay = `${String(it.title || "")} ${String(it.artist || "")}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      const hits = queryWords.filter((w) => hay.includes(w)).length;
      return hits >= Math.min(queryWords.length, Math.max(1, Math.ceil(queryWords.length * 0.65)));
    }).length;
    if (items.length < Math.min(3, limit) || strongCombinedHits < 2) {
      const targetLimit = strongCombinedHits < 2 ? Math.max(limit, items.length + 5) : limit;
      try {
        const ytRes = await yt.search(q, { type: "video" });
        const videos = Array.isArray(ytRes.videos) ? ytRes.videos : [];
        for (const raw of videos) {
          const entry = raw;
          const videoId = String(entry?.id || "").trim();
          const rawTitle = String(entry?.title?.toString() || "").trim();
          const durationSec = Math.round(
            Number(entry.duration?.seconds || parseMmSsDuration(entry.duration?.text) || 0)
          );
          if (durationSec > 1200) continue;
          const parsed = parseYouTubeTitle(rawTitle, String(entry.author?.name || "").trim());
          const thumbs = Array.isArray(entry.thumbnails) ? entry.thumbnails : [];
          const bestThumb = [...thumbs].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url;
          const imageUrl = (bestThumb && bestThumb.startsWith("https://") ? bestThumb : "") || `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
          pushTrack(
            videoId,
            parsed.title,
            parsed.artist,
            "YouTube Music",
            durationSec,
            imageUrl,
            "YouTube \xB7 Full Song"
          );
          if (items.length >= targetLimit) break;
        }
      } catch {
      }
    }
    if (queryWords.length > 0 && strongTier1Hits < 2) {
      items.sort((a, b) => {
        const scoreItem = (it) => {
          const hay = `${String(it.title || "")} ${String(it.artist || "")}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
          const hits = queryWords.filter((w) => hay.includes(w)).length;
          const studioBonus = String(it.formatLabel || "").includes("Studio") ? 0.25 : 0;
          return hits + studioBonus;
        };
        return scoreItem(b) - scoreItem(a);
      });
    }
    return items.slice(0, Math.max(limit, strongTier1Hits < 2 ? Math.min(items.length, limit + 4) : limit));
  } catch {
    innertubeCooldownUntil = Date.now() + INNERTUBE_COOLDOWN_MS;
    innertubePromise = null;
    return items;
  }
}
async function getYouTubeMusicSimilar(seedVideoId, limit, seedArtist = "") {
  if (Date.now() < innertubeCooldownUntil) return [];
  try {
    const yt = await getInnertube();
    const up = await yt.music.getUpNext(seedVideoId, true);
    const contents = Array.isArray(up?.contents) ? up.contents : [];
    const seenIds = /* @__PURE__ */ new Set([seedVideoId]);
    const seenTitles = /* @__PURE__ */ new Set();
    const parsed = [];
    for (const raw of contents) {
      const entry = raw;
      const videoId = String(entry?.video_id || "").trim();
      const title = String(entry?.title?.toString() || "").trim();
      if (!videoId || !title || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) continue;
      if (seenIds.has(videoId)) continue;
      const titleKey = title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (titleKey && seenTitles.has(titleKey)) continue;
      const durationSec = Math.round(
        Number(entry.duration?.seconds || parseMmSsDuration(entry.duration?.text) || 0)
      );
      if (durationSec > 0 && durationSec < 25) continue;
      seenIds.add(videoId);
      if (titleKey) seenTitles.add(titleKey);
      const artist = entry.artists?.map((a) => String(a?.name || "").trim()).filter(Boolean).join(", ") || "YouTube Music";
      const album = String(entry.album?.name || "").trim() || "YouTube Music";
      const yearNum = Number(entry.album?.year || 0);
      const thumbs = Array.isArray(entry.thumbnail) ? entry.thumbnail : [];
      const bestThumb = [...thumbs].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url;
      const imageUrl = upgradeYouTubeMusicThumb(bestThumb) || `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`;
      parsed.push({
        id: `yt-${videoId}`,
        title,
        artist,
        album,
        durationSec: durationSec || 180,
        source: "youtube",
        playable: true,
        youtubeVideoId: videoId,
        formatLabel: "YouTube Music \xB7 Studio",
        genre: "YouTube Music",
        year: Number.isFinite(yearNum) && yearNum > 1900 ? yearNum : void 0,
        plays: 0,
        addedAt: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
        artwork: {
          imageUrl,
          palette: ["#180b12", "#D01840", "#F06078"],
          motif: deterministicMotif(videoId),
          monogram: (artist[0] || title[0] || "Y").toUpperCase()
        }
      });
    }
    const otherArtists = [];
    const sameArtist = [];
    for (const item of parsed) {
      const itemArtist = String(item.artist || "");
      if (seedArtist && itemArtist && matchesArtistName(itemArtist, seedArtist)) {
        sameArtist.push(item);
      } else {
        otherArtists.push(item);
      }
    }
    const diversified = [];
    const overflow = [];
    const usedIds = /* @__PURE__ */ new Set();
    const artistCount = /* @__PURE__ */ new Map();
    let otherCursor = 0;
    let sameCursor = 0;
    while (diversified.length < limit && (otherCursor < otherArtists.length || sameCursor < sameArtist.length)) {
      const slot = diversified.length;
      const shouldTrySame = slot > 0 && slot % 4 === 3 && sameCursor < sameArtist.length;
      const candidate = shouldTrySame ? sameArtist[sameCursor++] : otherCursor < otherArtists.length ? otherArtists[otherCursor++] : sameArtist[sameCursor++];
      if (!candidate) break;
      const cid = String(candidate.id);
      if (usedIds.has(cid)) continue;
      const aKey = primaryArtistKey(String(candidate.artist || ""));
      const count = artistCount.get(aKey) || 0;
      const prevKey = diversified.length > 0 ? primaryArtistKey(String(diversified[diversified.length - 1].artist || "")) : "";
      if (aKey && aKey === prevKey || count >= 2) {
        overflow.push(candidate);
        continue;
      }
      usedIds.add(cid);
      artistCount.set(aKey, count + 1);
      diversified.push(candidate);
    }
    for (const extra of overflow) {
      if (diversified.length >= limit) break;
      const cid = String(extra.id);
      if (!usedIds.has(cid)) {
        usedIds.add(cid);
        diversified.push(extra);
      }
    }
    return diversified.slice(0, limit);
  } catch {
    innertubeCooldownUntil = Date.now() + INNERTUBE_COOLDOWN_MS;
    innertubePromise = null;
    return [];
  }
}
async function getRadioBrowserHosts() {
  if (Date.now() < radioHostsCache.expiresAt && radioHostsCache.hosts.length > 0) {
    return radioHostsCache.hosts;
  }
  const discovered = [];
  try {
    const records = await dns.resolveSrv("_api._tcp.radio-browser.info");
    for (const rec of records) {
      const host = String(rec.name || "").trim().toLowerCase().replace(/\.$/, "");
      if (/^[a-z0-9-]+\.api\.radio-browser\.info$/.test(host) && !discovered.includes(host)) {
        discovered.push(host);
      }
    }
  } catch {
  }
  for (const fallback of RADIO_BROWSER_FALLBACK_HOSTS) {
    if (!discovered.includes(fallback)) discovered.push(fallback);
  }
  radioHostsCache = { expiresAt: Date.now() + 1e3 * 60 * 60, hosts: discovered };
  return discovered;
}
async function fetchMusicBrainzJson(url) {
  let release;
  const prev = mbQueue;
  mbQueue = new Promise((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    const waitMs = Math.max(0, 1050 - (Date.now() - mbLastRequestAt));
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    mbLastRequestAt = Date.now();
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": VESPER_USER_AGENT
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    });
    if (!res.ok) return { ok: false, status: res.status, data: null };
    return { ok: true, status: res.status, data: await res.json() };
  } finally {
    release();
  }
}
function getSecret(name) {
  const val = process.env[name];
  return typeof val === "string" ? val.trim() : "";
}
function clampLimit(raw, fallback, max = 30) {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(max, Math.max(1, Math.floor(parsed)));
}
function sanitizeQuery(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120);
}
function decodeHtmlEntities(input) {
  return input.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'");
}
function parseIsoDurationSec(iso) {
  if (!iso || typeof iso !== "string") return 0;
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!m) return 0;
  const h = Number(m[1] || 0);
  const min = Number(m[2] || 0);
  const sec = Number(m[3] || 0);
  return h * 3600 + min * 60 + sec;
}
function parseYouTubeTitle(rawTitle, channelTitle) {
  const decoded = decodeHtmlEntities(rawTitle || "").trim();
  const cleanChannel = decodeHtmlEntities(channelTitle || "").replace(/\s*-\s*Topic$/i, "").replace(/\s*VEVO$/i, "").replace(/\s*Official$/i, "").trim();
  const stripped = decoded.replace(/\s*[\(\[](?:official\s*(?:music\s*)?video|official\s*audio|lyric(?:s)?\s*video|audio|hd|4k|hq|visualizer|mv|prod\.?[^\)\]]*)[\)\]]/gi, "").replace(/\s{2,}/g, " ").trim();
  const sepMatch = stripped.match(/^([^—–-]+?)\s+[—–-]\s+(.+)$/);
  if (sepMatch) {
    const artist = sepMatch[1].trim();
    const title = sepMatch[2].trim();
    if (artist.length >= 1 && title.length >= 1 && artist.length <= 60) {
      return { artist, title };
    }
  }
  return {
    artist: cleanChannel || "YouTube Music",
    title: stripped || decoded || "Untitled Video"
  };
}
var MOTIFS = ["rings", "waves", "grid", "horizon", "bars", "prism"];
function deterministicMotif(seed) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = h * 33 + seed.charCodeAt(i) >>> 0;
  }
  return MOTIFS[h % MOTIFS.length];
}
function safeHttpsUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return void 0;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:") return parsed.toString();
    return void 0;
  } catch {
    return void 0;
  }
}
function scrubSecretFromUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.searchParams.has("client_id");
  } catch {
    return false;
  }
}
function isAllowedJamendoMediaHost(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "jamendo.com" || host.endsWith(".jamendo.com");
  } catch {
    return false;
  }
}
async function fetchJsonWithTimeout(url, timeoutMs = UPSTREAM_TIMEOUT_MS, extraHeaders) {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": VESPER_USER_AGENT, ...extraHeaders },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) {
    return { ok: false, status: res.status, data: null };
  }
  const data = await res.json();
  return { ok: true, status: res.status, data };
}
async function fetchDeezerJson(url) {
  if (Date.now() < deezerCooldownUntil) {
    return { ok: false, status: 403, data: null, cooledDown: true };
  }
  try {
    const resp = await fetchJsonWithTimeout(url, 6e3);
    if (!resp.ok && (resp.status === 403 || resp.status === 429 || resp.status >= 500)) {
      deezerCooldownUntil = Date.now() + DEEZER_COOLDOWN_MS;
    }
    return resp;
  } catch {
    deezerCooldownUntil = Date.now() + DEEZER_COOLDOWN_MS;
    return { ok: false, status: 502, data: null };
  }
}
async function fetchTextWithTimeout(url) {
  const res = await fetch(url, {
    headers: {
      Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
      "User-Agent": "VesperMusicPlayer/1.0 (+https://vesper.local)"
    },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
  });
  if (!res.ok) {
    return { ok: false, status: res.status, text: "" };
  }
  const text = await res.text();
  return { ok: true, status: res.status, text };
}
var SPOTIFY_ID_RE = /^[A-Za-z0-9]{15,30}$/;
var SPOTIFY_KINDS = /* @__PURE__ */ new Set(["track", "album", "playlist"]);
function parseSpotifyPublicLink(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  const uriMatch = trimmed.match(/^spotify:(track|album|playlist):([A-Za-z0-9]{15,30})$/);
  if (uriMatch) {
    const kind2 = uriMatch[1];
    const id = uriMatch[2];
    return {
      kind: kind2,
      id,
      canonicalUrl: `https://open.spotify.com/${kind2}/${id}`
    };
  }
  const candidate = trimmed.startsWith("open.spotify.com/") ? `https://${trimmed}` : trimmed.startsWith("http://open.spotify.com/") ? trimmed.replace(/^http:/i, "https:") : trimmed;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== "open.spotify.com") {
    return null;
  }
  const segments = parsed.pathname.split("/").filter(Boolean);
  let idx = 0;
  if (segments[idx] && /^intl-[a-z]{2}(?:-[a-z]{2})?$/i.test(segments[idx])) {
    idx += 1;
  }
  if (segments[idx] === "embed") {
    idx += 1;
  }
  if (segments[idx]?.toLowerCase() === "user" && segments[idx + 2]?.toLowerCase() === "playlist") {
    idx += 2;
  }
  const rawKind = segments[idx]?.toLowerCase();
  const rawId = segments[idx + 1];
  if (!rawKind || !rawId || !SPOTIFY_KINDS.has(rawKind) || !SPOTIFY_ID_RE.test(rawId)) {
    return null;
  }
  const kind = rawKind;
  return {
    kind,
    id: rawId,
    canonicalUrl: `https://open.spotify.com/${kind}/${rawId}`
  };
}
async function resolveSpotifyShortLinkIfNeeded(rawUrl) {
  const trimmed = rawUrl.trim();
  const candidate = /^spotify\.link\//i.test(trimmed) || /^spoti\.fi\//i.test(trimmed) ? `https://${trimmed}` : trimmed;
  let currentUrl;
  try {
    currentUrl = new URL(candidate);
  } catch {
    return trimmed;
  }
  const host = currentUrl.hostname.toLowerCase();
  if (currentUrl.protocol !== "https:" || host !== "spotify.link" && host !== "spoti.fi") {
    return trimmed;
  }
  try {
    let urlStr = currentUrl.toString();
    for (let hop = 0; hop < 3; hop++) {
      const resp = await fetch(urlStr, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": VESPER_USER_AGENT },
        signal: AbortSignal.timeout(5e3)
      });
      const loc = resp.headers.get("location");
      if (!loc) break;
      const next = new URL(loc, urlStr);
      const nextHost = next.hostname.toLowerCase();
      if (next.protocol === "https:" && nextHost === "open.spotify.com") {
        return next.toString();
      }
      if (next.protocol === "https:" && (nextHost === "spotify.link" || nextHost === "spoti.fi")) {
        urlStr = next.toString();
        continue;
      }
      break;
    }
  } catch {
  }
  return trimmed;
}
function cleanSpotifyText(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}
function extractReleaseDateString(raw) {
  if (typeof raw === "string" && raw.trim()) {
    return raw.trim().slice(0, 10);
  }
  if (raw && typeof raw === "object") {
    const iso = raw.isoString;
    if (typeof iso === "string" && iso.trim()) {
      return iso.trim().slice(0, 10);
    }
  }
  return void 0;
}
function pickSpotifyCoverUrl(entity, fallbackUrl) {
  const visual = entity.visualIdentity;
  if (Array.isArray(visual?.image) && visual.image.length > 0) {
    const valid = visual.image.map((img) => ({ url: safeHttpsUrl(img?.url), w: Number(img?.maxWidth || 0) })).filter((img) => Boolean(img.url)).sort((a, b) => b.w - a.w);
    if (valid.length > 0) return valid[0].url;
  }
  const coverArt = entity.coverArt;
  if (Array.isArray(coverArt?.sources) && coverArt.sources.length > 0) {
    const valid = coverArt.sources.map((src) => ({ url: safeHttpsUrl(src?.url), w: Number(src?.width || 0) })).filter((src) => Boolean(src.url)).sort((a, b) => b.w - a.w);
    if (valid.length > 0) return valid[0].url;
  }
  return safeHttpsUrl(fallbackUrl);
}
function extractSpotifyEmbedEntity(html) {
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  if (!match || !match[1]) return null;
  try {
    const parsed = JSON.parse(match[1]);
    const entity = parsed?.props?.pageProps?.state?.data?.entity;
    return entity && typeof entity === "object" ? entity : null;
  } catch {
    return null;
  }
}
function mapYouTubeVideo(item) {
  const videoId = typeof item.id === "string" ? item.id : "";
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return null;
  if (item.status && item.status.embeddable === false) return null;
  const snippet = item.snippet ?? {};
  const { artist, title } = parseYouTubeTitle(snippet.title || "", snippet.channelTitle || "");
  const durationSec = parseIsoDurationSec(item.contentDetails?.duration);
  const views = Number(item.statistics?.viewCount || 0);
  const yearMatch = snippet.publishedAt?.match(/\d{4}/);
  const thumb = safeHttpsUrl(snippet.thumbnails?.high?.url) || safeHttpsUrl(snippet.thumbnails?.medium?.url) || safeHttpsUrl(snippet.thumbnails?.default?.url);
  return {
    id: `yt-${videoId}`,
    youtubeVideoId: videoId,
    title,
    artist,
    album: "YouTube Music",
    durationSec: durationSec > 0 ? durationSec : 210,
    source: "youtube",
    playable: true,
    formatLabel: "YouTube \xB7 Full Song",
    genre: "Music",
    year: yearMatch ? Number(yearMatch[0]) : void 0,
    energy: 0.65,
    plays: Number.isFinite(views) && views > 0 ? views : 0,
    addedAt: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
    subtitle: decodeHtmlEntities(snippet.channelTitle || ""),
    artwork: {
      imageUrl: thumb,
      palette: ["#18060a", "#4a0f1c", "#f06078"],
      motif: deterministicMotif(videoId),
      monogram: title.slice(0, 2).toUpperCase()
    }
  };
}
function mapJamendoTrack(raw) {
  const id = String(raw.id ?? "").trim();
  if (!/^\d{1,12}$/.test(id)) return null;
  const audioUrl = safeHttpsUrl(raw.audio);
  if (!audioUrl) return null;
  const yearMatch = raw.releasedate?.match(/\d{4}/);
  const rawGenre = raw.musicinfo?.tags?.genres?.[0] || "Creative Commons";
  const title = (raw.name || "Untitled").trim();
  const streamUrl = scrubSecretFromUrl(audioUrl) ? `/api/jamendo/stream/${id}` : audioUrl;
  return {
    id: `jam-${id}`,
    title,
    artist: (raw.artist_name || "Jamendo Artist").trim(),
    album: (raw.album_name || "Jamendo Release").trim(),
    durationSec: typeof raw.duration === "number" && raw.duration > 0 ? Math.round(raw.duration) : 200,
    source: "jamendo",
    playable: true,
    streamUrl,
    formatLabel: "Jamendo \xB7 CC MP3",
    genre: rawGenre.charAt(0).toUpperCase() + rawGenre.slice(1),
    year: yearMatch ? Number(yearMatch[0]) : void 0,
    energy: 0.58,
    plays: 0,
    addedAt: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
    synthRootHz: 138.59,
    artwork: {
      imageUrl: safeHttpsUrl(raw.album_image) || safeHttpsUrl(raw.image),
      palette: ["#160c14", "#381a2c", "#f06078"],
      motif: deterministicMotif(id),
      monogram: title.slice(0, 2).toUpperCase()
    }
  };
}
function mapDeezerTrack(raw) {
  const id = String(raw.id ?? "");
  if (!/^\d{1,15}$/.test(id)) return null;
  const preview = safeHttpsUrl(raw.preview);
  const title = (raw.title || "Untitled").trim();
  const cover = safeHttpsUrl(raw.album?.cover_big) || safeHttpsUrl(raw.album?.cover_xl) || safeHttpsUrl(raw.album?.cover_medium);
  const yearMatch = raw.release_date?.match(/\d{4}/);
  const fullDur = typeof raw.duration === "number" && raw.duration > 0 ? Math.round(raw.duration) : 0;
  return {
    id: `dzr-${id}`,
    title,
    artist: (raw.artist?.name || "Unknown Artist").trim(),
    album: (raw.album?.title || "Deezer Release").trim(),
    durationSec: preview ? 30 : fullDur || 180,
    fullDurationSec: fullDur > 0 ? fullDur : void 0,
    isrc: typeof raw.isrc === "string" && raw.isrc.trim() ? raw.isrc.trim().toUpperCase() : void 0,
    source: "deezer",
    playable: Boolean(preview),
    isPreview: Boolean(preview),
    streamUrl: preview,
    formatLabel: preview ? "Deezer \xB7 30s Preview" : "Deezer \xB7 Metadata",
    genre: "Pop",
    year: yearMatch ? Number(yearMatch[0]) : void 0,
    energy: 0.64,
    plays: typeof raw.rank === "number" && raw.rank > 0 ? raw.rank : 0,
    addedAt: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
    subtitle: fullDur > 0 ? `Deezer 30s preview (full length ${Math.floor(fullDur / 60)}:${String(fullDur % 60).padStart(2, "0")})` : "Deezer 30s preview",
    artwork: {
      imageUrl: cover,
      palette: ["#130b14", "#33152a", "#f06078"],
      motif: deterministicMotif(id),
      monogram: title.slice(0, 2).toUpperCase()
    }
  };
}
function mapDeezerAlbum(raw) {
  const id = String(raw.id ?? "");
  if (!/^\d{1,15}$/.test(id)) return null;
  const title = (raw.title || "Untitled Album").trim();
  const yearMatch = raw.release_date?.match(/\d{4}/);
  const cover = safeHttpsUrl(raw.cover_big) || safeHttpsUrl(raw.cover_xl) || safeHttpsUrl(raw.cover_medium);
  return {
    id: `deezer-alb-${id}`,
    title,
    artist: (raw.artist?.name || "Unknown Artist").trim(),
    year: yearMatch ? Number(yearMatch[0]) : void 0,
    coverUrl: cover,
    palette: ["#140a14", "#34162c", "#f06078"],
    motif: deterministicMotif(id),
    monogram: title.slice(0, 2).toUpperCase(),
    source: "deezer",
    trackCount: typeof raw.nb_tracks === "number" ? raw.nb_tracks : void 0,
    genre: raw.genres?.data?.[0]?.name,
    releaseId: id
  };
}
async function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });
  app.get("/api/providers/status", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({
      youtube: true,
      jamendo: Boolean(getSecret("JAMENDO_CLIENT_ID")),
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
      listenBrainz: true
    });
  });
  app.get("/api/youtube/search", async (req, res) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 12, 20);
    if (!q) {
      res.json({ tracks: [], configured: true, online: true, cached: false });
      return;
    }
    const cacheKey = `search:${q.toLowerCase()}:${limit}`;
    const cached = youtubeCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }
    const ytmTracks = await searchYouTubeMusicSongs(q, limit);
    if (ytmTracks.length > 0) {
      const payload = { tracks: ytmTracks, configured: true, online: true, cached: false };
      youtubeCache.set(cacheKey, payload);
      res.json(payload);
      return;
    }
    const apiKey = getSecret("YOUTUBE_API_KEY");
    if (!apiKey) {
      res.json({ tracks: [], configured: true, online: true, cached: false });
      return;
    }
    try {
      const searchParams = new URLSearchParams({
        part: "snippet",
        type: "video",
        videoCategoryId: "10",
        videoEmbeddable: "true",
        maxResults: String(limit),
        q,
        key: apiKey
      });
      const searchResp = await fetchJsonWithTimeout(`${YOUTUBE_API_BASE}/search?${searchParams.toString()}`);
      if (!searchResp.ok) {
        const quotaExceeded = searchResp.status === 403 || searchResp.status === 429;
        res.status(quotaExceeded ? 429 : 502).json({
          tracks: [],
          configured: true,
          online: false,
          error: quotaExceeded ? "YouTube daily quota reached. Using fallback sources." : "YouTube search unavailable."
        });
        return;
      }
      const items = searchResp.data?.items ?? [];
      const ids = items.map((it) => typeof it.id === "object" && it.id?.videoId ? it.id.videoId : "").filter((id) => /^[a-zA-Z0-9_-]{6,20}$/.test(id));
      if (ids.length === 0) {
        const emptyPayload = { tracks: [], configured: true, online: true, cached: false };
        youtubeCache.set(cacheKey, emptyPayload);
        res.json(emptyPayload);
        return;
      }
      const detailsParams = new URLSearchParams({
        part: "snippet,contentDetails,statistics,status",
        id: ids.join(","),
        key: apiKey
      });
      const detailsResp = await fetchJsonWithTimeout(`${YOUTUBE_API_BASE}/videos?${detailsParams.toString()}`);
      const detailItems = detailsResp.ok ? detailsResp.data?.items ?? [] : items.map((it) => ({
        id: typeof it.id === "object" ? it.id?.videoId : void 0,
        snippet: it.snippet
      }));
      const tracks = detailItems.map(mapYouTubeVideo).filter(Boolean);
      const payload = { tracks, configured: true, online: true, cached: false };
      if (tracks.length > 0) youtubeCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({
        tracks: [],
        configured: true,
        online: false,
        error: "YouTube search temporarily unreachable."
      });
    }
  });
  app.get("/api/youtube/similar", async (req, res) => {
    const rawVideoId = typeof req.query.videoId === "string" ? req.query.videoId.trim() : "";
    const artist = sanitizeQuery(req.query.artist);
    const title = sanitizeQuery(req.query.title);
    const limit = clampLimit(req.query.limit, 12, 25);
    const validVideoId = /^[a-zA-Z0-9_-]{6,20}$/.test(rawVideoId) ? rawVideoId : "";
    if (!validVideoId && !artist && !title) {
      res.json({ tracks: [], seedVideoId: null, online: true, cached: false });
      return;
    }
    const cacheKey = validVideoId ? `sim:id:${validVideoId}:${limit}:${artist.toLowerCase()}` : `sim:q:${artist.toLowerCase()}:${title.toLowerCase()}:${limit}`;
    const cached = youtubeSimilarCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }
    try {
      let resolvedVideoId = validVideoId;
      let resolvedArtist = artist;
      let matchedSeedTrack = null;
      if (!resolvedVideoId) {
        const seedQuery = `${artist} ${title}`.trim();
        let found = await searchYouTubeMusicSongs(seedQuery, 8);
        let best = artist ? found.find((candidate) => matchesArtistName(String(candidate.artist || ""), artist)) : found[0];
        if (!best && artist && !title) {
          try {
            const dzResp = await fetchJsonWithTimeout(
              `${DEEZER_API_BASE}/search/track?q=${encodeURIComponent(`artist:"${artist}"`)}&limit=6`
            );
            const dzData = (dzResp.ok ? dzResp.data : null)?.data ?? [];
            const dzSong = dzData.find(
              (item) => item?.title && item?.artist?.name && matchesArtistName(item.artist.name, artist)
            );
            if (dzSong?.title) {
              const refined = await searchYouTubeMusicSongs(`${artist} ${dzSong.title}`, 6);
              found = refined;
              best = refined.find((candidate) => matchesArtistName(String(candidate.artist || ""), artist)) ?? refined[0];
            }
          } catch {
          }
        }
        if (!best && !artist) {
          best = found[0];
        }
        if (best && typeof best.youtubeVideoId === "string") {
          resolvedVideoId = best.youtubeVideoId;
          matchedSeedTrack = best;
          if (!resolvedArtist && typeof best.artist === "string") {
            resolvedArtist = best.artist;
          }
        }
      }
      if (!resolvedVideoId) {
        res.json({ tracks: [], seedVideoId: null, online: true, cached: false });
        return;
      }
      const rawTracks = await getYouTubeMusicSimilar(resolvedVideoId, limit, resolvedArtist);
      let tracks = rawTracks;
      if (!validVideoId && !title && matchedSeedTrack && typeof matchedSeedTrack.id === "string" && !rawTracks.some((t) => t.id === matchedSeedTrack?.id)) {
        tracks = [matchedSeedTrack, ...rawTracks].slice(0, limit);
      }
      const payload = {
        tracks,
        seedVideoId: resolvedVideoId,
        online: true,
        cached: false
      };
      if (tracks.length > 0) {
        youtubeSimilarCache.set(cacheKey, payload);
      }
      res.json(payload);
    } catch {
      res.json({
        tracks: [],
        seedVideoId: validVideoId || null,
        online: false
      });
    }
  });
  app.get("/api/youtube/trending", async (req, res) => {
    const apiKey = getSecret("YOUTUBE_API_KEY");
    if (!apiKey) {
      res.json({ tracks: [], configured: false, online: true, cached: false });
      return;
    }
    const limit = clampLimit(req.query.limit, 12, 24);
    const cacheKey = `trending:${limit}`;
    const cached = youtubeCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }
    try {
      const params = new URLSearchParams({
        part: "snippet,contentDetails,statistics,status",
        chart: "mostPopular",
        videoCategoryId: "10",
        maxResults: String(limit),
        key: apiKey
      });
      const resp = await fetchJsonWithTimeout(`${YOUTUBE_API_BASE}/videos?${params.toString()}`);
      if (!resp.ok) {
        res.status(resp.status === 403 || resp.status === 429 ? 429 : 502).json({
          tracks: [],
          configured: true,
          online: false,
          error: "YouTube trending temporarily unavailable."
        });
        return;
      }
      const items = resp.data?.items ?? [];
      const tracks = items.map(mapYouTubeVideo).filter(Boolean);
      const payload = { tracks, configured: true, online: true, cached: false };
      if (tracks.length > 0) youtubeCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ tracks: [], configured: true, online: false, error: "YouTube trending unreachable." });
    }
  });
  app.get("/api/jamendo/tracks", async (req, res) => {
    const clientId = getSecret("JAMENDO_CLIENT_ID");
    if (!clientId) {
      res.json({ tracks: [], configured: false, online: true });
      return;
    }
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 16, 30);
    const cacheKey = `tracks:${q ? q.toLowerCase() : "__popular__"}:${limit}`;
    const cached = jamendoCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const params = new URLSearchParams({
        client_id: clientId,
        format: "json",
        limit: String(limit),
        include: "musicinfo",
        audioformat: "mp32"
      });
      if (q) {
        params.set("namesearch", q);
      } else {
        params.set("order", "popularity_total");
      }
      const resp = await fetchJsonWithTimeout(`${JAMENDO_API_BASE}/tracks/?${params.toString()}`);
      if (!resp.ok) {
        res.status(502).json({ tracks: [], configured: true, online: false });
        return;
      }
      const results = resp.data?.results ?? [];
      const tracks = results.map(mapJamendoTrack).filter(Boolean);
      const payload = { tracks, configured: true, online: true };
      if (tracks.length > 0) jamendoCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ tracks: [], configured: true, online: false });
    }
  });
  app.get("/api/jamendo/stream/:id", async (req, res) => {
    const clientId = getSecret("JAMENDO_CLIENT_ID");
    const id = String(req.params.id ?? "");
    if (!clientId || !/^\d{1,12}$/.test(id)) {
      res.status(400).end();
      return;
    }
    try {
      const params = new URLSearchParams({
        client_id: clientId,
        format: "json",
        id,
        audioformat: "mp32"
      });
      const meta = await fetchJsonWithTimeout(`${JAMENDO_API_BASE}/tracks/?${params.toString()}`);
      const first = meta.data?.results?.[0];
      const audioUrl = safeHttpsUrl(first?.audio);
      if (!audioUrl || !isAllowedJamendoMediaHost(audioUrl)) {
        res.status(404).end();
        return;
      }
      const headers = {};
      if (typeof req.headers.range === "string") {
        headers.Range = req.headers.range;
      }
      const upstream = await fetch(audioUrl, { headers, signal: AbortSignal.timeout(15e3) });
      if (!upstream.ok && upstream.status !== 206) {
        res.status(502).end();
        return;
      }
      res.status(upstream.status);
      const contentType = upstream.headers.get("content-type") || "audio/mpeg";
      res.setHeader("Content-Type", contentType);
      const contentLength = upstream.headers.get("content-length");
      if (contentLength) res.setHeader("Content-Length", contentLength);
      const contentRange = upstream.headers.get("content-range");
      if (contentRange) res.setHeader("Content-Range", contentRange);
      res.setHeader("Accept-Ranges", "bytes");
      if (!upstream.body) {
        res.end();
        return;
      }
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) res.write(value);
      }
      res.end();
    } catch {
      if (!res.headersSent) res.status(502).end();
      else res.end();
    }
  });
  app.get("/api/deezer/charts", async (req, res) => {
    const limit = clampLimit(req.query.limit, 16, 30);
    const cacheKey = `charts:${limit}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const resp = await fetchDeezerJson(`${DEEZER_API_BASE}/chart/0/tracks?limit=${limit}`);
      if (!resp.ok) {
        res.json({ tracks: [], online: false, cached: false });
        return;
      }
      const data = resp.data?.data ?? [];
      const tracks = data.map(mapDeezerTrack).filter((t) => Boolean(t)).map((t) => ({ ...t, featuredTag: "Trending" }));
      const payload = { tracks, online: true };
      if (tracks.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ tracks: [], online: false, cached: false });
    }
  });
  app.get("/api/deezer/charts/albums", async (req, res) => {
    const limit = clampLimit(req.query.limit, 12, 25);
    const cacheKey = `charts-albums:${limit}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const resp = await fetchDeezerJson(`${DEEZER_API_BASE}/chart/0/albums?limit=${limit}`);
      if (!resp.ok) {
        res.json({ albums: [], online: false, cached: false });
        return;
      }
      const data = resp.data?.data ?? [];
      const albums = data.map(mapDeezerAlbum).filter(Boolean);
      const payload = { albums, online: true };
      if (albums.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ albums: [], online: false, cached: false });
    }
  });
  app.get("/api/deezer/search/tracks", async (req, res) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 12, 25);
    if (!q) {
      res.json({ tracks: [], online: true });
      return;
    }
    const cacheKey = `tracks:${q.toLowerCase()}:${limit}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const resp = await fetchDeezerJson(
        `${DEEZER_API_BASE}/search/track?q=${encodeURIComponent(q)}&limit=${limit}`
      );
      if (!resp.ok) {
        res.json({ tracks: [], online: false, cached: false });
        return;
      }
      const data = resp.data?.data ?? [];
      const tracks = data.map(mapDeezerTrack).filter(Boolean);
      const payload = { tracks, online: true };
      if (tracks.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ tracks: [], online: false, cached: false });
    }
  });
  app.get("/api/deezer/search/albums", async (req, res) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 8, 20);
    if (!q) {
      res.json({ albums: [], online: true });
      return;
    }
    const cacheKey = `albums:${q.toLowerCase()}:${limit}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const resp = await fetchDeezerJson(
        `${DEEZER_API_BASE}/search/album?q=${encodeURIComponent(q)}&limit=${limit}`
      );
      if (!resp.ok) {
        res.json({ albums: [], online: false, cached: false });
        return;
      }
      const data = resp.data?.data ?? [];
      const albums = data.map(mapDeezerAlbum).filter(Boolean);
      const payload = { albums, online: true };
      if (albums.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ albums: [], online: false, cached: false });
    }
  });
  app.get("/api/deezer/search/artists", async (req, res) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 3, 10);
    if (!q) {
      res.json({ artists: [], online: true });
      return;
    }
    const cacheKey = `artists:${q.toLowerCase()}:${limit}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const resp = await fetchDeezerJson(
        `${DEEZER_API_BASE}/search/artist?q=${encodeURIComponent(q)}&limit=${limit}`
      );
      if (!resp.ok) {
        res.json({ artists: [], online: false, cached: false });
        return;
      }
      const data = resp.data?.data ?? [];
      const artists = data.filter((a) => Boolean(a?.name)).map((a) => {
        const pic = a.picture_xl || a.picture_big || a.picture_medium || "";
        const validPic = pic && /^https:\/\//i.test(pic) && !/\/artist\/\/|\/artist\/d41d8cd98f00b204e9800998ecf8427e/i.test(pic) ? pic : void 0;
        return {
          id: a.id ? `dzr-artist-${a.id}` : void 0,
          name: String(a.name).trim(),
          pictureUrl: validPic,
          nbFan: typeof a.nb_fan === "number" ? a.nb_fan : 0
        };
      });
      const payload = { artists, online: true };
      if (artists.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ artists: [], online: false, cached: false });
    }
  });
  app.get("/api/deezer/related", async (req, res) => {
    const artist = sanitizeQuery(req.query.artist);
    const limit = clampLimit(req.query.limit, 5, 10);
    if (!artist) {
      res.json({ relatedArtists: [], tracks: [], online: true });
      return;
    }
    const cacheKey = `related:${artist.toLowerCase()}:${limit}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const searchResp = await fetchDeezerJson(
        `${DEEZER_API_BASE}/search/artist?q=${encodeURIComponent(artist)}&limit=6`
      );
      if (!searchResp.ok) {
        res.json({ relatedArtists: [], tracks: [], online: false, cached: false });
        return;
      }
      const candidates = searchResp.data?.data ?? [];
      const exactMatches = candidates.filter((c) => c?.id && c?.name && matchesArtistName(c.name, artist));
      exactMatches.sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0));
      const matched = exactMatches[0] ?? candidates.find((c) => Boolean(c?.id));
      if (!matched?.id) {
        res.json({ relatedArtists: [], tracks: [], online: true });
        return;
      }
      const [relatedResp, seedTopResp] = await Promise.all([
        fetchDeezerJson(`${DEEZER_API_BASE}/artist/${matched.id}/related?limit=${limit + 3}`),
        fetchDeezerJson(`${DEEZER_API_BASE}/artist/${matched.id}/top?limit=5`)
      ]);
      const rawRelated = (relatedResp.ok ? relatedResp.data?.data : void 0) ?? [];
      const relatedArtists = rawRelated.filter((r) => Boolean(r?.id && r?.name) && !matchesArtistName(String(r.name), artist)).slice(0, limit).map((r) => {
        const pic = r.picture_xl || r.picture_big || r.picture_medium || "";
        const validPic = pic && /^https:\/\//i.test(pic) && !/\/artist\/\/|\/artist\/d41d8cd98f00b204e9800998ecf8427e/i.test(pic) ? pic : void 0;
        return {
          id: Number(r.id),
          name: String(r.name).trim(),
          pictureUrl: validPic
        };
      });
      const relTrackResults = await Promise.all(
        relatedArtists.slice(0, 4).map(async (rel) => {
          try {
            const topResp = await fetchDeezerJson(`${DEEZER_API_BASE}/artist/${rel.id}/top?limit=3`);
            if (!topResp.ok) return [];
            const rawTracks = topResp.data?.data ?? [];
            return rawTracks.map(mapDeezerTrack).filter(Boolean);
          } catch {
            return [];
          }
        })
      );
      const seedRawTracks = seedTopResp.ok ? seedTopResp.data?.data ?? [] : [];
      const seedTracks = seedRawTracks.map(mapDeezerTrack).filter(Boolean);
      const mergedTracks = [];
      const seenIds = /* @__PURE__ */ new Set();
      const pushUnique = (item) => {
        if (!item || typeof item.id !== "string" || seenIds.has(item.id)) return;
        seenIds.add(item.id);
        mergedTracks.push(item);
      };
      const maxRounds = 4;
      for (let round = 0; round < maxRounds; round += 1) {
        pushUnique(seedTracks[round]);
        for (const list of relTrackResults) {
          pushUnique(list[round]);
        }
      }
      const payload = {
        relatedArtists: relatedArtists.map(({ name, pictureUrl }) => ({ name, pictureUrl })),
        tracks: mergedTracks.slice(0, 14),
        online: true
      };
      if (payload.relatedArtists.length > 0 || payload.tracks.length > 0) {
        deezerCache.set(cacheKey, payload);
      }
      res.json(payload);
    } catch {
      res.json({ relatedArtists: [], tracks: [], online: false, cached: false });
    }
  });
  app.get("/api/deezer/album/:id", async (req, res) => {
    const id = String(req.params.id ?? "");
    if (!/^\d{1,15}$/.test(id)) {
      res.status(400).json({ tracks: [], online: false });
      return;
    }
    const cacheKey = `album:${id}`;
    const cached = deezerCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const resp = await fetchDeezerJson(`${DEEZER_API_BASE}/album/${id}`);
      if (!resp.ok) {
        res.json({ tracks: [], online: false, cached: false });
        return;
      }
      const albumRaw = resp.data;
      const coverUrl = safeHttpsUrl(albumRaw.cover_big) || safeHttpsUrl(albumRaw.cover_xl) || safeHttpsUrl(albumRaw.cover_medium);
      const yearMatch = albumRaw.release_date?.match(/\d{4}/);
      const items = (albumRaw.tracks?.data ?? []).map((t, idx) => {
        const mapped = mapDeezerTrack({
          ...t,
          album: {
            id: albumRaw.id,
            title: albumRaw.title,
            cover_big: albumRaw.cover_big,
            cover_medium: albumRaw.cover_medium,
            cover_xl: albumRaw.cover_xl
          },
          release_date: albumRaw.release_date
        });
        return {
          position: idx + 1,
          title: t.title || "Untitled",
          artist: t.artist?.name || albumRaw.artist?.name || "Unknown Artist",
          durationSec: typeof t.duration === "number" && t.duration > 0 ? Math.round(t.duration) : mapped?.playable ? 30 : 180,
          track: mapped?.playable ? mapped : void 0
        };
      });
      const payload = {
        tracks: items,
        coverUrl,
        year: yearMatch ? Number(yearMatch[0]) : void 0,
        online: true
      };
      if (items.length > 0) deezerCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ tracks: [], online: false, cached: false });
    }
  });
  app.get("/api/spotify/metadata", async (req, res) => {
    const rawUrl = typeof req.query.url === "string" ? req.query.url : "";
    const resolvedUrl = await resolveSpotifyShortLinkIfNeeded(rawUrl);
    const parsed = parseSpotifyPublicLink(resolvedUrl);
    if (!parsed) {
      res.status(400).json({
        error: "Paste a valid public Spotify track, album, or playlist link (open.spotify.com/... or spotify.link/...)."
      });
      return;
    }
    const cacheKey = `${parsed.kind}:${parsed.id}`;
    const forceRefresh = req.query.refresh === "1" || req.query.refresh === "true";
    const cached = !forceRefresh ? spotifyCache.get(cacheKey) : null;
    if (cached) {
      res.json(cached);
      return;
    }
    const canonicalOembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(parsed.canonicalUrl)}`;
    const canonicalEmbedUrl = `https://open.spotify.com/embed/${parsed.kind}/${parsed.id}`;
    try {
      const [oembedResult, embedResult] = await Promise.allSettled([
        fetchJsonWithTimeout(canonicalOembedUrl),
        fetchTextWithTimeout(canonicalEmbedUrl)
      ]);
      const oembedResp = oembedResult.status === "fulfilled" ? oembedResult.value : null;
      const embedResp = embedResult.status === "fulfilled" ? embedResult.value : null;
      if (oembedResp?.status === 429 || embedResp?.status === 429) {
        res.status(429).json({
          error: "Spotify rate-limited metadata requests. Please wait a moment or use Exportify CSV import."
        });
        return;
      }
      const oembedData = oembedResp?.ok && oembedResp.data && typeof oembedResp.data === "object" ? oembedResp.data : null;
      const entity = embedResp?.ok ? extractSpotifyEmbedEntity(embedResp.text) : null;
      if (!oembedData && !entity) {
        const isNotFound = oembedResp?.status === 404 || embedResp?.status === 404;
        if (isNotFound) {
          res.status(404).json({
            error: "This Spotify link appears to be private, removed, or unavailable."
          });
          return;
        }
        res.status(502).json({
          error: "Could not reach Spotify right now. Try again shortly or use Exportify CSV import."
        });
        return;
      }
      const oembedTitle = cleanSpotifyText(oembedData?.title);
      const oembedThumb = safeHttpsUrl(oembedData?.thumbnail_url);
      if (entity) {
        const name = cleanSpotifyText(entity.name) || cleanSpotifyText(entity.title) || oembedTitle || "Spotify Import";
        const subtitle = cleanSpotifyText(entity.subtitle);
        const releaseDate = extractReleaseDateString(entity.releaseDate);
        const coverUrl = pickSpotifyCoverUrl(entity, oembedThumb);
        const tracks = [];
        if (parsed.kind === "track") {
          const artistsRaw = Array.isArray(entity.artists) ? entity.artists : [];
          const artistNames = artistsRaw.map((a) => cleanSpotifyText(a?.name)).filter(Boolean).join(", ");
          const rawDuration = Number(entity.duration);
          const durationMs = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : 0;
          tracks.push({
            spotifyUri: `spotify:track:${parsed.id}`,
            title: name,
            artist: artistNames || subtitle || "Unknown Artist",
            album: name,
            durationMs,
            coverUrl,
            releaseDate
          });
        } else {
          const rawList = Array.isArray(entity.trackList) ? entity.trackList : [];
          for (const item of rawList) {
            if (!item || typeof item !== "object") continue;
            const entry = item;
            const entryType = cleanSpotifyText(entry.entityType).toLowerCase();
            if (entryType && entryType !== "track") continue;
            const title = cleanSpotifyText(entry.title);
            if (!title) continue;
            const rawUri = cleanSpotifyText(entry.uri);
            const validUri = /^spotify:track:[A-Za-z0-9]{15,30}$/.test(rawUri) ? rawUri : void 0;
            const entryArtists = Array.isArray(entry.artists) ? entry.artists.map((a) => cleanSpotifyText(a?.name)).filter(Boolean).join(", ") : "";
            const rawSubtitleArtist = cleanSpotifyText(entry.subtitle);
            const artist = entryArtists || rawSubtitleArtist.replace(/\s*,\s*/g, ", ") || (parsed.kind === "album" ? subtitle : "") || "Unknown Artist";
            const rawDuration = Number(entry.duration);
            const durationMs = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : 0;
            tracks.push({
              spotifyUri: validUri,
              title,
              artist,
              album: parsed.kind === "album" ? name : "Spotify Playlist",
              durationMs,
              coverUrl: parsed.kind === "album" ? coverUrl : void 0,
              releaseDate: parsed.kind === "album" ? releaseDate : void 0
            });
          }
        }
        const truncated = parsed.kind === "playlist" && tracks.length >= 100;
        const partial = tracks.length === 0 && Boolean(oembedTitle);
        const payload = {
          kind: parsed.kind,
          spotifyId: parsed.id,
          spotifyUrl: parsed.canonicalUrl,
          name,
          subtitle,
          coverUrl,
          releaseDate,
          partial,
          truncated,
          totalReportedTracks: tracks.length,
          tracks: partial ? [
            {
              spotifyUri: parsed.kind === "track" ? `spotify:track:${parsed.id}` : void 0,
              title: oembedTitle,
              artist: subtitle || "Unknown Artist",
              album: oembedTitle,
              durationMs: 0,
              coverUrl,
              releaseDate
            }
          ] : tracks,
          ...truncated ? {
            note: "Public Spotify embeds include up to 100 tracks without ISRC. Use Exportify CSV for full large playlists."
          } : partial ? {
            note: "Only summary metadata was available from Spotify. Use Exportify CSV to import the full tracklist."
          } : {}
        };
        spotifyCache.set(cacheKey, payload);
        res.json(payload);
        return;
      }
      const fallbackPayload = {
        kind: parsed.kind,
        spotifyId: parsed.id,
        spotifyUrl: parsed.canonicalUrl,
        name: oembedTitle || "Spotify Import",
        subtitle: "",
        coverUrl: oembedThumb,
        partial: true,
        truncated: false,
        totalReportedTracks: parsed.kind === "track" ? 1 : 0,
        tracks: oembedTitle ? [
          {
            spotifyUri: parsed.kind === "track" ? `spotify:track:${parsed.id}` : void 0,
            title: oembedTitle,
            artist: "Spotify Metadata",
            album: oembedTitle,
            durationMs: 0,
            coverUrl: oembedThumb
          }
        ] : [],
        note: "Spotify only returned basic oEmbed metadata for this link. For full tracklists with ISRC, import an Exportify CSV."
      };
      spotifyCache.set(cacheKey, fallbackPayload);
      res.json(fallbackPayload);
    } catch {
      res.status(502).json({
        error: "Could not reach Spotify right now. Try again shortly or use Exportify CSV import."
      });
    }
  });
  app.get("/api/audiodb/artist", async (req, res) => {
    const name = sanitizeQuery(req.query.name);
    if (!name) {
      res.json({ artist: null, online: true });
      return;
    }
    const cacheKey = `artist:${name.toLowerCase()}`;
    const cached = audioDbCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }
    const key = getSecret("THEAUDIODB_KEY") || "123";
    try {
      const url = `${AUDIODB_API_BASE}/${encodeURIComponent(key)}/search.php?s=${encodeURIComponent(name)}`;
      const resp = await fetchJsonWithTimeout(url);
      if (!resp.ok) {
        res.status(502).json({ artist: null, online: false });
        return;
      }
      const candidates = resp.data?.artists;
      const raw = pickMatchingAudioDbArtist(candidates, name);
      if (!raw || typeof raw !== "object") {
        const empty = { artist: null, online: true };
        audioDbCache.set(cacheKey, empty);
        res.json(empty);
        return;
      }
      const cleanStr = (val) => typeof val === "string" && val.trim() ? val.trim() : void 0;
      const yearNum = Number(raw.intFormedYear);
      const profile = {
        id: cleanStr(raw.idArtist),
        name: cleanStr(raw.strArtist) || name,
        thumbUrl: safeHttpsUrl(raw.strArtistThumb),
        bannerUrl: safeHttpsUrl(raw.strArtistBanner),
        fanartUrl: safeHttpsUrl(raw.strArtistFanart),
        logoUrl: safeHttpsUrl(raw.strArtistLogo),
        bio: cleanStr(raw.strBiographyEN),
        genre: cleanStr(raw.strGenre),
        style: cleanStr(raw.strStyle),
        mood: cleanStr(raw.strMood),
        country: cleanStr(raw.strCountry),
        formedYear: Number.isFinite(yearNum) && yearNum > 1800 ? yearNum : void 0,
        website: safeHttpsUrl(raw.strWebsite ? String(raw.strWebsite).startsWith("http") ? raw.strWebsite : `https://${raw.strWebsite}` : void 0)
      };
      const payload = { artist: profile, online: true };
      audioDbCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ artist: null, online: false });
    }
  });
  app.get("/api/radio/stations", async (req, res) => {
    const name = sanitizeQuery(req.query.q);
    const tag = sanitizeQuery(req.query.tag);
    const country = sanitizeQuery(req.query.country);
    const limit = clampLimit(req.query.limit, 18, 40);
    const cacheKey = `radio:${name.toLowerCase()}:${tag.toLowerCase()}:${country.toLowerCase()}:${limit}`;
    const cached = radioCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }
    const params = new URLSearchParams({
      limit: String(limit),
      hidebroken: "true",
      lastcheckok: "1",
      order: "clickcount",
      reverse: "true"
    });
    if (name) params.set("name", name);
    if (tag) params.set("tag", tag);
    if (country) params.set("country", country);
    const hosts = await getRadioBrowserHosts();
    for (const host of hosts.slice(0, 3)) {
      try {
        const resp = await fetchJsonWithTimeout(`https://${host}/json/stations/search?${params.toString()}`);
        if (!resp.ok || !Array.isArray(resp.data)) continue;
        const stations = resp.data.filter((s) => s && s.stationuuid && (s.url_resolved || s.url)).map((s) => {
          const rawUrl = String(s.url_resolved || s.url || "");
          const streamUrl = safeHttpsUrl(rawUrl) || (rawUrl.startsWith("http://") ? rawUrl : void 0);
          if (!streamUrl) return null;
          const tags = String(s.tags || "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 4);
          const primaryGenre = tags[0] ? tags[0].charAt(0).toUpperCase() + tags[0].slice(1) : "Radio";
          const codec = String(s.codec || "MP3").toUpperCase();
          const bitrate = Number(s.bitrate || 0);
          const countryLabel = String(s.country || s.countrycode || "Global");
          const stationId = String(s.stationuuid);
          const title = String(s.name || "Live Radio Station").trim();
          return {
            id: `rad-live-${stationId}`,
            title,
            artist: `${countryLabel} \xB7 ${primaryGenre}`,
            album: "Radio Browser Live",
            durationSec: 0,
            source: "radio",
            playable: true,
            isLive: true,
            streamUrl,
            listeners: Number(s.clickcount ?? s.votes ?? 0),
            streamFrequency: String(s.countrycode || "WEB"),
            formatLabel: `Live \xB7 ${codec} ${bitrate > 0 ? `${bitrate} kbps` : "Live"}`,
            genre: primaryGenre,
            country: countryLabel,
            tags,
            energy: 0.55,
            plays: Number(s.clickcount ?? 0),
            addedAt: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
            synthRootHz: 123.47,
            subtitle: tags.length > 0 ? `Tags: ${tags.join(", ")}` : `Live internet radio from ${countryLabel}.`,
            artwork: {
              imageUrl: safeHttpsUrl(s.favicon),
              palette: ["#1b060b", "#4d0f1d", "#f85038"],
              motif: deterministicMotif(stationId),
              monogram: title.slice(0, 2).toUpperCase()
            }
          };
        }).filter(Boolean).sort((a, b) => {
          const aHttps = (a?.streamUrl ?? "").startsWith("https://") ? 1 : 0;
          const bHttps = (b?.streamUrl ?? "").startsWith("https://") ? 1 : 0;
          if (aHttps !== bHttps) return bHttps - aHttps;
          return (b?.plays ?? 0) - (a?.plays ?? 0);
        });
        const payload = { stations, mirror: host, online: true };
        if (stations.length > 0) radioCache.set(cacheKey, payload);
        res.json(payload);
        return;
      } catch {
      }
    }
    res.status(502).json({ stations: [], online: false });
  });
  const ARCHIVE_AUDIO_EXT_REGEX = /\.(mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i;
  const encodeArchivePath = (identifier, fileName) => `${ARCHIVE_API_BASE}/download/${encodeURIComponent(identifier)}/${fileName.split("/").map((seg) => encodeURIComponent(seg)).join("/")}`;
  const pickBestArchiveAudioFile = (files, query) => {
    const qWords = query.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}\s]+/gu, " ").split(/\s+/).filter((w) => w.length >= 2);
    const extScore = (name) => {
      const low = name.toLowerCase();
      if (low.endsWith(".mp3")) return 30;
      if (low.endsWith(".m4a") || low.endsWith(".aac")) return 26;
      if (low.endsWith(".ogg") || low.endsWith(".oga") || low.endsWith(".opus")) return 22;
      if (low.endsWith(".flac")) return 18;
      if (low.endsWith(".wav")) return 14;
      return 0;
    };
    const candidates = files.filter((f) => {
      if (typeof f.name !== "string") return false;
      const low = f.name.toLowerCase();
      if (!ARCHIVE_AUDIO_EXT_REGEX.test(low)) return false;
      if (low.includes("_vbr.mp3") && files.some((o) => typeof o.name === "string" && o.name.toLowerCase().endsWith(".mp3") && !o.name.toLowerCase().includes("_vbr.mp3"))) {
      }
      const sizeBytes = Number(f.size || 0);
      if (sizeBytes > 0 && (sizeBytes < 5e4 || sizeBytes > 64 * 1024 * 1024)) return false;
      return true;
    });
    if (candidates.length === 0) return null;
    return [...candidates].sort((a, b) => {
      const hayA = `${a.title || ""} ${a.name || ""}`.toLowerCase();
      const hayB = `${b.title || ""} ${b.name || ""}`.toLowerCase();
      const hitsA = qWords.filter((w) => hayA.includes(w)).length * 25;
      const hitsB = qWords.filter((w) => hayB.includes(w)).length * 25;
      const scoreA = hitsA + extScore(a.name || "") - (String(a.name || "").includes("_64kb") ? 10 : 0);
      const scoreB = hitsB + extScore(b.name || "") - (String(b.name || "").includes("_64kb") ? 10 : 0);
      return scoreB - scoreA;
    })[0];
  };
  app.get("/api/archive/search", async (req, res) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 6, 12);
    if (!q) {
      res.json({ tracks: [], online: true });
      return;
    }
    const cacheKey = `search:${q.toLowerCase()}:${limit}`;
    const cached = archiveCache.get(cacheKey);
    if (cached) {
      res.json({ ...cached, cached: true });
      return;
    }
    const safeToken = q.replace(/["\\():\[\]{}^~*?!&|]/g, " ").replace(/\s+/g, " ").trim();
    if (!safeToken) {
      res.json({ tracks: [], online: true });
      return;
    }
    try {
      const lucene = `(mediatype:audio OR mediatype:etree) AND (title:(${safeToken}) OR creator:(${safeToken}) OR (${safeToken}))`;
      const searchUrl = `${ARCHIVE_API_BASE}/advancedsearch.php?q=${encodeURIComponent(lucene)}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=year&fl[]=downloads&sort[]=downloads+desc&rows=${Math.min(limit * 2, 16)}&output=json`;
      const resp = await fetchJsonWithTimeout(searchUrl);
      if (!resp.ok) {
        res.status(502).json({ tracks: [], online: false });
        return;
      }
      const docs = (resp.data?.response?.docs ?? []).slice(0, limit);
      const tracks = [];
      const resolved = await Promise.allSettled(
        docs.map(async (doc) => {
          const id = typeof doc.identifier === "string" ? doc.identifier.trim() : "";
          if (!id || !/^[A-Za-z0-9._-]+$/.test(id)) return null;
          const metaResp = await fetchJsonWithTimeout(`${ARCHIVE_API_BASE}/metadata/${encodeURIComponent(id)}`);
          if (!metaResp.ok) return null;
          const meta = metaResp.data;
          const files = Array.isArray(meta?.files) ? meta.files : [];
          const pick = pickBestArchiveAudioFile(files, safeToken);
          if (!pick?.name) return null;
          const streamUrl = safeHttpsUrl(encodeArchivePath(id, pick.name));
          if (!streamUrl) return null;
          const rawTitle = typeof doc.title === "string" ? doc.title.trim() : String(meta?.metadata?.title || pick.title || id);
          const creatorRaw = Array.isArray(doc.creator) ? doc.creator.join(", ") : doc.creator;
          const artist = typeof creatorRaw === "string" && creatorRaw.trim() ? creatorRaw.trim() : "Internet Archive";
          const rawLen = Number(pick.length);
          const lenNum = Number.isFinite(rawLen) && rawLen > 0 ? Math.round(rawLen) : parseMmSsDuration(String(pick.length || ""));
          const yearNum = Number(doc.year);
          const ext = (pick.name.split(".").pop()?.toUpperCase() || "MP3").replace("OGA", "OGG");
          return {
            id: `arc-${id}`,
            title: rawTitle.slice(0, 120),
            artist: artist.slice(0, 100),
            album: "Internet Archive",
            durationSec: lenNum > 0 ? lenNum : 0,
            source: "archive",
            playable: true,
            streamUrl,
            formatLabel: `Archive \xB7 ${ext}`,
            genre: "Archive",
            year: Number.isFinite(yearNum) && yearNum > 1880 ? yearNum : void 0,
            plays: Number(doc.downloads || 0),
            addedAt: (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
            artwork: {
              imageUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
              palette: ["#121016", "#2a2232", "#F06078"],
              motif: deterministicMotif(id),
              monogram: rawTitle.slice(0, 2).toUpperCase()
            }
          };
        })
      );
      for (const r of resolved) {
        if (r.status === "fulfilled" && r.value) tracks.push(r.value);
      }
      const payload = { tracks, online: true };
      if (tracks.length > 0) archiveCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ tracks: [], online: false });
    }
  });
  app.get("/api/archive/metadata/:id", async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!id || !/^[A-Za-z0-9._-]+$/.test(id)) {
      res.status(400).json({ error: "Invalid Internet Archive identifier." });
      return;
    }
    const cacheKey = `meta:${id}`;
    const cached = archiveCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const resp = await fetchJsonWithTimeout(`${ARCHIVE_API_BASE}/metadata/${encodeURIComponent(id)}`);
      if (!resp.ok) {
        res.status(resp.status === 404 ? 404 : 502).json({ error: "Archive metadata unavailable." });
        return;
      }
      const raw = resp.data;
      const files = (Array.isArray(raw.files) ? raw.files : []).filter((f) => typeof f.name === "string" && ARCHIVE_AUDIO_EXT_REGEX.test(f.name)).slice(0, 50).map((f) => ({
        name: f.name,
        format: f.format,
        length: f.length,
        url: safeHttpsUrl(encodeArchivePath(id, String(f.name)))
      }));
      const payload = {
        identifier: id,
        metadata: {
          title: raw.metadata?.title,
          creator: raw.metadata?.creator,
          date: raw.metadata?.date
        },
        files
      };
      archiveCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ error: "Could not reach Internet Archive." });
    }
  });
  app.get("/api/musicbrainz/release-groups", async (req, res) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 12, 20);
    if (!q) {
      res.json({ "release-groups": [] });
      return;
    }
    const cacheKey = `rg-search:${q.toLowerCase()}:${limit}`;
    const cached = musicBrainzCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const url = `${MUSICBRAINZ_API_BASE}/release-group/?query=${encodeURIComponent(q)}&limit=${limit}&fmt=json`;
      const resp = await fetchMusicBrainzJson(url);
      if (!resp.ok || !resp.data || typeof resp.data !== "object") {
        res.json({ "release-groups": [], online: false });
        return;
      }
      musicBrainzCache.set(cacheKey, resp.data);
      res.json(resp.data);
    } catch {
      res.json({ "release-groups": [], online: false });
    }
  });
  app.get("/api/musicbrainz/release-group/:id", async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!/^[0-9a-f-]{32,40}$/i.test(id)) {
      res.status(400).json({ error: "Invalid MusicBrainz release-group ID." });
      return;
    }
    const cacheKey = `rg:${id}`;
    const cached = musicBrainzCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const resp = await fetchMusicBrainzJson(
        `${MUSICBRAINZ_API_BASE}/release-group/${encodeURIComponent(id)}?inc=releases&fmt=json`
      );
      if (!resp.ok || !resp.data || typeof resp.data !== "object") {
        res.json({ releases: [], online: false });
        return;
      }
      musicBrainzCache.set(cacheKey, resp.data);
      res.json(resp.data);
    } catch {
      res.json({ releases: [], online: false });
    }
  });
  app.get("/api/musicbrainz/release/:id", async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!/^[0-9a-f-]{32,40}$/i.test(id)) {
      res.status(400).json({ error: "Invalid MusicBrainz release ID." });
      return;
    }
    const cacheKey = `rel:${id}`;
    const cached = musicBrainzCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const resp = await fetchMusicBrainzJson(
        `${MUSICBRAINZ_API_BASE}/release/${encodeURIComponent(id)}?inc=recordings+artist-credits&fmt=json`
      );
      if (!resp.ok || !resp.data || typeof resp.data !== "object") {
        res.json({ media: [], online: false });
        return;
      }
      musicBrainzCache.set(cacheKey, resp.data);
      res.json(resp.data);
    } catch {
      res.json({ media: [], online: false });
    }
  });
  app.get("/api/openverse/search", async (req, res) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 12, 20);
    if (!q) {
      res.json({ results: [], online: true });
      return;
    }
    const cacheKey = `ov:${q.toLowerCase()}:${limit}`;
    const cached = openverseCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    if (Date.now() < openverseCooldownUntil) {
      res.json({ results: [], online: true });
      return;
    }
    try {
      const params = new URLSearchParams({
        q,
        category: "music",
        page_size: String(limit)
      });
      const resp = await fetch(`${OPENVERSE_API_BASE}/audio/?${params.toString()}`, {
        headers: {
          Accept: "application/json",
          "User-Agent": VESPER_USER_AGENT
        },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
      });
      if (resp.status === 429) {
        openverseCooldownUntil = Date.now() + OPENVERSE_COOLDOWN_MS;
        res.json({ results: [], online: true });
        return;
      }
      if (!resp.ok) {
        res.json({ results: [], online: false });
        return;
      }
      const raw = await resp.json();
      const items = Array.isArray(raw.results) ? raw.results : [];
      const sanitizedResults = items.map((item) => {
        const id = String(item.id || "").trim();
        const url = String(item.url || "").trim();
        if (!id || !url.startsWith("https://")) return null;
        let parsedHost = "";
        try {
          const u = new URL(url);
          parsedHost = u.hostname.toLowerCase();
          if (u.protocol !== "https:") return null;
          if (parsedHost === "localhost" || parsedHost.startsWith("127.") || parsedHost.startsWith("10.") || parsedHost.startsWith("192.168.") || parsedHost === "169.254.169.254") {
            return null;
          }
        } catch {
          return null;
        }
        const thumbRaw = typeof item.thumbnail === "string" && item.thumbnail.startsWith("https://") ? item.thumbnail : void 0;
        const audioSet = item.audio_set && typeof item.audio_set === "object" ? item.audio_set : null;
        const album = audioSet && typeof audioSet.title === "string" ? audioSet.title.trim() : "";
        const tags = Array.isArray(item.tags) ? item.tags.map((t) => t && typeof t === "object" ? String(t.name || "").trim() : "").filter(Boolean).slice(0, 4) : [];
        return {
          id,
          title: String(item.title || "").trim(),
          creator: String(item.creator || "").trim(),
          album,
          url,
          thumbnail: thumbRaw,
          durationMs: Number(item.duration || 0),
          filetype: String(item.filetype || "mp3").trim().toUpperCase().slice(0, 6),
          license: String(item.license || "cc").trim().toUpperCase().slice(0, 12),
          provider: String(item.source || item.provider || "openverse").trim().slice(0, 24),
          tags
        };
      }).filter((x) => Boolean(x && x.title));
      const payload = { results: sanitizedResults, online: true };
      openverseCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ results: [], online: false });
    }
  });
  app.get("/api/listenbrainz/fresh-releases", async (req, res) => {
    const days = Math.min(30, Math.max(1, Number(req.query.days) || 14));
    const limit = clampLimit(req.query.limit, 16, 30);
    const cacheKey = `lb:fresh:${days}:${limit}`;
    const cached = listenBrainzCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const resp = await fetch(
        `${LISTENBRAINZ_API_BASE}/explore/fresh-releases/?days=${days}&sort=release_date`,
        {
          headers: {
            Accept: "application/json",
            "User-Agent": VESPER_USER_AGENT
          },
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
        }
      );
      if (!resp.ok) {
        res.json({ releases: [], online: false });
        return;
      }
      const raw = await resp.json();
      const allReleases = Array.isArray(raw.payload?.releases) ? raw.payload.releases : [];
      const withArt = allReleases.filter((r) => typeof r.caa_release_mbid === "string" && r.caa_release_mbid.length >= 32);
      const picked = (withArt.length >= limit ? withArt : [...withArt, ...allReleases.filter((r) => !r.caa_release_mbid)]).slice(0, limit).map((r) => {
        const releaseMbid = String(r.release_mbid || "").trim();
        const releaseGroupMbid = String(r.release_group_mbid || "").trim();
        const caaMbid = String(r.caa_release_mbid || "").trim();
        const validCaa = /^[0-9a-f-]{32,40}$/i.test(caaMbid) ? caaMbid : "";
        const releaseDate = String(r.release_date || "").trim();
        const year = Number(releaseDate.slice(0, 4)) || void 0;
        const tags = Array.isArray(r.release_tags) ? r.release_tags.map((t) => String(t)).filter(Boolean).slice(0, 3) : [];
        return {
          releaseMbid,
          releaseGroupMbid,
          title: String(r.release_name || "").trim(),
          artist: String(r.artist_credit_name || "").trim(),
          releaseType: String(r.release_group_primary_type || "Album").trim(),
          year,
          coverUrl: validCaa ? `https://coverartarchive.org/release/${encodeURIComponent(validCaa)}/front-500` : void 0,
          genre: tags[0]
        };
      }).filter((r) => Boolean(r.title && r.artist));
      const payload = { releases: picked, online: true };
      listenBrainzCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ releases: [], online: false });
    }
  });
  app.get("/api/ccmixter/search", async (req, res) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 8, 16);
    if (!q) {
      res.json({ results: [], online: true });
      return;
    }
    const cacheKey = `ccm:${q.toLowerCase()}:${limit}`;
    const cached = ccmixterCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    const cleanTag = q.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    const upstreamUrl = cleanTag && !q.includes(" ") ? `${CCMIXTER_API_BASE}?tags=${encodeURIComponent(cleanTag)}&f=json&limit=${limit}` : `${CCMIXTER_API_BASE}?search=${encodeURIComponent(q)}&search_type=any&f=json&limit=${limit}`;
    try {
      const resp = await fetch(upstreamUrl, {
        headers: {
          Accept: "application/json",
          "User-Agent": VESPER_USER_AGENT
        },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
      });
      if (!resp.ok) {
        res.json({ results: [], online: false });
        return;
      }
      const raw = await resp.json();
      const items = Array.isArray(raw) ? raw : [];
      const results = items.map((item) => {
        const id = String(item.upload_id || "").trim();
        const title = String(item.upload_name || "").trim();
        if (!id || !title) return null;
        const mp3File = (item.files ?? []).find((f) => {
          const url = typeof f.download_url === "string" ? f.download_url.trim() : "";
          const lowerUrl = url.toLowerCase();
          const ext = String(f.file_format_info?.default_ext || "").toLowerCase();
          return url.startsWith("https://ccmixter.org/content/") && (ext === "mp3" || lowerUrl.endsWith(".mp3"));
        });
        if (!mp3File?.download_url) return null;
        let parsedUrl;
        try {
          parsedUrl = new URL(mp3File.download_url);
        } catch {
          return null;
        }
        if (parsedUrl.protocol !== "https:" || parsedUrl.hostname.toLowerCase() !== "ccmixter.org" || !parsedUrl.pathname.startsWith("/content/") || !parsedUrl.pathname.toLowerCase().endsWith(".mp3")) {
          return null;
        }
        const psParts = String(mp3File.file_format_info?.ps || "").split(":").map((p) => Number(p));
        const durationSec = psParts.length === 2 && psParts.every((n) => Number.isFinite(n) && n >= 0) ? psParts[0] * 60 + psParts[1] : psParts.length === 3 && psParts.every((n) => Number.isFinite(n) && n >= 0) ? psParts[0] * 3600 + psParts[1] * 60 + psParts[2] : 0;
        if (durationSec > 0 && durationSec < 25) return null;
        const artist = String(item.user_real_name || item.user_name || "ccMixter Artist").trim();
        const tags = String(item.upload_extra?.usertags || "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 4);
        const bpmNum = Number(item.upload_extra?.bpm);
        const yearMatch = String(item.upload_date_format || "").match(/\b(19|20)\d{2}\b/);
        return {
          id,
          title,
          artist,
          streamUrl: `/api/ccmixter/stream?url=${encodeURIComponent(parsedUrl.toString())}`,
          durationSec,
          bpm: Number.isFinite(bpmNum) && bpmNum > 0 ? Math.round(bpmNum) : void 0,
          license: String(item.license_name || "CC").trim().slice(0, 18),
          tags,
          plays: Number(mp3File.file_num_download || 0),
          year: yearMatch ? Number(yearMatch[0]) : void 0
        };
      }).filter((x) => Boolean(x));
      const payload = { results, online: true };
      if (results.length > 0) ccmixterCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.json({ results: [], online: false });
    }
  });
  app.get("/api/ccmixter/stream", async (req, res) => {
    const rawUrl = String(req.query.url || "").trim();
    let target;
    try {
      target = new URL(rawUrl);
    } catch {
      res.status(400).end();
      return;
    }
    if (target.protocol !== "https:" || target.hostname.toLowerCase() !== "ccmixter.org" || !target.pathname.startsWith("/content/") || !target.pathname.toLowerCase().endsWith(".mp3")) {
      res.status(403).end();
      return;
    }
    const headers = {
      Referer: "https://ccmixter.org/",
      "User-Agent": VESPER_USER_AGENT
    };
    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === "string" && /^bytes=\d*-\d*$/.test(rangeHeader)) {
      headers.Range = rangeHeader;
    }
    try {
      const upstream = await fetch(target.toString(), {
        headers,
        signal: AbortSignal.timeout(15e3)
      });
      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status === 404 ? 404 : 502).end();
        return;
      }
      res.status(upstream.status);
      const ct = upstream.headers.get("content-type");
      const cl = upstream.headers.get("content-length");
      const cr = upstream.headers.get("content-range");
      res.setHeader("Content-Type", ct || "audio/mpeg");
      res.setHeader("Accept-Ranges", "bytes");
      if (cl) res.setHeader("Content-Length", cl);
      if (cr) res.setHeader("Content-Range", cr);
      if (!upstream.body) {
        res.end();
        return;
      }
      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) res.write(value);
      }
      res.end();
    } catch {
      if (!res.headersSent) res.status(502).end();
      else res.end();
    }
  });
  app.get("/api/phishin/search", async (req, res) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 6, 12);
    if (!q) {
      res.json({ tracks: [], online: true });
      return;
    }
    const cacheKey = `phish:${q.toLowerCase()}:${limit}`;
    const cached = phishinCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
    try {
      const songSlug = q.toLowerCase().replace(/\bphish\b/g, "").trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      let rawTracks = [];
      let coverUrl;
      if (songSlug) {
        const trResp = await fetchJsonWithTimeout(
          `${PHISHIN_API_BASE}/tracks?song_slug=${encodeURIComponent(songSlug)}&per_page=${limit}&sort=likes_count:desc`
        );
        if (trResp.ok) {
          rawTracks = (trResp.data?.tracks ?? []).slice(0, limit);
        }
      }
      if (rawTracks.length === 0) {
        const showsResp = await fetchJsonWithTimeout(
          `${PHISHIN_API_BASE}/shows?per_page=1&sort=likes_count:desc`
        );
        if (showsResp.ok) {
          const topShow = showsResp.data?.shows?.[0];
          coverUrl = safeHttpsUrl(topShow?.cover_art_urls?.medium);
          if (topShow?.date) {
            const detail = await fetchJsonWithTimeout(`${PHISHIN_API_BASE}/shows/${encodeURIComponent(topShow.date)}`);
            if (detail.ok) {
              rawTracks = (detail.data?.tracks ?? []).slice(0, limit);
            }
          }
        }
      }
      const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const tracks = rawTracks.map((t) => {
        const mp3 = safeHttpsUrl(t.mp3_url);
        if (!mp3 || !t.id || !t.title) return null;
        return {
          id: `arc-phish-${t.id}`,
          title: t.title.trim(),
          artist: "Phish",
          album: t.show_date ? `Live \xB7 ${t.show_date}` : "Phish Live Archive",
          durationSec: typeof t.duration === "number" && t.duration > 0 ? Math.round(t.duration / 1e3) : 360,
          source: "archive",
          playable: true,
          streamUrl: mp3,
          formatLabel: "Archive \xB7 Live MP3",
          genre: "Jam Band",
          energy: 0.72,
          plays: Number(t.likes_count || 0),
          addedAt: today,
          artwork: {
            imageUrl: coverUrl,
            palette: ["#101820", "#243c52", "#F06078"],
            motif: deterministicMotif(String(t.id)),
            monogram: "PH"
          }
        };
      }).filter(Boolean);
      const payload = { tracks, online: true };
      if (tracks.length > 0) phishinCache.set(cacheKey, payload);
      res.json(payload);
    } catch {
      res.status(502).json({ tracks: [], online: false });
    }
  });
  const mapServerAudiusTrack = (raw) => {
    const id = String(raw?.id || "").trim();
    const title = String(raw?.title || "").trim();
    if (!id || !title) return null;
    const artworkUrl = safeHttpsUrl(raw.artwork?.["480x480"]) || safeHttpsUrl(raw.artwork?.["1000x1000"]) || safeHttpsUrl(raw.artwork?.["150x150"]);
    const yearMatch = String(raw.release_date || "").match(/\d{4}/);
    const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    return {
      id: `aud-live-${id}`,
      title,
      artist: String(raw.user?.name || raw.user?.handle || "Audius Artist").trim(),
      album: raw.mood ? `${raw.mood} Sessions` : "Audius Stream",
      durationSec: typeof raw.duration === "number" && raw.duration > 0 ? Math.round(raw.duration) : 210,
      source: "audius",
      playable: true,
      streamUrl: `${AUDIUS_API_BASE}/tracks/${encodeURIComponent(id)}/stream?app_name=vesper`,
      formatLabel: "Audius \xB7 320 kbps",
      genre: raw.genre || "Electronic",
      year: yearMatch ? Number(yearMatch[0]) : void 0,
      bpm: typeof raw.bpm === "number" ? raw.bpm : void 0,
      energy: 0.68,
      plays: typeof raw.play_count === "number" ? raw.play_count : 0,
      addedAt: today,
      subtitle: raw.description || void 0,
      artwork: {
        imageUrl: artworkUrl,
        palette: ["#14080d", "#3e1222", "#f06078"],
        motif: deterministicMotif(id || title),
        monogram: title.slice(0, 2).toUpperCase()
      }
    };
  };
  const fetchAudiusTracksServer = async (q, limit) => {
    const cacheKey = `aud:${q.toLowerCase()}:${limit}`;
    const cached = audiusCache.get(cacheKey);
    if (cached && Array.isArray(cached.tracks)) return cached.tracks;
    const resp = await fetchJsonWithTimeout(
      `${AUDIUS_API_BASE}/tracks/search?query=${encodeURIComponent(q)}&app_name=vesper&limit=${limit}`,
      6e3
    );
    if (!resp.ok) return [];
    const raw = resp.data?.data ?? [];
    const tracks = raw.map(mapServerAudiusTrack).filter(Boolean);
    if (tracks.length > 0) audiusCache.set(cacheKey, { tracks, online: true });
    return tracks;
  };
  app.get("/api/audius/search", async (req, res) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 10, 25);
    if (!q) {
      res.json({ tracks: [], online: true });
      return;
    }
    try {
      const tracks = await fetchAudiusTracksServer(q, limit);
      res.json({ tracks, online: true });
    } catch {
      res.json({ tracks: [], online: false });
    }
  });
  const cleanWikiAudioTitle = (rawTitle) => rawTitle.replace(/^File:/i, "").replace(/\.(ogg|oga|opus|mp3|flac|wav|m4a)$/i, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  const fetchWikimediaTracksServer = async (q, limit) => {
    const cacheKey = `wiki:${q.toLowerCase()}:${limit}`;
    const cached = wikimediaCache.get(cacheKey);
    if (cached && Array.isArray(cached.tracks)) return cached.tracks;
    const params = new URLSearchParams({
      action: "query",
      generator: "search",
      gsrnamespace: "6",
      gsrlimit: String(Math.min(Math.max(limit * 2, 8), 20)),
      gsrsearch: `filetype:audio ${q}`,
      prop: "imageinfo",
      iiprop: "url|mime|size",
      format: "json"
    });
    const resp = await fetchJsonWithTimeout(`${WIKIMEDIA_API_BASE}?${params.toString()}`, 6e3);
    if (!resp.ok) return [];
    const pagesObj = resp.data?.query?.pages;
    if (!pagesObj) return [];
    const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const tracks = [];
    for (const page of Object.values(pagesObj)) {
      const info = page.imageinfo?.[0];
      const audioUrl = safeHttpsUrl(info?.url);
      if (!audioUrl || !page.pageid || !page.title) continue;
      const mime = String(info?.mime || "").toLowerCase();
      const sizeBytes = Number(info?.size || 0);
      if (sizeBytes > 0 && sizeBytes < 6e4) continue;
      if (sizeBytes > 60 * 1024 * 1024) continue;
      if (!/\.(ogg|oga|opus|mp3|flac|wav|m4a)(\?|$)/i.test(audioUrl) && !mime.includes("audio") && !mime.includes("ogg")) {
        continue;
      }
      const extMatch = audioUrl.match(/\.(ogg|oga|opus|mp3|flac|wav|m4a)(\?|$)/i);
      const extLabel = (extMatch?.[1] || "OGG").toUpperCase().replace("OGA", "OGG");
      const cleaned = cleanWikiAudioTitle(page.title);
      if (!cleaned) continue;
      const split = cleaned.split(/\s+[-–—]\s+/);
      const artist = split.length >= 2 && split[0].length <= 48 ? split[0].trim() : "Wikimedia Commons";
      const title = split.length >= 2 && split[0].length <= 48 ? split.slice(1).join(" - ").trim() : cleaned;
      const approxDuration = sizeBytes > 0 ? Math.min(900, Math.max(45, Math.round(sizeBytes / 16e3))) : 180;
      tracks.push({
        id: `wiki-${page.pageid}`,
        title: title || cleaned,
        artist,
        album: "Wikimedia Commons Audio",
        durationSec: approxDuration,
        source: "archive",
        playable: true,
        streamUrl: audioUrl,
        formatLabel: `Wikimedia \xB7 ${extLabel}`,
        genre: "Public Domain",
        energy: 0.5,
        plays: 0,
        addedAt: today,
        artwork: {
          palette: ["#10181f", "#244052", "#70d69c"],
          motif: deterministicMotif(String(page.pageid)),
          monogram: (artist[0] || title[0] || "W").toUpperCase()
        }
      });
      if (tracks.length >= limit) break;
    }
    if (tracks.length > 0) wikimediaCache.set(cacheKey, { tracks, online: true });
    return tracks;
  };
  app.get("/api/wikimedia/search", async (req, res) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 8, 20);
    if (!q) {
      res.json({ tracks: [], online: true });
      return;
    }
    try {
      const tracks = await fetchWikimediaTracksServer(q, limit);
      res.json({ tracks, online: true });
    } catch {
      res.json({ tracks: [], online: false });
    }
  });
  const fetchHearThisTracksServer = async (q, limit) => {
    const cacheKey = `ht:${q.toLowerCase()}:${limit}`;
    const cached = hearthisCache.get(cacheKey);
    if (cached && Array.isArray(cached.tracks)) return cached.tracks;
    if (Date.now() < hearthisCooldownUntil) return [];
    const resp = await fetchJsonWithTimeout(
      `${HEARTHIS_API_BASE}/search/?t=${encodeURIComponent(q)}&count=${Math.min(Math.max(limit, 4), 20)}`,
      6e3
    );
    if (resp.status === 429) {
      hearthisCooldownUntil = Date.now() + HEARTHIS_COOLDOWN_MS;
      return [];
    }
    if (!resp.ok || !Array.isArray(resp.data)) {
      if (resp.data && typeof resp.data === "object" && resp.data.success === false) {
        hearthisCooldownUntil = Date.now() + HEARTHIS_COOLDOWN_MS;
      }
      return [];
    }
    const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const tracks = [];
    for (const raw of resp.data) {
      const id = String(raw?.id || "").trim();
      const rawTitle = String(raw?.title || "").trim();
      const durationSec = Math.round(Number(raw?.duration || 0));
      if (!id || !rawTitle || durationSec > 0 && durationSec < 25) continue;
      if (durationSec > 1800) continue;
      const directDownload = raw.downloadable === "1" ? safeHttpsUrl(raw.download_url) : void 0;
      const streamUrl = directDownload || safeHttpsUrl(raw.stream_url);
      if (!streamUrl) continue;
      const art = safeHttpsUrl(raw.artwork_url) || safeHttpsUrl(raw.thumb_hires) || safeHttpsUrl(raw.thumb);
      const userArtist = String(raw.user?.username || "").trim();
      const split = rawTitle.split(/\s+[-–—]\s+/);
      const artist = split.length >= 2 && split[0].length >= 2 && split[0].length <= 42 ? split[0].trim() : userArtist || "HearThis Artist";
      const title = split.length >= 2 && split[0].length >= 2 && split[0].length <= 42 ? split.slice(1).join(" - ").trim() : rawTitle;
      const bpmNum = Number(raw.bpm || 0);
      const yearMatch = String(raw.release_date || "").match(/\d{4}/);
      tracks.push({
        id: `ht-${id}`,
        title: title || rawTitle,
        artist,
        album: raw.genre ? `${raw.genre} \xB7 HearThis` : "HearThis.at",
        durationSec: durationSec > 0 ? durationSec : 210,
        source: "hearthis",
        playable: true,
        streamUrl,
        formatLabel: directDownload ? "HearThis \xB7 Direct MP3" : "HearThis \xB7 Full Stream",
        genre: String(raw.genre || "Electronic").trim() || "Electronic",
        bpm: Number.isFinite(bpmNum) && bpmNum > 40 && bpmNum < 240 ? Math.round(bpmNum) : void 0,
        year: yearMatch ? Number(yearMatch[0]) : void 0,
        plays: Number(raw.playback_count || 0),
        addedAt: today,
        artwork: {
          imageUrl: art,
          palette: ["#13101a", "#4a1c36", "#F06078"],
          motif: deterministicMotif(id),
          monogram: (artist[0] || rawTitle[0] || "H").toUpperCase()
        }
      });
      if (tracks.length >= limit) break;
    }
    if (tracks.length > 0) hearthisCache.set(cacheKey, { tracks, online: true });
    return tracks;
  };
  app.get("/api/hearthis/search", async (req, res) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 10, 20);
    if (!q) {
      res.json({ tracks: [], online: true });
      return;
    }
    try {
      const tracks = await fetchHearThisTracksServer(q, limit);
      res.json({ tracks, online: true });
    } catch {
      res.json({ tracks: [], online: false });
    }
  });
  const fetchFmaArchiveTracksServer = async (q, limit) => {
    const cacheKey = `fma:${q.toLowerCase()}:${limit}`;
    const cached = fmaCache.get(cacheKey);
    if (cached && Array.isArray(cached.tracks)) return cached.tracks;
    const safeToken = q.replace(/["\\():\[\]{}^~*?!&|]/g, " ").replace(/\s+/g, " ").trim();
    if (!safeToken) return [];
    const fq = `collection:(freemusicarchive OR netlabels) AND (${safeToken})`;
    const url = `${ARCHIVE_API_BASE}/advancedsearch.php?q=${encodeURIComponent(fq)}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=downloads&sort[]=downloads+desc&rows=${Math.min(limit, 8)}&output=json`;
    const resp = await fetchJsonWithTimeout(url, 6e3);
    if (!resp.ok) return [];
    const docs = (resp.data?.response?.docs ?? []).slice(0, Math.min(limit, 6));
    const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const metaItems = await Promise.allSettled(
      docs.map(async (doc) => {
        if (!doc.identifier) return null;
        const mResp = await fetchJsonWithTimeout(`${ARCHIVE_API_BASE}/metadata/${encodeURIComponent(doc.identifier)}/files`, 4500);
        if (!mResp.ok) return null;
        const files = mResp.data?.result ?? [];
        const bestFile = pickBestArchiveAudioFile(files, safeToken);
        if (!bestFile?.name) return null;
        const streamUrl = safeHttpsUrl(encodeArchivePath(doc.identifier, bestFile.name));
        if (!streamUrl) return null;
        const creator = Array.isArray(doc.creator) ? doc.creator.join(", ") : doc.creator || "Free Music Archive";
        const rawLen = Number(bestFile.length || 0);
        const durSec = Number.isFinite(rawLen) && rawLen > 20 ? Math.round(rawLen) : parseMmSsDuration(String(bestFile.length || "")) || 210;
        const ext = (bestFile.name.match(ARCHIVE_AUDIO_EXT_REGEX)?.[1] || "MP3").toUpperCase().replace("OGA", "OGG");
        const cleanFileTitle = String(bestFile.title || doc.title || bestFile.name).trim();
        return {
          id: `fma-${doc.identifier}-${bestFile.name.replace(/[^a-z0-9]/gi, "").slice(-8)}`,
          title: cleanFileTitle.slice(0, 120),
          artist: String(creator).trim().slice(0, 100),
          album: "Free Music Archive",
          durationSec: durSec,
          source: "fma",
          playable: true,
          streamUrl,
          formatLabel: `FMA \xB7 ${ext}`,
          genre: "Creative Commons",
          plays: Number(doc.downloads || 0),
          addedAt: today,
          artwork: {
            imageUrl: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
            palette: ["#101818", "#1d3c36", "#70d69c"],
            motif: deterministicMotif(doc.identifier),
            monogram: String(doc.title || "FM").slice(0, 2).toUpperCase()
          }
        };
      })
    );
    const tracks = metaItems.map((r) => r.status === "fulfilled" ? r.value : null).filter(Boolean);
    if (tracks.length > 0) fmaCache.set(cacheKey, { tracks, online: true });
    return tracks;
  };
  app.get("/api/fma/search", async (req, res) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 8, 15);
    if (!q) {
      res.json({ tracks: [], online: true });
      return;
    }
    try {
      const tracks = await fetchFmaArchiveTracksServer(q, limit);
      res.json({ tracks, online: true });
    } catch {
      res.json({ tracks: [], online: false });
    }
  });
  app.get("/api/audio/resolve", async (req, res) => {
    const q = sanitizeQuery(req.query.q);
    const limit = clampLimit(req.query.limit, 36, 60);
    const includePreviews = req.query.includePreviews !== "false" && req.query.previews !== "0";
    if (!q) {
      res.json({ tracks: [], providers: {}, online: true });
      return;
    }
    const perProvider = Math.max(5, Math.min(8, Math.ceil(limit / 4)));
    const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const searchOpenverse = async () => {
      const ovKey = `ov:res:${q.toLowerCase()}:${perProvider}`;
      const cachedOv = openverseCache.get(ovKey);
      if (cachedOv && Array.isArray(cachedOv.tracks)) {
        return cachedOv.tracks;
      }
      if (Date.now() < openverseCooldownUntil) return [];
      const resp = await fetchJsonWithTimeout(
        `${OPENVERSE_API_BASE}/audio/?q=${encodeURIComponent(q)}&category=music&page_size=${perProvider}`,
        6e3
      );
      if (resp.status === 429) {
        openverseCooldownUntil = Date.now() + OPENVERSE_COOLDOWN_MS;
        return [];
      }
      if (!resp.ok) return [];
      const results = resp.data?.results ?? [];
      const tracks = results.map((item) => {
        const url = safeHttpsUrl(item.url);
        const id = String(item.id || "").trim();
        const title = String(item.title || "").trim();
        const durSec = Math.round(Math.max(0, Number(item.duration || 0)) / 1e3);
        if (!url || !id || !title || durSec > 0 && durSec < 25) return null;
        const ft = String(item.filetype || "MP3").toUpperCase();
        return {
          id: `ov-${id}`,
          title,
          artist: String(item.creator || "Independent Artist").trim(),
          album: String(item.source || "Openverse Collection").trim(),
          durationSec: durSec || 180,
          source: "openverse",
          playable: true,
          streamUrl: url,
          formatLabel: `${String(item.license || "CC").toUpperCase()} ${ft}`.trim(),
          genre: "Creative Commons",
          plays: 0,
          addedAt: today,
          artwork: {
            imageUrl: safeHttpsUrl(item.thumbnail),
            palette: ["#1d111a", "#D01840", "#F06078"],
            motif: deterministicMotif(id),
            monogram: title.slice(0, 2).toUpperCase()
          }
        };
      }).filter(Boolean);
      if (tracks.length > 0) openverseCache.set(ovKey, { tracks, online: true });
      return tracks;
    };
    const searchCcmixter = async () => {
      const resp = await fetch(
        `${CCMIXTER_API_BASE}?f=json&limit=${perProvider}&search=${encodeURIComponent(q)}`,
        { headers: { "User-Agent": VESPER_USER_AGENT }, signal: AbortSignal.timeout(6e3) }
      );
      if (!resp.ok) return [];
      const rawText = await resp.text();
      const rawArr = JSON.parse(rawText);
      if (!Array.isArray(rawArr)) return [];
      return rawArr.map((item) => {
        const mp3 = (item.files ?? []).find((f) => {
          const url = String(f.download_url || "").toLowerCase();
          return url.startsWith("https://ccmixter.org/content/") && url.endsWith(".mp3");
        });
        if (!mp3?.download_url || !item.upload_id || !item.upload_name) return null;
        const ps = String(mp3.file_format_info?.ps || "").split(":").map(Number);
        const durSec = ps.length === 2 && ps.every((n) => Number.isFinite(n) && n >= 0) ? ps[0] * 60 + ps[1] : ps.length === 3 && ps.every((n) => Number.isFinite(n) && n >= 0) ? ps[0] * 3600 + ps[1] * 60 + ps[2] : 180;
        if (durSec > 0 && durSec < 25) return null;
        return {
          id: `ccm-${item.upload_id}`,
          title: item.upload_name.trim(),
          artist: String(item.user_real_name || item.user_name || "ccMixter Artist").trim(),
          album: "ccMixter",
          durationSec: durSec,
          source: "ccmixter",
          playable: true,
          streamUrl: `/api/ccmixter/stream?url=${encodeURIComponent(mp3.download_url)}`,
          formatLabel: `${String(item.license_name || "CC").slice(0, 12)} MP3`,
          genre: "Creative Commons",
          plays: 0,
          addedAt: today,
          artwork: {
            palette: ["#181020", "#502878", "#F06078"],
            motif: deterministicMotif(String(item.upload_id)),
            monogram: item.upload_name.slice(0, 2).toUpperCase()
          }
        };
      }).filter(Boolean);
    };
    const searchArchive = async () => {
      const escaped = q.replace(/["'\\():\[\]{}^~*?!&|]/g, " ").replace(/\s+/g, " ").trim();
      if (!escaped) return [];
      const cacheKey = `arcres:${escaped.toLowerCase()}:${perProvider}`;
      const cached = archiveCache.get(cacheKey);
      if (cached && Array.isArray(cached.tracks)) return cached.tracks;
      const aq = `(mediatype:audio OR mediatype:etree) AND (title:(${escaped}) OR creator:(${escaped}) OR (${escaped}))`;
      const url = `${ARCHIVE_API_BASE}/advancedsearch.php?q=${encodeURIComponent(aq)}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=downloads&sort[]=downloads+desc&rows=${perProvider}&output=json`;
      const resp = await fetchJsonWithTimeout(url, 6e3);
      if (!resp.ok) return [];
      const docs = resp.data?.response?.docs ?? [];
      const metaItems = await Promise.allSettled(
        docs.slice(0, Math.min(5, perProvider)).map(async (doc) => {
          if (!doc.identifier) return null;
          const mResp = await fetchJsonWithTimeout(`${ARCHIVE_API_BASE}/metadata/${encodeURIComponent(doc.identifier)}/files`, 4500);
          if (!mResp.ok) return null;
          const files = mResp.data?.result ?? [];
          const bestFile = pickBestArchiveAudioFile(files, escaped);
          if (!bestFile?.name) return null;
          const streamUrl = safeHttpsUrl(encodeArchivePath(doc.identifier, bestFile.name));
          if (!streamUrl) return null;
          const creator = Array.isArray(doc.creator) ? doc.creator.join(", ") : doc.creator || "Internet Archive";
          const rawLen = Number(bestFile.length || 0);
          const durSec = Number.isFinite(rawLen) && rawLen > 20 ? Math.round(rawLen) : parseMmSsDuration(String(bestFile.length || "")) || 240;
          const ext = (bestFile.name.match(ARCHIVE_AUDIO_EXT_REGEX)?.[1] || "MP3").toUpperCase().replace("OGA", "OGG");
          return {
            id: `arc-${doc.identifier}-${bestFile.name.replace(/[^a-z0-9]/gi, "").slice(-10)}`,
            title: String(doc.title || bestFile.title || bestFile.name).trim(),
            artist: String(creator).trim(),
            album: "Internet Archive",
            durationSec: durSec,
            source: "archive",
            playable: true,
            streamUrl,
            formatLabel: `Archive \xB7 ${ext}`,
            genre: "Archive",
            plays: Number(doc.downloads || 0),
            addedAt: today,
            artwork: {
              imageUrl: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
              palette: ["#121216", "#2c303a", "#F06078"],
              motif: deterministicMotif(doc.identifier),
              monogram: String(doc.title || "IA").slice(0, 2).toUpperCase()
            }
          };
        })
      );
      const tracks = metaItems.map((r) => r.status === "fulfilled" ? r.value : null).filter(Boolean);
      if (tracks.length > 0) archiveCache.set(cacheKey, { tracks, online: true });
      return tracks;
    };
    const searchItunes = async () => {
      if (!includePreviews) return [];
      const resp = await fetchJsonWithTimeout(
        `${ITUNES_API_BASE}?term=${encodeURIComponent(q)}&media=music&entity=song&limit=${perProvider}`,
        5e3
      );
      if (!resp.ok) return [];
      const items = resp.data?.results ?? [];
      return items.map((item) => {
        const previewUrl = safeHttpsUrl(item.previewUrl);
        if (!previewUrl || !item.trackId || !item.trackName) return null;
        const art = safeHttpsUrl(item.artworkUrl100?.replace("100x100bb", "600x600bb"));
        return {
          id: `itv-${item.trackId}`,
          title: item.trackName.trim(),
          artist: String(item.artistName || "Artist").trim(),
          album: String(item.collectionName || "Single").trim(),
          durationSec: 30,
          fullDurationSec: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1e3) : void 0,
          source: "preview",
          playable: true,
          isPreview: true,
          streamUrl: previewUrl,
          formatLabel: "iTunes \xB7 30s Preview",
          genre: item.primaryGenreName || "Pop",
          plays: 0,
          addedAt: today,
          artwork: {
            imageUrl: art,
            palette: ["#181014", "#4a1b2a", "#F06078"],
            motif: deterministicMotif(String(item.trackId)),
            monogram: item.trackName.slice(0, 2).toUpperCase()
          }
        };
      }).filter(Boolean);
    };
    const searchJamendo = async () => {
      const clientId = process.env.JAMENDO_CLIENT_ID;
      if (!clientId) return [];
      const resp = await fetchJsonWithTimeout(
        `${JAMENDO_API_BASE}/tracks/?client_id=${encodeURIComponent(clientId)}&format=json&limit=${perProvider}&search=${encodeURIComponent(q)}&audioformat=mp32`,
        5500
      );
      if (!resp.ok) return [];
      const items = resp.data?.results ?? [];
      return items.map((item) => {
        const url = safeHttpsUrl(item.audio);
        if (!url || !item.id || !item.name) return null;
        return {
          id: `jam-${item.id}`,
          title: item.name.trim(),
          artist: String(item.artist_name || "Jamendo Artist").trim(),
          album: String(item.album_name || "Jamendo").trim(),
          durationSec: Number(item.duration || 180),
          source: "jamendo",
          playable: true,
          streamUrl: url,
          formatLabel: "Jamendo \xB7 MP3",
          genre: "Creative Commons",
          plays: 0,
          addedAt: today,
          artwork: {
            imageUrl: safeHttpsUrl(item.image),
            palette: ["#18121c", "#6a1b3a", "#F06078"],
            motif: deterministicMotif(item.id),
            monogram: item.name.slice(0, 2).toUpperCase()
          }
        };
      }).filter(Boolean);
    };
    const searchDeezer = async () => {
      if (!includePreviews || Date.now() < deezerCooldownUntil) return [];
      const resp = await fetchDeezerJson(
        `${DEEZER_API_BASE}/search/track?q=${encodeURIComponent(q)}&limit=${perProvider}`
      );
      if (!resp.ok) return [];
      const data = resp.data?.data ?? [];
      return data.map(mapDeezerTrack).filter(Boolean);
    };
    const [audRes, htRes, jamRes, arcRes, fmaRes, ovRes, ccmRes, wikiRes, itvRes, dzRes] = await Promise.allSettled([
      fetchAudiusTracksServer(q, perProvider),
      fetchHearThisTracksServer(q, perProvider),
      searchJamendo(),
      searchArchive(),
      fetchFmaArchiveTracksServer(q, Math.max(3, Math.ceil(perProvider / 2))),
      searchOpenverse(),
      searchCcmixter(),
      fetchWikimediaTracksServer(q, Math.max(4, perProvider)),
      searchItunes(),
      searchDeezer()
    ]);
    const unwrap = (r) => r.status === "fulfilled" ? r.value : [];
    const queryTokens = q.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}\s]+/gu, " ").split(/\s+/).filter((w) => w.length >= 2);
    const scoreBucketItem = (item) => {
      const hay = `${String(item.artist || "")} ${String(item.title || "")}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}\s]+/gu, " ");
      let s = 0;
      for (const tok of queryTokens) {
        if (hay.includes(tok)) s += 20;
      }
      const dur = Number(item.durationSec || 0);
      if (dur >= 60 && dur <= 600) s += 5;
      if (/\b(karaoke|tribute|type\s*beat|slowed|reverb|nightcore|sped\s*up|parody)\b/i.test(String(item.title || ""))) {
        s -= 25;
      }
      return s;
    };
    const sortBucket = (items) => [...items].sort((a, b) => scoreBucketItem(b) - scoreBucketItem(a));
    const buckets = {
      audius: sortBucket(unwrap(audRes)),
      hearthis: sortBucket(unwrap(htRes)),
      jamendo: sortBucket(unwrap(jamRes)),
      fma: sortBucket(unwrap(fmaRes)),
      archive: sortBucket(unwrap(arcRes)),
      openverse: sortBucket(unwrap(ovRes)),
      ccmixter: sortBucket(unwrap(ccmRes)),
      wikimedia: sortBucket(unwrap(wikiRes)),
      itunes: sortBucket(unwrap(itvRes)),
      deezer: sortBucket(unwrap(dzRes))
    };
    const orderedKeys = [
      "audius",
      "hearthis",
      "jamendo",
      "fma",
      "archive",
      "openverse",
      "ccmixter",
      "wikimedia",
      "itunes",
      "deezer"
    ];
    const seen = /* @__PURE__ */ new Set();
    const combined = [];
    const tierCapPerProvider = Math.max(3, Math.ceil(limit / 8));
    for (const key of orderedKeys) {
      let added = 0;
      for (const item of buckets[key]) {
        if (added >= tierCapPerProvider) break;
        const u = String(item.streamUrl || "");
        if (!u || seen.has(u)) continue;
        seen.add(u);
        combined.push(item);
        added += 1;
      }
    }
    if (combined.length < limit) {
      for (const key of orderedKeys) {
        for (const item of buckets[key]) {
          if (combined.length >= limit) break;
          const u = String(item.streamUrl || "");
          if (!u || seen.has(u)) continue;
          seen.add(u);
          combined.push(item);
        }
      }
    }
    const providers = {
      audius: buckets.audius.length,
      hearthis: buckets.hearthis.length,
      jamendo: buckets.jamendo.length,
      fma: buckets.fma.length,
      archive: buckets.archive.length,
      openverse: buckets.openverse.length,
      ccmixter: buckets.ccmixter.length,
      wikimedia: buckets.wikimedia.length,
      itunes: buckets.itunes.length,
      deezer: buckets.deezer.length
    };
    res.json({ tracks: combined.slice(0, limit), providers, online: true });
  });
  const isPrivateOrUnsafeIp = (ipRaw) => {
    const ip = ipRaw.trim().replace(/^\[|\]$/g, "").toLowerCase();
    if (!ip) return true;
    if (ip === "::1" || ip === "::" || ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80:")) {
      return true;
    }
    const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
    const parts = v4.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return !ip.includes(":");
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  };
  const assertSafePublicHttpsUrl = async (rawUrl) => {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") {
      throw new Error("Only HTTPS audio URLs are permitted.");
    }
    if (parsed.username || parsed.password) {
      throw new Error("Credentials in URL are not allowed.");
    }
    const host = parsed.hostname.toLowerCase();
    if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || /^[\d.]+$/.test(host) || host.includes(":")) {
      if (isPrivateOrUnsafeIp(host)) {
        throw new Error("Blocked private or loopback host.");
      }
    }
    const addrs = await dns.lookup(host, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateOrUnsafeIp(a.address))) {
      throw new Error("Blocked resolved private IP address.");
    }
    return parsed;
  };
  const ALLOWED_DOWNLOAD_MIMES = [
    "audio/",
    "application/ogg",
    "application/flac",
    "application/x-flac",
    "application/mp4",
    "application/octet-stream",
    "binary/octet-stream",
    "video/mp4",
    "video/webm"
  ];
  const REJECTED_DOWNLOAD_MIMES = ["text/html", "application/json", "text/plain", "application/xml", "text/xml"];
  app.get("/api/audio/download", async (req, res) => {
    const rawUrl = String(req.query.url || "").trim();
    const rawFilename = String(req.query.filename || "vesper-track.mp3").trim();
    const safeFilename = rawFilename.replace(/[\r\n"\\/:*?<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "vesper-track.mp3";
    if (!rawUrl || rawUrl.length > 1500) {
      res.status(400).json({ error: "Invalid audio download URL." });
      return;
    }
    const clientAbort = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) clientAbort.abort();
    };
    req.on("close", onClose);
    const fetchWithRedirects = async (startUrl) => {
      let currentUrl = await assertSafePublicHttpsUrl(startUrl);
      for (let hop = 0; hop < 6; hop++) {
        const timeoutSignal = AbortSignal.timeout(25e3);
        const signal = typeof AbortSignal.any === "function" ? AbortSignal.any([clientAbort.signal, timeoutSignal]) : timeoutSignal;
        const resp = await fetch(currentUrl.toString(), {
          redirect: "manual",
          headers: {
            "User-Agent": VESPER_USER_AGENT,
            Accept: "audio/*,*/*;q=0.8"
          },
          signal
        });
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get("location");
          if (!loc) throw new Error("Redirect missing location.");
          const next = new URL(loc, currentUrl);
          currentUrl = await assertSafePublicHttpsUrl(next.toString());
          continue;
        }
        return { upstream: resp, finalUrl: currentUrl };
      }
      throw new Error("Too many redirects from audio source.");
    };
    try {
      let result;
      try {
        result = await fetchWithRedirects(rawUrl);
        if (!result.upstream.ok && result.upstream.status >= 500 && !clientAbort.signal.aborted) {
          result = await fetchWithRedirects(rawUrl);
        }
      } catch (firstErr) {
        if (clientAbort.signal.aborted) return;
        const msg = firstErr instanceof Error ? firstErr.message : "";
        if (msg.includes("Blocked") || msg.includes("HTTPS") || msg.includes("Credentials")) {
          throw firstErr;
        }
        result = await fetchWithRedirects(rawUrl);
      }
      const { upstream, finalUrl } = result;
      if (!upstream || !upstream.ok) {
        if (!res.headersSent) {
          res.status(upstream?.status === 404 ? 404 : 502).json({ error: "Upstream audio stream unavailable." });
        }
        return;
      }
      const contentType = (upstream.headers.get("content-type") || "").toLowerCase();
      const pathname = finalUrl.pathname.toLowerCase();
      const isRejectedMime = REJECTED_DOWNLOAD_MIMES.some((m) => contentType.includes(m));
      const looksAudioMime = ALLOWED_DOWNLOAD_MIMES.some((m) => contentType.startsWith(m)) || /\.(mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i.test(pathname);
      if (isRejectedMime || !looksAudioMime) {
        res.status(415).json({ error: "Upstream URL does not point to downloadable audio." });
        return;
      }
      const maxBytes = 65 * 1024 * 1024;
      const clHeader = Number(upstream.headers.get("content-length") || 0);
      if (clHeader > maxBytes) {
        res.status(413).json({ error: "Audio file exceeds 65 MB download limit." });
        return;
      }
      const asciiFilename = safeFilename.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]+/g, " ").replace(/["\\]+/g, "").replace(/\s+/g, " ").trim() || "vesper-track.mp3";
      const utf8Filename = encodeURIComponent(safeFilename);
      res.setHeader("Content-Type", contentType || "audio/mpeg");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${asciiFilename}"; filename*=UTF-8''${utf8Filename}`
      );
      if (clHeader > 0) res.setHeader("Content-Length", String(clHeader));
      if (!upstream.body) {
        res.end();
        return;
      }
      let written = 0;
      const reader = upstream.body.getReader();
      try {
        while (true) {
          if (clientAbort.signal.aborted) {
            await reader.cancel().catch(() => {
            });
            break;
          }
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            written += value.byteLength;
            if (written > maxBytes) {
              await reader.cancel().catch(() => {
              });
              res.destroy();
              return;
            }
            res.write(value);
          }
        }
        if (!res.writableEnded) res.end();
      } catch {
        await reader.cancel().catch(() => {
        });
        if (!res.writableEnded) res.end();
      }
    } catch (err) {
      if (clientAbort.signal.aborted) return;
      const msg = err instanceof Error ? err.message : "Blocked audio download URL.";
      const status = msg.includes("Blocked") || msg.includes("HTTPS") ? 403 : 400;
      if (!res.headersSent) res.status(status).json({ error: msg });
      else res.end();
    } finally {
      req.off("close", onClose);
    }
  });
  app.get("/api/audio/stream", async (req, res) => {
    const rawUrl = String(req.query.url || "").trim();
    if (!rawUrl || rawUrl.length > 1500) {
      res.status(400).end();
      return;
    }
    const rangeHeader = typeof req.headers.range === "string" && /^bytes=\d*-\d*$/i.test(req.headers.range) ? req.headers.range : null;
    const clientAbort = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) clientAbort.abort();
    };
    req.on("close", onClose);
    const fetchWithRedirects = async (startUrl) => {
      let currentUrl = await assertSafePublicHttpsUrl(startUrl);
      for (let hop = 0; hop < 6; hop++) {
        const timeoutSignal = AbortSignal.timeout(2e4);
        const signal = typeof AbortSignal.any === "function" ? AbortSignal.any([clientAbort.signal, timeoutSignal]) : timeoutSignal;
        const headers = {
          "User-Agent": VESPER_USER_AGENT,
          Accept: "audio/*,*/*;q=0.8"
        };
        if (rangeHeader) headers.Range = rangeHeader;
        const resp = await fetch(currentUrl.toString(), {
          redirect: "manual",
          headers,
          signal
        });
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get("location");
          if (!loc) throw new Error("Redirect missing location.");
          const next = new URL(loc, currentUrl);
          currentUrl = await assertSafePublicHttpsUrl(next.toString());
          continue;
        }
        return { upstream: resp, finalUrl: currentUrl };
      }
      throw new Error("Too many redirects from audio source.");
    };
    try {
      const { upstream, finalUrl } = await fetchWithRedirects(rawUrl);
      if (!upstream || !upstream.ok && upstream.status !== 206) {
        if (!res.headersSent) {
          res.status(upstream?.status === 404 ? 404 : 502).end();
        }
        return;
      }
      const contentType = (upstream.headers.get("content-type") || "").toLowerCase();
      const pathname = finalUrl.pathname.toLowerCase();
      const isRejectedMime = REJECTED_DOWNLOAD_MIMES.some((m) => contentType.includes(m));
      const looksAudioMime = ALLOWED_DOWNLOAD_MIMES.some((m) => contentType.startsWith(m)) || /\.(mp3|m4a|aac|ogg|oga|opus|flac|wav)$/i.test(pathname);
      if (isRejectedMime || !looksAudioMime) {
        res.status(415).end();
        return;
      }
      res.status(upstream.status);
      res.setHeader("Content-Type", contentType || "audio/mpeg");
      res.setHeader("Accept-Ranges", "bytes");
      const cl = upstream.headers.get("content-length");
      const cr = upstream.headers.get("content-range");
      if (cl) res.setHeader("Content-Length", cl);
      if (cr) res.setHeader("Content-Range", cr);
      if (!upstream.body) {
        res.end();
        return;
      }
      const reader = upstream.body.getReader();
      try {
        while (true) {
          if (clientAbort.signal.aborted) {
            await reader.cancel().catch(() => {
            });
            break;
          }
          const { done, value } = await reader.read();
          if (done) break;
          if (value) res.write(value);
        }
        if (!res.writableEnded) res.end();
      } catch {
        await reader.cancel().catch(() => {
        });
        if (!res.writableEnded) res.end();
      }
    } catch (err) {
      if (clientAbort.signal.aborted) return;
      const msg = err instanceof Error ? err.message : "";
      const status = msg.includes("Blocked") || msg.includes("HTTPS") ? 403 : 502;
      if (!res.headersSent) res.status(status).end();
      else res.end();
    } finally {
      req.off("close", onClose);
    }
  });
  const ALLOWED_ARTWORK_MIME_RE = /^image\/(jpeg|jpg|png|webp|gif|avif|bmp|x-icon|vnd\.microsoft\.icon)\b/i;
  const artworkLookupCache = /* @__PURE__ */ new Map();
  const ARTWORK_PROXY_CACHE_MAX_ENTRIES = 120;
  const ARTWORK_PROXY_CACHE_MAX_BYTES = 16 * 1024 * 1024;
  const ARTWORK_PROXY_CACHE_TTL_MS = 20 * 60 * 1e3;
  const ARTWORK_PROXY_MAX_SINGLE_BYTES = 5 * 1024 * 1024;
  const artworkProxyCache = /* @__PURE__ */ new Map();
  let artworkProxyCacheBytes = 0;
  const inflightArtworkFetches = /* @__PURE__ */ new Map();
  const getCachedArtwork = (url) => {
    const entry = artworkProxyCache.get(url);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      artworkProxyCache.delete(url);
      artworkProxyCacheBytes -= entry.buffer.byteLength;
      return null;
    }
    artworkProxyCache.delete(url);
    artworkProxyCache.set(url, entry);
    return entry;
  };
  const setCachedArtwork = (url, buffer, contentType) => {
    const entry = {
      buffer,
      contentType,
      expiresAt: Date.now() + ARTWORK_PROXY_CACHE_TTL_MS
    };
    const existing = artworkProxyCache.get(url);
    if (existing) {
      artworkProxyCacheBytes -= existing.buffer.byteLength;
      artworkProxyCache.delete(url);
    }
    while (artworkProxyCache.size >= ARTWORK_PROXY_CACHE_MAX_ENTRIES || artworkProxyCacheBytes + buffer.byteLength > ARTWORK_PROXY_CACHE_MAX_BYTES && artworkProxyCache.size > 0) {
      const oldestKey = artworkProxyCache.keys().next().value;
      if (!oldestKey) break;
      const oldest = artworkProxyCache.get(oldestKey);
      artworkProxyCache.delete(oldestKey);
      if (oldest) artworkProxyCacheBytes -= oldest.buffer.byteLength;
    }
    if (buffer.byteLength <= ARTWORK_PROXY_CACHE_MAX_BYTES) {
      artworkProxyCache.set(url, entry);
      artworkProxyCacheBytes += buffer.byteLength;
    }
    return entry;
  };
  const fetchArtworkWithRetry = async (startUrl) => {
    const fetchOnce = async () => {
      let currentUrl = await assertSafePublicHttpsUrl(startUrl);
      let upstream = null;
      let finalUrl = currentUrl;
      for (let hop = 0; hop < 5; hop++) {
        const resp = await fetch(currentUrl.toString(), {
          redirect: "manual",
          headers: {
            "User-Agent": VESPER_USER_AGENT,
            Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5"
          },
          signal: AbortSignal.timeout(8e3)
        });
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get("location");
          if (!loc) return { ok: false, status: 502 };
          const next = new URL(loc, currentUrl);
          currentUrl = await assertSafePublicHttpsUrl(next.toString());
          continue;
        }
        upstream = resp;
        finalUrl = currentUrl;
        break;
      }
      if (!upstream) return { ok: false, status: 502 };
      if (!upstream.ok) {
        const retryable = upstream.status === 429 || upstream.status === 502 || upstream.status === 503 || upstream.status === 504;
        return {
          ok: false,
          status: upstream.status === 404 ? 404 : 502,
          retryable
        };
      }
      const contentType = (upstream.headers.get("content-type") || "").toLowerCase().trim();
      const pathname = finalUrl.pathname.toLowerCase();
      const isSvgOrText = contentType.includes("svg") || contentType.includes("html") || contentType.includes("json") || contentType.includes("xml") || contentType.startsWith("text/");
      const isRasterMime = ALLOWED_ARTWORK_MIME_RE.test(contentType) || (contentType === "" || contentType.startsWith("application/octet-stream")) && /\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(pathname);
      if (isSvgOrText || !isRasterMime) return { ok: false, status: 415 };
      const clHeader = Number(upstream.headers.get("content-length") || 0);
      if (clHeader > ARTWORK_PROXY_MAX_SINGLE_BYTES) return { ok: false, status: 413 };
      if (!upstream.body) return { ok: false, status: 404 };
      const chunks = [];
      let total = 0;
      const reader = upstream.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            total += value.byteLength;
            if (total > ARTWORK_PROXY_MAX_SINGLE_BYTES) {
              await reader.cancel().catch(() => {
              });
              return { ok: false, status: 413 };
            }
            chunks.push(value);
          }
        }
      } catch {
        await reader.cancel().catch(() => {
        });
        return { ok: false, status: 502, retryable: true };
      }
      if (total === 0) return { ok: false, status: 404 };
      const isYtHighRes = /i\.ytimg\.com$/i.test(finalUrl.hostname) && /\/(?:maxresdefault|sddefault)\.jpg$/i.test(finalUrl.pathname);
      if (isYtHighRes && total < 2e3) {
        return { ok: false, status: 404 };
      }
      const resolvedContentType = ALLOWED_ARTWORK_MIME_RE.test(contentType) ? contentType.split(";")[0] : "image/jpeg";
      const entry = setCachedArtwork(startUrl, Buffer.concat(chunks), resolvedContentType);
      return { ok: true, entry };
    };
    try {
      const first = await fetchOnce();
      if (first.ok || !first.retryable) return first;
      await new Promise((resolve) => setTimeout(resolve, 350));
      return await fetchOnce();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      const status = msg.includes("Blocked") || msg.includes("HTTPS") || msg.includes("Credentials") ? 403 : 502;
      return { ok: false, status };
    }
  };
  app.get("/api/artwork/proxy", async (req, res) => {
    const rawUrl = String(req.query.url || "").trim();
    if (!rawUrl || rawUrl.length > 1500) {
      res.setHeader("Cache-Control", "no-store");
      res.status(400).end();
      return;
    }
    const skipCache = Boolean(req.query._vr);
    if (!skipCache) {
      const cached = getCachedArtwork(rawUrl);
      if (cached) {
        res.setHeader("Content-Type", cached.contentType);
        res.setHeader("Content-Length", String(cached.buffer.byteLength));
        res.setHeader("Cache-Control", "public, max-age=3600");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.send(cached.buffer);
        return;
      }
    }
    let pending = inflightArtworkFetches.get(rawUrl);
    if (!pending) {
      pending = fetchArtworkWithRetry(rawUrl).finally(() => {
        inflightArtworkFetches.delete(rawUrl);
      });
      inflightArtworkFetches.set(rawUrl, pending);
    }
    const result = await pending;
    if (res.writableEnded) return;
    if (!result.ok) {
      res.setHeader("Cache-Control", "no-store");
      res.status(result.status).end();
      return;
    }
    res.setHeader("Content-Type", result.entry.contentType);
    res.setHeader("Content-Length", String(result.entry.buffer.byteLength));
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(result.entry.buffer);
  });
  app.get("/api/artwork/lookup", async (req, res) => {
    const rawTitle = sanitizeQuery(req.query.title);
    const rawArtist = sanitizeQuery(req.query.artist);
    const rawQuery = sanitizeQuery(req.query.q);
    const cleanPart = (text) => text.replace(/\(feat\.[^)]*\)|\[feat\.[^\]]*\]/gi, " ").replace(/\((?:official\s*(?:audio|video|music\s*video|lyric\s*video)?|lyrics?|hd|4k)\)/gi, " ").replace(/\[(?:official[^\]]*|lyrics?)\]/gi, " ").replace(/\s+/g, " ").trim();
    const cleanTitle = cleanPart(rawTitle);
    const cleanArtist = cleanPart(rawArtist);
    const query = rawQuery || [cleanArtist, cleanTitle].filter(Boolean).join(" ").trim();
    if (!query) {
      res.json({ imageUrl: null });
      return;
    }
    const cacheKey = `${cleanArtist.toLowerCase()}::${cleanTitle.toLowerCase()}::${query.toLowerCase()}`;
    const cached = artworkLookupCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ imageUrl: cached.imageUrl, provider: cached.provider, cached: true });
      return;
    }
    const scoreCandidate = (candTitle, candArtist) => {
      const nt = candTitle.toLowerCase();
      const na = candArtist.toLowerCase();
      let score = 0;
      if (cleanTitle) {
        const ct = cleanTitle.toLowerCase();
        if (nt === ct) score += 6;
        else if (nt.includes(ct) || ct.includes(nt)) score += 3;
      }
      if (cleanArtist) {
        const ca = cleanArtist.toLowerCase();
        const primary = ca.split(/[,&]|feat\./i)[0]?.trim() || ca;
        if (na === ca) score += 5;
        else if (na.includes(primary) || primary.includes(na)) score += 3;
      }
      return score;
    };
    try {
      const deezerQuery = cleanArtist && cleanTitle ? `artist:"${cleanArtist}" track:"${cleanTitle}"` : query;
      const deezerResp = await fetchDeezerJson(
        `${DEEZER_API_BASE}/search/track?q=${encodeURIComponent(deezerQuery)}&limit=6`
      );
      if (deezerResp.ok) {
        const rows = (deezerResp.data?.data ?? []).map(mapDeezerTrack).filter((t) => Boolean(t?.artwork?.imageUrl));
        if (rows.length > 0) {
          rows.sort(
            (a, b) => scoreCandidate(b.title, b.artist) - scoreCandidate(a.title, a.artist)
          );
          const best = rows[0];
          const bestScore = scoreCandidate(best.title, best.artist);
          if (!cleanTitle || bestScore >= 3) {
            const imageUrl = best.artwork.imageUrl;
            artworkLookupCache.set(cacheKey, {
              imageUrl,
              provider: "deezer",
              expiresAt: Date.now() + 6 * 60 * 60 * 1e3
            });
            res.json({ imageUrl, provider: "deezer" });
            return;
          }
        }
      }
      const itunesResp = await fetchJsonWithTimeout(
        `${ITUNES_API_BASE}?term=${encodeURIComponent(query)}&media=music&entity=song&limit=8`,
        5500
      );
      if (itunesResp.ok) {
        const items = itunesResp.data?.results ?? [];
        const scored = items.map((item) => {
          const rawArt = item.artworkUrl100 || item.artworkUrl60;
          const upgraded = rawArt ? rawArt.replace(/\/\d+x\d+bb\.(jpg|jpeg|png|webp)$/i, "/600x600bb.$1") : "";
          const safeArt = safeHttpsUrl(upgraded);
          if (!safeArt) return null;
          return {
            imageUrl: safeArt,
            score: scoreCandidate(item.trackName || "", item.artistName || "")
          };
        }).filter((x) => Boolean(x)).sort((a, b) => b.score - a.score);
        if (scored.length > 0 && (!cleanTitle || scored[0].score >= 2)) {
          const imageUrl = scored[0].imageUrl;
          artworkLookupCache.set(cacheKey, {
            imageUrl,
            provider: "itunes",
            expiresAt: Date.now() + 6 * 60 * 60 * 1e3
          });
          res.json({ imageUrl, provider: "itunes" });
          return;
        }
      }
    } catch {
    }
    res.json({ imageUrl: null });
  });
  const SHARED_PLAYLISTS_FILE = path.resolve(__dirname, ".vesper-shared-playlists.json");
  const MAX_SHARED_PLAYLISTS = 500;
  const sharedPlaylistsStore = /* @__PURE__ */ new Map();
  try {
    if (fs.existsSync(SHARED_PLAYLISTS_FILE)) {
      const rawDisk = JSON.parse(fs.readFileSync(SHARED_PLAYLISTS_FILE, "utf8"));
      if (Array.isArray(rawDisk)) {
        for (const item of rawDisk) {
          const valid = sanitizeSharedPlaylistPayload(item);
          if (valid) sharedPlaylistsStore.set(valid.id, valid);
        }
      }
    }
  } catch {
  }
  const persistSharedPlaylistsToDisk = () => {
    try {
      const serialized = JSON.stringify(Array.from(sharedPlaylistsStore.values()).slice(-MAX_SHARED_PLAYLISTS));
      fs.writeFile(SHARED_PLAYLISTS_FILE, serialized, "utf8", () => {
      });
    } catch {
    }
  };
  app.post("/api/playlists/share", express.json({ limit: "512kb" }), (req, res) => {
    const cleanInput = sanitizeSharedPlaylistInput(req.body);
    if (!cleanInput || cleanInput.tracks.length === 0) {
      res.status(400).json({ error: "Add at least one track before creating a share link." });
      return;
    }
    let shareId = `vp_${crypto2.randomBytes(6).toString("base64url")}`;
    while (sharedPlaylistsStore.has(shareId)) {
      shareId = `vp_${crypto2.randomBytes(6).toString("base64url")}`;
    }
    const payload = {
      id: shareId,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      ...cleanInput
    };
    if (sharedPlaylistsStore.size >= MAX_SHARED_PLAYLISTS) {
      const oldestKey = sharedPlaylistsStore.keys().next().value;
      if (oldestKey !== void 0) sharedPlaylistsStore.delete(oldestKey);
    }
    sharedPlaylistsStore.set(shareId, payload);
    persistSharedPlaylistsToDisk();
    res.status(201).json({ shareId, playlist: payload });
  });
  app.get("/api/playlists/share/:id", (req, res) => {
    const shareId = String(req.params.id || "").trim();
    if (!SHARE_ID_REGEX.test(shareId)) {
      res.status(400).json({ error: "Invalid shared playlist ID." });
      return;
    }
    const found = sharedPlaylistsStore.get(shareId);
    if (!found) {
      res.status(404).json({ error: "Shared playlist link not found or expired." });
      return;
    }
    res.json({ playlist: found });
  });
  const SHARED_TRACKS_FILE = path.resolve(__dirname, ".vesper-shared-tracks.json");
  const MAX_SHARED_TRACKS = 500;
  const sharedTracksStore = /* @__PURE__ */ new Map();
  try {
    if (fs.existsSync(SHARED_TRACKS_FILE)) {
      const rawDisk = JSON.parse(fs.readFileSync(SHARED_TRACKS_FILE, "utf8"));
      if (Array.isArray(rawDisk)) {
        for (const item of rawDisk) {
          const valid = sanitizeSharedTrackPayload(item);
          if (valid) sharedTracksStore.set(valid.id, valid);
        }
      }
    }
  } catch {
  }
  const persistSharedTracksToDisk = () => {
    try {
      const serialized = JSON.stringify(Array.from(sharedTracksStore.values()).slice(-MAX_SHARED_TRACKS));
      fs.writeFile(SHARED_TRACKS_FILE, serialized, "utf8", () => {
      });
    } catch {
    }
  };
  app.post("/api/tracks/share", express.json({ limit: "64kb" }), (req, res) => {
    const cleanInput = sanitizeSharedTrackInput(req.body);
    if (!cleanInput) {
      res.status(400).json({ error: "Valid track metadata is required to create a share link." });
      return;
    }
    let shareId = `vt_${crypto2.randomBytes(6).toString("base64url")}`;
    while (sharedTracksStore.has(shareId)) {
      shareId = `vt_${crypto2.randomBytes(6).toString("base64url")}`;
    }
    const payload = {
      id: shareId,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      ...cleanInput
    };
    if (sharedTracksStore.size >= MAX_SHARED_TRACKS) {
      const oldestKey = sharedTracksStore.keys().next().value;
      if (oldestKey !== void 0) sharedTracksStore.delete(oldestKey);
    }
    sharedTracksStore.set(shareId, payload);
    persistSharedTracksToDisk();
    res.status(201).json({ shareId, sharedTrack: payload });
  });
  app.get("/api/tracks/share/:id", (req, res) => {
    const shareId = String(req.params.id || "").trim();
    if (!SHARE_ID_REGEX.test(shareId)) {
      res.status(400).json({ error: "Invalid shared track ID." });
      return;
    }
    const found = sharedTracksStore.get(shareId);
    if (!found) {
      res.status(404).json({ error: "Shared track link not found or expired." });
      return;
    }
    res.json({ sharedTrack: found });
  });
  app.get("/api/party/exists/:code", (req, res) => {
    const code = String(req.params.code || "");
    res.json({ exists: partyRoomExists(code) });
  });
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });
  const httpServer = http.createServer(app);
  attachPartyWebSocketServer(httpServer);
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }
  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Vesper server listening on http://localhost:${PORT}`);
  });
}
createApp().catch((err) => {
  console.error("Failed to start Vesper server:", err);
  process.exit(1);
});
