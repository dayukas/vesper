import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Trash2,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import type { CloudUserInfo } from '../utils/cloudSync';
import {
  COLLAB_MAX_MEMBERS,
  buildCollabInviteUrl,
  extractCollabCodeFromInput,
  formatCollabExpiryLabel,
  isCollabInviteExpired,
  type CollabInviteDoc,
  type CollabMemberDoc,
  type CollabPlaylistDoc,
} from '../utils/collabPlaylist';
import { formatUserHandle } from '../utils/userProfile';
import { Artwork } from './Artwork';
import { UserAvatar } from './UserAvatar';

interface CollabManageModalProps {
  collab: CollabPlaylistDoc;
  members: CollabMemberDoc[];
  currentUser: CloudUserInfo;
  onToggleInvites: (enabled: boolean) => Promise<void>;
  onRegenerateInvite: () => Promise<void>;
  onRemoveMember: (memberUid: string) => Promise<void>;
  onLeave: () => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}

export function CollabManageModal({
  collab,
  members,
  currentUser,
  onToggleInvites,
  onRegenerateInvite,
  onRemoveMember,
  onLeave,
  onDelete,
  onClose,
}: CollabManageModalProps) {
  const [copied, setCopied] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isOwner = collab.ownerId === currentUser.uid;
  const inviteUrl = buildCollabInviteUrl(collab.inviteCode);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyAction) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, busyAction]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Could not copy link automatically. Select the URL manually.');
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(collab.inviteCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setError('Could not copy invite code automatically.');
    }
  };

  const runAction = async (key: string, fn: () => Promise<void>, closeAfter = false) => {
    setBusyAction(key);
    setError(null);
    try {
      await fn();
      if (closeAfter) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/72 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="collab-manage-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busyAction) onClose();
      }}
    >
      <div className="w-full max-w-[460px] overflow-hidden rounded-2xl border border-white/[0.1] bg-[#101015] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
          <div className="min-w-0">
            <h2 id="collab-manage-title" className="truncate font-display text-[17px] font-bold text-[#FCFCFC]">
              Collaborators
            </h2>
            <p className="truncate text-[12.5px] text-[#9696a4]">
              {collab.name} · {members.length}/{COLLAB_MAX_MEMBERS} members
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={onClose}
            aria-label="Close collaborators modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#9A9AA6] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {/* Invite Link Section */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[12.5px] font-medium text-[#D4D4DC]">Invite link</span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                    collab.invitesEnabled
                      ? 'border-[#70d69c]/30 bg-[#15211a] text-[#70d69c]'
                      : 'border-white/[0.1] bg-white/[0.05] text-[#9a9aaa]'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      collab.invitesEnabled ? 'bg-[#70d69c]' : 'bg-[#767686]'
                    }`}
                    aria-hidden="true"
                  />
                  {collab.invitesEnabled ? 'Active' : 'Paused'}
                </span>
              </div>
              {isOwner && (
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => void runAction('toggle', () => onToggleInvites(!collab.invitesEnabled))}
                  className="text-[12px] font-medium text-[#F06078] transition-colors hover:text-[#FCFCFC] disabled:opacity-50"
                >
                  {collab.invitesEnabled ? 'Pause invites' : 'Enable invites'}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={inviteUrl}
                aria-label="Collaborative playlist invite URL"
                onFocus={(e) => e.currentTarget.select()}
                className={`h-9.5 min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#16161d] px-3 font-mono text-[12px] text-[#D8D8E0] focus:outline-none ${
                  collab.invitesEnabled ? '' : 'opacity-45'
                }`}
              />
              <button
                type="button"
                disabled={!collab.invitesEnabled}
                onClick={() => void handleCopy()}
                className="inline-flex h-9.5 shrink-0 items-center gap-1.5 rounded-lg bg-[#D01840] px-3.5 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-40"
              >
                {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#888894]">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!collab.invitesEnabled}
                  onClick={() => void handleCopyCode()}
                  title="Copy invite code"
                  className="inline-flex items-center gap-1.5 rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[11.5px] font-medium text-[#D8D8E0] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC] disabled:opacity-40"
                >
                  <span>Code: {collab.inviteCode}</span>
                  {copiedCode ? (
                    <Check className="h-3 w-3 text-[#70d69c]" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3 w-3 text-[#9696a4]" aria-hidden="true" />
                  )}
                </button>
                <span className="text-[11.5px] text-[#888894]">
                  {collab.invitesEnabled ? 'Expires in 7 days' : 'New joins paused'}
                </span>
              </div>
              {isOwner && (
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => void runAction('regen', onRegenerateInvite)}
                  className="inline-flex shrink-0 items-center gap-1 font-medium text-[#B8B8C0] transition-colors hover:text-[#FCFCFC] disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${busyAction === 'regen' ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>Reset link</span>
                </button>
              )}
            </div>
          </div>

          {/* Members List */}
          <div className="space-y-2">
            <span className="block text-[12.5px] font-medium text-[#D4D4DC]">People with access</span>
            <div className="max-h-[220px] divide-y divide-white/[0.05] overflow-y-auto pr-1">
              {members.map((member) => {
                const isSelf = member.uid === currentUser.uid;
                const handle = formatUserHandle(member);
                const subtitle = member.username ? handle : member.role === 'owner' ? 'Owner' : 'Collaborator';
                return (
                  <div key={member.uid} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <UserAvatar
                        photoUrl={member.photoUrl}
                        displayName={member.displayName}
                        sizeClass="h-9 w-9"
                        textClass="text-[12px]"
                        iconClass="h-4 w-4"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-medium text-[#FCFCFC]">
                          {member.displayName}
                          {isSelf ? ' (You)' : ''}
                        </p>
                        <p className="truncate text-[12px] text-[#888894]">
                          {subtitle} · {member.role === 'owner' ? 'Owner' : 'Can edit'}
                        </p>
                      </div>
                    </div>
                    {isOwner && member.role === 'collaborator' && (
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => void runAction(`rm-${member.uid}`, () => onRemoveMember(member.uid))}
                        title={`Remove ${member.displayName}`}
                        aria-label={`Remove ${member.displayName}`}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#888894] transition-colors hover:bg-[#F85038]/15 hover:text-[#F85038] disabled:opacity-45"
                      >
                        <UserMinus className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-[#F85038]/25 bg-[#F85038]/12 px-3 py-2 text-[12.5px] text-[#ffb0a4]">
              {error}
            </p>
          )}

          {/* Footer */}
          <div className="flex items-center justify-between border-t border-white/[0.06] pt-3">
            {isOwner ? (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void runAction('delete', onDelete, true)}
                className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#F85038] transition-opacity hover:opacity-85 disabled:opacity-45"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{busyAction === 'delete' ? 'Deleting…' : 'Delete shared playlist'}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void runAction('leave', onLeave, true)}
                className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#F85038] transition-opacity hover:opacity-85 disabled:opacity-45"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{busyAction === 'leave' ? 'Leaving…' : 'Leave playlist'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-full bg-white/[0.08] px-4 text-[13px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.14]"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface CollabInviteJoinModalProps {
  loading: boolean;
  invite: CollabInviteDoc | null;
  error: string | null;
  user: CloudUserInfo | null;
  joining: boolean;
  onJoin: () => void;
  onSignIn: () => void;
  onClose: () => void;
}

export function CollabInviteJoinModal({
  loading,
  invite,
  error,
  user,
  joining,
  onJoin,
  onSignIn,
  onClose,
}: CollabInviteJoinModalProps) {
  const expired = invite ? isCollabInviteExpired(invite.expiresAt) : false;
  const disabled = invite ? !invite.enabled : false;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="collab-join-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !joining) onClose();
      }}
    >
      <div className="w-full max-w-[420px] overflow-hidden rounded-2xl border border-white/[0.1] bg-[#101015] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
          <div className="flex items-center gap-2">
            <Users className="h-4.5 w-4.5 text-[#F06078]" aria-hidden="true" />
            <h2 id="collab-join-title" className="font-display text-[16px] font-bold text-[#FCFCFC]">
              Collaborative Playlist
            </h2>
          </div>
          <button
            type="button"
            disabled={joining}
            onClick={onClose}
            aria-label="Close invite modal"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#9A9AA6] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#F06078]" aria-hidden="true" />
              <p className="mt-3 text-[13px] text-[#9696a4]">Loading playlist invite…</p>
            </div>
          ) : error || !invite ? (
            <div className="space-y-3 py-4 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-white/[0.06] text-[#9696a4]">
                <Link2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-[14px] font-medium text-[#FCFCFC]">Invite unavailable</p>
              <p className="text-[13px] text-[#9696a4]">
                {error || 'This collaborative playlist invite could not be found or has expired.'}
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-4">
                <Artwork
                  artwork={{
                    imageUrl: invite.artworkImageUrl || undefined,
                    palette: invite.artworkPalette,
                    motif: 'waves',
                    monogram: invite.artworkMonogram || invite.name.slice(0, 2).toUpperCase(),
                  }}
                  alt={invite.name}
                  sizeClass="h-16 w-16 shrink-0"
                  roundedClass="rounded-xl"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-[17px] font-bold text-[#FCFCFC]">
                    {invite.name}
                  </p>
                  <p className="mt-0.5 truncate text-[12.5px] text-[#9696a4]">
                    Hosted by {invite.ownerName} · {formatCollabExpiryLabel(invite.expiresAt)}
                  </p>
                  {invite.description && (
                    <p className="mt-1 line-clamp-2 text-[12.5px] text-[#B8B8C0]">
                      {invite.description}
                    </p>
                  )}
                </div>
              </div>

              {(expired || disabled) && (
                <p className="rounded-lg bg-[#F85038]/12 px-3 py-2 text-[12.5px] text-[#F88068]">
                  {expired
                    ? 'This invite link has expired. Ask the owner for a fresh link.'
                    : 'The owner has paused new joins for this playlist.'}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={joining}
                  onClick={onClose}
                  className="h-9.5 rounded-full bg-white/[0.07] px-4 text-[13px] font-medium text-[#D0D0D8] transition-colors hover:bg-white/[0.13]"
                >
                  Cancel
                </button>
                {!expired && !disabled && (
                  user ? (
                    <button
                      type="button"
                      disabled={joining}
                      onClick={onJoin}
                      className="inline-flex h-9.5 items-center gap-2 rounded-full bg-[#D01840] px-5 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-55"
                    >
                      {joining && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                      <span>{joining ? 'Joining…' : 'Join Playlist'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onSignIn}
                      className="inline-flex h-9.5 items-center gap-2 rounded-full bg-[#D01840] px-5 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
                    >
                      <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Sign in to Join</span>
                    </button>
                  )
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

interface CollabJoinByCodeModalProps {
  loading?: boolean;
  error?: string | null;
  onSubmitCode: (inviteCode: string) => void;
  onClose: () => void;
}

export function CollabJoinByCodeModal({
  loading = false,
  error = null,
  onSubmitCode,
  onClose,
}: CollabJoinByCodeModalProps) {
  const [input, setInput] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [loading, onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = extractCollabCodeFromInput(input);
    if (!code) {
      setLocalError('Paste a valid Vesper collaborative link or invite code.');
      return;
    }
    setLocalError(null);
    onSubmitCode(code);
  };

  const displayError = localError || error;

  return (
    <div
      className="fixed inset-0 z-[92] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="collab-code-join-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
    >
      <div className="w-full max-w-[420px] overflow-hidden rounded-2xl border border-white/[0.1] bg-[#101015] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
          <div className="flex items-center gap-2">
            <Users className="h-4.5 w-4.5 text-[#F06078]" aria-hidden="true" />
            <h2 id="collab-code-join-title" className="font-display text-[16px] font-bold text-[#FCFCFC]">
              Join shared playlist
            </h2>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label="Close join shared playlist modal"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#9A9AA6] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div>
            <label
              htmlFor="collab-join-code-input"
              className="mb-1.5 block text-[12.5px] font-medium text-[#D4D4DC]"
            >
              Invite link or code
            </label>
            <input
              id="collab-join-code-input"
              type="text"
              autoFocus
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (localError) setLocalError(null);
              }}
              placeholder="Paste invite link or 8-letter code (e.g., X7K9P2M4)"
              className="h-10.5 w-full rounded-lg border border-white/[0.1] bg-[#16161d] px-3 text-[13.5px] text-[#FCFCFC] placeholder-[#70707c] focus:border-[#F06078]/70 focus:outline-none"
            />
            <p className="mt-1.5 text-[11.5px] text-[#848494]">
              Collaborators can add songs together and listen across Desktop and Web.
            </p>
          </div>

          {displayError && (
            <p role="alert" className="rounded-lg bg-[#F85038]/12 px-3 py-2 text-[12.5px] text-[#F88068]">
              {displayError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={loading}
              onClick={onClose}
              className="h-9.5 rounded-full bg-white/[0.07] px-4 text-[13px] font-medium text-[#D0D0D8] transition-colors hover:bg-white/[0.13]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="inline-flex h-9.5 items-center gap-2 rounded-full bg-[#D01840] px-5 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-45"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              <span>{loading ? 'Looking up…' : 'Open Invite'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
