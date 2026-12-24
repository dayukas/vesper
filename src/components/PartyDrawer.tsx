import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  History,
  Link2,
  ListPlus,
  Loader2,
  LogOut,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  SkipBack,
  SkipForward,
  ThumbsUp,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import type { Playlist, Track } from '../types/music';
import type { PartyConnectionStatus } from '../services/partyClient';
import {
  buildPartyInviteUrl,
  computeExpectedPartyPosition,
  computeSkipVoteThreshold,
  normalizeRoomCode,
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
  onClearError: () => void;
  liveListenSession?: {
    sessionId: string;
    listenerCount: number;
    inviteUrl: string;
  } | null;
  liveListenBusy?: boolean;
  liveListenMessage?: string | null;
  onStartLiveListen?: () => void;
  onStopLiveListen?: () => void;
  onCopyLiveListenLink?: () => void;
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
  onClearError,
  liveListenSession,
  liveListenBusy = false,
  liveListenMessage,
  onStartLiveListen,
  onStopLiveListen,
  onCopyLiveListenLink,
}: PartyDrawerProps) {
  const [lobbyTab, setLobbyTab] = useState<'start' | 'join'>(initialJoinCode ? 'join' : 'start');
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [roomNameDraft, setRoomNameDraft] = useState('');
  const [hostOnlyDraft, setHostOnlyDraft] = useState(false);
  const [lobbySourceMode, setLobbySourceMode] = useState<'current' | 'playlist' | 'link'>('current');
  const [lobbyPlaylistId, setLobbyPlaylistId] = useState('');
  const [lobbyPlaylistUrl, setLobbyPlaylistUrl] = useState('');
  const [lobbyCreating, setLobbyCreating] = useState(false);
  const [editingRoomName, setEditingRoomName] = useState(false);
  const [renameInput, setRenameInput] = useState('');
  const [roomMenuOpen, setRoomMenuOpen] = useState(false);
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
  const roomMenuRef = useRef<HTMLDivElement | null>(null);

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
      setLobbyTab('join');
    }
  }, [initialJoinCode]);

  useEffect(() => {
    if (open && activeTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [open, activeTab, room?.messages.length]);

  useEffect(() => {
    if (!roomMenuOpen) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (roomMenuRef.current && !roomMenuRef.current.contains(e.target as Node)) {
        setRoomMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, [roomMenuOpen]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingRoomName) {
          setEditingRoomName(false);
        } else if (roomMenuOpen) {
          setRoomMenuOpen(false);
        } else if (memberMenuId) {
          setMemberMenuId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, editingRoomName, roomMenuOpen, memberMenuId, onClose]);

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
        className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
      />
      <aside
        role="dialog"
        aria-label="Listening Party"
        className="vesper-safe-top vesper-safe-bottom relative z-10 flex h-full w-full max-w-full flex-col border-l border-white/[0.07] bg-[#0a0a0f] text-[#FCFCFC] shadow-[-16px_0_40px_rgba(0,0,0,0.68)] sm:max-w-[390px]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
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
                  className="h-8 min-w-0 flex-1 rounded-lg border border-[#F06078]/60 bg-[#14141c] px-2.5 text-[16px] font-semibold text-[#FCFCFC] focus:outline-none sm:text-[14px]"
                />
                <button
                  type="submit"
                  aria-label="Save party name"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#D01840] text-[#FCFCFC] hover:bg-[#e1204b]"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingRoomName(false)}
                  aria-label="Cancel rename"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#9898a2] hover:bg-white/[0.06] hover:text-[#FCFCFC]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-1.5">
                <h2 className="truncate text-[16px] font-semibold tracking-tight text-[#FCFCFC]">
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
                    title="Rename party"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#787886] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}

            {room ? (
              <div className="mt-1 flex items-center gap-1.5 text-[12px] text-[#8e8e98]">
                <button
                  type="button"
                  onClick={copyCodeOnly}
                  title="Copy party code"
                  className="inline-flex items-center gap-1 font-mono text-[11.5px] font-medium tracking-[0.12em] text-[#d5d5de] transition-colors hover:text-[#FCFCFC]"
                >
                  <span>{room.code}</span>
                  {copiedCode ? (
                    <Check className="h-3 w-3 text-[#4ade80]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3 text-[#787886]" aria-hidden="true" />
                  )}
                </button>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {room.members.length} listening
                </span>
                {status === 'reconnecting' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#F06078]">Reconnecting</span>
                  </>
                )}
              </div>
            ) : (
              <p className="mt-0.5 text-[12.5px] text-[#8e8e98]">
                Listen in sync with friends
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {room && (
              <>
                <button
                  type="button"
                  onClick={copyInviteLink}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium text-[#ff9bb0] transition-colors hover:bg-[#D01840]/15 hover:text-[#FCFCFC] whitespace-nowrap"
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
                <div ref={roomMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setRoomMenuOpen((prev) => !prev)}
                    aria-label="Party options"
                    aria-expanded={roomMenuOpen}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9898a2] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
                  >
                    <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                  </button>
                  {roomMenuOpen && (
                    <div className="absolute top-full right-0 z-30 mt-1 w-48 rounded-lg border border-white/[0.09] bg-[#14141c] p-1 shadow-xl">
                      <button
                        type="button"
                        onClick={() => {
                          onForceSync();
                          setRoomMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[12px] text-[#e6e6ee] transition-colors hover:bg-white/[0.07]"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-[#9898a2]" aria-hidden="true" />
                        Re-sync audio
                      </button>
                      {isHost && (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={room.hostOnly}
                          onClick={() => onSetHostOnly(!room.hostOnly)}
                          className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[12px] text-[#e6e6ee] transition-colors hover:bg-white/[0.07]"
                        >
                          <span>Host-only controls</span>
                          <span
                            className={`relative h-4 w-7 shrink-0 rounded-full transition-colors ${
                              room.hostOnly ? 'bg-[#D01840]' : 'bg-white/[0.15]'
                            }`}
                          >
                            <span
                              className={`absolute top-0.5 h-3 w-3 rounded-full bg-[#FCFCFC] transition-transform ${
                                room.hostOnly ? 'left-3.5' : 'left-0.5'
                              }`}
                            />
                          </span>
                        </button>
                      )}
                      <div className="my-1 border-t border-white/[0.06]" />
                      <button
                        type="button"
                        onClick={() => {
                          setRoomMenuOpen(false);
                          onLeaveParty();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[12px] text-[#ff9bb0] transition-colors hover:bg-[#D01840]/20"
                      >
                        <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                        Leave party
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9898a2] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Error banner */}
        {errorMessage && (
          <div className="mx-5 mt-3 flex items-start justify-between gap-2 rounded-lg border border-[#F06078]/30 bg-[#D01840]/12 px-3 py-2 text-[12px] text-[#ffd4dc]">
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
          <div className="flex flex-1 flex-col overflow-y-auto">
            {/* Start / Join tabs */}
            <div className="flex border-b border-white/[0.06] px-5">
              <button
                type="button"
                onClick={() => setLobbyTab('start')}
                className={`relative mr-6 py-3 text-[13px] font-medium transition-colors whitespace-nowrap ${
                  lobbyTab === 'start' ? 'text-[#FCFCFC]' : 'text-[#8e8e98] hover:text-[#d5d5de]'
                }`}
              >
                Start a party
                {lobbyTab === 'start' && (
                  <span className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#D01840]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setLobbyTab('join')}
                className={`relative py-3 text-[13px] font-medium transition-colors whitespace-nowrap ${
                  lobbyTab === 'join' ? 'text-[#FCFCFC]' : 'text-[#8e8e98] hover:text-[#d5d5de]'
                }`}
              >
                Join with code
                {lobbyTab === 'join' && (
                  <span className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#D01840]" />
                )}
              </button>
            </div>

            <div className="flex flex-1 flex-col gap-5 px-5 py-6">
              {(onStartLiveListen || onStopLiveListen) && (
                <div className="rounded-xl border border-white/[0.08] bg-[#121218] p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#FCFCFC]">
                        <span
                          className={`inline-block h-2 w-2 rounded-full ${
                            liveListenSession ? 'bg-[#D01840]' : 'bg-white/25'
                          }`}
                          aria-hidden="true"
                        />
                        <span>
                          {liveListenSession ? 'Live Listen Along' : 'Discord Live Listen Along'}
                        </span>
                      </p>
                      <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#8e8e98]">
                        {liveListenSession
                          ? `${liveListenSession.sessionId} · ${liveListenSession.listenerCount} listening. Friends clicking Discord sync live.`
                          : liveListenMessage ||
                            'Syncs play, pause, seek, and skips across Web, Desktop & Discord.'}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={liveListenBusy}
                      onClick={liveListenSession ? onStopLiveListen : onStartLiveListen}
                      className={`inline-flex h-8 flex-1 cursor-pointer items-center justify-center rounded-lg px-3 text-[12px] font-semibold transition-colors disabled:opacity-50 ${
                        liveListenSession
                          ? 'bg-white/[0.08] text-[#ff9bb0] hover:bg-[#D01840] hover:text-[#FCFCFC]'
                          : 'bg-[#D01840] text-[#FCFCFC] hover:bg-[#e11d48]'
                      }`}
                    >
                      {liveListenBusy
                        ? 'Starting…'
                        : liveListenSession
                        ? 'Stop Broadcasting'
                        : 'Go Live'}
                    </button>
                    {liveListenSession && onCopyLiveListenLink && (
                      <button
                        type="button"
                        onClick={onCopyLiveListenLink}
                        className="inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.05] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.1]"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
              <div>
                <label
                  htmlFor="party-display-name"
                  className="mb-1.5 block text-[12px] font-medium text-[#a5a5b0]"
                >
                  Your name
                </label>
                <input
                  id="party-display-name"
                  type="text"
                  maxLength={24}
                  value={displayName}
                  onChange={(e) => onDisplayNameChange(e.target.value)}
                  placeholder="Alex"
                  className="h-10 w-full rounded-lg border border-white/[0.08] bg-[#13131a] px-3.5 text-[16px] text-[#FCFCFC] placeholder-[#5c5c68] transition-colors focus:border-white/30 focus:outline-none sm:text-[13.5px]"
                />
              </div>

              {lobbyTab === 'start' ? (
                <div className="flex flex-col gap-5">
                  <div>
                    <label
                      htmlFor="party-room-name-draft"
                      className="mb-1.5 block text-[12px] font-medium text-[#a5a5b0]"
                    >
                      Room name <span className="font-normal text-[#686872]">(optional)</span>
                    </label>
                    <input
                      id="party-room-name-draft"
                      type="text"
                      maxLength={40}
                      value={roomNameDraft}
                      onChange={(e) => setRoomNameDraft(e.target.value)}
                      placeholder="Late night mix"
                      className="h-10 w-full rounded-lg border border-white/[0.08] bg-[#13131a] px-3.5 text-[16px] text-[#FCFCFC] placeholder-[#5c5c68] transition-colors focus:border-white/30 focus:outline-none sm:text-[13.5px]"
                    />
                  </div>

                  <div>
                    <p className="mb-1.5 text-[12px] font-medium text-[#a5a5b0]">Start from</p>
                    <div
                      role="tablist"
                      aria-label="Party starting source"
                      className="grid grid-cols-3 gap-1 rounded-lg bg-[#13131a] p-1"
                    >
                      {(
                        [
                          { id: 'current', label: 'Current' },
                          { id: 'playlist', label: 'Playlist' },
                          { id: 'link', label: 'Link' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          role="tab"
                          aria-selected={lobbySourceMode === opt.id}
                          onClick={() => setLobbySourceMode(opt.id)}
                          className={`h-8 rounded-md px-2 text-[12px] font-medium transition-colors whitespace-nowrap ${
                            lobbySourceMode === opt.id
                              ? 'bg-[#22222e] text-[#FCFCFC]'
                              : 'text-[#888894] hover:text-[#FCFCFC]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {lobbySourceMode === 'current' && currentTrack && (
                      <p className="mt-2 truncate text-[12px] text-[#7c7c88]">
                        {formatDisplayTitle(currentTrack.title, currentTrack.artist)}
                      </p>
                    )}

                    {lobbySourceMode === 'playlist' && (
                      <div className="mt-2.5">
                        {nonEmptyPlaylists.length === 0 ? (
                          <p className="text-[12px] text-[#7c7c88]">
                            No saved playlists with tracks yet.
                          </p>
                        ) : (
                          <select
                            aria-label="Choose a Vesper playlist for the party"
                            value={effectiveLobbyPlaylistId}
                            onChange={(e) => setLobbyPlaylistId(e.target.value)}
                            className="h-10 w-full rounded-lg border border-white/[0.08] bg-[#13131a] px-3 text-[16px] text-[#FCFCFC] focus:border-white/30 focus:outline-none sm:text-[13px]"
                          >
                            {nonEmptyPlaylists.map((pl) => (
                              <option key={pl.id} value={pl.id}>
                                {pl.name} ({pl.trackIds.length})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    )}

                    {lobbySourceMode === 'link' && (
                      <input
                        type="url"
                        aria-label="Vesper or Spotify playlist link"
                        value={lobbyPlaylistUrl}
                        onChange={(e) => setLobbyPlaylistUrl(e.target.value)}
                        placeholder="Paste Vesper or Spotify playlist link"
                        className="mt-2.5 h-10 w-full rounded-lg border border-white/[0.08] bg-[#13131a] px-3.5 text-[16px] text-[#FCFCFC] placeholder-[#5c5c68] focus:border-white/30 focus:outline-none sm:text-[12.5px]"
                      />
                    )}
                  </div>

                  <div className="flex items-center justify-between border-t border-white/[0.06] pt-4">
                    <div>
                      <p className="text-[13px] font-medium text-[#e6e6ee]">Host-only controls</p>
                      <p className="text-[11.5px] text-[#7c7c88]">Only you can pause, skip, or reorder</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={hostOnlyDraft}
                      aria-label="Host-only controls"
                      onClick={() => setHostOnlyDraft((prev) => !prev)}
                      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                        hostOnlyDraft ? 'bg-[#D01840]' : 'bg-white/[0.14]'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-4 w-4 rounded-full bg-[#FCFCFC] transition-transform ${
                          hostOnlyDraft ? 'left-4.5' : 'left-0.5'
                        }`}
                      />
                    </button>
                  </div>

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
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#D01840] text-[13.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e1204b] disabled:opacity-50"
                  >
                    {(lobbyCreating || status === 'connecting') && (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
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
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const cleaned = normalizeRoomCode(joinCode);
                    if (cleaned.length >= 4) onJoinParty(cleaned);
                  }}
                  className="flex flex-col gap-5"
                >
                  <div>
                    <label
                      htmlFor="party-join-code"
                      className="mb-1.5 block text-[12px] font-medium text-[#a5a5b0]"
                    >
                      Party code
                    </label>
                    <input
                      id="party-join-code"
                      type="text"
                      value={joinCode}
                      onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
                      placeholder="K7M9P2"
                      maxLength={8}
                      autoFocus
                      className="h-11 w-full rounded-lg border border-white/[0.08] bg-[#13131a] px-3.5 font-mono text-[16px] tracking-[0.2em] text-[#FCFCFC] uppercase placeholder-[#5c5c68] transition-colors focus:border-white/30 focus:outline-none sm:text-[15px]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={normalizeRoomCode(joinCode).length < 4 || status === 'connecting'}
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#D01840] text-[13.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e1204b] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {status === 'connecting' && (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    )}
                    <span>{status === 'connecting' ? 'Joining...' : 'Join Party'}</span>
                  </button>
                </form>
              )}
            </div>
          </div>
        ) : (
          /* Active room view */
          <div className="flex min-h-0 flex-1 flex-col">
            {/* Listeners strip (clean unboxed row) */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-white/[0.06] px-5 py-2.5">
              {room.members.map((m) => {
                const canManageMember = isHost && m.id !== selfId && (onTransferHost || onKickMember);
                const isMenuOpen = memberMenuId === m.id;
                return (
                  <div key={m.id} className="relative">
                    <div className="inline-flex items-center gap-1.5 text-[12px] text-[#d5d5de]">
                      <span
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9.5px] font-bold text-[#070709]"
                        style={{ backgroundColor: m.color }}
                      >
                        {m.name.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="max-w-[100px] truncate">
                        {m.name}
                        {m.id === selfId ? ' (you)' : ''}
                      </span>
                      {m.isHost && (
                        <span className="text-[10.5px] text-[#7c7c88]">host</span>
                      )}
                      {canManageMember && (
                        <button
                          type="button"
                          onClick={() => setMemberMenuId(isMenuOpen ? null : m.id)}
                          aria-label={`Manage ${m.name}`}
                          className="flex h-4 w-4 items-center justify-center rounded text-[#787886] hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                        >
                          <ChevronDown className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    {canManageMember && isMenuOpen && (
                      <div className="absolute top-full left-0 z-30 mt-1 w-36 rounded-lg border border-white/[0.09] bg-[#14141c] p-1 shadow-xl">
                        {onTransferHost && (
                          <button
                            type="button"
                            onClick={() => {
                              onTransferHost(m.id);
                              setMemberMenuId(null);
                            }}
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12px] text-[#e6e6ee] hover:bg-white/[0.07]"
                          >
                            <UserCheck className="h-3.5 w-3.5 text-[#9898a2]" aria-hidden="true" />
                            Make host
                          </button>
                        )}
                        {onKickMember && (
                          <button
                            type="button"
                            onClick={() => {
                              onKickMember(m.id);
                              setMemberMenuId(null);
                            }}
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[12px] text-[#ff9bb0] hover:bg-[#D01840]/20"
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

            {/* Now Playing */}
            <div className="border-b border-white/[0.06] px-5 py-4">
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
                      sizeClass="h-12 w-12 shrink-0"
                      roundedClass="rounded-lg"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-semibold text-[#FCFCFC]">
                        {formatDisplayTitle(room.currentTrack.title, room.currentTrack.artist)}
                      </p>
                      <p className="truncate text-[12px] text-[#8e8e98]">
                        {formatDisplayArtist(room.currentTrack.artist)}
                        {room.currentTrack.addedBy ? ` · ${room.currentTrack.addedBy}` : ''}
                      </p>
                    </div>
                  </div>

                  {/* Progress */}
                  <div className="mt-3 flex items-center gap-2.5 text-[11px] text-[#7c7c88] tabular-nums">
                    <span>{formatTime(livePosSec)}</span>
                    <div className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className="h-full rounded-full bg-[#D01840] transition-[width] duration-300"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                    <span>{formatTime(trackDuration)}</span>
                  </div>

                  {/* Transport */}
                  <div className="mt-3 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={onPrevTrack}
                        disabled={!canControl || !onPrevTrack}
                        aria-label="Party previous track"
                        title={canControl ? 'Previous track' : 'Host-only mode enabled'}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-[#c5c5d0] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC] disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        <SkipBack className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={onTogglePlayPause}
                        disabled={!canControl || !onTogglePlayPause}
                        aria-label={room.isPlaying ? 'Pause party playback' : 'Play party playback'}
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FCFCFC] text-[#070709] transition-colors hover:bg-[#e8e8ee] disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        {room.isPlaying ? (
                          <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                        ) : (
                          <Play className="h-4 w-4 fill-current pl-0.5" aria-hidden="true" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={onNextTrack}
                        disabled={!canControl || !onNextTrack || room.queue.length === 0}
                        aria-label="Party next track"
                        title={room.queue.length === 0 ? 'Queue is empty' : 'Next track'}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-[#c5c5d0] transition-colors hover:bg-white/[0.07] hover:text-[#FCFCFC] disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        <SkipForward className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    {onVoteSkip && (
                      <button
                        type="button"
                        onClick={onVoteSkip}
                        aria-pressed={hasVotedSkip}
                        className={`inline-flex h-7 items-center rounded-md px-2.5 text-[11.5px] font-medium tabular-nums transition-colors whitespace-nowrap ${
                          hasVotedSkip
                            ? 'bg-[#D01840]/20 text-[#ff9bb0]'
                            : 'text-[#8e8e98] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
                        }`}
                      >
                        Vote skip · {skipVoteCount}/{skipThreshold}
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between gap-3 py-1">
                  <p className="text-[12.5px] text-[#8e8e98]">Nothing playing yet.</p>
                  {currentTrack && currentTrack.source !== 'local' && (
                    <button
                      type="button"
                      onClick={onShareCurrentTrack}
                      className="shrink-0 rounded-lg bg-[#D01840] px-3 py-1.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#e1204b] whitespace-nowrap"
                    >
                      Play current track
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Tabs */}
            <div className="flex border-b border-white/[0.06] px-5">
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className={`relative mr-6 py-2.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                  activeTab === 'chat' ? 'text-[#FCFCFC]' : 'text-[#8e8e98] hover:text-[#d5d5de]'
                }`}
              >
                Chat
                {activeTab === 'chat' && (
                  <span className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#D01840]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('queue')}
                className={`relative py-2.5 text-[12.5px] font-medium tabular-nums transition-colors whitespace-nowrap ${
                  activeTab === 'queue' ? 'text-[#FCFCFC]' : 'text-[#8e8e98] hover:text-[#d5d5de]'
                }`}
              >
                Queue <span className="ml-1 text-[#787886]">{room.queue.length}</span>
                {activeTab === 'queue' && (
                  <span className="absolute right-0 bottom-0 left-0 h-[2px] bg-[#D01840]" />
                )}
              </button>
            </div>

            {activeTab === 'chat' ? (
              <>
                <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
                  {room.messages.map((m) =>
                    m.system ? (
                      <p key={m.id} className="text-center text-[11px] text-[#787886]">
                        {m.text}
                      </p>
                    ) : (
                      <div key={m.id} className="flex flex-col gap-0.5">
                        <div className="flex items-baseline gap-2">
                          <span
                            className="text-[12px] font-semibold"
                            style={{ color: m.memberColor }}
                          >
                            {m.memberName}
                          </span>
                          <span className="text-[10.5px] text-[#666672] tabular-nums">
                            {new Date(m.timestamp).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <p className="break-words text-[13px] leading-relaxed text-[#e8e8f0]">
                          {m.text}
                        </p>
                      </div>
                    )
                  )}
                  <div ref={chatEndRef} />
                </div>

                <form
                  onSubmit={handleChatSubmit}
                  className="flex items-center gap-2 border-t border-white/[0.06] bg-[#0a0a0f] px-4 py-3"
                >
                  <input
                    type="text"
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    maxLength={240}
                    placeholder="Write a message..."
                    className="h-9 min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#13131a] px-3 text-[16px] text-[#FCFCFC] placeholder-[#5c5c68] focus:border-white/30 focus:outline-none sm:text-[13px]"
                  />
                  <button
                    type="submit"
                    disabled={!chatText.trim()}
                    aria-label="Send message"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#D01840] text-[#FCFCFC] transition-colors hover:bg-[#e1204b] disabled:opacity-35"
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                  </button>
                </form>
              </>
            ) : (
              <div className="flex flex-1 flex-col overflow-y-auto px-4 py-3.5">
                {/* Search */}
                {onSearchTracks && onQueueTrack && (
                  <div className="mb-2.5">
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#787886]"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={queueSearchQuery}
                        onChange={(e) => setQueueSearchQuery(e.target.value)}
                        placeholder="Search to add a song..."
                        aria-label="Search tracks to add to party queue"
                        className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#13131a] pr-8 pl-8.5 text-[16px] text-[#FCFCFC] placeholder-[#5c5c68] focus:border-white/30 focus:outline-none sm:text-[12.5px]"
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
                            className="absolute top-1/2 right-2.5 -translate-y-1/2 text-[#787886] hover:text-[#FCFCFC]"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )
                      )}
                    </div>

                    {queueSearchResults.length > 0 && (
                      <div className="mt-1.5 max-h-48 space-y-0.5 overflow-y-auto border-b border-white/[0.06] pb-2">
                        {queueSearchResults.map((track) => (
                          <div
                            key={track.id}
                            className="flex items-center justify-between gap-2 rounded-lg p-1.5 transition-colors hover:bg-white/[0.05]"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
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
                                <p className="truncate text-[11px] text-[#7c7c88] tabular-nums">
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
                              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-[#ff9bb0] transition-colors hover:bg-[#D01840] hover:text-[#FCFCFC]"
                            >
                              <Plus className="h-3 w-3" aria-hidden="true" />
                              Add
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Compact action links */}
                <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1">
                  <div className="flex items-center gap-3">
                    {currentTrack &&
                      currentTrack.source !== 'local' &&
                      currentTrack.id !== room.currentTrack?.id && (
                        <button
                          type="button"
                          onClick={onShareCurrentTrack}
                          className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#ff9bb0] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                          Add current
                        </button>
                      )}

                    {onLoadPlaylistToParty && (
                      <button
                        type="button"
                        aria-expanded={queueSourceOpen}
                        onClick={() => setQueueSourceOpen((prev) => !prev)}
                        className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#9898a2] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
                      >
                        <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        Playlist or link
                      </button>
                    )}
                  </div>

                  {room.queue.length > 0 && (onSaveQueueAsPlaylist || (canControl && onQueueClear)) && (
                    <div className="flex items-center gap-3">
                      {onSaveQueueAsPlaylist && (
                        <button
                          type="button"
                          onClick={onSaveQueueAsPlaylist}
                          className="text-[11.5px] text-[#9898a2] transition-colors hover:text-[#FCFCFC] whitespace-nowrap"
                        >
                          Save
                        </button>
                      )}
                      {canControl && onQueueClear && (
                        <button
                          type="button"
                          onClick={onQueueClear}
                          className="text-[11.5px] text-[#9898a2] transition-colors hover:text-[#F06078] whitespace-nowrap"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Inline playlist / link importer */}
                {onLoadPlaylistToParty && queueSourceOpen && (
                  <div className="mb-3 space-y-2.5 border-y border-white/[0.06] px-1 py-3">
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#13131a] p-1">
                      <button
                        type="button"
                        onClick={() => {
                          setQueueSourceMode('playlist');
                          setQueuePlaylistFeedback(null);
                        }}
                        className={`h-7 rounded-md text-[11.5px] font-medium transition-colors ${
                          queueSourceMode === 'playlist'
                            ? 'bg-[#22222e] text-[#FCFCFC]'
                            : 'text-[#888894] hover:text-[#FCFCFC]'
                        }`}
                      >
                        Your playlist
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQueueSourceMode('link');
                          setQueuePlaylistFeedback(null);
                        }}
                        className={`h-7 rounded-md text-[11.5px] font-medium transition-colors ${
                          queueSourceMode === 'link'
                            ? 'bg-[#22222e] text-[#FCFCFC]'
                            : 'text-[#888894] hover:text-[#FCFCFC]'
                        }`}
                      >
                        Link
                      </button>
                    </div>

                    {queueSourceMode === 'playlist' ? (
                      nonEmptyPlaylists.length === 0 ? (
                        <p className="text-[11.5px] text-[#7c7c88]">
                          No playlists with tracks yet.
                        </p>
                      ) : (
                        <select
                          aria-label="Select one of your playlists"
                          value={effectiveQueuePlaylistId}
                          onChange={(e) => setQueuePlaylistId(e.target.value)}
                          className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#13131a] px-2.5 text-[16px] text-[#FCFCFC] focus:border-[#F06078]/60 focus:outline-none sm:text-[12px]"
                        >
                          {nonEmptyPlaylists.map((pl) => (
                            <option key={pl.id} value={pl.id}>
                              {pl.name} ({pl.trackIds.length})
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
                        placeholder="Paste Vesper or Spotify playlist URL"
                        className="h-9 w-full rounded-lg border border-white/[0.08] bg-[#13131a] px-2.5 text-[16px] text-[#FCFCFC] placeholder-[#5c5c68] focus:border-[#F06078]/60 focus:outline-none sm:text-[12px]"
                      />
                    )}

                    {queuePlaylistFeedback && (
                      <p
                        className={`text-[11.5px] ${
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
                        className="flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1a1a24] px-2.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#252532] disabled:opacity-45"
                      >
                        {queueLoadingPlaylist && (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        )}
                        <span>Add to queue</span>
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
                          className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg bg-[#D01840] px-3 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#e1204b] disabled:opacity-45"
                        >
                          <span>Play now</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {room.queue.length === 0 ? (
                  <p className="py-10 text-center text-[12.5px] text-[#787886]">
                    Queue is empty.
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {room.queue.map((pt, idx) => {
                      const votes = pt.votes ?? 0;
                      const userVoted = Boolean(selfId && pt.votedBy?.includes(selfId));
                      return (
                        <div
                          key={`${pt.id}-${idx}`}
                          className="group flex items-center gap-2 rounded-lg p-1.5 transition-colors hover:bg-white/[0.04]"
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
                              <p className="truncate text-[11px] text-[#7c7c88] tabular-nums">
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
                                title="Vote up"
                                className={`inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium tabular-nums transition-opacity ${
                                  userVoted
                                    ? 'bg-[#D01840]/20 text-[#ff9bb0] opacity-100'
                                    : votes > 0
                                    ? 'text-[#9898a2] opacity-100 hover:bg-white/[0.07] hover:text-[#FCFCFC]'
                                    : 'text-[#787886] opacity-85 md:opacity-0 md:group-hover:opacity-100 focus-within:opacity-100 focus:opacity-100 hover:bg-white/[0.07] hover:text-[#FCFCFC]'
                                }`}
                              >
                                <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                                {votes > 0 && <span>{votes}</span>}
                              </button>
                            )}

                            {canControl && onQueueMove && (
                              <div className="flex items-center opacity-85 transition-opacity md:opacity-0 md:group-hover:opacity-100 focus-within:opacity-100">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => onQueueMove(idx, idx - 1)}
                                  aria-label={`Move ${pt.title} up`}
                                  className="flex h-7 w-6 items-center justify-center rounded-md text-[#787886] hover:bg-white/[0.07] hover:text-[#FCFCFC] disabled:opacity-25"
                                >
                                  <ArrowUp className="h-3 w-3" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === room.queue.length - 1}
                                  onClick={() => onQueueMove(idx, idx + 1)}
                                  aria-label={`Move ${pt.title} down`}
                                  className="flex h-7 w-6 items-center justify-center rounded-md text-[#787886] hover:bg-white/[0.07] hover:text-[#FCFCFC] disabled:opacity-25"
                                >
                                  <ArrowDown className="h-3 w-3" aria-hidden="true" />
                                </button>
                              </div>
                            )}

                            {canControl && (
                              <button
                                type="button"
                                onClick={() => onRemoveQueueItem(idx)}
                                aria-label={`Remove ${pt.title} from party queue`}
                                className="flex h-7 w-7 items-center justify-center rounded-md text-[#787886] opacity-85 transition-opacity md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 hover:bg-white/[0.07] hover:text-[#F06078]"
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

                {/* Played earlier */}
                {historyList.length > 0 && (
                  <div className="mt-4 border-t border-white/[0.06] pt-3">
                    <button
                      type="button"
                      onClick={() => setHistoryOpen((prev) => !prev)}
                      className="flex w-full items-center justify-between px-1 py-1 text-[12px] font-medium text-[#8e8e98] hover:text-[#FCFCFC]"
                    >
                      <span className="inline-flex items-center gap-1.5 tabular-nums">
                        <History className="h-3.5 w-3.5" aria-hidden="true" />
                        Played earlier · {historyList.length}
                      </span>
                      {historyOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>

                    {historyOpen && (
                      <div className="mt-1.5 space-y-0.5">
                        {[...historyList].reverse().map((ht, idx) => (
                          <div
                            key={`${ht.id}-hist-${idx}`}
                            className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1.5 hover:bg-white/[0.04]"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[12px] text-[#d5d5de]">
                                {formatDisplayTitle(ht.title, ht.artist)}
                              </p>
                              <p className="truncate text-[11px] text-[#787886]">
                                {formatDisplayArtist(ht.artist)}
                              </p>
                            </div>
                            {canControl && onQueueTrack && (
                              <button
                                type="button"
                                onClick={() => partyClient.sendSetTrack(ht, 0, true)}
                                className="shrink-0 rounded-md px-2 py-1 text-[11px] font-medium text-[#a5a5b0] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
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
