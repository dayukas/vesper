import type { MouseEvent } from 'react';
import { formatDisplayArtist } from '../utils/formatters';
import { parseArtistCreditParts } from '../utils/artistMatch';

interface ArtistLinksProps {
  artist: string;
  onOpenArtist?: (artistName: string) => void;
  className?: string;
  linkClassName?: string;
  separatorClassName?: string;
  stopPropagation?: boolean;
}

/**
 * Renders an artist credit string (e.g. "Stormy, Draganov", "Ricky Rich, ARAM Mafia")
 * with each individual artist rendered as an independent clickable button while keeping
 * separators and compound band names ("Earth, Wind & Fire") intact.
 */
export function ArtistLinks({
  artist,
  onOpenArtist,
  className = '',
  linkClassName = 'transition-colors hover:text-[#FCFCFC] hover:underline focus-visible:text-[#FCFCFC] focus-visible:underline focus-visible:outline-none',
  separatorClassName = '',
  stopPropagation = true,
}: ArtistLinksProps) {
  const display = formatDisplayArtist(artist);
  if (!display) return null;

  const parts = parseArtistCreditParts(artist);
  if (!onOpenArtist || parts.length === 0 || !parts.some((p) => p.clickable)) {
    return <span className={className}>{display}</span>;
  }

  const handleClick = (e: MouseEvent<HTMLButtonElement>, name: string) => {
    if (stopPropagation) e.stopPropagation();
    onOpenArtist(name);
  };

  return (
    <span className={className}>
      {parts.map((part, idx) => (
        <span key={`${part.name}-${idx}`} className="inline">
          {part.clickable ? (
            <button
              type="button"
              onClick={(e) => handleClick(e, part.name)}
              title={`Open artist: ${part.name}`}
              aria-label={`Open artist: ${part.name}`}
              className={`inline cursor-pointer text-left ${linkClassName}`}
            >
              {part.name}
            </button>
          ) : (
            <span>{part.name}</span>
          )}
          {part.separator && (
            <span className={separatorClassName}>{part.separator}</span>
          )}
        </span>
      ))}
    </span>
  );
}
