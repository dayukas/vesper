import { useEffect, useState } from 'react';
import { Check, Loader2, RotateCcw, X } from 'lucide-react';
import type { CloudUserInfo } from '../utils/cloudSync';
import {
  AVATAR_PRESETS,
  sanitizeAvatarChoice,
  toAvatarPresetUrl,
  validateDisplayName,
  validateUsername,
} from '../utils/userProfile';
import { UserAvatar } from './UserAvatar';

interface ProfileEditModalProps {
  user: CloudUserInfo;
  googlePhotoUrl?: string;
  onSave: (updates: {
    displayName: string;
    username: string;
    photoUrl: string;
  }) => Promise<void>;
  onClose: () => void;
}

export function ProfileEditModal({
  user,
  googlePhotoUrl,
  onSave,
  onClose,
}: ProfileEditModalProps) {
  const [displayName, setDisplayName] = useState(user.displayName || '');
  const [username, setUsername] = useState(user.username || '');
  const [photoUrl, setPhotoUrl] = useState(user.photoUrl || '');
  const [customUrlInput, setCustomUrlInput] = useState(
    user.photoUrl && user.photoUrl.startsWith('https://') ? user.photoUrl : ''
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, saving]);

  const handleApplyCustomUrl = () => {
    const trimmed = customUrlInput.trim();
    if (!trimmed) {
      setPhotoUrl('');
      setError(null);
      return;
    }
    const sanitized = sanitizeAvatarChoice(trimmed);
    if (!sanitized || !sanitized.startsWith('https://')) {
      setError('Enter a valid HTTPS image URL (or pick an icon preset below).');
      return;
    }
    setPhotoUrl(sanitized);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nameCheck = validateDisplayName(displayName);
    if (!nameCheck.valid) {
      setError(nameCheck.error || 'Display name is invalid.');
      return;
    }
    const usernameCheck = validateUsername(username);
    if (!usernameCheck.valid) {
      setError(usernameCheck.error || 'Username is invalid.');
      return;
    }
    const effectivePhoto = customUrlInput.trim() && !photoUrl.startsWith('avatar:')
      ? sanitizeAvatarChoice(customUrlInput.trim())
      : sanitizeAvatarChoice(photoUrl);

    if (customUrlInput.trim() && !photoUrl.startsWith('avatar:') && !effectivePhoto) {
      setError('Enter a valid HTTPS image URL or clear the custom URL field.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({
        displayName: nameCheck.cleaned,
        username: usernameCheck.normalized,
        photoUrl: effectivePhoto,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/72 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-edit-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="w-full max-w-[460px] overflow-hidden rounded-2xl border border-white/[0.1] bg-[#101015] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
          <h2 id="profile-edit-title" className="font-display text-[17px] font-bold text-[#FCFCFC]">
            Edit Profile
          </h2>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close profile editor"
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#9A9AA6] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-5">
          {/* Live Preview */}
          <div className="flex items-center gap-4">
            <UserAvatar
              photoUrl={photoUrl}
              displayName={displayName || user.displayName}
              sizeClass="h-16 w-16"
              textClass="text-[22px]"
              iconClass="h-7 w-7"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate font-display text-[16px] font-semibold text-[#FCFCFC]">
                {displayName.trim() || 'Your Name'}
              </p>
              <p className="truncate text-[13px] text-[#9696a4]">
                {username.trim()
                  ? `@${username.trim().replace(/^@+/, '').toLowerCase()}`
                  : 'Add a @username for Discord & shared playlists'}
              </p>
            </div>
          </div>

          {/* Display Name & Username */}
          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="profile-display-name"
                className="mb-1.5 block text-[12px] font-medium text-[#B8B8C0]"
              >
                Display name
              </label>
              <input
                id="profile-display-name"
                type="text"
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your name"
                className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#16161d] px-3 text-[13.5px] text-[#FCFCFC] placeholder-[#70707c] focus:border-[#F06078]/70 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="profile-username"
                className="mb-1.5 block text-[12px] font-medium text-[#B8B8C0]"
              >
                Username
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[13.5px] text-[#70707c]">
                  @
                </span>
                <input
                  id="profile-username"
                  type="text"
                  maxLength={24}
                  value={username.replace(/^@+/, '')}
                  onChange={(e) => setUsername(e.target.value.toLowerCase())}
                  placeholder="your.name"
                  className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#16161d] pr-3 pl-7 text-[13.5px] text-[#FCFCFC] placeholder-[#70707c] focus:border-[#F06078]/70 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Avatar Preset Picker */}
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[#B8B8C0]">Profile icon</span>
              <div className="flex items-center gap-3">
                {photoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoUrl('');
                      setCustomUrlInput('');
                      setError(null);
                    }}
                    className="text-[11.5px] font-medium text-[#9A9AA6] transition-colors hover:text-[#FCFCFC]"
                  >
                    Use initials
                  </button>
                )}
                {googlePhotoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoUrl(googlePhotoUrl);
                      setCustomUrlInput(googlePhotoUrl);
                      setError(null);
                    }}
                    className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#F06078] transition-colors hover:text-[#FCFCFC]"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Use Google photo</span>
                  </button>
                )}
              </div>
            </div>
            <div className="grid grid-cols-5 gap-2.5">
              {AVATAR_PRESETS.map((preset) => {
                const presetUrl = toAvatarPresetUrl(preset.id);
                const selected = photoUrl === presetUrl;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setPhotoUrl(presetUrl);
                      setCustomUrlInput('');
                      setError(null);
                    }}
                    title={preset.label}
                    aria-label={`Use ${preset.label} icon`}
                    aria-pressed={selected}
                    className={`relative flex flex-col items-center gap-1 rounded-xl p-1.5 transition-colors ${
                      selected
                        ? 'bg-white/[0.09] ring-1 ring-[#F06078]'
                        : 'hover:bg-white/[0.05]'
                    }`}
                  >
                    <UserAvatar
                      photoUrl={presetUrl}
                      displayName={preset.label}
                      sizeClass="h-10 w-10"
                      iconClass="h-4.5 w-4.5"
                    />
                    <span className="truncate text-[10.5px] text-[#9696a4]">{preset.label}</span>
                    {selected && (
                      <span className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC]">
                        <Check className="h-2.5 w-2.5 stroke-[3]" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom HTTPS Image URL */}
          <div>
            <label
              htmlFor="profile-custom-url"
              className="mb-1.5 block text-[12px] font-medium text-[#B8B8C0]"
            >
              Or custom HTTPS image URL
            </label>
            <div className="flex gap-2">
              <input
                id="profile-custom-url"
                type="url"
                value={customUrlInput}
                onChange={(e) => setCustomUrlInput(e.target.value)}
                placeholder="https://example.com/avatar.png"
                className="h-9.5 min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#16161d] px-3 text-[13px] text-[#FCFCFC] placeholder-[#70707c] focus:border-[#F06078]/70 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleApplyCustomUrl}
                className="h-9.5 shrink-0 rounded-lg bg-white/[0.08] px-3 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.14]"
              >
                Preview
              </button>
            </div>
          </div>

          {error && (
            <p className="rounded-lg bg-[#F85038]/12 px-3 py-2 text-[12.5px] text-[#F88068]">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="h-9.5 rounded-full bg-white/[0.07] px-4 text-[13px] font-medium text-[#D0D0D8] transition-colors hover:bg-white/[0.13] hover:text-[#FCFCFC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-9.5 items-center gap-2 rounded-full bg-[#D01840] px-5 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-55"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              <span>{saving ? 'Saving…' : 'Save Profile'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
