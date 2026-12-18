import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileUp,
  FolderPlus,
  Search,
  Unlink,
  X,
} from 'lucide-react';
import { SAMPLE_EXPORTIFY_CSV } from '../data/mockCatalog';
import type { ImportPreview, Track } from '../types/music';
import { getSpotifyDeepUri, getSpotifyWebUrl } from '../utils/formatters';

interface ImportCsvModalProps {
  catalog: Track[];
  previewFn: (playlistName: string, csvText: string, catalog: Track[]) => {
    preview: ImportPreview | null;
    error?: string;
  };
  onConfirmImport: (preview: ImportPreview) => void;
  onClose: () => void;
}

export function ImportCsvModal({
  catalog,
  previewFn,
  onConfirmImport,
  onClose,
}: ImportCsvModalProps) {
  const [playlistName, setPlaylistName] = useState('Exportify Late Session');
  const [csvText, setCsvText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);

  const runPreview = (name: string, text: string) => {
    setError(null);
    const res = previewFn(name, text, catalog);
    if (res.error) {
      setError(res.error);
      setPreview(null);
    } else {
      setPreview(res.preview);
    }
  };

  const handleFileUpload = (file: File | undefined) => {
    if (!file) return;
    const baseName = file.name.replace(/\.csv$/i, '').replace(/[_-]+/g, ' ').trim();
    if (baseName) setPlaylistName(baseName);
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setCsvText(content);
      runPreview(baseName || playlistName, content);
    };
    reader.readAsText(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-csv-title"
    >
      <div className="flex max-h-[86vh] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl border border-[#28282C] bg-[#0e0e13] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#202024] px-6 py-4">
          <div>
            <h2 id="import-csv-title" className="font-display text-[18px] font-bold text-[#FCFCFC]">
              Import Exportify CSV
            </h2>
            <p className="mt-0.5 text-[12.5px] text-[#707070]">
              Matches playlist rows against your local library & Audius catalog. Unmatched tracks link to Spotify.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import dialog"
            className="rounded-full p-2 text-[#707070] hover:bg-[#242428] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <div>
            <label htmlFor="csv-playlist-name" className="mb-1.5 block text-[12.5px] font-medium text-[#B8B8C0]">
              Playlist name
            </label>
            <input
              id="csv-playlist-name"
              type="text"
              value={playlistName}
              onChange={(e) => setPlaylistName(e.target.value)}
              placeholder="e.g., Night Drive 2026"
              className="h-10 w-full rounded-xl border border-[#28282C] bg-[#16161b] px-3.5 text-[13.5px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#28282C] bg-[#18181e] px-4 py-2 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#242428]">
              <FileUp className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
              <span>Choose .csv file</span>
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => handleFileUpload(e.target.files?.[0])}
              />
            </label>

            <button
              type="button"
              onClick={() => {
                setCsvText(SAMPLE_EXPORTIFY_CSV);
                runPreview(playlistName, SAMPLE_EXPORTIFY_CSV);
              }}
              className="rounded-full bg-[#242428] px-4 py-2 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#2f2f37]"
            >
              Load Sample Exportify CSV
            </button>
          </div>

          <div>
            <label htmlFor="csv-paste-area" className="mb-1.5 block text-[12.5px] font-medium text-[#B8B8C0]">
              Or paste Exportify CSV content
            </label>
            <textarea
              id="csv-paste-area"
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="Track URI,Track Name,Artist Name(s),Album Name,Duration (ms)..."
              className="w-full rounded-xl border border-[#28282C] bg-[#16161b] p-3 font-mono text-[11.5px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded-xl border border-[#F85038]/35 bg-[#2a1414] px-3.5 py-2.5 text-[12.5px] text-[#F85038]" role="alert">
              {error}
            </p>
          )}

          {preview && (
            <div className="rounded-xl border border-[#242428] bg-[#121216] p-4">
              <div className="mb-3 flex items-center justify-between text-[13px]">
                <span className="font-semibold text-[#FCFCFC]">Match preview</span>
                <div className="flex items-center gap-2 font-mono text-[12px] tabular-nums">
                  <span className="text-[#F06078]">{preview.matchedCount} matched</span>
                  <span className="text-[#707070]" aria-hidden="true">·</span>
                  <span className="text-[#F85038]">{preview.unmatchedCount} unmatched</span>
                  {preview.skippedRows > 0 && (
                    <>
                      <span className="text-[#707070]" aria-hidden="true">·</span>
                      <span className="text-[#707070]">{preview.skippedRows} skipped</span>
                    </>
                  )}
                </div>
              </div>

              <div className="max-h-[190px] divide-y divide-[#1e1e24] overflow-y-auto">
                {preview.results.map((r, i) => (
                  <div key={`${r.row.trackName}-${i}`} className="flex items-center justify-between gap-3 py-2 text-[12.5px]">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[#FCFCFC]">{r.row.trackName}</p>
                      <p className="truncate text-[11.5px] text-[#707070]">{r.row.artistNames}</p>
                    </div>
                    {r.matchedTrack ? (
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium text-[#F06078]">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Matched ({r.matchedTrack.source})</span>
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium text-[#F85038]">
                        <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Spotify fallback</span>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-[#202024] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-[13px] font-medium text-[#B8B8C0] hover:bg-[#242428] hover:text-[#FCFCFC]"
          >
            Cancel
          </button>

          {!preview ? (
            <button
              type="button"
              onClick={() => runPreview(playlistName, csvText)}
              disabled={!csvText.trim()}
              className="rounded-full bg-[#242428] px-5 py-2 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#D01840] disabled:opacity-40"
            >
              Match Tracks
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onConfirmImport({ ...preview, playlistName: playlistName.trim() || preview.playlistName })}
              className="rounded-full bg-[#D01840] px-5 py-2 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
            >
              Import Playlist ({preview.totalRows})
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface CreatePlaylistModalProps {
  onCreate: (name: string, description: string) => void;
  onClose: () => void;
}

export function CreatePlaylistModal({ onCreate, onClose }: CreatePlaylistModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter a name for your playlist.');
      return;
    }
    onCreate(name.trim(), description.trim() || 'Created in Vesper.');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-pl-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-[440px] rounded-2xl border border-[#28282C] bg-[#0e0e13] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#202024] px-6 py-4">
          <h2 id="create-pl-title" className="font-display text-[17px] font-bold text-[#FCFCFC]">
            New Playlist
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new playlist dialog"
            className="rounded-full p-1.5 text-[#707070] hover:bg-[#242428] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div>
            <label htmlFor="new-pl-name" className="mb-1.5 block text-[12.5px] font-medium text-[#B8B8C0]">
              Name
            </label>
            <input
              id="new-pl-name"
              type="text"
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g., Late Studio Vinyl"
              className="h-10 w-full rounded-xl border border-[#28282C] bg-[#16161b] px-3.5 text-[13.5px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="new-pl-desc" className="mb-1.5 block text-[12.5px] font-medium text-[#B8B8C0]">
              Description (optional)
            </label>
            <textarea
              id="new-pl-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Mood, source mix, or session notes..."
              className="w-full rounded-xl border border-[#28282C] bg-[#16161b] p-3 text-[13px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none"
            />
          </div>
          {error && (
            <p className="text-[12.5px] text-[#F85038]" role="alert">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-[#202024] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-[13px] font-medium text-[#B8B8C0] hover:bg-[#242428] hover:text-[#FCFCFC]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-full bg-[#D01840] px-5 py-2 text-[13px] font-semibold text-[#FCFCFC] hover:bg-[#F06078] hover:text-[#070709]"
          >
            Create Playlist
          </button>
        </div>
      </form>
    </div>
  );
}

interface AddLocalFilesModalProps {
  onAddTracks: (tracks: Track[]) => void;
  onClose: () => void;
}

export function AddLocalFilesModal({ onAddTracks, onClose }: AddLocalFilesModalProps) {
  const [selectedNames, setSelectedNames] = useState<string[]>([]);

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const now = new Date().toISOString().slice(0, 10);
    const created: Track[] = [];
    const names: string[] = [];

    Array.from(fileList).forEach((file, idx) => {
      const cleanName = file.name.replace(/\.[^.]+$/, '');
      const ext = file.name.split('.').pop()?.toUpperCase() || 'AUDIO';
      const [maybeArtist, maybeTitle] = cleanName.includes(' - ')
        ? cleanName.split(' - ')
        : ['Local Artist', cleanName];

      names.push(file.name);
      created.push({
        id: `usr-loc-${Date.now().toString(36)}-${idx}`,
        title: maybeTitle.trim() || cleanName,
        artist: maybeArtist.trim() || 'Local Artist',
        album: 'Local Import',
        durationSec: 210,
        source: 'local',
        playable: true,
        blobUrl: URL.createObjectURL(file),
        filePath: file.name,
        formatLabel: `Local · ${ext}`,
        genre: 'Local',
        energy: 0.55,
        plays: 0,
        addedAt: now,
        synthRootHz: 138.59,
        artwork: {
          palette: ['#150b0e', '#351722', '#f06078'],
          motif: 'waves',
          monogram: (maybeTitle || cleanName).slice(0, 2).toUpperCase(),
        },
      });
    });

    setSelectedNames(names);
    onAddTracks(created);
    onClose();
  };

  const handleScanSample = () => {
    const now = new Date().toISOString().slice(0, 10);
    const stamp = Date.now().toString(36);
    onAddTracks([
      {
        id: `scan-${stamp}-1`,
        title: 'Rain on Studio Skylight',
        artist: 'Kora Lin',
        album: 'Demo Folder Scan',
        durationSec: 217,
        source: 'local',
        playable: true,
        filePath: '~/Music/FLAC/Demo/01 - Rain on Studio Skylight.flac',
        formatLabel: 'FLAC · 24-bit',
        genre: 'Ambient',
        year: 2026,
        energy: 0.35,
        plays: 0,
        addedAt: now,
        synthRootHz: 116.54,
        artwork: {
          palette: ['#100b14', '#2c1830', '#f06078'],
          motif: 'horizon',
          monogram: 'RL',
        },
      },
      {
        id: `scan-${stamp}-2`,
        title: 'Low Tide Oscillator',
        artist: 'Kora Lin',
        album: 'Demo Folder Scan',
        durationSec: 244,
        source: 'local',
        playable: true,
        filePath: '~/Music/FLAC/Demo/02 - Low Tide Oscillator.flac',
        formatLabel: 'FLAC · 24-bit',
        genre: 'Electronic',
        year: 2026,
        energy: 0.58,
        plays: 0,
        addedAt: now,
        synthRootHz: 146.83,
        artwork: {
          palette: ['#14090c', '#3d141d', '#f85038'],
          motif: 'rings',
          monogram: 'LO',
        },
      },
    ]);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-local-title"
    >
      <div className="w-full max-w-[460px] rounded-2xl border border-[#28282C] bg-[#0e0e13] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#202024] px-6 py-4">
          <h2 id="add-local-title" className="font-display text-[17px] font-bold text-[#FCFCFC]">
            Add Local Audio Files
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add files dialog"
            className="rounded-full p-1.5 text-[#707070] hover:bg-[#242428] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          <p className="text-[13px] leading-relaxed text-[#B8B8C0]">
            Select FLAC, WAV, MP3, or M4A files from your computer to play immediately in Vesper. In the desktop build, this maps directly to your native folder watcher.
          </p>

          <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-[#34343c] bg-[#141418] px-6 py-8 text-center transition-colors hover:border-[#F06078]/60 hover:bg-[#1a1a20]">
            <FolderPlus className="h-7 w-7 text-[#F06078]" aria-hidden="true" />
            <span className="mt-2.5 text-[13.5px] font-semibold text-[#FCFCFC]">
              Choose audio files
            </span>
            <span className="mt-1 text-[12px] text-[#707070]">
              Tip: Name files &ldquo;Artist - Title.flac&rdquo; for automatic tagging
            </span>
            <input
              type="file"
              accept="audio/*"
              multiple
              className="sr-only"
              onChange={(e) => handleFiles(e.target.files)}
            />
          </label>

          {selectedNames.length > 0 && (
            <p className="text-[12px] text-[#B8B8C0]">
              Selected {selectedNames.length} file(s).
            </p>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#202024] px-6 py-4">
          <button
            type="button"
            onClick={handleScanSample}
            className="rounded-full bg-[#242428] px-4 py-2 text-[12.5px] font-medium text-[#FCFCFC] hover:bg-[#2f2f37]"
          >
            Index Sample Folder (+2)
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-[13px] font-medium text-[#B8B8C0] hover:bg-[#242428] hover:text-[#FCFCFC]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

interface SpotifyHandoffModalProps {
  track: Track;
  onSearchAlternatives: (query: string) => void;
  onClose: () => void;
}

export function SpotifyHandoffModal({
  track,
  onSearchAlternatives,
  onClose,
}: SpotifyHandoffModalProps) {
  const [copied, setCopied] = useState(false);
  const webUrl = getSpotifyWebUrl(track);
  const deepUri = getSpotifyDeepUri(track);

  const handleCopy = () => {
    navigator.clipboard?.writeText(deepUri).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spotify-handoff-title"
    >
      <div className="w-full max-w-[460px] rounded-2xl border border-[#28282C] bg-[#0e0e13] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#202024] px-6 py-4">
          <h2 id="spotify-handoff-title" className="font-display text-[17px] font-bold text-[#FCFCFC]">
            Open in Spotify
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Spotify handoff dialog"
            className="rounded-full p-1.5 text-[#707070] hover:bg-[#242428] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          <p className="text-[13px] leading-relaxed text-[#B8B8C0]">
            This imported track isn&apos;t matched to a local file or authorized Audius stream yet. You can launch it directly in the official Spotify app or web player.
          </p>

          <div className="rounded-xl border border-[#242428] bg-[#141418] p-4">
            <p className="font-display text-[15px] font-semibold text-[#FCFCFC]">{track.title}</p>
            <p className="mt-0.5 text-[13px] text-[#B8B8C0]">
              {track.artist} · {track.album}
            </p>
            <div className="mt-3 flex items-center gap-2 rounded-lg bg-[#0d0d11] px-3 py-2">
              <code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-[#707070]">
                {deepUri}
              </code>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#242428] px-2.5 py-1 text-[11px] font-medium text-[#FCFCFC] hover:bg-[#2f2f37]"
              >
                {copied ? (
                  <>
                    <Check className="h-3 w-3 text-[#F06078]" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    <span>Copy URI</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <a
              href={webUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[#D01840] text-[13.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              <span>Open in Official Spotify</span>
            </a>
            <button
              type="button"
              onClick={() => {
                onSearchAlternatives(track.artist);
                onClose();
              }}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-full border border-[#28282C] bg-[#16161b] text-[13px] font-medium text-[#B8B8C0] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>Search Vesper for &ldquo;{track.artist}&rdquo;</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
