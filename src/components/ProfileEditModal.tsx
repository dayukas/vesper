import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  ImagePlus,
  Link2,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { CloudUserInfo } from '../utils/cloudSync';
import {
  AVATAR_PRESETS,
  formatUserHandle,
  getAvatarPreset,
  isValidLocalAvatarDataUrl,
  resizeImageFileToDataUrl,
  sanitizeAvatarChoice,
  toAvatarPresetUrl,
  validateDisplayName,
  validateUsername,
} from '../utils/userProfile';
import { UserAvatar } from './UserAvatar';

type AvatarTab = 'upload' | 'presets' | 'link';

interface ProfileEditModalProps {
  user: CloudUserInfo;
  googlePhotoUrl?: string;
  localPhotoDataUrl?: string | null;
  onSave: (updates: {
    displayName: string;
    username: string;
    photoUrl: string;
    /** When undefined, leave device-local photo unchanged; null clears it; string saves it locally. */
    localPhotoDataUrl?: string | null;
  }) => Promise<void>;
  onClose: () => void;
}

export function ProfileEditModal({
  user,
  googlePhotoUrl,
  localPhotoDataUrl = null,
  onSave,
  onClose,
}: ProfileEditModalProps) {
  const initialLocal =
    localPhotoDataUrl && isValidLocalAvatarDataUrl(localPhotoDataUrl)
      ? localPhotoDataUrl
      : isValidLocalAvatarDataUrl(user.photoUrl)
      ? user.photoUrl || null
      : null;

  const initialCloudPhoto = sanitizeAvatarChoice(user.photoUrl);

  const [displayName, setDisplayName] = useState(user.displayName || '');
  const [username, setUsername] = useState(user.username || '');
  const [cloudPhotoUrl, setCloudPhotoUrl] = useState(initialCloudPhoto);
  const [draftLocalPhoto, setDraftLocalPhoto] = useState<string | null>(initialLocal);
  const [localPhotoDirty, setLocalPhotoDirty] = useState(false);
  const [customUrlInput, setCustomUrlInput] = useState(
    initialCloudPhoto.startsWith('https://') ? initialCloudPhoto : ''
  );
  const [activeTab, setActiveTab] = useState<AvatarTab>(() =>
    initialLocal ? 'upload' : initialCloudPhoto.startsWith('avatar:') ? 'presets' : 'upload'
  );
  const [draggingFile, setDraggingFile] = useState(false);
  const [processingImage, setProcessingImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const previewPhotoUrl = draftLocalPhoto || cloudPhotoUrl;
  const activePreset = getAvatarPreset(previewPhotoUrl);
  const bannerStyle = activePreset
    ? {
        backgroundImage: `linear-gradient(125deg, ${activePreset.from} 0%, ${activePreset.via} 56%, ${activePreset.to} 100%)`,
      }
    : {
        backgroundImage:
          'linear-gradient(125deg, #1b0f16 0%, #5e1129 55%, #b8143a 100%)',
      };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !processingImage) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, processingImage, saving]);

  const handleLocalFile = async (file: File | null | undefined) => {
    if (!file) return;
    setProcessingImage(true);
    setError(null);
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, { size: 256, quality: 0.86 });
      setDraftLocalPhoto(dataUrl);
      setLocalPhotoDirty(true);
      setActiveTab('upload');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load that image file.');
    } finally {
      setProcessingImage(false);
    }
  };

  const handleRemoveLocalPhoto = () => {
    setDraftLocalPhoto(null);
    setLocalPhotoDirty(true);
    setError(null);
  };

  const handleApplyCustomUrl = () => {
    const trimmed = customUrlInput.trim();
    if (!trimmed) {
      setCloudPhotoUrl('');
      setDraftLocalPhoto(null);
      setLocalPhotoDirty(true);
      setError(null);
      return;
    }
    const sanitized = sanitizeAvatarChoice(trimmed);
    if (!sanitized || !sanitized.startsWith('https://')) {
      setError('Enter a valid HTTPS image URL, upload a local photo, or pick a preset.');
      return;
    }
    setCloudPhotoUrl(sanitized);
    setDraftLocalPhoto(null);
    setLocalPhotoDirty(true);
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

    let nextCloudPhoto = sanitizeAvatarChoice(cloudPhotoUrl);
    if (activeTab === 'link' && !draftLocalPhoto && customUrlInput.trim()) {
      const sanitizedLink = sanitizeAvatarChoice(customUrlInput.trim());
      if (!sanitizedLink || !sanitizedLink.startsWith('https://')) {
        setError('Enter a valid HTTPS image URL or switch to Upload / Presets.');
        return;
      }
      nextCloudPhoto = sanitizedLink;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({
        displayName: nameCheck.cleaned,
        username: usernameCheck.normalized,
        photoUrl: nextCloudPhoto,
        ...(localPhotoDirty ? { localPhotoDataUrl: draftLocalPhoto } : {}),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  };

  const liveHandle = formatUserHandle({
    username,
    displayName: displayName || user.displayName,
  });

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/78 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-edit-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving && !processingImage) onClose();
      }}
    >
      <div className="w-full max-w-[492px] overflow-hidden rounded-2xl border border-white/[0.11] bg-[#0e0e13] shadow-[0_28px_80px_-20px_rgba(0,0,0,0.9)]">
        {/* Hidden file picker */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            void handleLocalFile(file);
          }}
        />

        {/* Gradient Header Banner */}
        <div className="relative h-28 w-full overflow-hidden" style={bannerStyle}>
          <div
            className="absolute inset-0 bg-gradient-to-t from-[#0e0e13] via-[#0e0e13]/30 to-transparent"
            aria-hidden="true"
          />
          <div className="relative flex items-center justify-between px-5 pt-4">
            <div>
              <h2
                id="profile-edit-title"
                className="font-display text-[17px] font-bold tracking-tight text-[#FCFCFC] drop-shadow-sm"
              >
                Edit Profile
              </h2>
              <p className="text-[11.5px] font-medium text-white/75">
                Customize how you appear on Vesper
              </p>
            </div>
            <button
              type="button"
              disabled={saving || processingImage}
              onClick={onClose}
              aria-label="Close profile editor"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/35 text-white/85 backdrop-blur-sm transition-colors hover:bg-black/55 hover:text-[#FCFCFC]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="px-5 pb-5">
          {/* Overlapping Avatar + Live Preview Badge */}
          <div className="-mt-10 mb-5 flex items-end justify-between gap-4">
            <div className="flex min-w-0 items-end gap-3.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={processingImage || saving}
                aria-label="Upload a local profile photo"
                title="Change photo"
                className="group relative shrink-0 rounded-full ring-4 ring-[#0e0e13] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F06078]"
              >
                <UserAvatar
                  photoUrl={previewPhotoUrl}
                  displayName={displayName || user.displayName}
                  sizeClass="h-20 w-20"
                  textClass="text-[26px]"
                  iconClass="h-9 w-9"
                  className="ring-white/[0.18]"
                />
                <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/55 text-[#FCFCFC] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                  {processingImage ? (
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Camera className="h-5 w-5" aria-hidden="true" />
                  )}
                </span>
                <span className="absolute right-0 bottom-0 flex h-6.5 w-6.5 items-center justify-center rounded-full border-2 border-[#0e0e13] bg-[#D01840] text-[#FCFCFC] shadow-md transition-transform group-hover:scale-105">
                  <Camera className="h-3 w-3" aria-hidden="true" />
                </span>
              </button>

              <div className="min-w-0 pb-1">
                <p className="truncate font-display text-[17px] font-bold leading-tight text-[#FCFCFC]">
                  {displayName.trim() || 'Your Name'}
                </p>
                <p className="mt-0.5 truncate text-[12.5px] text-[#9b9baa]">
                  On Vesper · {liveHandle}
                </p>
              </div>
            </div>

            {draftLocalPhoto && (
              <span className="mb-1.5 shrink-0 rounded-md border border-white/[0.1] bg-white/[0.06] px-2 py-0.5 text-[10.5px] font-medium text-[#d4d4de]">
                Local photo
              </span>
            )}
          </div>

          {/* Display Name & Username */}
          <div className="mb-5 grid gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="profile-display-name"
                className="mb-1.5 block text-[12px] font-medium text-[#C4C4CE]"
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
                className="h-10 w-full rounded-xl border border-white/[0.1] bg-white/[0.035] px-3 text-[13.5px] text-[#FCFCFC] placeholder-[#6e6e7b] transition-colors focus:border-[#F06078]/70 focus:bg-white/[0.05] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="profile-username"
                className="mb-1.5 block text-[12px] font-medium text-[#C4C4CE]"
              >
                Username
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[13.5px] text-[#787886]">
                  @
                </span>
                <input
                  id="profile-username"
                  type="text"
                  maxLength={24}
                  value={username.replace(/^@+/, '')}
                  onChange={(e) => setUsername(e.target.value.toLowerCase())}
                  placeholder="your.name"
                  className="h-10 w-full rounded-xl border border-white/[0.1] bg-white/[0.035] pr-3 pl-7 text-[13.5px] text-[#FCFCFC] placeholder-[#6e6e7b] transition-colors focus:border-[#F06078]/70 focus:bg-white/[0.05] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Avatar Source Tabs */}
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div
                className="inline-flex rounded-lg bg-white/[0.05] p-0.5"
                role="tablist"
                aria-label="Profile picture source"
              >
                {(
                  [
                    { id: 'upload', label: 'Upload', icon: Upload },
                    { id: 'presets', label: 'Presets', icon: Sparkles },
                    { id: 'link', label: 'Link', icon: Link2 },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setActiveTab(tab.id);
                        setError(null);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
                        active
                          ? 'bg-white/[0.12] text-[#FCFCFC]'
                          : 'text-[#8e8e9d] hover:text-[#FCFCFC]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2.5">
                {googlePhotoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftLocalPhoto(null);
                      setLocalPhotoDirty(true);
                      setCloudPhotoUrl(googlePhotoUrl);
                      setCustomUrlInput(googlePhotoUrl);
                      setError(null);
                    }}
                    className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#F06078] transition-colors hover:text-[#FCFCFC]"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Google photo</span>
                  </button>
                )}
                {(draftLocalPhoto || cloudPhotoUrl) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftLocalPhoto(null);
                      setLocalPhotoDirty(true);
                      setCloudPhotoUrl('');
                      setCustomUrlInput('');
                      setError(null);
                    }}
                    className="text-[11.5px] font-medium text-[#9696a4] transition-colors hover:text-[#FCFCFC]"
                  >
                    Use initials
                  </button>
                )}
              </div>
            </div>

            {activeTab === 'upload' && (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDraggingFile(true);
                }}
                onDragLeave={() => setDraggingFile(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDraggingFile(false);
                  const file = e.dataTransfer.files?.[0];
                  void handleLocalFile(file);
                }}
                className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-5 text-center transition-colors ${
                  draggingFile
                    ? 'border-[#F06078] bg-[#F06078]/10'
                    : 'border-white/[0.14] bg-white/[0.02] hover:border-white/[0.24]'
                }`}
              >
                <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.07] text-[#F06078]">
                  {processingImage ? (
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  ) : (
                    <ImagePlus className="h-5 w-5" aria-hidden="true" />
                  )}
                </div>
                <p className="text-[13px] font-medium text-[#FCFCFC]">
                  {draftLocalPhoto
                    ? 'Local photo ready — drop another to replace'
                    : 'Drop an image here or choose from your computer'}
                </p>
                <p className="mt-0.5 text-[11.5px] text-[#8d8d9b]">
                  Saved on this device · 256×256 optimized (PNG, JPG, WebP)
                </p>
                <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={processingImage || saving}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-white/[0.1] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-white/[0.18]"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{draftLocalPhoto ? 'Replace photo' : 'Choose photo'}</span>
                  </button>
                  {draftLocalPhoto && (
                    <button
                      type="button"
                      disabled={processingImage || saving}
                      onClick={handleRemoveLocalPhoto}
                      className="inline-flex h-8.5 items-center gap-1.5 rounded-full border border-white/[0.1] px-3.5 text-[12px] font-medium text-[#b8b8c4] transition-colors hover:border-[#F85038]/50 hover:text-[#F88068]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'presets' && (
              <div className="grid grid-cols-5 gap-2">
                {AVATAR_PRESETS.map((preset) => {
                  const presetUrl = toAvatarPresetUrl(preset.id);
                  const selected = !draftLocalPhoto && cloudPhotoUrl === presetUrl;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setDraftLocalPhoto(null);
                        setLocalPhotoDirty(true);
                        setCloudPhotoUrl(presetUrl);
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
                      <span className="truncate text-[10.5px] text-[#9696a4]">
                        {preset.label}
                      </span>
                      {selected && (
                        <span className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#D01840] text-[#FCFCFC]">
                          <Check className="h-2.5 w-2.5 stroke-[3]" aria-hidden="true" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {activeTab === 'link' && (
              <div className="space-y-2.5">
                <label
                  htmlFor="profile-custom-url"
                  className="block text-[12px] font-medium text-[#B8B8C0]"
                >
                  HTTPS image URL (syncs across devices)
                </label>
                <div className="flex gap-2">
                  <input
                    id="profile-custom-url"
                    type="url"
                    value={customUrlInput}
                    onChange={(e) => setCustomUrlInput(e.target.value)}
                    placeholder="https://example.com/avatar.png"
                    className="h-9.5 min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-white/[0.035] px-3 text-[13px] text-[#FCFCFC] placeholder-[#70707c] focus:border-[#F06078]/70 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleApplyCustomUrl}
                    className="h-9.5 shrink-0 rounded-lg bg-white/[0.09] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.16]"
                  >
                    Apply
                  </button>
                </div>
                <p className="text-[11.5px] text-[#848493]">
                  Use a direct HTTPS link if you want the same picture on every device and shared playlist.
                </p>
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-xl border border-[#F85038]/30 bg-[#F85038]/10 px-3 py-2.5 text-[12.5px] text-[#F89682]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="mt-5 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={saving || processingImage}
              onClick={onClose}
              className="h-9.5 rounded-full bg-white/[0.07] px-4 text-[13px] font-medium text-[#D0D0D8] transition-colors hover:bg-white/[0.13] hover:text-[#FCFCFC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || processingImage}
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
