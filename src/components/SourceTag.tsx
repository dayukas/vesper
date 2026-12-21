import { Archive, Cloud, Disc, Disc3, ExternalLink, Globe, HardDrive, PlayCircle, Radio, Youtube } from 'lucide-react';
import type { AudioSourceType } from '../types/music';
import { getSourceLabel } from '../utils/formatters';

interface SourceTagProps {
  source: AudioSourceType;
  playable?: boolean;
  className?: string;
}

/**
 * Clean unboxed source indicator pairing an icon with a label (never hue-only, never pill-boxed).
 */
export function SourceTag({ source, playable = true, className = '' }: SourceTagProps) {
  const label = getSourceLabel(source, playable);

  if (!playable && source === 'imported') {
    return (
      <span
        title={label}
        className={`inline-flex max-w-full items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#B8B8C0]/75 ${className}`}
      >
        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#F85038]/85" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </span>
    );
  }

  switch (source) {
    case 'youtube':
      return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#F06078] ${className}`}>
          <Youtube className="h-3.5 w-3.5 text-[#F85038]" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'local':
      return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#B8B8C0] ${className}`}>
          <HardDrive className="h-3.5 w-3.5 text-[#FCFCFC]/80" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'audius':
      return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#F06078] ${className}`}>
          <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'hearthis':
      return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#B8B8C0] ${className}`}>
          <Cloud className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'jamendo':
      return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#FCFCFC]/90 ${className}`}>
          <Disc3 className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'openverse':
      return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#B8B8C0] ${className}`}>
          <Globe className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'ccmixter':
      return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#B8B8C0] ${className}`}>
          <Disc3 className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'archive':
      return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#B8B8C0] ${className}`}>
          <Archive className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'fma':
      return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#B8B8C0] ${className}`}>
          <Archive className="h-3.5 w-3.5 text-[#70d69c]" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'deezer':
      return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#B8B8C0] ${className}`}>
          <Disc className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'preview':
      return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#B8B8C0] ${className}`}>
          <PlayCircle className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'radio':
      return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#F85038] ${className}`}>
          <Radio className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
    case 'imported':
      return (
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-[#B8B8C0] ${className}`}>
          <ExternalLink className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
          <span>{label}</span>
        </span>
      );
  }
}
