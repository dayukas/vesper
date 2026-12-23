import { FileUp, FolderPlus, Music2 } from 'lucide-react';

interface GlobalDropOverlayProps {
  visible: boolean;
  hint?: 'audio' | 'csv' | 'mixed';
}

export function GlobalDropOverlay({ visible, hint = 'audio' }: GlobalDropOverlayProps) {
  if (!visible) return null;

  const isCsvOnly = hint === 'csv';

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-0 z-[120] flex items-center justify-center bg-[#070709]/82 p-6 backdrop-blur-md transition-opacity duration-150"
    >
      <div className="flex w-full max-w-[460px] flex-col items-center rounded-3xl border-2 border-dashed border-[#F06078]/75 bg-[#121218]/96 px-8 py-10 text-center shadow-[0_32px_80px_-16px_rgba(0,0,0,0.92)]">
        <span
          className={`flex h-16 w-16 items-center justify-center rounded-2xl ring-1 ${
            isCsvOnly
              ? 'bg-white/[0.08] text-[#FCFCFC] ring-white/[0.14]'
              : 'bg-[#D01840]/20 text-[#F06078] ring-[#F06078]/35'
          }`}
          aria-hidden="true"
        >
          {isCsvOnly ? (
            <FileUp className="h-8 w-8" />
          ) : hint === 'mixed' ? (
            <FolderPlus className="h-8 w-8" />
          ) : (
            <Music2 className="h-8 w-8" />
          )}
        </span>
        <h2 className="font-display mt-5 text-[22px] font-bold tracking-[-0.02em] text-[#FCFCFC]">
          {isCsvOnly ? 'Drop CSV to import playlist' : 'Drop music to add to Vesper'}
        </h2>
        <p className="mt-2 max-w-[34ch] text-[13.5px] leading-relaxed text-[#9898a6]">
          {isCsvOnly
            ? 'Exportify CSV files open directly in the playlist importer.'
            : 'MP3, FLAC, WAV, M4A, OGG, Opus, or entire folders. Saved offline automatically.'}
        </p>
        <p className="mt-4 text-[11.5px] font-medium text-[#707080]">
          Tip: Drop onto a sidebar playlist to add songs straight inside it
        </p>
      </div>
    </div>
  );
}
