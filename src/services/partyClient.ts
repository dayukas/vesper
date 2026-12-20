import type {
  PartyClientEvent,
  PartyReaction,
  PartyReactionEmoji,
  PartyRoomState,
  PartyServerEvent,
  PartySyncSnapshot,
  PartyTrack,
} from '../utils/partySync';

export type PartyConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface PartyClientCallbacks {
  onStatus?: (status: PartyConnectionStatus) => void;
  onJoined?: (room: PartyRoomState, selfId: string) => void;
  onState?: (room: PartyRoomState) => void;
  onSync?: (sync: PartySyncSnapshot) => void;
  onReaction?: (reaction: PartyReaction) => void;
  onError?: (message: string) => void;
  onKicked?: () => void;
}

class PartyClient {
  private ws: WebSocket | null = null;
  private callbacks: PartyClientCallbacks = {};
  private status: PartyConnectionStatus = 'disconnected';
  private activeRoomCode: string | null = null;
  private activeDisplayName = '';
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnectAttempts = 0;
  private intentionalClose = false;
  private clockOffsetMs = 0;

  setCallbacks(callbacks: PartyClientCallbacks): void {
    this.callbacks = callbacks;
  }

  getClockOffsetMs(): number {
    return this.clockOffsetMs;
  }

  getEstimatedServerNow(): number {
    return Date.now() + this.clockOffsetMs;
  }

  getStatus(): PartyConnectionStatus {
    return this.status;
  }

  private setStatus(next: PartyConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.callbacks.onStatus?.(next);
  }

