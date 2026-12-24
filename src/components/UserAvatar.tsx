import { memo, useEffect, useState } from 'react';
import {
  AudioWaveform,
  Disc3,
  Flame,
  Gem,
  Leaf,
  Moon,
  Sparkles,
  Sun,
  Waves,
  Zap,
} from 'lucide-react';
import {
  getAvatarPreset,
  getInitials,
  isValidLocalAvatarDataUrl,
  type AvatarPreset,
} from '../utils/userProfile';

interface UserAvatarProps {
  photoUrl?: string | null;
  displayName?: string | null;
  sizeClass?: string;
  textClass?: string;
  iconClass?: string;
  className?: string;
  alt?: string;
}

function renderPresetGlyph(glyph: AvatarPreset['glyph'], className: string) {
  switch (glyph) {
    case 'vinyl':
      return <Disc3 className={className} aria-hidden="true" />;
    case 'wave':
      return <AudioWaveform className={className} aria-hidden="true" />;
    case 'aurora':
      return <Waves className={className} aria-hidden="true" />;
    case 'prism':
      return <Gem className={className} aria-hidden="true" />;
    case 'ember':
      return <Flame className={className} aria-hidden="true" />;
    case 'midnight':
      return <Moon className={className} aria-hidden="true" />;
    case 'cobalt':
      return <Zap className={className} aria-hidden="true" />;
    case 'sage':
      return <Leaf className={className} aria-hidden="true" />;
    case 'gold':
      return <Sun className={className} aria-hidden="true" />;
    case 'obsidian':
    default:
      return <Sparkles className={className} aria-hidden="true" />;
  }
}

export const UserAvatar = memo(function UserAvatar({
  photoUrl,
  displayName,
  sizeClass = 'h-8 w-8',
  textClass = 'text-[11px]',
  iconClass = 'h-4 w-4',
  className = '',
  alt,
}: UserAvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [photoUrl]);

  const preset = getAvatarPreset(photoUrl);
  if (preset) {
    return (
      <span
        role="img"
        aria-label={alt || displayName || preset.label}
        style={{
          backgroundImage: `linear-gradient(135deg, ${preset.from} 0%, ${preset.via} 52%, ${preset.to} 100%)`,
          color: preset.accent,
        }}
        className={`inline-flex shrink-0 items-center justify-center rounded-full ring-1 ring-white/[0.12] ${sizeClass} ${className}`}
      >
        {renderPresetGlyph(preset.glyph, iconClass)}
      </span>
    );
  }

  const trimmed = typeof photoUrl === 'string' ? photoUrl.trim() : '';
  const isSafeImage = trimmed.startsWith('https://') || isValidLocalAvatarDataUrl(trimmed);
  if (isSafeImage && !failed) {
    return (
      <img
        src={trimmed}
        alt={alt || displayName || 'User avatar'}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`shrink-0 rounded-full object-cover ring-1 ring-white/[0.12] ${sizeClass} ${className}`}
      />
    );
  }

  return (
    <span
      role="img"
      aria-label={alt || displayName || 'User avatar'}
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-[#D01840] font-display font-bold text-[#FCFCFC] ring-1 ring-white/[0.12] ${sizeClass} ${textClass} ${className}`}
    >
      {getInitials(displayName)}
    </span>
  );
});
