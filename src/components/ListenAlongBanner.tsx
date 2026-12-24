import { Check, Copy, Loader2, Play, Radio, RefreshCw, Square, X } from 'lucide-react';
import { useState } from 'react';
import type { Track } from '../types/music';
import { formatSyncTimestamp } from '../utils/desktopShell';
import { formatDisplayArtist, formatDisplayTitle } from '../utils/formatters';

export interface AutoplayBlockedState {
  track: Track;
  seekSec: number;
  listenAlong: boolean;
  startAtSec: number | null;
  label?: string;
}

interface ListenAlongBannerProps {
  /** Shown when a fresh browser tab blocks autoplay from a Discord link */
  autoplayBlocked: AutoplayBlockedState | null;
  onUnlockAutoplay: () => void;
  onDismissAutoplayBlocked: () => void;
  /** Shown when a legacy ?q= Discord link is silently resolving in the background */
  resolvingQuery: string | null;
  onDismissResolving: () => void;
  /** Shown when actively hosting a live Listen Along session */
  hostingSession: {
    sessionId: string;
    listenerCount: number;
    inviteUrl: string;
  } | null;
  onCopyHostLink: () => void;
  onStopHosting: () => void;
  /** Shown when actively following a host's live Listen Along session */
  followingSession: {
    hostName: string;
    isPlaying: boolean;
    positionSec: number;
    ended: boolean;
  } | null;
  onResyncFollowing: () => void;
  onLeaveFollowing: () => void;
}

export function ListenAlongBanner({
  autoplayBlocked,
  onUnlockAutoplay,
  onDismissAutoplayBlocked,
  resolvingQuery,
  onDismissResolving,
  hostingSession,
  onCopyHostLink,
  onStopHosting,
  followingSession,
  onResyncFollowing,
  onLeaveFollowing,
}: ListenAlongBannerProps) {
  const [copied, setCopied] = useState(false);

  if (!autoplayBlocked && !resolvingQuery && !hostingSession && !followingSession) {
    return null;
  }

  const handleCopy = () => {
    onCopyHostLink();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="pointer-events-none fixed right-4 bottom-24 left-4 z-40 flex flex-col items-center gap-2 sm:right-6 sm:bottom-[104px] sm:left-auto sm:items-end"
      aria-live="polite"
    >
      {/* 1. Browser autoplay unlock prompt (Discord Play Track / Listen Along) */}
      {autoplayBlocked && (
        <div
          role="alert"
          className="pointer-events-auto flex w-full max-w-[380px] items-center gap-3 rounded-xl border border-[#D01840]/40 bg-[#141418]/95 p-3 text-[#FCFCFC] shadow-[0_14px_40px_rgba(0,0,0,0.62)] backdrop-blur-xl"
        >
          <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-[#1d1d24]">
            {autoplayBlocked.track.artwork?.imageUrl ? (
              <img
                src={autoplayBlocked.track.artwork.imageUrl}
                alt=""
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-[#D01840]">
                <Radio className="h-5 w-5" aria-hidden="true" />
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-[#FCFCFC]">
              {formatDisplayTitle(autoplayBlocked.track.title)}
            </p>
            <p className="truncate text-[11.5px] text-[#a2a2ad]">
              {formatDisplayArtist(autoplayBlocked.track.artist)}
              {autoplayBlocked.listenAlong
                ? ` · Live${autoplayBlocked.seekSec > 0 ? ` ${formatSyncTimestamp(autoplayBlocked.seekSec)}` : ''}`
                : ' · Ready to play'}
            </p>
          </div>
          <button
            type="button"
            onClick={onUnlockAutoplay}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-[#D01840] px-3 text-[12px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e11d48]"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>{autoplayBlocked.listenAlong ? 'Listen' : 'Play'}</span>
          </button>
          <button
            type="button"
            onClick={onDismissAutoplayBlocked}
            aria-label="Dismiss playback prompt"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-[#8e8e98] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 2. Silent background lookup indicator for legacy ?q= Discord links */}
      {!autoplayBlocked && resolvingQuery && (
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-white/[0.09] bg-[#141418]/95 px-3.5 py-2 text-[12px] text-[#e6e6ee] shadow-[0_12px_32px_rgba(0,0,0,0.55)] backdrop-blur-xl">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D01840]" aria-hidden="true" />
          <span className="max-w-[240px] truncate">Opening “{resolvingQuery}”…</span>
          <button
            type="button"
            onClick={onDismissResolving}
            aria-label="Cancel opening track"
            className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[#8e8e98] hover:text-[#FCFCFC]"
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 3. Live Host pill */}
      {hostingSession && (
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-white/[0.09] bg-[#141418]/95 px-3 py-2 text-[12px] text-[#FCFCFC] shadow-[0_12px_32px_rgba(0,0,0,0.55)] backdrop-blur-xl">
          <span className="inline-flex h-2 w-2 rounded-full bg-[#D01840]" aria-hidden="true" />
          <span className="font-semibold">Live</span>
          <span className="font-mono text-[11px] tabular-nums text-[#a2a2ad]">
            {hostingSession.listenerCount} listening · {hostingSession.sessionId}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.05] px-2 text-[11px] font-medium text-[#e6e6ee] transition-colors hover:bg-white/[0.12]"
          >
            {copied ? (
              <Check className="h-3 w-3 text-[#4ade80]" aria-hidden="true" />
            ) : (
              <Copy className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={onStopHosting}
            title="Stop Listen Along session"
            aria-label="Stop Listen Along session"
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md bg-[#D01840]/18 px-2 text-[11px] font-semibold text-[#ff9bb0] transition-colors hover:bg-[#D01840] hover:text-[#FCFCFC]"
          >
            <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
            <span>Stop</span>
          </button>
        </div>
      )}

      {/* 4. Active Follower pill */}
      {followingSession && (
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-white/[0.09] bg-[#141418]/95 px-3 py-2 text-[12px] text-[#FCFCFC] shadow-[0_12px_32px_rgba(0,0,0,0.55)] backdrop-blur-xl">
          <span
            className={`inline-flex h-2 w-2 rounded-full ${
              followingSession.ended ? 'bg-[#71717a]' : 'bg-[#D01840]'
            }`}
            aria-hidden="true"
          />
          <span className="max-w-[170px] truncate font-medium">
            {followingSession.ended
              ? `${followingSession.hostName} ended the session`
              : `With ${followingSession.hostName}`}
          </span>
          {!followingSession.ended && (
            <span className="font-mono text-[11px] tabular-nums text-[#a2a2ad]">
              {followingSession.isPlaying ? formatSyncTimestamp(followingSession.positionSec) : 'Paused'}
            </span>
          )}
          {!followingSession.ended && (
            <button
              type="button"
              onClick={onResyncFollowing}
              title="Resync to host"
              aria-label="Resync to host"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-white/[0.1] bg-white/[0.05] text-[#e6e6ee] transition-colors hover:bg-white/[0.12]"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onLeaveFollowing}
            className="inline-flex h-6 cursor-pointer items-center rounded-md bg-white/[0.06] px-2 text-[11px] font-medium text-[#d4d4d8] transition-colors hover:bg-white/[0.14] hover:text-[#FCFCFC]"
          >
            {followingSession.ended ? 'Close' : 'Leave'}
          </button>
        </div>
      )}
    </div>
  );
}
