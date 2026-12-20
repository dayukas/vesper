import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Link2,
  LogOut,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { Track } from '../types/music';
import type { PartyConnectionStatus } from '../services/partyClient';
import {
  PARTY_REACTIONS,
  buildPartyInviteUrl,
  normalizeRoomCode,
  type PartyReactionEmoji,
  type PartyRoomState,
} from '../utils/partySync';
import { formatDisplayArtist, formatDisplayTitle, formatTime } from '../utils/formatters';
import { Artwork } from './Artwork';

interface PartyDrawerProps {
  open: boolean;
  onClose: () => void;
  status: PartyConnectionStatus;
  room: PartyRoomState | null;
  selfId: string | null;
  displayName: string;
  initialJoinCode?: string;
  currentTrack: Track | null;
  errorMessage?: string | null;
  onDisplayNameChange: (name: string) => void;
  onCreateParty: (hostOnly: boolean) => void;
  onJoinParty: (code: string) => void;
  onLeaveParty: () => void;
  onForceSync: () => void;
  onSetHostOnly: (hostOnly: boolean) => void;
  onShareCurrentTrack: () => void;
  onPlayPartyTrack: (trackId: string) => void;
  onRemoveQueueItem: (index: number) => void;
  onSendChat: (text: string) => void;
  onSendReaction: (emoji: PartyReactionEmoji) => void;
  onClearError: () => void;
}

