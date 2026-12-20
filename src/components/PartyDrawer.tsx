import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crown,
  History,
  Link2,
  ListPlus,
  Loader2,
  LogOut,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  SkipBack,
  SkipForward,
  ThumbsUp,
  Trash2,
  UserCheck,
  UserX,
  Users,
  Vote,
  X,
} from 'lucide-react';
import type { Playlist, Track } from '../types/music';
import type { PartyConnectionStatus } from '../services/partyClient';
import {
  PARTY_REACTIONS,
  buildPartyInviteUrl,
  computeExpectedPartyPosition,
  computeSkipVoteThreshold,
  normalizeRoomCode,
  type PartyReactionEmoji,
  type PartyRoomState,
} from '../utils/partySync';
import { partyClient } from '../services/partyClient';
import { formatDisplayArtist, formatDisplayTitle, formatTime } from '../utils/formatters';
import { Artwork } from './Artwork';

export interface PartyCreateSourceOptions {
  mode: 'current' | 'playlist' | 'link';
  playlistId?: string;
  playlistUrl?: string;
}

export interface PartyLoadPlaylistOptions {
  mode: 'append' | 'play_now';
  source: 'playlist' | 'link';
  playlistId?: string;
  playlistUrl?: string;
}

interface PartyDrawerProps {
  open: boolean;
  onClose: () => void;
  status: PartyConnectionStatus;
  room: PartyRoomState | null;
  selfId: string | null;
  displayName: string;
  initialJoinCode?: string;
  currentTrack: Track | null;
  playlists?: Playlist[];
  errorMessage?: string | null;
  onDisplayNameChange: (name: string) => void;
  onCreateParty: (
    hostOnly: boolean,
    roomName?: string,
    source?: PartyCreateSourceOptions
  ) => Promise<void> | void;
  onJoinParty: (code: string) => void;
  onLeaveParty: () => void;
  onForceSync: () => void;
  onSetHostOnly: (hostOnly: boolean) => void;
  onRenameRoom?: (name: string) => void;
  onShareCurrentTrack: () => void;
  onPlayPartyTrack: (trackId: string) => void;
  onRemoveQueueItem: (index: number) => void;
  onQueueVote?: (index: number) => void;
  onQueueMove?: (fromIndex: number, toIndex: number) => void;
  onQueueClear?: () => void;
  onVoteSkip?: () => void;
  onPrevTrack?: () => void;
  onNextTrack?: () => void;
  onTogglePlayPause?: () => void;
  onTransferHost?: (targetMemberId: string) => void;
  onKickMember?: (targetMemberId: string) => void;
  onSearchTracks?: (query: string) => Promise<Track[]>;
  onQueueTrack?: (track: Track) => void;
  onLoadPlaylistToParty?: (opts: PartyLoadPlaylistOptions) => Promise<{ ok: boolean; message: string }>;
  onSaveQueueAsPlaylist?: () => void;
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
  playlists = [],
  errorMessage,
  onDisplayNameChange,
  onCreateParty,
  onJoinParty,
  onLeaveParty,
  onForceSync,
  onSetHostOnly,
  onRenameRoom,
  onShareCurrentTrack,
  onPlayPartyTrack,
  onRemoveQueueItem,
  onQueueVote,
  onQueueMove,
  onQueueClear,
  onVoteSkip,
  onPrevTrack,
  onNextTrack,
  onTogglePlayPause,
  onTransferHost,
  onKickMember,
  onSearchTracks,
  onQueueTrack,
  onLoadPlaylistToParty,
  onSaveQueueAsPlaylist,
  onSendChat,
  onSendReaction,
  onClearError,
}: PartyDrawerProps) {
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [roomNameDraft, setRoomNameDraft] = useState('');
  const [hostOnlyDraft, setHostOnlyDraft] = useState(false);
  const [lobbySourceMode, setLobbySourceMode] = useState<'current' | 'playlist' | 'link'>('current');
  const [lobbyPlaylistId, setLobbyPlaylistId] = useState('');
  const [lobbyPlaylistUrl, setLobbyPlaylistUrl] = useState('');
  const [lobbyCreating, setLobbyCreating] = useState(false);
  const [editingRoomName, setEditingRoomName] = useState(false);
  const [renameInput, setRenameInput] = useState('');
  const [activeTab, setActiveTab] = useState<'chat' | 'queue'>('chat');
  const [chatText, setChatText] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [livePosSec, setLivePosSec] = useState(0);
  const [queueSearchQuery, setQueueSearchQuery] = useState('');
  const [queueSearchResults, setQueueSearchResults] = useState<Track[]>([]);
  const [queueSearching, setQueueSearching] = useState(false);
  const [queueSourceOpen, setQueueSourceOpen] = useState(false);
  const [queueSourceMode, setQueueSourceMode] = useState<'playlist' | 'link'>('playlist');
  const [queuePlaylistId, setQueuePlaylistId] = useState('');
  const [queuePlaylistUrl, setQueuePlaylistUrl] = useState('');
  const [queueLoadingPlaylist, setQueueLoadingPlaylist] = useState(false);
  const [queuePlaylistFeedback, setQueuePlaylistFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [memberMenuId, setMemberMenuId] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const nonEmptyPlaylists = playlists.filter((pl) => pl.trackIds.length > 0);
  const effectiveLobbyPlaylistId =
    lobbyPlaylistId && nonEmptyPlaylists.some((p) => p.id === lobbyPlaylistId)
      ? lobbyPlaylistId
      : nonEmptyPlaylists[0]?.id ?? '';
  const effectiveQueuePlaylistId =
    queuePlaylistId && nonEmptyPlaylists.some((p) => p.id === queuePlaylistId)
      ? queuePlaylistId
      : nonEmptyPlaylists[0]?.id ?? '';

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
      if (e.key === 'Escape') {
        if (editingRoomName) {
          setEditingRoomName(false);
        } else if (memberMenuId) {
          setMemberMenuId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, editingRoomName, memberMenuId, onClose]);

  useEffect(() => {
    if (!room?.currentTrack) {
      setLivePosSec(0);
      return;
    }
    const update = () => {
      setLivePosSec(
        computeExpectedPartyPosition(
          {
            isPlaying: room.isPlaying,
            positionSec: room.positionSec,
            stateUpdatedAt: room.stateUpdatedAt,
            playbackRate: room.playbackRate,
            durationSec: room.currentTrack?.durationSec,
          },
          partyClient.getEstimatedServerNow()
        )
      );
    };
    update();
    if (!open || !room.isPlaying) return;
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [open, room?.currentTrack, room?.isPlaying, room?.positionSec, room?.stateUpdatedAt, room?.playbackRate]);

  useEffect(() => {
    if (!onSearchTracks || activeTab !== 'queue') return;
    const trimmed = queueSearchQuery.trim();
    if (trimmed.length < 2) {
      setQueueSearchResults([]);
      setQueueSearching(false);
      return;
    }
    let cancelled = false;
    setQueueSearching(true);
    const timer = window.setTimeout(() => {
      onSearchTracks(trimmed)
        .then((res) => {
          if (!cancelled) setQueueSearchResults(res.slice(0, 8));
        })
        .catch(() => {
          if (!cancelled) setQueueSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setQueueSearching(false);
        });
    }, 240);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [queueSearchQuery, activeTab, onSearchTracks]);

  if (!open) return null;

  const isHost = Boolean(room && selfId && room.hostId === selfId);
  const canControl = Boolean(room && (!room.hostOnly || isHost));
  const skipVoteCount = room?.skipVotes?.length ?? 0;
  const skipThreshold = room ? computeSkipVoteThreshold(room.members.length) : 1;
  const hasVotedSkip = Boolean(room && selfId && room.skipVotes?.includes(selfId));
  const historyList = room?.history ?? [];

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

  const handleRenameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = renameInput.trim();
    if (clean && onRenameRoom) {
      onRenameRoom(clean);
    }
    setEditingRoomName(false);
  };

  const trackDuration = room?.currentTrack?.durationSec ?? 0;
  const progressPct = trackDuration > 0 ? Math.min(100, Math.max(0, (livePosSec / trackDuration) * 100)) : 0;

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
        className="relative z-10 flex h-full w-full max-w-[400px] flex-col border-l border-white/[0.08] bg-[#0b0b10] text-[#FCFCFC] shadow-[-18px_0_48px_rgba(0,0,0,0.72)]"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#D01840]/20 text-[#F06078]">
              <Users className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              {room && editingRoomName ? (
                <form onSubmit={handleRenameSubmit} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={renameInput}
                    onChange={(e) => setRenameInput(e.target.value)}
                    maxLength={40}
                    autoFocus
                    aria-label="Party room name"
                    className="h-7 min-w-0 flex-1 rounded-md border border-[#F06078]/60 bg-[#14141d] px-2 text-[13px] font-semibold text-[#FCFCFC] focus:outline-none"
                  />
                  <button
                    type="submit"
                    aria-label="Save party name"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#D01840] text-[#FCFCFC]"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingRoomName(false)}
                    aria-label="Cancel rename"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-[#9898a2]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </form>
              ) : (
                <div className="flex items-center gap-1.5">
                  <h2 className="truncate text-[15px] font-semibold tracking-tight text-[#FCFCFC]">
                    {room ? room.name || 'Listening Party' : 'Listening Party'}
                  </h2>
                  {room && isHost && onRenameRoom && (
                    <button
                      type="button"
                      onClick={() => {
                        setRenameInput(room.name || 'Vesper Party');
                        setEditingRoomName(true);
                      }}
                      aria-label="Rename listening party"
                      title="Rename listening party"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#7e7e8c] hover:bg-white/[0.06] hover:text-[#FCFCFC]"
                    >
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
              <p className="text-[11.5px] text-[#9898a2]">
                {room
                  ? `${room.members.length} listening together · ${status === 'reconnecting' ? 'reconnecting...' : 'live sync'}`
                  : 'Listen in sync with friends'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="ml-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#9898a2] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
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
                <Users className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
                <span>Start a new party</span>
              </div>
              <p className="mb-3 text-[12px] leading-relaxed text-[#9898a2]">
                Creates a synced room with shared queue voting, reactions, and live chat.
              </p>

              <div className="mb-3">
                <label
                  htmlFor="party-room-name-draft"
                  className="mb-1 block text-[11.5px] font-medium text-[#9898a2]"
                >
                  Room name (optional)
                </label>
                <input
                  id="party-room-name-draft"
                  type="text"
                  maxLength={40}
                  value={roomNameDraft}
                  onChange={(e) => setRoomNameDraft(e.target.value)}
                  placeholder="Late Night Mix"
                  className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#181822] px-3 text-[12.5px] text-[#FCFCFC] placeholder-[#5f5f6b] focus:border-[#F06078]/60 focus:outline-none"
                />
              </div>

              {/* Start-from source selector: Current Track, Your Playlist, or Playlist Link */}
              <div className="mb-3.5">
                <p className="mb-1.5 text-[11.5px] font-medium text-[#9898a2]">
                  Start playing from
                </p>
                <div
                  role="tablist"
                  aria-label="Party starting source"
                  className="grid grid-cols-3 gap-1 rounded-lg bg-[#171720] p-1"
                >
                  {(
                    [
                      { id: 'current', label: 'Current' },
                      { id: 'playlist', label: 'Your Playlist' },
                      { id: 'link', label: 'Playlist Link' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="tab"
                      aria-selected={lobbySourceMode === opt.id}
                      onClick={() => setLobbySourceMode(opt.id)}
                      className={`h-7.5 rounded-md px-2 text-[11.5px] font-medium transition-colors ${
                        lobbySourceMode === opt.id
                          ? 'bg-[#D01840]/25 text-[#FCFCFC]'
                          : 'text-[#8e8e98] hover:text-[#FCFCFC]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {lobbySourceMode === 'current' && (
                  <p className="mt-2 truncate text-[11.5px] text-[#7c7c88]">
                    {currentTrack
                      ? `Now playing: ${formatDisplayTitle(currentTrack.title, currentTrack.artist)}`
                      : 'Starts an open room — add songs or playlists anytime.'}
                  </p>
                )}

                {lobbySourceMode === 'playlist' && (
                  <div className="mt-2">
                    {nonEmptyPlaylists.length === 0 ? (
                      <p className="rounded-lg border border-white/[0.06] bg-[#171720] px-3 py-2 text-[11.5px] text-[#8e8e98]">
                        No playlists with tracks yet. Create a playlist or switch to Playlist Link.
                      </p>
                    ) : (
                      <select
                        aria-label="Choose a Vesper playlist for the party"
                        value={effectiveLobbyPlaylistId}
                        onChange={(e) => setLobbyPlaylistId(e.target.value)}
                        className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#181822] px-2.5 text-[12.5px] text-[#FCFCFC] focus:border-[#F06078]/60 focus:outline-none"
                      >
                        {nonEmptyPlaylists.map((pl) => (
                          <option key={pl.id} value={pl.id}>
                            {pl.name} ({pl.trackIds.length} tracks)
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                {lobbySourceMode === 'link' && (
                  <div className="mt-2">
                    <input
                      type="url"
                      aria-label="Vesper or Spotify playlist link"
                      value={lobbyPlaylistUrl}
                      onChange={(e) => setLobbyPlaylistUrl(e.target.value)}
                      placeholder="Paste Vesper share link or open.spotify.com/playlist/..."
                      className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#181822] px-3 text-[12px] text-[#FCFCFC] placeholder-[#5f5f6b] focus:border-[#F06078]/60 focus:outline-none"
                    />
                  </div>
                )}
              </div>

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
                disabled={
                  status === 'connecting' ||
                  lobbyCreating ||
                  (lobbySourceMode === 'playlist' && !effectiveLobbyPlaylistId) ||
                  (lobbySourceMode === 'link' && !lobbyPlaylistUrl.trim())
                }
                onClick={async () => {
                  setLobbyCreating(true);
                  try {
                    await onCreateParty(hostOnlyDraft, roomNameDraft.trim() || undefined, {
                      mode: lobbySourceMode,
                      playlistId: lobbySourceMode === 'playlist' ? effectiveLobbyPlaylistId : undefined,
                      playlistUrl: lobbySourceMode === 'link' ? lobbyPlaylistUrl.trim() : undefined,
                    });
                  } finally {
                    setLobbyCreating(false);
                  }
                }}
                className="vesper-crimson-glow flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#D01840] text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e1204b] disabled:opacity-55"
              >
                {lobbyCreating || status === 'connecting' ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Users className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {lobbyCreating
                    ? 'Loading playlist...'
                    : status === 'connecting'
                    ? 'Starting...'
                    : 'Start Party'}
                </span>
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
                {room.members.map((m) => {
                  const canManageMember = isHost && m.id !== selfId && (onTransferHost || onKickMember);
                  const isMenuOpen = memberMenuId === m.id;
                  return (
                    <div key={m.id} className="relative">
                      <div className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-[#171720] py-0.5 pr-2.5 pl-1 text-[11.5px] text-[#e8e8ee]">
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
                        {canManageMember && (
                          <button
                            type="button"
                            onClick={() => setMemberMenuId(isMenuOpen ? null : m.id)}
                            aria-label={`Manage ${m.name}`}
                            className="ml-0.5 flex h-4 w-4 items-center justify-center rounded-full text-[#8e8e98] hover:bg-white/[0.1] hover:text-[#FCFCFC]"
                          >
                            <ChevronDown className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      {canManageMember && isMenuOpen && (
                        <div className="absolute top-full left-0 z-30 mt-1 w-40 rounded-lg border border-white/[0.1] bg-[#16161f] p-1 shadow-xl">
                          {onTransferHost && (
                            <button
                              type="button"
                              onClick={() => {
                                onTransferHost(m.id);
                                setMemberMenuId(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[11.5px] text-[#e6e6ee] hover:bg-white/[0.07]"
                            >
                              <UserCheck className="h-3.5 w-3.5 text-[#FFD166]" aria-hidden="true" />
                              Make Host
                            </button>
                          )}
                          {onKickMember && (
                            <button
                              type="button"
                              onClick={() => {
                                onKickMember(m.id);
                                setMemberMenuId(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[11.5px] text-[#ff9bb0] hover:bg-[#D01840]/20"
                            >
                              <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                              Remove
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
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

            {/* Active party track + live progress + party controls */}
            <div className="border-b border-white/[0.06] px-4 py-3">
              {room.currentTrack ? (
                <>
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
                        {formatDisplayArtist(room.currentTrack.artist)} ·{' '}
                        {room.currentTrack.addedBy ? `picked by ${room.currentTrack.addedBy}` : room.isPlaying ? 'Playing' : 'Paused'}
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

                  {/* Live synced progress bar */}
                  <div className="mt-2.5 flex items-center gap-2 text-[10.5px] text-[#8e8e98] tabular-nums">
                    <span>{formatTime(livePosSec)}</span>
                    <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className="h-full rounded-full bg-[#D01840] transition-[width] duration-300"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <span>{formatTime(trackDuration)}</span>
                  </div>

                  {/* Transport & Vote-to-Skip row */}
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={onPrevTrack}
                        disabled={!canControl || !onPrevTrack}
                        aria-label="Party previous track"
                        title={canControl ? 'Previous track' : 'Host-only mode enabled'}
                        className="flex h-7 w-7 items-center justify-center rounded-md bg-white/[0.04] text-[#d5d5de] hover:bg-white/[0.09] disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={onTogglePlayPause}
                        disabled={!canControl || !onTogglePlayPause}
                        aria-label={room.isPlaying ? 'Pause party playback' : 'Play party playback'}
                        className="flex h-7 w-7 items-center justify-center rounded-md bg-[#D01840]/85 text-[#FCFCFC] hover:bg-[#e1204b] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {room.isPlaying ? (
                          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={onNextTrack}
                        disabled={!canControl || !onNextTrack || room.queue.length === 0}
                        aria-label="Party next track"
                        title={room.queue.length === 0 ? 'Queue is empty' : 'Next track'}
                        className="flex h-7 w-7 items-center justify-center rounded-md bg-white/[0.04] text-[#d5d5de] hover:bg-white/[0.09] disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>

                    {onVoteSkip && (
                      <button
                        type="button"
                        onClick={onVoteSkip}
                        aria-pressed={hasVotedSkip}
                        className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors ${
                          hasVotedSkip
                            ? 'border-[#F06078]/60 bg-[#D01840]/25 text-[#ffd4dc]'
                            : 'border-white/[0.08] bg-white/[0.04] text-[#c5c5d0] hover:bg-white/[0.08] hover:text-[#FCFCFC]'
                        }`}
                      >
                        <Vote className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          Vote Skip ({skipVoteCount}/{skipThreshold})
                        </span>
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between gap-2 text-[12px] text-[#9898a2]">
                  <span>Nothing playing yet — pick or search a song.</span>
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
              <div className="mt-2.5 flex items-center justify-between gap-1 rounded-lg bg-white/[0.03] p-1">
                {PARTY_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => onSendReaction(emoji)}
                    aria-label={`React ${emoji}`}
                    className="flex h-7 flex-1 items-center justify-center rounded-md text-[14px] transition-transform hover:scale-110 hover:bg-white/[0.07] active:scale-95"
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
                      <p key={m.id} className="text-center text-[11px] text-[#7a7a86]">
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
                {/* Quick search & add to party queue */}
                {onSearchTracks && onQueueTrack && (
                  <div className="mb-3">
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#7a7a86]"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={queueSearchQuery}
                        onChange={(e) => setQueueSearchQuery(e.target.value)}
                        placeholder="Search & queue a song..."
                        aria-label="Search tracks to add to party queue"
                        className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#14141d] pr-8 pl-8 text-[12px] text-[#FCFCFC] placeholder-[#6c6c78] focus:border-[#F06078]/60 focus:outline-none"
                      />
                      {queueSearching ? (
                        <Loader2
                          className="absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[#F06078]"
                          aria-hidden="true"
                        />
                      ) : (
                        queueSearchQuery && (
                          <button
                            type="button"
                            onClick={() => {
                              setQueueSearchQuery('');
                              setQueueSearchResults([]);
                            }}
                            aria-label="Clear party track search"
                            className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#7a7a86] hover:text-[#FCFCFC]"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )
                      )}
                    </div>

                    {queueSearchResults.length > 0 && (
                      <div className="mt-1.5 max-h-44 space-y-1 overflow-y-auto rounded-lg border border-white/[0.08] bg-[#12121a] p-1.5">
                        {queueSearchResults.map((track) => (
                          <div
                            key={track.id}
                            className="flex items-center justify-between gap-2 rounded-md p-1.5 hover:bg-white/[0.05]"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <Artwork
                                artwork={track.artwork}
                                alt={track.title}
                                sizeClass="h-8 w-8 shrink-0"
                                roundedClass="rounded"
                              />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[12px] font-medium text-[#FCFCFC]">
                                  {formatDisplayTitle(track.title, track.artist)}
                                </p>
                                <p className="truncate text-[10.5px] text-[#8e8e98]">
                                  {formatDisplayArtist(track.artist)} · {formatTime(track.durationSec)}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                onQueueTrack(track);
                                setQueueSearchQuery('');
                                setQueueSearchResults([]);
                              }}
                              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-[#D01840]/20 px-2 text-[11px] font-semibold text-[#ff9bb0] hover:bg-[#D01840] hover:text-[#FCFCFC]"
                            >
                              <Plus className="h-3 w-3" aria-hidden="true" />
                              Queue
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {currentTrack && currentTrack.source !== 'local' && (
                  <button
                    type="button"
                    onClick={onShareCurrentTrack}
                    className="mb-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#F06078]/40 bg-[#D01840]/10 text-[12px] font-medium text-[#ffb0c0] transition-colors hover:bg-[#D01840]/20"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="truncate px-1">
                      Queue current: &ldquo;{formatDisplayTitle(currentTrack.title, currentTrack.artist)}&rdquo;
                    </span>
                  </button>
                )}

                {/* Load Your Playlist or Playlist Link into Party */}
                {onLoadPlaylistToParty && (
                  <div className="mb-3 rounded-xl border border-white/[0.07] bg-[#121219]">
                    <button
                      type="button"
                      aria-expanded={queueSourceOpen}
                      onClick={() => setQueueSourceOpen((prev) => !prev)}
                      className="flex w-full items-center justify-between px-3 py-2 text-[12px] font-medium text-[#d5d5de] hover:text-[#FCFCFC]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <ListPlus className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                        <span>Add playlist or link</span>
                      </span>
                      {queueSourceOpen ? (
                        <ChevronUp className="h-3.5 w-3.5 text-[#8e8e98]" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 text-[#8e8e98]" aria-hidden="true" />
                      )}
                    </button>

                    {queueSourceOpen && (
                      <div className="space-y-2.5 border-t border-white/[0.06] px-3 py-2.5">
                        <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#191922] p-1">
                          <button
                            type="button"
                            onClick={() => {
                              setQueueSourceMode('playlist');
                              setQueuePlaylistFeedback(null);
                            }}
                            className={`h-7 rounded-md text-[11.5px] font-medium transition-colors ${
                              queueSourceMode === 'playlist'
                                ? 'bg-[#D01840]/25 text-[#FCFCFC]'
                                : 'text-[#8e8e98] hover:text-[#FCFCFC]'
                            }`}
                          >
                            Your Playlist
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setQueueSourceMode('link');
                              setQueuePlaylistFeedback(null);
                            }}
                            className={`h-7 rounded-md text-[11.5px] font-medium transition-colors ${
                              queueSourceMode === 'link'
                                ? 'bg-[#D01840]/25 text-[#FCFCFC]'
                                : 'text-[#8e8e98] hover:text-[#FCFCFC]'
                            }`}
                          >
                            Playlist Link
                          </button>
                        </div>

                        {queueSourceMode === 'playlist' ? (
                          nonEmptyPlaylists.length === 0 ? (
                            <p className="text-[11.5px] text-[#8e8e98]">
                              You don&apos;t have any playlists with tracks yet.
                            </p>
                          ) : (
                            <select
                              aria-label="Select one of your playlists"
                              value={effectiveQueuePlaylistId}
                              onChange={(e) => setQueuePlaylistId(e.target.value)}
                              className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#181822] px-2.5 text-[12px] text-[#FCFCFC] focus:border-[#F06078]/60 focus:outline-none"
                            >
                              {nonEmptyPlaylists.map((pl) => (
                                <option key={pl.id} value={pl.id}>
                                  {pl.name} ({pl.trackIds.length} tracks)
                                </option>
                              ))}
                            </select>
                          )
                        ) : (
                          <input
                            type="url"
                            aria-label="Paste Vesper share link or Spotify playlist URL"
                            value={queuePlaylistUrl}
                            onChange={(e) => setQueuePlaylistUrl(e.target.value)}
                            placeholder="Paste ?sharedPlaylist=... or open.spotify.com/..."
                            className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#181822] px-2.5 text-[12px] text-[#FCFCFC] placeholder-[#5f5f6b] focus:border-[#F06078]/60 focus:outline-none"
                          />
                        )}

                        {queuePlaylistFeedback && (
                          <p
                            className={`text-[11px] ${
                              queuePlaylistFeedback.ok ? 'text-[#86efac]' : 'text-[#ff9bb0]'
                            }`}
                          >
                            {queuePlaylistFeedback.message}
                          </p>
                        )}

                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={
                              queueLoadingPlaylist ||
                              (queueSourceMode === 'playlist' && !effectiveQueuePlaylistId) ||
                              (queueSourceMode === 'link' && !queuePlaylistUrl.trim())
                            }
                            onClick={async () => {
                              setQueueLoadingPlaylist(true);
                              setQueuePlaylistFeedback(null);
                              try {
                                const res = await onLoadPlaylistToParty({
                                  mode: 'append',
                                  source: queueSourceMode,
                                  playlistId: queueSourceMode === 'playlist' ? effectiveQueuePlaylistId : undefined,
                                  playlistUrl: queueSourceMode === 'link' ? queuePlaylistUrl.trim() : undefined,
                                });
                                setQueuePlaylistFeedback(res);
                                if (res.ok && queueSourceMode === 'link') setQueuePlaylistUrl('');
                              } finally {
                                setQueueLoadingPlaylist(false);
                              }
                            }}
                            className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1b1b25] px-2.5 text-[11.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#252532] disabled:opacity-50"
                          >
                            {queueLoadingPlaylist ? (
                              <Loader2 className="h-3 w-3 animate-spin text-[#F06078]" aria-hidden="true" />
                            ) : (
                              <Plus className="h-3 w-3 text-[#F06078]" aria-hidden="true" />
                            )}
                            <span>Add to Queue</span>
                          </button>

                          {canControl && (
                            <button
                              type="button"
                              disabled={
                                queueLoadingPlaylist ||
                                (queueSourceMode === 'playlist' && !effectiveQueuePlaylistId) ||
                                (queueSourceMode === 'link' && !queuePlaylistUrl.trim())
                              }
                              onClick={async () => {
                                setQueueLoadingPlaylist(true);
                                setQueuePlaylistFeedback(null);
                                try {
                                  const res = await onLoadPlaylistToParty({
                                    mode: 'play_now',
                                    source: queueSourceMode,
                                    playlistId: queueSourceMode === 'playlist' ? effectiveQueuePlaylistId : undefined,
                                    playlistUrl: queueSourceMode === 'link' ? queuePlaylistUrl.trim() : undefined,
                                  });
                                  setQueuePlaylistFeedback(res);
                                  if (res.ok && queueSourceMode === 'link') setQueuePlaylistUrl('');
                                } finally {
                                  setQueueLoadingPlaylist(false);
                                }
                              }}
                              className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg bg-[#D01840] px-3 text-[11.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-50"
                            >
                              <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                              <span>Play Now</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Queue toolbar */}
                {room.queue.length > 0 && (onSaveQueueAsPlaylist || (canControl && onQueueClear)) && (
                  <div className="mb-2 flex items-center justify-between gap-2 px-1">
                    {onSaveQueueAsPlaylist ? (
                      <button
                        type="button"
                        onClick={onSaveQueueAsPlaylist}
                        className="inline-flex items-center gap-1.5 rounded-md bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-[#d5d5de] hover:bg-white/[0.1] hover:text-[#FCFCFC]"
                      >
                        <ListPlus className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                        Save as playlist
                      </button>
                    ) : (
                      <span />
                    )}
                    {canControl && onQueueClear && (
                      <button
                        type="button"
                        onClick={onQueueClear}
                        className="text-[11px] text-[#8e8e98] hover:text-[#F06078]"
                      >
                        Clear queue
                      </button>
                    )}
                  </div>
                )}

                {room.queue.length === 0 ? (
                  <p className="py-8 text-center text-[12px] text-[#7a7a86]">
                    Shared queue is empty. Search above or add your current track.
                  </p>
                ) : (
                  <div className="space-y-1">
                    {room.queue.map((pt, idx) => {
                      const votes = pt.votes ?? 0;
                      const userVoted = Boolean(selfId && pt.votedBy?.includes(selfId));
                      return (
                        <div
                          key={`${pt.id}-${idx}`}
                          className="group flex items-center gap-2 rounded-lg p-1.5 transition-colors hover:bg-white/[0.05]"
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
                                {pt.addedBy ? ` · ${pt.addedBy}` : ''}
                              </p>
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-0.5">
                            {onQueueVote && (
                              <button
                                type="button"
                                onClick={() => onQueueVote(idx)}
                                aria-pressed={userVoted}
                                aria-label={`Upvote ${pt.title}`}
                                title="Vote track up in queue"
                                className={`inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium transition-colors ${
                                  userVoted
                                    ? 'bg-[#D01840]/25 text-[#ff9bb0]'
                                    : 'text-[#8e8e98] hover:bg-white/[0.07] hover:text-[#FCFCFC]'
                                }`}
                              >
                                <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                                {votes > 0 && <span>{votes}</span>}
                              </button>
                            )}

                            {canControl && onQueueMove && (
                              <>
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => onQueueMove(idx, idx - 1)}
                                  aria-label={`Move ${pt.title} up`}
                                  className="flex h-7 w-6 items-center justify-center rounded-md text-[#7a7a86] hover:bg-white/[0.07] hover:text-[#FCFCFC] disabled:opacity-25"
                                >
                                  <ArrowUp className="h-3 w-3" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === room.queue.length - 1}
                                  onClick={() => onQueueMove(idx, idx + 1)}
                                  aria-label={`Move ${pt.title} down`}
                                  className="flex h-7 w-6 items-center justify-center rounded-md text-[#7a7a86] hover:bg-white/[0.07] hover:text-[#FCFCFC] disabled:opacity-25"
                                >
                                  <ArrowDown className="h-3 w-3" aria-hidden="true" />
                                </button>
                              </>
                            )}

                            {canControl && (
                              <button
                                type="button"
                                onClick={() => onRemoveQueueItem(idx)}
                                aria-label={`Remove ${pt.title} from party queue`}
                                className="flex h-7 w-7 items-center justify-center rounded-md text-[#7a7a86] opacity-70 hover:bg-white/[0.07] hover:text-[#F06078] hover:opacity-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Collapsible Party History */}
                {historyList.length > 0 && (
                  <div className="mt-4 border-t border-white/[0.06] pt-3">
                    <button
                      type="button"
                      onClick={() => setHistoryOpen((prev) => !prev)}
                      className="flex w-full items-center justify-between px-1 py-1 text-[11.5px] font-medium text-[#9898a2] hover:text-[#FCFCFC]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <History className="h-3.5 w-3.5" aria-hidden="true" />
                        Played Earlier ({historyList.length})
                      </span>
                      {historyOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>

                    {historyOpen && (
                      <div className="mt-1.5 space-y-1">
                        {[...historyList].reverse().map((ht, idx) => (
                          <div
                            key={`${ht.id}-hist-${idx}`}
                            className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 hover:bg-white/[0.04]"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[11.5px] text-[#d5d5de]">
                                {formatDisplayTitle(ht.title, ht.artist)}
                              </p>
                              <p className="truncate text-[10.5px] text-[#7a7a86]">
                                {formatDisplayArtist(ht.artist)}
                              </p>
                            </div>
                            {canControl && onQueueTrack && (
                              <button
                                type="button"
                                onClick={() => partyClient.sendSetTrack(ht, 0, true)}
                                className="shrink-0 rounded bg-white/[0.06] px-2 py-0.5 text-[10.5px] text-[#d5d5de] hover:bg-[#D01840] hover:text-[#FCFCFC]"
                              >
                                Replay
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
          </div>
        )}
      </aside>
    </div>
  );
}
