import { useEffect, useState } from 'react';
import type { ArtworkVariant } from '../types/music';

interface ArtworkProps {
  artwork: ArtworkVariant;
  alt: string;
  sizeClass?: string;
  roundedClass?: string;
  className?: string;
}

/**
 * Resilient album/station cover component.
 * Renders generated raster artwork when available, falling back cleanly
 * to bespoke geometric obsidian SVG sleeves so no slot is ever broken.
 */
export function Artwork({
  artwork,
  alt,
  sizeClass = 'w-12 h-12',
  roundedClass = 'rounded-lg',
  className = '',
}: ArtworkProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [c1, c2, c3] = artwork.palette;

  useEffect(() => {
    setImgFailed(false);
  }, [artwork.imageUrl]);

  if (artwork.imageUrl && !imgFailed) {
    return (
      <div
        className={`relative shrink-0 overflow-hidden bg-[#16161a] ${sizeClass} ${roundedClass} ${className}`}
      >
        <img
          src={artwork.imageUrl}
          alt={alt}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative shrink-0 overflow-hidden ${sizeClass} ${roundedClass} ${className}`}
      style={{
        background: `linear-gradient(145deg, ${c1} 0%, ${c2} 62%, ${c1} 100%)`,
      }}
      role="img"
      aria-label={alt}
    >
      <svg
        viewBox="0 0 100 100"
        className="h-full w-full opacity-90"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        {artwork.motif === 'rings' && (
          <>
            <circle cx="50" cy="50" r="38" fill="none" stroke={c3} strokeOpacity="0.28" strokeWidth="1.2" />
            <circle cx="50" cy="50" r="28" fill="none" stroke={c3} strokeOpacity="0.45" strokeWidth="1.2" />
            <circle cx="50" cy="50" r="18" fill="none" stroke={c3} strokeOpacity="0.65" strokeWidth="1.4" />
            <circle cx="50" cy="50" r="5" fill={c3} fillOpacity="0.85" />
          </>
        )}
        {artwork.motif === 'waves' && (
          <>
            <path d="M-5 65 Q 25 38, 50 58 T 105 52" fill="none" stroke={c3} strokeOpacity="0.7" strokeWidth="1.8" />
            <path d="M-5 74 Q 25 48, 50 66 T 105 62" fill="none" stroke={c3} strokeOpacity="0.4" strokeWidth="1.5" />
            <path d="M-5 54 Q 28 28, 52 46 T 105 40" fill="none" stroke={c3} strokeOpacity="0.25" strokeWidth="1.2" />
          </>
        )}
        {artwork.motif === 'horizon' && (
          <>
            <rect x="0" y="58" width="100" height="42" fill={c1} fillOpacity="0.75" />
            <line x1="0" y1="58" x2="100" y2="58" stroke={c3} strokeOpacity="0.78" strokeWidth="1.6" />
            <circle cx="50" cy="58" r="22" fill={c3} fillOpacity="0.16" />
            <circle cx="50" cy="58" r="10" fill={c3} fillOpacity="0.4" />
          </>
        )}
        {artwork.motif === 'grid' && (
          <>
            <line x1="20" y1="0" x2="20" y2="100" stroke={c3} strokeOpacity="0.22" strokeWidth="1" />
            <line x1="50" y1="0" x2="50" y2="100" stroke={c3} strokeOpacity="0.32" strokeWidth="1" />
            <line x1="80" y1="0" x2="80" y2="100" stroke={c3} strokeOpacity="0.22" strokeWidth="1" />
            <line x1="0" y1="25" x2="100" y2="25" stroke={c3} strokeOpacity="0.22" strokeWidth="1" />
            <line x1="0" y1="55" x2="100" y2="55" stroke={c3} strokeOpacity="0.32" strokeWidth="1" />
            <line x1="0" y1="80" x2="100" y2="80" stroke={c3} strokeOpacity="0.2" strokeWidth="1" />
            <rect x="35" y="40" width="30" height="30" rx="3" fill={c3} fillOpacity="0.28" stroke={c3} strokeOpacity="0.7" strokeWidth="1.2" />
          </>
        )}
        {artwork.motif === 'bars' && (
          <>
            {[22, 34, 46, 58, 70, 82].map((x, idx) => {
              const h = [26, 48, 34, 60, 40, 28][idx];
              return (
                <rect
                  key={x}
                  x={x - 3}
                  y={84 - h}
                  width="6"
                  height={h}
                  rx="2"
                  fill={c3}
                  fillOpacity={0.28 + idx * 0.08}
                />
              );
            })}
          </>
        )}
        {artwork.motif === 'prism' && (
          <>
            <polygon points="50,14 84,78 16,78" fill="none" stroke={c3} strokeOpacity="0.72" strokeWidth="1.6" />
            <polygon points="50,28 72,70 28,70" fill={c3} fillOpacity="0.16" />
            <line x1="50" y1="14" x2="50" y2="78" stroke={c3} strokeOpacity="0.35" strokeWidth="1" />
          </>
        )}
      </svg>
      {artwork.monogram && (
        <span
          className="pointer-events-none absolute inset-0 flex items-end justify-start p-2 font-mono text-[10px] font-medium tracking-wider text-[#FCFCFC]/70"
          aria-hidden="true"
        >
          {artwork.monogram}
        </span>
      )}
    </div>
  );
}