export function PartyDrawer({
  open,
  onClose,
  status,
  room,
  selfId,
  displayName,
  initialJoinCode = '',
  currentTrack,
  errorMessage,
  onDisplayNameChange,
  onCreateParty,
  onJoinParty,
  onLeaveParty,
  onForceSync,
  onSetHostOnly,
  onShareCurrentTrack,
  onPlayPartyTrack,
  onRemoveQueueItem,
  onSendChat,
  onSendReaction,
  onClearError,
}: PartyDrawerProps) {
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [hostOnlyDraft, setHostOnlyDraft] = useState(false);
  const [activeTab, setActiveTab] = useState<'chat' | 'queue'>('chat');
  const [chatText, setChatText] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialJoinCode) {
      setJoinCode(normalizeRoomCode(initialJoinCode));
    }
  }, [initialJoinCode]);

  useEffect(() => {
    if (open && activeTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [open, activeTab, room?.messages.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isHost = Boolean(room && selfId && room.hostId === selfId);
  const canControl = Boolean(room && (!room.hostOnly || isHost));

  const copyInviteLink = async () => {
    if (!room) return;
    const inviteUrl = buildPartyInviteUrl(window.location.origin + window.location.pathname, room.code);
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
  };

  const copyCodeOnly = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatText.trim();
    if (!trimmed) return;
    onSendChat(trimmed);
    setChatText('');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Close Listening Party panel"
        onClick={onClose}
        className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
      />
      <aside
        role="dialog"
        aria-label="Listening Party"
        className="relative z-10 flex h-full w-full max-w-[380px] flex-col border-l border-white/[0.08] bg-[#0b0b10] text-[#FCFCFC] shadow-[-18px_0_48px_rgba(0,0,0,0.72)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#D01840]/20 text-[#F06078]">
              <Users className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold tracking-tight text-[#FCFCFC]">
                Listening Party
              </h2>
              <p className="text-[11.5px] text-[#9898a2]">
                {room
                  ? `${room.members.length} listening together · ${status === 'reconnecting' ? 'reconnecting...' : 'live'}`
                  : 'Listen in sync with friends'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#9898a2] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Error banner */}
        {errorMessage && (
          <div className="mx-4 mt-3 flex items-start justify-between gap-2 rounded-lg border border-[#F06078]/35 bg-[#D01840]/15 px-3 py-2 text-[12px] text-[#ffd4dc]">
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={onClearError}
              aria-label="Dismiss message"
              className="shrink-0 text-[#F06078] hover:text-[#FCFCFC]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Lobby view */}
        {!room ? (
          <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">
            <div>
              <label
                htmlFor="party-display-name"
                className="mb-1.5 block text-[12px] font-medium text-[#b5b5c0]"
              >
                Your name
              </label>
              <input
                id="party-display-name"
                type="text"
                maxLength={24}
                value={displayName}
                onChange={(e) => onDisplayNameChange(e.target.value)}
                placeholder="e.g. Alex"
                className="h-10 w-full rounded-lg border border-white/[0.08] bg-[#14141b] px-3.5 text-[13.5px] text-[#FCFCFC] placeholder-[#686872] focus:border-[#F06078]/60 focus:outline-none"
              />
            </div>

            {/* Start a party */}
            <div className="rounded-xl border border-white/[0.07] bg-[#121218] p-4">
              <div className="mb-2 flex items-center gap-2 text-[13.5px] font-semibold text-[#FCFCFC]">
                <Radio className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
                <span>Start a new party</span>
              </div>
              <p className="mb-3 text-[12px] leading-relaxed text-[#9898a2]">
                Creates a private room with a shareable link. Friends hear the same track at the exact same moment.
              </p>

              <label className="mb-3.5 flex cursor-pointer items-center justify-between gap-3 rounded-lg bg-white/[0.03] px-3 py-2 text-[12px] text-[#d5d5de]">
                <span className="flex items-center gap-2">
                  <Shield className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                  Host-only controls
                </span>
                <input
                  type="checkbox"
                  checked={hostOnlyDraft}
                  onChange={(e) => setHostOnlyDraft(e.target.checked)}
                  className="h-4 w-4 accent-[#D01840]"
                />
              </label>

              <button
                type="button"
                disabled={status === 'connecting'}
                onClick={() => onCreateParty(hostOnlyDraft)}
                className="vesper-crimson-glow flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#D01840] text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e1204b] disabled:opacity-60"
              >
                <Users className="h-4 w-4" aria-hidden="true" />
                <span>{status === 'connecting' ? 'Starting...' : 'Start Party'}</span>
              </button>
            </div>

            {/* Join a party */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const cleaned = normalizeRoomCode(joinCode);
                if (cleaned.length >= 4) onJoinParty(cleaned);
              }}
              className="rounded-xl border border-white/[0.07] bg-[#121218] p-4"
            >
              <div className="mb-2 flex items-center gap-2 text-[13.5px] font-semibold text-[#FCFCFC]">
                <Link2 className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
                <span>Join a friend&apos;s party</span>
              </div>
              <p className="mb-3 text-[12px] text-[#9898a2]">
                Enter the 6-character party code from your friend.
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
                  placeholder="K7M9P2"
                  maxLength={8}
                  aria-label="Party room code"
                  className="h-10 min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#1a1a22] px-3 font-mono text-[14px] tracking-[0.16em] text-[#FCFCFC] uppercase placeholder-[#5f5f6b] focus:border-[#F06078]/60 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={normalizeRoomCode(joinCode).length < 4 || status === 'connecting'}
                  className="h-10 shrink-0 rounded-lg border border-white/[0.1] bg-[#1f1f28] px-4 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#2a2a35] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Join
                </button>
              </div>
            </form>
          </div>
        ) : (
          /* Active room view */
          <div className="flex min-h-0 flex-1 flex-col">
            {/* Room code & invite bar */}
            <div className="border-b border-white/[0.06] bg-[#101016] px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={copyCodeOnly}
                  title="Copy party code"
                  className="inline-flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#171720] px-2.5 py-1.5 font-mono text-[14px] font-semibold tracking-[0.16em] text-[#FCFCFC] hover:border-[#F06078]/40"
                >
                  <span>{room.code}</span>
                  {copiedCode ? (
                    <Check className="h-3.5 w-3.5 text-[#4ade80]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-[#9898a2]" aria-hidden="true" />
                  )}
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={copyInviteLink}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#D01840]/20 px-2.5 text-[12px] font-medium text-[#ff9bb0] transition-colors hover:bg-[#D01840]/30 hover:text-[#FCFCFC]"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Invite</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onForceSync}
                    title="Re-sync audio with the party"
                    aria-label="Re-sync audio"
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.07] bg-[#171720] text-[#b5b5c0] hover:text-[#FCFCFC]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={onLeaveParty}
                    title="Leave party"
                    aria-label="Leave party"
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.07] bg-[#171720] text-[#b5b5c0] hover:border-[#F06078]/40 hover:text-[#F06078]"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Members */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {room.members.map((m) => (
                  <div
                    key={m.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-[#171720] py-0.5 pr-2.5 pl-1 text-[11.5px] text-[#e8e8ee]"
                  >
                    <span
                      className="flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-[#070709]"
                      style={{ backgroundColor: m.color }}
                    >
                      {m.name.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="max-w-[96px] truncate">
                      {m.name}
                      {m.id === selfId ? ' (you)' : ''}
                    </span>
                    {m.isHost && (
                      <Crown className="h-3 w-3 text-[#FFD166]" aria-label="Host" />
                    )}
                  </div>
                ))}
              </div>

              {isHost && (
                <label className="mt-2.5 flex cursor-pointer items-center justify-between text-[11.5px] text-[#9898a2]">
                  <span className="flex items-center gap-1.5">
                    <Shield className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                    Host-only playback controls
                  </span>
                  <input
                    type="checkbox"
                    checked={room.hostOnly}
                    onChange={(e) => onSetHostOnly(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#D01840]"
                  />
                </label>
              )}
            </div>

            {/* Active party track */}
            <div className="border-b border-white/[0.06] px-4 py-3">
              {room.currentTrack ? (
                <div className="flex items-center gap-3">
                  <Artwork
                    artwork={{
                      imageUrl: room.currentTrack.artworkUrl,
                      palette: room.currentTrack.palette,
                      motif: 'waves',
                    }}
                    alt={room.currentTrack.title}
                    sizeClass="h-11 w-11 shrink-0"
                    roundedClass="rounded-lg"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-[#FCFCFC]">
                      {formatDisplayTitle(room.currentTrack.title, room.currentTrack.artist)}
                    </p>
                    <p className="truncate text-[11.5px] text-[#9898a2]">
                      {formatDisplayArtist(room.currentTrack.artist)} · {room.isPlaying ? 'Playing' : 'Paused'}
                    </p>
                  </div>
                  {currentTrack &&
                    currentTrack.id !== room.currentTrack.id &&
                    currentTrack.source !== 'local' && (
                      <button
                        type="button"
                        onClick={onShareCurrentTrack}
                        title="Queue your current track"
                        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-white/[0.09] bg-[#1a1a22] px-2 text-[11.5px] text-[#e6e6ee] hover:border-[#F06078]/40"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Add</span>
                      </button>
                    )}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 text-[12px] text-[#9898a2]">
                  <span>Nothing playing yet — pick any song to start.</span>
                  {currentTrack && currentTrack.source !== 'local' && (
                    <button
                      type="button"
                      onClick={onShareCurrentTrack}
                      className="shrink-0 rounded-lg bg-[#D01840] px-2.5 py-1 text-[11.5px] font-medium text-[#FCFCFC]"
                    >
                      Play mine
                    </button>
                  )}
                </div>
              )}

              {/* Reactions bar */}
              <div className="mt-3 flex items-center justify-between gap-1 rounded-lg bg-white/[0.03] p-1">
                {PARTY_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => onSendReaction(emoji)}
                    aria-label={`React ${emoji}`}
                    className="flex h-8 flex-1 items-center justify-center rounded-md text-[15px] transition-transform hover:scale-110 hover:bg-white/[0.07] active:scale-95"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>

            {/* Tabs: Chat / Shared Queue */}
            <div className="flex border-b border-white/[0.06] px-4">
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className={`relative mr-5 py-2.5 text-[12.5px] font-medium transition-colors ${
                  activeTab === 'chat' ? 'text-[#FCFCFC]' : 'text-[#8e8e98] hover:text-[#d5d5de]'
                }`}
              >
                Chat
                {activeTab === 'chat' && (
                  <span className="absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-[#D01840]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('queue')}
                className={`relative py-2.5 text-[12.5px] font-medium transition-colors ${
                  activeTab === 'queue' ? 'text-[#FCFCFC]' : 'text-[#8e8e98] hover:text-[#d5d5de]'
                }`}
              >
                Queue ({room.queue.length})
                {activeTab === 'queue' && (
                  <span className="absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-[#D01840]" />
                )}
              </button>
            </div>

            {activeTab === 'chat' ? (
              <>
                <div className="flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
                  {room.messages.map((m) =>
                    m.system ? (
                      <p
                        key={m.id}
                        className="text-center text-[11px] text-[#7a7a86]"
                      >
                        {m.text}
                      </p>
                    ) : (
                      <div key={m.id} className="flex flex-col gap-0.5">
                        <div className="flex items-baseline gap-2">
                          <span
                            className="text-[11.5px] font-semibold"
                            style={{ color: m.memberColor }}
                          >
                            {m.memberName}
                          </span>
                          <span className="text-[10px] text-[#666672]">
                            {new Date(m.timestamp).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <p className="break-words text-[12.5px] leading-relaxed text-[#e8e8f0]">
                          {m.text}
                        </p>
                      </div>
                    )
                  )}
                  <div ref={chatEndRef} />
                </div>

                <form
                  onSubmit={handleChatSubmit}
                  className="flex items-center gap-2 border-t border-white/[0.06] bg-[#0e0e14] p-3"
                >
                  <input
                    type="text"
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    maxLength={240}
                    placeholder="Say something to the party..."
                    className="h-9 min-w-0 flex-1 rounded-full border border-white/[0.08] bg-[#16161f] px-3.5 text-[12.5px] text-[#FCFCFC] placeholder-[#6c6c78] focus:border-[#F06078]/60 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!chatText.trim()}
                    aria-label="Send message"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC] transition-colors hover:bg-[#e1204b] disabled:opacity-40"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                  </button>
                </form>
              </>
            ) : (
              <div className="flex flex-1 flex-col overflow-y-auto px-3 py-3">
                {currentTrack && currentTrack.source !== 'local' && (
                  <button
                    type="button"
                    onClick={onShareCurrentTrack}
                    className="mb-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#F06078]/40 bg-[#D01840]/10 text-[12px] font-medium text-[#ffb0c0] transition-colors hover:bg-[#D01840]/20"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="truncate px-1">
                      Add &ldquo;{formatDisplayTitle(currentTrack.title, currentTrack.artist)}&rdquo;
                    </span>
                  </button>
                )}

                {room.queue.length === 0 ? (
                  <p className="py-8 text-center text-[12px] text-[#7a7a86]">
                    Shared queue is empty. Play any song or add your current track above.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {room.queue.map((pt, idx) => (
                      <div
                        key={`${pt.id}-${idx}`}
                        className="group flex items-center gap-2.5 rounded-lg p-1.5 transition-colors hover:bg-white/[0.05]"
                      >
                        <button
                          type="button"
                          onClick={() => canControl && onPlayPartyTrack(pt.id)}
                          disabled={!canControl}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left disabled:cursor-default"
                        >
                          <Artwork
                            artwork={{
                              imageUrl: pt.artworkUrl,
                              palette: pt.palette,
                              motif: 'waves',
                            }}
                            alt={pt.title}
                            sizeClass="h-9 w-9 shrink-0"
                            roundedClass="rounded"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[12.5px] font-medium text-[#FCFCFC]">
                              {formatDisplayTitle(pt.title, pt.artist)}
                            </p>
                            <p className="truncate text-[11px] text-[#8e8e98]">
                              {formatDisplayArtist(pt.artist)} · {formatTime(pt.durationSec)}
                            </p>
                          </div>
                        </button>
                        {canControl && (
                          <button
                            type="button"
                            onClick={() => onRemoveQueueItem(idx)}
                            aria-label={`Remove ${pt.title} from party queue`}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#7a7a86] opacity-70 hover:bg-white/[0.07] hover:text-[#F06078] hover:opacity-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