  private getWsUrl(): string {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws/party`;
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private startPingLoop(): void {
    if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
    this.sendRaw({ type: 'party:ping', clientTs: Date.now() });
    this.pingTimer = window.setInterval(() => {
      this.sendRaw({ type: 'party:ping', clientTs: Date.now() });
    }, 15000);
  }

  private openSocket(onOpenSend: PartyClientEvent): void {
    this.intentionalClose = false;
    this.clearTimers();

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.sendRaw(onOpenSend);
        return;
      }
      this.ws.close();
    }

    this.setStatus(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');
    const ws = new WebSocket(this.getWsUrl());
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempts = 0;
      this.setStatus('connected');
      this.startPingLoop();
      this.sendRaw(onOpenSend);
    };

    ws.onmessage = (event) => {
      let msg: PartyServerEvent;
      try {
        msg = JSON.parse(String(event.data)) as PartyServerEvent;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'party:pong') {
        const rtt = Math.max(0, Date.now() - msg.clientTs);
        const estimatedServer = msg.serverTime + rtt / 2;
        this.clockOffsetMs = estimatedServer - Date.now();
        return;
      }

      if (msg.type === 'party:joined') {
        this.clockOffsetMs = msg.room.serverTime - Date.now();
        this.activeRoomCode = msg.room.code;
        this.callbacks.onJoined?.(msg.room, msg.selfId);
        return;
      }

      if (msg.type === 'party:state') {
        this.clockOffsetMs = msg.room.serverTime - Date.now();
        this.callbacks.onState?.(msg.room);
        return;
      }

      if (msg.type === 'party:sync') {
        this.clockOffsetMs = msg.sync.serverTime - Date.now();
        this.callbacks.onSync?.(msg.sync);
        return;
      }

      if (msg.type === 'party:reaction') {
        this.callbacks.onReaction?.(msg.reaction);
        return;
      }

      if (msg.type === 'party:error') {
        this.callbacks.onError?.(msg.message);
      }
    };

    ws.onclose = (event) => {
      if (this.ws === ws) this.ws = null;
      if (this.pingTimer !== null) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (event.code === 4001) {
        this.intentionalClose = true;
        this.activeRoomCode = null;
        this.setStatus('disconnected');
        this.callbacks.onKicked?.();
        return;
      }
      if (!this.intentionalClose && this.activeRoomCode && this.activeDisplayName) {
        this.scheduleReconnect();
      } else {
        this.setStatus('disconnected');
      }
    };

    ws.onerror = () => {
      // onclose handles reconnect / status transition
    };
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.setStatus('reconnecting');
    const delayMs = Math.min(8000, 1000 * Math.pow(1.6, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.activeRoomCode && this.activeDisplayName && !this.intentionalClose) {
        this.openSocket({
          type: 'party:join',
          roomCode: this.activeRoomCode,
          displayName: this.activeDisplayName,
        });
      }
    }, delayMs);
  }

  private sendRaw(event: PartyClientEvent): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(event));
    return true;
  }

  createRoom(params: {
    displayName: string;
    roomName?: string;
    hostOnly?: boolean;
    initialTrack?: PartyTrack | null;
    initialQueue?: PartyTrack[];
    positionSec?: number;
    isPlaying?: boolean;
    playbackRate?: number;
  }): void {
    this.activeDisplayName = params.displayName;
    this.openSocket({
      type: 'party:create',
      displayName: params.displayName,
      roomName: params.roomName,
      hostOnly: params.hostOnly,
      initialTrack: params.initialTrack ?? null,
      initialQueue: params.initialQueue ?? [],
      positionSec: params.positionSec ?? 0,
      isPlaying: Boolean(params.isPlaying),
      playbackRate: params.playbackRate ?? 1,
    });
  }

  joinRoom(roomCode: string, displayName: string): void {
    this.activeRoomCode = roomCode;
    this.activeDisplayName = displayName;
    this.openSocket({ type: 'party:join', roomCode, displayName });
  }

  leaveRoom(): void {
    this.intentionalClose = true;
    this.activeRoomCode = null;
    this.clearTimers();
    if (this.ws) {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.sendRaw({ type: 'party:leave' });
      }
      this.ws.close();
      this.ws = null;
    }
    this.setStatus('disconnected');
  }

  sendPlay(positionSec?: number): void {
    this.sendRaw({ type: 'party:play', positionSec });
  }

  sendPause(positionSec?: number): void {
    this.sendRaw({ type: 'party:pause', positionSec });
  }

  sendSeek(positionSec: number): void {
    this.sendRaw({ type: 'party:seek', positionSec });
  }

  sendSetTrack(track: PartyTrack, positionSec = 0, isPlaying = true): void {
    this.sendRaw({ type: 'party:setTrack', track, positionSec, isPlaying });
  }

  sendSetRate(playbackRate: number): void {
    this.sendRaw({ type: 'party:setRate', playbackRate });
  }

  sendNext(): void {
    this.sendRaw({ type: 'party:next' });
  }

  sendPrev(): void {
    this.sendRaw({ type: 'party:prev' });
  }

  sendQueueAdd(track: PartyTrack): void {
    this.sendRaw({ type: 'party:queueAdd', track });
  }

  sendQueueBatch(
    tracks: PartyTrack[],
    mode: 'append' | 'replace' | 'play_now' = 'append',
    playlistName?: string
  ): boolean {
    return this.sendRaw({
      type: 'party:queueBatch',
      tracks,
      mode,
      playlistName,
    });
  }

  sendQueueRemove(index: number): void {
    this.sendRaw({ type: 'party:queueRemove', index });
  }

  sendChat(text: string): void {
    this.sendRaw({ type: 'party:chat', text });
  }

  sendReaction(emoji: PartyReactionEmoji): void {
    this.sendRaw({ type: 'party:reaction', emoji });
  }

  sendSetHostOnly(hostOnly: boolean): void {
    this.sendRaw({ type: 'party:setHostOnly', hostOnly });
  }

  sendRename(name: string): void {
    this.sendRaw({ type: 'party:rename', name });
  }

  sendQueueVote(index: number): void {
    this.sendRaw({ type: 'party:queueVote', index });
  }

  sendQueueMove(fromIndex: number, toIndex: number): void {
    this.sendRaw({ type: 'party:queueMove', fromIndex, toIndex });
  }

  sendQueueClear(): void {
    this.sendRaw({ type: 'party:queueClear' });
  }

  sendVoteSkip(): void {
    this.sendRaw({ type: 'party:voteSkip' });
  }

  sendTransferHost(targetMemberId: string): void {
    this.sendRaw({ type: 'party:transferHost', targetMemberId });
  }

  sendKick(targetMemberId: string): void {
    this.sendRaw({ type: 'party:kick', targetMemberId });
  }
}

export const partyClient = new PartyClient();
