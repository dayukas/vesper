import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardPaste,
  Cloud,
  Copy,
  ExternalLink,
  FileUp,
  FolderOpen,
  FolderPlus,
  Globe,
  HardDrive,
  Heart,
  Link2,
  ListPlus,
  Loader2,
  Music2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Trash2,
  Unlink,
  Users,
  X,
} from 'lucide-react';
import type { ImportPreview, Playlist, Track, UnmatchedLinkPayload } from '../types/music';
import {
  formatDisplayArtist,
  formatDisplayTitle,
  formatTime,
  getSourceLabel,
  getSpotifyDeepUri,
  getSpotifyWebUrl,
} from '../utils/formatters';
import {
  sharedTrackToTrack,
  type SharedPlaylistPayload,
  type SharedTrackPayload,
} from '../utils/playlistShare';
import {
  buildTrackFromAudioUrl,
  classifyImportFiles,
  readDroppedDataTransferFiles,
  SUPPORTED_AUDIO_ACCEPT,
  validateDirectAudioUrl,
  type StagedLocalFile,
} from '../utils/musicImport';
import { hasDraggedFiles, nextDragDepth } from '../utils/dragLogic';
import { formatBytes } from '../utils/offline';
import { onlineStreamingService } from '../services/onlineStreamingService';
import {
  spotifyImportService,
  type SpotifyImportProgress,
  type SpotifyMetadataResponse,
} from '../services/spotifyImportService';
import { Artwork } from './Artwork';

interface ImportCsvModalProps {
  catalog: Track[];
  initialTab?: 'link' | 'csv';
  initialCsvFile?: File | null;
  currentTrackId?: string | null;
  isPlaying?: boolean;
  previewFn: (playlistName: string, csvText: string, catalog: Track[]) => {
    preview: ImportPreview | null;
    error?: string;
  };
  onPreviewPlay?: (track: Track, contextTracks: Track[], contextLabel?: string) => void;
  onTogglePlay?: () => void;
  onConfirmImport: (
    preview: ImportPreview,
    matchedNewTracks?: Track[],
    options?: { autoPlay?: boolean; startTrackId?: string }
  ) => void;
  onClose: () => void;
}

export function ImportCsvModal({
  catalog,
  initialTab = 'link',
  initialCsvFile = null,
  currentTrackId = null,
  isPlaying = false,
  previewFn,
  onPreviewPlay,
  onTogglePlay,
  onConfirmImport,
  onClose,
}: ImportCsvModalProps) {
  const [activeTab, setActiveTab] = useState<'link' | 'csv'>(initialTab);

  // Exportify CSV state
  const [playlistName, setPlaylistName] = useState('Exportify Late Session');
  const [csvText, setCsvText] = useState('');
  const [csvError, setCsvError] = useState<string | null>(null);
  const [csvPreview, setCsvPreview] = useState<ImportPreview | null>(null);
  const [csvNewTracks, setCsvNewTracks] = useState<Track[]>([]);
  const [csvMatching, setCsvMatching] = useState(false);
  const [csvProgress, setCsvProgress] = useState<SpotifyImportProgress | null>(null);

  // Paste Spotify Link state
  const [spotifyUrl, setSpotifyUrl] = useState('');
  const [linkPlaylistName, setLinkPlaylistName] = useState('');
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkProgress, setLinkProgress] = useState<SpotifyImportProgress | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkNote, setLinkNote] = useState<string | null>(null);
  const [linkMeta, setLinkMeta] = useState<SpotifyMetadataResponse | null>(null);
  const [linkPreview, setLinkPreview] = useState<ImportPreview | null>(null);
  const [linkNewTracks, setLinkNewTracks] = useState<Track[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const loadedInitialCsvRef = useRef<File | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const detectedSpotify = useMemo(() => {
    const cleaned = spotifyUrl.trim();
    if (!cleaned) return null;
    return spotifyImportService.parseSpotifyUrl(cleaned);
  }, [spotifyUrl]);

  const detectedShortLink = useMemo(() => {
    const cleaned = spotifyUrl.trim();
    if (!cleaned || detectedSpotify) return false;
    return spotifyImportService.isSpotifyShortLink(cleaned);
  }, [spotifyUrl, detectedSpotify]);

  const linkStats = useMemo(() => {
    if (!linkPreview) return { full: 0, previews: 0, unmatched: 0 };
    let full = 0;
    let previews = 0;
    let unmatched = 0;
    for (const r of linkPreview.results) {
      if (!r.matchedTrack) {
        unmatched += 1;
      } else if (
        r.matchedTrack.isPreview ||
        r.matchedTrack.source === 'deezer' ||
        r.matchedTrack.source === 'preview'
      ) {
        previews += 1;
      } else {
        full += 1;
      }
    }
    return { full, previews, unmatched };
  }, [linkPreview]);

  const playableLinkTracks = useMemo(() => {
    if (!linkPreview) return [];
    return linkPreview.results
      .map((r) => r.matchedTrack)
      .filter((t): t is Track => Boolean(t && t.playable));
  }, [linkPreview]);

  const runCsvLiveMatch = async (basePreview: ImportPreview, name: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setCsvMatching(true);
    setCsvProgress({ phase: 'matching', done: 0, total: basePreview.totalRows });

    const rows = basePreview.results.map((r) => r.row);
    const live = await spotifyImportService.matchImportRowsLive(
      name.trim() || basePreview.playlistName,
      rows,
      catalog,
      {
        signal: controller.signal,
        onProgress: (p) => setCsvProgress(p),
      },
      basePreview.skippedRows
    );

    if (controller.signal.aborted) return;
    setCsvMatching(false);
    setCsvProgress(null);
    setCsvPreview(live.preview);
    setCsvNewTracks(live.matchedNewTracks);
  };

  const runPreview = (name: string, text: string) => {
    setCsvError(null);
    setCsvNewTracks([]);
    const res = previewFn(name, text, catalog);
    if (res.error) {
      setCsvError(res.error);
      setCsvPreview(null);
      return;
    }
    setCsvPreview(res.preview);
    if (res.preview && res.preview.results.length > 0) {
      void runCsvLiveMatch(res.preview, name);
    }
  };

  const retryUnmatched = async (target: 'link' | 'csv') => {
    const currentPreview = target === 'link' ? linkPreview : csvPreview;
    if (!currentPreview || currentPreview.unmatchedCount === 0) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const setLoading = target === 'link' ? setLinkLoading : setCsvMatching;
    const setProg = target === 'link' ? setLinkProgress : setCsvProgress;
    const setPrev = target === 'link' ? setLinkPreview : setCsvPreview;
    const setNew = target === 'link' ? setLinkNewTracks : setCsvNewTracks;
    const existingNew = target === 'link' ? linkNewTracks : csvNewTracks;

    const unmatchedRows = currentPreview.results
      .filter((r) => !r.matchedTrack)
      .map((r) => r.row);

    setLoading(true);
    setProg({ phase: 'matching', done: 0, total: unmatchedRows.length });

    const retryRes = await spotifyImportService.matchImportRowsLive(
      currentPreview.playlistName,
      unmatchedRows,
      [...catalog, ...existingNew],
      {
        signal: controller.signal,
        onProgress: (p) => setProg(p),
      },
      0
    );

    if (controller.signal.aborted) return;
    setLoading(false);
    setProg(null);

    const retryByKey = new Map<string, typeof retryRes.preview.results[number]>();
    for (const r of retryRes.preview.results) {
      const k = r.row.trackUri || `${r.row.trackName.toLowerCase()}::${r.row.artistNames.toLowerCase()}`;
      if (r.matchedTrack) retryByKey.set(k, r);
    }

    if (retryByKey.size > 0) {
      const updatedResults = currentPreview.results.map((r) => {
        if (r.matchedTrack) return r;
        const k = r.row.trackUri || `${r.row.trackName.toLowerCase()}::${r.row.artistNames.toLowerCase()}`;
        return retryByKey.get(k) ?? r;
      });
      const matchedCount = updatedResults.filter((r) => r.matchedTrack !== null).length;
      setPrev({
        ...currentPreview,
        results: updatedResults,
        matchedCount,
        unmatchedCount: updatedResults.length - matchedCount,
      });
      const seen = new Set(existingNew.map((t) => t.id));
      const mergedNew = [
        ...existingNew,
        ...retryRes.matchedNewTracks.filter((t) => !seen.has(t.id)),
      ];
      setNew(mergedNew);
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

  useEffect(() => {
    if (!initialCsvFile || loadedInitialCsvRef.current === initialCsvFile) return;
    loadedInitialCsvRef.current = initialCsvFile;
    setActiveTab('csv');
    handleFileUpload(initialCsvFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCsvFile]);

  const runSpotifyFetch = async (rawInput: string) => {
    const cleaned = rawInput.trim();
    if (!cleaned) {
      setLinkError('Paste a public Spotify track, album, or playlist URL.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLinkLoading(true);
    setLinkProgress({ phase: 'metadata', done: 0, total: 1 });
    setLinkError(null);
    setLinkNote(null);
    setLinkMeta(null);
    setLinkPreview(null);
    setLinkNewTracks([]);

    const res = await spotifyImportService.importFromSpotifyUrl(cleaned, catalog, {
      signal: controller.signal,
      onProgress: (p) => setLinkProgress(p),
    });

    if (controller.signal.aborted) return;

    setLinkLoading(false);
    setLinkProgress(null);

    if (res.error || !res.preview) {
      setLinkError(res.error || 'Could not import metadata from that Spotify link.');
      if (res.metadata) setLinkMeta(res.metadata);
      return;
    }

    setLinkMeta(res.metadata);
    setLinkPreview(res.preview);
    setLinkNewTracks(res.matchedNewTracks);
    setLinkPlaylistName(res.preview.playlistName);
    setLinkNote(res.note ?? null);
  };

  const handleFetchSpotifyLink = (e?: React.FormEvent) => {
    e?.preventDefault();
    void runSpotifyFetch(spotifyUrl);
  };

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard?.readText();
      if (!text) return;
      const trimmed = text.trim();
      setSpotifyUrl(trimmed);
      setLinkError(null);
      if (
        spotifyImportService.parseSpotifyUrl(trimmed) ||
        spotifyImportService.isSpotifyShortLink(trimmed)
      ) {
        void runSpotifyFetch(trimmed);
      }
    } catch {
      // Clipboard API may be blocked by browser permissions; user can paste manually.
    }
  };

  const progressPercent =
    linkProgress && linkProgress.phase === 'matching' && linkProgress.total > 0
      ? Math.max(8, Math.round((linkProgress.done / linkProgress.total) * 100))
      : 14;

  const isSingleTrackLink = linkMeta?.kind === 'track' && playableLinkTracks.length > 0;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !linkLoading && !csvMatching) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="flex max-h-[90dvh] w-full max-w-[660px] flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0e0e13] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-4 pt-4 pb-3 sm:px-6 sm:pt-5">
          <div className="min-w-0">
            <h2 id="import-modal-title" className="font-display text-[19px] font-bold tracking-tight text-[#FCFCFC]">
              Import from Spotify
            </h2>
            <p className="mt-1 text-[13px] text-[#8E8E98]">
              Matches Spotify links to full playable tracks across YouTube, Audius, and Open Archive — with Deezer &amp; iTunes previews as fallback.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import dialog"
            className="rounded-md p-1.5 text-[#707070] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Clean Underline Tab Switcher */}
        <div
          className="no-scrollbar flex items-center gap-6 overflow-x-auto border-b border-white/[0.07] px-4 sm:px-6"
          role="tablist"
          aria-label="Spotify import method"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'link'}
            onClick={() => setActiveTab('link')}
            className={`inline-flex items-center gap-2 border-b-2 py-2.5 text-[13px] font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'link'
                ? 'border-[#D01840] text-[#FCFCFC]'
                : 'border-transparent text-[#80808A] hover:text-[#D4D4DC]'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Paste Link</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'csv'}
            onClick={() => setActiveTab('csv')}
            className={`inline-flex items-center gap-2 border-b-2 py-2.5 text-[13px] font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'csv'
                ? 'border-[#D01840] text-[#FCFCFC]'
                : 'border-transparent text-[#80808A] hover:text-[#D4D4DC]'
            }`}
          >
            <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Exportify CSV</span>
          </button>
          <span className="ml-auto hidden text-[11.5px] text-[#707070] sm:inline">
            {activeTab === 'link' ? 'Tracks, albums & playlists' : 'Best for large playlists + ISRC'}
          </span>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {activeTab === 'link' ? (
            <>
              <form onSubmit={handleFetchSpotifyLink} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="spotify-link-input" className="text-[12.5px] font-medium text-[#C8C8D0]">
                    Spotify URL or URI
                  </label>
                  {detectedSpotify && (
                    <span className="text-[11.5px] font-medium text-[#F06078] capitalize">
                      {detectedSpotify.kind} detected
                    </span>
                  )}
                  {detectedShortLink && (
                    <span className="text-[11.5px] font-medium text-[#F06078]">
                      Short link detected
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="relative flex-1">
                    <Link2
                      className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#707070]"
                      aria-hidden="true"
                    />
                    <input
                      id="spotify-link-input"
                      type="text"
                      autoFocus
                      value={spotifyUrl}
                      onChange={(e) => {
                        setSpotifyUrl(e.target.value);
                        if (linkError) setLinkError(null);
                      }}
                      placeholder="https://open.spotify.com/track/... or /album/... or /playlist/..."
                      className="h-10 w-full rounded-md border border-white/[0.1] bg-[#15151b] pr-20 pl-9.5 text-[16px] text-[#FCFCFC] placeholder-[#6B6B76] transition-colors focus:border-[#D01840] focus:outline-none sm:text-[13px]"
                    />
                    <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-1">
                      {spotifyUrl ? (
                        <button
                          type="button"
                          onClick={() => {
                            abortRef.current?.abort();
                            setSpotifyUrl('');
                            setLinkError(null);
                            setLinkMeta(null);
                            setLinkPreview(null);
                            setLinkNewTracks([]);
                            setLinkLoading(false);
                            setLinkProgress(null);
                          }}
                          aria-label="Clear Spotify URL"
                          className="rounded p-1 text-[#707070] hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handlePasteFromClipboard()}
                          className="inline-flex h-7 items-center gap-1 rounded px-2 text-[11.5px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                        >
                          <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Paste</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={linkLoading || !spotifyUrl.trim()}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md bg-[#D01840] px-4 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#E4244E] disabled:opacity-45"
                  >
                    {linkLoading ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        <span>Finding...</span>
                      </>
                    ) : (
                      <span>Find &amp; Match</span>
                    )}
                  </button>
                </div>

                {!linkLoading && !linkPreview && !linkError && (
                  <p className="text-[11.5px] leading-relaxed text-[#707070]">
                    Works with public tracks, albums, and playlists up to 100 songs — no Spotify login needed. For larger playlists with ISRC matching, use{' '}
                    <button
                      type="button"
                      onClick={() => setActiveTab('csv')}
                      className="font-medium text-[#F06078] underline-offset-2 hover:underline"
                    >
                      Exportify CSV
                    </button>
                    .
                  </p>
                )}
              </form>

              {/* Live Matching Progress */}
              {linkLoading && linkProgress && (
                <div className="space-y-2 py-2" role="status" aria-live="polite">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="truncate font-medium text-[#C8C8D0]">
                      {linkProgress.phase === 'metadata'
                        ? 'Reading Spotify tracklist...'
                        : `Matching ${linkProgress.done} of ${linkProgress.total}${
                            linkProgress.currentTitle ? ` — ${linkProgress.currentTitle}` : ''
                          }`}
                    </span>
                    <span className="ml-3 shrink-0 font-mono text-[11.5px] text-[#707070] tabular-nums">
                      {linkProgress.phase === 'matching' ? `${progressPercent}%` : '…'}
                    </span>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
                    <div
                      className="h-full rounded-full bg-[#D01840] transition-all duration-300"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              )}

              {linkError && (
                <div
                  className="rounded-md border border-[#F85038]/30 bg-[#261212] px-3.5 py-2.5 text-[12.5px] text-[#F85038]"
                  role="alert"
                >
                  <p>{linkError}</p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('csv')}
                    className="mt-1.5 inline-flex items-center gap-1 text-[12px] font-medium text-[#FCFCFC] underline underline-offset-2 hover:text-[#F06078]"
                  >
                    Switch to Exportify CSV instead
                  </button>
                </div>
              )}

              {linkMeta && linkPreview && (
                <div className="space-y-3 border-t border-white/[0.07] pt-4">
                  <div className="flex items-center gap-3.5">
                    <Artwork
                      artwork={{
                        imageUrl: linkMeta.coverUrl,
                        palette: ['#18080e', '#3c1423', '#d01840'],
                        motif: 'rings',
                        monogram: linkMeta.name.slice(0, 2).toUpperCase(),
                      }}
                      alt={linkMeta.name}
                      sizeClass="w-14 h-14"
                      roundedClass="rounded-md"
                      className="shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <label htmlFor="spotify-link-pl-name" className="sr-only">
                        Imported playlist name
                      </label>
                      <input
                        id="spotify-link-pl-name"
                        type="text"
                        value={linkPlaylistName}
                        onChange={(e) => setLinkPlaylistName(e.target.value)}
                        className="w-full rounded px-1 py-0.5 font-display text-[16px] font-bold text-[#FCFCFC] bg-transparent hover:bg-white/[0.04] focus:bg-[#15151b] focus:outline-none focus:ring-1 focus:ring-[#D01840]"
                      />
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 px-1 text-[12px] text-[#80808A] tabular-nums">
                        <span className="capitalize">{linkMeta.kind}</span>
                        {linkMeta.subtitle && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{linkMeta.subtitle}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-[#F06078]">{linkStats.full} full</span>
                        {linkStats.previews > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#C8C8D0]">{linkStats.previews} preview</span>
                          </>
                        )}
                        {linkStats.unmatched > 0 ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#F85038]">{linkStats.unmatched} unmatched</span>
                            <button
                              type="button"
                              disabled={linkLoading}
                              onClick={() => void retryUnmatched('link')}
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#FCFCFC] bg-white/[0.08] hover:bg-white/[0.15] disabled:opacity-40"
                            >
                              <RefreshCw className={`h-2.5 w-2.5 ${linkLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                              <span>Retry</span>
                            </button>
                          </>
                        ) : (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-[#70d69c]">100% matched</span>
                          </>
                        )}
                      </p>
                    </div>
                    <a
                      href={linkMeta.spotifyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-white/[0.09] px-2.5 py-1.5 text-[11.5px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
                    >
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      <span>Spotify</span>
                    </a>
                  </div>

                  {linkNote && (
                    <p className="text-[11.5px] text-[#9A9AA4]">
                      {linkNote}
                    </p>
                  )}

                  <div className="max-h-[245px] divide-y divide-white/[0.05] overflow-y-auto pr-1">
                    {linkPreview.results.map((r, i) => {
                      const matched = r.matchedTrack;
                      const isRowCurrent = Boolean(matched && currentTrackId === matched.id);
                      const isRowPlaying = isRowCurrent && isPlaying;
                      const isPreviewMatch = Boolean(
                        matched && (matched.isPreview || matched.source === 'deezer' || matched.source === 'preview')
                      );
                      const spotifyRowUrl = getSpotifyWebUrl({
                        spotifyUri: r.row.trackUri,
                        title: r.row.trackName,
                        artist: r.row.artistNames,
                      });
                      return (
                        <div
                          key={`${r.row.trackUri ?? r.row.trackName}-${i}`}
                          className={`group flex items-center gap-3 py-2 text-[12.5px] transition-colors ${
                            matched ? 'hover:bg-white/[0.025]' : ''
                          }`}
                        >
                          {matched && onPreviewPlay ? (
                            <button
                              type="button"
                              onClick={() => {
                                if (isRowCurrent && onTogglePlay) {
                                  onTogglePlay();
                                } else {
                                  onPreviewPlay(
                                    matched,
                                    playableLinkTracks,
                                    linkPlaylistName.trim() || linkPreview.playlistName
                                  );
                                }
                              }}
                              aria-label={isRowPlaying ? `Pause ${r.row.trackName}` : `Play ${r.row.trackName}`}
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors ${
                                isRowCurrent
                                  ? 'bg-[#D01840] text-[#FCFCFC]'
                                  : 'bg-white/[0.06] text-[#E4E4E8] hover:bg-[#D01840] hover:text-[#FCFCFC]'
                              }`}
                            >
                              {isRowPlaying ? (
                                <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                              ) : (
                                <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                              )}
                            </button>
                          ) : (
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-white/[0.03] font-mono text-[11px] text-[#60606A] tabular-nums">
                              {i + 1}
                            </span>
                          )}

                          <div className="min-w-0 flex-1">
                            <p
                              className={`truncate font-medium ${
                                isRowCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                              }`}
                            >
                              {r.row.trackName}
                            </p>
                            <p className="truncate text-[11.5px] text-[#7A7A86] tabular-nums">
                              {r.row.artistNames}
                              {r.row.durationMs > 0 ? ` · ${formatTime(r.row.durationMs / 1000)}` : ''}
                            </p>
                          </div>

                          {matched ? (
                            <span
                              className={`inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium ${
                                isPreviewMatch ? 'text-[#B8B8C0]' : 'text-[#F06078]'
                              }`}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {getSourceLabel(matched.source, true)}
                                {isPreviewMatch ? ' · 30s' : ''}
                              </span>
                            </span>
                          ) : (
                            <a
                              href={spotifyRowUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-[#F85038] hover:underline"
                            >
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              <span>Spotify</span>
                            </a>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <div>
                <label htmlFor="csv-playlist-name" className="mb-1.5 block text-[12.5px] font-medium text-[#C8C8D0]">
                  Playlist name
                </label>
                <input
                  id="csv-playlist-name"
                  type="text"
                  value={playlistName}
                  onChange={(e) => setPlaylistName(e.target.value)}
                  placeholder="e.g., Night Drive 2026"
                  className="h-10 w-full rounded-md border border-white/[0.1] bg-[#15151b] px-3.5 text-[16px] text-[#FCFCFC] placeholder-[#6B6B76] focus:border-[#D01840] focus:outline-none sm:text-[13.5px]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-white/[0.1] bg-[#18181f] px-3.5 py-2 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-[#24242c]">
                  <FileUp className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
                  <span>Choose .csv file</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="sr-only"
                    onChange={(e) => handleFileUpload(e.target.files?.[0])}
                  />
                </label>
              </div>

              <div>
                <label htmlFor="csv-paste-area" className="mb-1.5 block text-[12.5px] font-medium text-[#C8C8D0]">
                  Or paste Exportify CSV content
                </label>
                <textarea
                  id="csv-paste-area"
                  rows={5}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder="Track URI,Track Name,Artist Name(s),Album Name,Duration (ms)..."
                  className="w-full rounded-md border border-white/[0.1] bg-[#15151b] p-3 font-mono text-[16px] text-[#FCFCFC] placeholder-[#6B6B76] focus:border-[#D01840] focus:outline-none sm:text-[11.5px]"
                />
              </div>

              {csvError && (
                <p className="rounded-md border border-[#F85038]/30 bg-[#261212] px-3.5 py-2.5 text-[12.5px] text-[#F85038]" role="alert">
                  {csvError}
                </p>
              )}

              {csvPreview && (
                <div className="space-y-3 border-t border-white/[0.07] pt-4">
                  {csvMatching && csvProgress && (
                    <div className="space-y-1.5" role="status" aria-live="polite">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="truncate text-[#C8C8D0]">
                          Matching online {csvProgress.done} / {csvProgress.total}
                          {csvProgress.currentTitle ? ` — ${csvProgress.currentTitle}` : ''}
                        </span>
                        <span className="ml-2 shrink-0 font-mono text-[11px] text-[#707070] tabular-nums">
                          {csvProgress.total > 0 ? `${Math.round((csvProgress.done / csvProgress.total) * 100)}%` : '…'}
                        </span>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
                        <div
                          className="h-full rounded-full bg-[#D01840] transition-all duration-300"
                          style={{
                            width: `${csvProgress.total > 0 ? Math.max(8, Math.round((csvProgress.done / csvProgress.total) * 100)) : 12}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                    <span className="font-semibold text-[#FCFCFC]">Match preview</span>
                    <div className="flex items-center gap-2 font-mono text-[12px] tabular-nums">
                      <span className={csvPreview.unmatchedCount === 0 && !csvMatching ? 'text-[#70d69c]' : 'text-[#F06078]'}>
                        {csvPreview.matchedCount} matched
                        {csvPreview.unmatchedCount === 0 && !csvMatching ? ' (100%)' : ''}
                      </span>
                      {csvPreview.unmatchedCount > 0 && (
                        <>
                          <span className="text-[#707070]" aria-hidden="true">·</span>
                          <span className="text-[#F85038]">{csvPreview.unmatchedCount} unmatched</span>
                          <button
                            type="button"
                            disabled={csvMatching}
                            onClick={() => void retryUnmatched('csv')}
                            className="inline-flex items-center gap-1 rounded bg-white/[0.08] px-2 py-0.5 font-sans text-[11px] font-medium text-[#FCFCFC] hover:bg-white/[0.15] disabled:opacity-40"
                          >
                            <RefreshCw className={`h-2.5 w-2.5 ${csvMatching ? 'animate-spin' : ''}`} aria-hidden="true" />
                            <span>Retry</span>
                          </button>
                        </>
                      )}
                      {csvPreview.skippedRows > 0 && (
                        <>
                          <span className="text-[#707070]" aria-hidden="true">·</span>
                          <span className="text-[#707070]">{csvPreview.skippedRows} skipped</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="max-h-[190px] divide-y divide-white/[0.05] overflow-y-auto">
                    {csvPreview.results.map((r, i) => (
                      <div key={`${r.row.trackName}-${i}`} className="flex items-center justify-between gap-3 py-2 text-[12.5px]">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-[#FCFCFC]">{r.row.trackName}</p>
                          <p className="truncate text-[11.5px] text-[#7A7A86]">{r.row.artistNames}</p>
                        </div>
                        {r.matchedTrack ? (
                          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium text-[#F06078]">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {r.matchReason === 'isrc'
                                ? `ISRC (${getSourceLabel(r.matchedTrack.source, true)})`
                                : getSourceLabel(r.matchedTrack.source, true)}
                            </span>
                          </span>
                        ) : (
                          <a
                            href={getSpotifyWebUrl({
                              spotifyUri: r.row.trackUri,
                              title: r.row.trackName,
                              artist: r.row.artistNames,
                            })}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-[#F85038] hover:underline"
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Spotify</span>
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-white/[0.07] px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-3.5 py-2 text-[13px] font-medium text-[#A0A0AC] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
          >
            Cancel
          </button>

          {activeTab === 'link' ? (
            linkPreview && (
              <button
                type="button"
                onClick={() =>
                  onConfirmImport(
                    {
                      ...linkPreview,
                      playlistName: linkPlaylistName.trim() || linkPreview.playlistName,
                    },
                    linkNewTracks,
                    { autoPlay: false }
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-md bg-[#D01840] px-4 py-2 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#E4244E]"
              >
                <span>
                  {isSingleTrackLink
                    ? 'Import Track'
                    : `Import Playlist (${linkPreview.totalRows})`}
                </span>
              </button>
            )
          ) : !csvPreview ? (
            <button
              type="button"
              onClick={() => runPreview(playlistName, csvText)}
              disabled={!csvText.trim()}
              className="rounded-md bg-[#D01840] px-4 py-2 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#E4244E] disabled:bg-white/[0.08] disabled:text-[#707070]"
            >
              Match Tracks
            </button>
          ) : (
            <button
              type="button"
              disabled={csvMatching}
              onClick={() =>
                onConfirmImport(
                  {
                    ...csvPreview,
                    playlistName: playlistName.trim() || csvPreview.playlistName,
                  },
                  csvNewTracks,
                  { autoPlay: false }
                )
              }
              className="inline-flex items-center gap-1.5 rounded-md bg-[#D01840] px-4 py-2 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#E4244E] disabled:opacity-50"
            >
              <span>{csvMatching ? 'Matching…' : `Import Playlist (${csvPreview.totalRows})`}</span>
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm sm:p-6"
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
              className="h-10 w-full rounded-xl border border-[#28282C] bg-[#16161b] px-3.5 text-[16px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none sm:text-[13.5px]"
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
              className="w-full rounded-xl border border-[#28282C] bg-[#16161b] p-3 text-[16px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none sm:text-[13px]"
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
  existingTracks?: Track[];
  playlists?: Playlist[];
  initialMode?: 'files' | 'folder';
  onImportFiles: (
    files: Array<File & { relativeFolder?: string }>,
    options?: { targetPlaylistId?: string }
  ) => Promise<void> | void;
  onAddTracks?: (tracks: Track[]) => void;
  onClose: () => void;
}

export function AddLocalFilesModal({
  existingTracks = [],
  playlists = [],
  initialMode = 'files',
  onImportFiles,
  onClose,
}: AddLocalFilesModalProps) {
  const [staged, setStaged] = useState<StagedLocalFile[]>([]);
  const [skippedUnsupported, setSkippedUnsupported] = useState(0);
  const [skippedOversized, setSkippedOversized] = useState(0);
  const [targetPlaylistId, setTargetPlaylistId] = useState<string>('');
  const [dragActive, setDragActive] = useState(false);
  const [importing, setImporting] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !importing) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [importing, onClose]);

  const ingestFiles = (incoming: Array<File & { relativeFolder?: string }>) => {
    if (incoming.length === 0) return;
    const alreadyStagedTracks = staged.map((s) => ({
      title: s.meta.title,
      artist: s.meta.artist,
      filePath: s.file.name,
      offlineSizeBytes: s.file.size,
    }));
    const batch = classifyImportFiles(incoming, [...existingTracks, ...alreadyStagedTracks]);
    if (batch.accepted.length > 0) {
      setStaged((prev) => [...prev, ...batch.accepted]);
    }
    if (batch.unsupportedCount > 0) setSkippedUnsupported((n) => n + batch.unsupportedCount);
    if (batch.oversizedCount > 0) setSkippedOversized((n) => n + batch.oversizedCount);
  };

  const handleDropZoneDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setDragActive(false);
    const files = await readDroppedDataTransferFiles(e.dataTransfer);
    ingestFiles(files);
  };

  const readyToImport = useMemo(() => staged.filter((s) => !s.isDuplicate), [staged]);
  const duplicateCount = staged.length - readyToImport.length;

  const handleConfirmImport = async () => {
    if (readyToImport.length === 0 || importing) return;
    setImporting(true);
    try {
      await onImportFiles(
        readyToImport.map((s) => s.file as File & { relativeFolder?: string }),
        { targetPlaylistId: targetPlaylistId || undefined }
      );
      onClose();
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-4 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-local-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !importing) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-[520px] flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#101016] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-6 py-4">
          <div>
            <h2 id="add-local-title" className="font-display text-[17px] font-bold text-[#FCFCFC]">
              {initialMode === 'folder' ? 'Add Music Folder' : 'Add Local Music'}
            </h2>
            <p className="mt-0.5 text-[12px] text-[#848494]">
              Saved offline automatically so files stay playable after refresh
            </p>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            aria-label="Close add files dialog"
            className="rounded-full p-1.5 text-[#7c7c8c] hover:bg-white/[0.08] hover:text-[#FCFCFC] disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {/* Interactive Drop Zone */}
          <div
            onDragEnter={(e) => {
              if (!hasDraggedFiles(e.dataTransfer)) return;
              e.preventDefault();
              dragDepthRef.current = nextDragDepth(dragDepthRef.current, 1);
              setDragActive(true);
            }}
            onDragOver={(e) => {
              if (!hasDraggedFiles(e.dataTransfer)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
            }}
            onDragLeave={(e) => {
              if (!hasDraggedFiles(e.dataTransfer)) return;
              e.preventDefault();
              dragDepthRef.current = nextDragDepth(dragDepthRef.current, -1);
              if (dragDepthRef.current === 0) setDragActive(false);
            }}
            onDrop={(e) => void handleDropZoneDrop(e)}
            className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-7 text-center transition-colors ${
              dragActive
                ? 'border-[#F06078] bg-[#D01840]/12'
                : 'border-white/[0.14] bg-[#15151c] hover:border-white/[0.24]'
            }`}
          >
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-xl ${
                dragActive ? 'bg-[#D01840]/25 text-[#F06078]' : 'bg-white/[0.07] text-[#F06078]'
              }`}
              aria-hidden="true"
            >
              {initialMode === 'folder' ? (
                <FolderOpen className="h-5 w-5" />
              ) : (
                <FolderPlus className="h-5 w-5" />
              )}
            </span>
            <p className="mt-3 text-[13.5px] font-semibold text-[#FCFCFC]">
              {dragActive ? 'Release to queue files' : 'Drag & drop audio files or folders here'}
            </p>
            <p className="mt-1 text-[11.5px] text-[#808090]">
              MP3, FLAC, WAV, M4A, AAC, OGG, Opus · Named &ldquo;Artist - Title&rdquo; auto-tags cleanly
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-white/[0.1] px-3.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.18]"
              >
                <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Choose Files</span>
              </button>
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 text-[12px] font-medium text-[#D0D0DC] transition-colors hover:bg-white/[0.14] hover:text-[#FCFCFC]"
              >
                <FolderOpen className="h-3.5 w-3.5 text-[#5eead4]" aria-hidden="true" />
                <span>Choose Folder</span>
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept={SUPPORTED_AUDIO_ACCEPT}
              multiple
              className="sr-only"
              onChange={(e) => {
                ingestFiles(Array.from(e.target.files || []));
                e.target.value = '';
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              accept={SUPPORTED_AUDIO_ACCEPT}
              multiple
              {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
              className="sr-only"
              onChange={(e) => {
                ingestFiles(Array.from(e.target.files || []));
                e.target.value = '';
              }}
            />
          </div>

          {playlists.length > 0 && (
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="local-target-playlist" className="text-[12px] font-medium text-[#9898a6]">
                Also add to playlist
              </label>
              <select
                id="local-target-playlist"
                value={targetPlaylistId}
                onChange={(e) => setTargetPlaylistId(e.target.value)}
                className="h-8.5 max-w-[230px] rounded-lg border border-white/[0.1] bg-[#16161e] px-2.5 text-[12.5px] text-[#FCFCFC] focus:border-[#F06078]/60 focus:outline-none"
              >
                <option value="">None (Offline only)</option>
                {playlists.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    {pl.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {(skippedUnsupported > 0 || skippedOversized > 0 || duplicateCount > 0) && (
            <p className="text-[11.5px] text-[#9a9aa8]">
              {[
                duplicateCount > 0 ? `${duplicateCount} duplicate skipped` : '',
                skippedUnsupported > 0 ? `${skippedUnsupported} non-audio ignored` : '',
                skippedOversized > 0 ? `${skippedOversized} over 200 MB skipped` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}

          {staged.length > 0 && (
            <div className="max-h-52 space-y-1 overflow-y-auto rounded-xl border border-white/[0.07] bg-[#0c0c11] p-1.5">
              {staged.map((item) => (
                <div
                  key={item.key}
                  className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 ${
                    item.isDuplicate ? 'opacity-50' : 'hover:bg-white/[0.04]'
                  }`}
                >
                  <Music2
                    className={`h-3.5 w-3.5 shrink-0 ${
                      item.isDuplicate ? 'text-[#707080]' : 'text-[#5eead4]'
                    }`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-medium text-[#FCFCFC]">
                      {item.meta.title}
                    </p>
                    <p className="truncate text-[11px] text-[#808090]">
                      {item.meta.artist} · {item.meta.formatExt} · {formatBytes(item.file.size)}
                      {item.isDuplicate ? ' · Already added' : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => setStaged((prev) => prev.filter((s) => s.key !== item.key))}
                    aria-label={`Remove ${item.meta.title}`}
                    className="rounded-full p-1 text-[#787886] hover:bg-white/[0.08] hover:text-[#FCFCFC]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-white/[0.07] px-6 py-4">
          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            className="rounded-full px-4 py-2 text-[13px] font-medium text-[#B8B8C0] hover:bg-white/[0.08] hover:text-[#FCFCFC] disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={readyToImport.length === 0 || importing}
            onClick={() => void handleConfirmImport()}
            className="inline-flex h-9 items-center gap-2 rounded-full bg-[#D01840] px-5 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-40"
          >
            {importing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Saving offline…</span>
              </>
            ) : (
              <span>
                Import {readyToImport.length} {readyToImport.length === 1 ? 'track' : 'tracks'}
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

interface AddAudioUrlModalProps {
  playlists?: Playlist[];
  onAddTrack: (track: Track, targetPlaylistId?: string) => void;
  onClose: () => void;
}

export function AddAudioUrlModal({ playlists = [], onAddTrack, onClose }: AddAudioUrlModalProps) {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [targetPlaylistId, setTargetPlaylistId] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = validateDirectAudioUrl(url, title, artist);
    if (!res.valid || !res.url || !res.title || !res.artist || !res.formatLabel) {
      setError(res.error || 'Enter a valid public HTTPS audio link.');
      return;
    }
    const track = buildTrackFromAudioUrl({
      url: res.url,
      title: res.title,
      artist: res.artist,
      formatLabel: res.formatLabel,
    });
    onAddTrack(track, targetPlaylistId || undefined);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-4 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-url-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-[460px] rounded-2xl border border-white/[0.1] bg-[#101016] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.07] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Globe className="h-4.5 w-4.5 text-[#F06078]" aria-hidden="true" />
            <h2 id="add-url-title" className="font-display text-[17px] font-bold text-[#FCFCFC]">
              Add Audio URL
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add audio URL dialog"
            className="rounded-full p-1.5 text-[#7c7c8c] hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div>
            <label htmlFor="direct-audio-url" className="mb-1.5 block text-[12px] font-medium text-[#C8C8D4]">
              Direct HTTPS audio link
            </label>
            <input
              id="direct-audio-url"
              type="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (error) setError(null);
              }}
              placeholder="https://example.com/song.mp3"
              autoFocus
              className="h-10 w-full rounded-xl border border-white/[0.12] bg-[#16161e] px-3.5 text-[13px] text-[#FCFCFC] placeholder-[#686878] focus:border-[#F06078]/60 focus:outline-none"
            />
            {error && (
              <p className="mt-1.5 text-[12px] text-[#F85038]" role="alert">
                {error}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="direct-audio-title" className="mb-1.5 block text-[12px] font-medium text-[#9898a6]">
                Title (optional)
              </label>
              <input
                id="direct-audio-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Auto-detected"
                className="h-9.5 w-full rounded-xl border border-white/[0.1] bg-[#16161e] px-3 text-[13px] text-[#FCFCFC] placeholder-[#686878] focus:border-white/[0.24] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="direct-audio-artist" className="mb-1.5 block text-[12px] font-medium text-[#9898a6]">
                Artist (optional)
              </label>
              <input
                id="direct-audio-artist"
                type="text"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                placeholder="Auto-detected"
                className="h-9.5 w-full rounded-xl border border-white/[0.1] bg-[#16161e] px-3 text-[13px] text-[#FCFCFC] placeholder-[#686878] focus:border-white/[0.24] focus:outline-none"
              />
            </div>
          </div>

          {playlists.length > 0 && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <label htmlFor="url-target-playlist" className="text-[12px] font-medium text-[#9898a6]">
                Add to playlist
              </label>
              <select
                id="url-target-playlist"
                value={targetPlaylistId}
                onChange={(e) => setTargetPlaylistId(e.target.value)}
                className="h-8.5 max-w-[230px] rounded-lg border border-white/[0.1] bg-[#16161e] px-2.5 text-[12.5px] text-[#FCFCFC] focus:border-[#F06078]/60 focus:outline-none"
              >
                <option value="">None (Library only)</option>
                {playlists.map((pl) => (
                  <option key={pl.id} value={pl.id}>
                    {pl.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.07] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-2 text-[13px] font-medium text-[#B8B8C0] hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!url.trim()}
            className="h-9 rounded-full bg-[#D01840] px-5 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-40"
          >
            Add Stream
          </button>
        </div>
      </form>
    </div>
  );
}

interface SpotifyHandoffModalProps {
  track: Track;
  onSearchAlternatives: (query: string) => void;
  onLinkTrack?: (track: Track) => void;
  onClose: () => void;
}

export function SpotifyHandoffModal({
  track,
  onSearchAlternatives,
  onLinkTrack,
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm sm:p-6"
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
            This imported track isn&apos;t matched to a local file or playable online stream yet. You can launch it directly in the official Spotify app or web player.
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
            {onLinkTrack && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLinkTrack(track);
                }}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-full border border-[#28282C] bg-[#18181f] text-[13px] font-medium text-[#FCFCFC] transition-colors hover:border-[#F06078]/60 hover:bg-[#242428]"
              >
                <Link2 className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
                <span>Search Online / Link Local File</span>
              </button>
            )}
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

interface LinkUnmatchedModalProps {
  track: Track;
  catalog: Track[];
  findAudiusCandidates: (track: Track, catalog: Track[], filterQuery?: string) => Track[];
  onLink: (trackId: string, payload: UnmatchedLinkPayload) => void;
  onAddOnlineTracks?: (newTracks: Track[]) => void;
  onOpenSpotify: (track: Track) => void;
  onClose: () => void;
}

export function LinkUnmatchedModal({
  track,
  catalog,
  findAudiusCandidates,
  onLink,
  onAddOnlineTracks,
  onOpenSpotify,
  onClose,
}: LinkUnmatchedModalProps) {
  const [mode, setMode] = useState<'local' | 'audius'>('audius');
  const [audiusQuery, setAudiusQuery] = useState('');
  const [liveCandidates, setLiveCandidates] = useState<Track[]>([]);
  const [searchingAudius, setSearchingAudius] = useState(false);
  const [audiusNote, setAudiusNote] = useState<string | null>(null);

  const localTracks = catalog.filter((t) => t.source === 'local' && t.playable);
  const catalogCandidates = findAudiusCandidates(track, catalog, audiusQuery);
  const audiusCandidates = (() => {
    const seen = new Set<string>();
    const merged: Track[] = [];
    for (const item of [...liveCandidates, ...catalogCandidates]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
    return merged;
  })();

  const handleLiveAudiusSearch = async () => {
    const q = audiusQuery.trim() || `${track.artist} ${track.title}`.trim();
    if (!q) return;
    setSearchingAudius(true);
    setAudiusNote(null);
    const res = await onlineStreamingService.searchAudiusTracks(q, 12);
    setSearchingAudius(false);
    if (!res.online) {
      setAudiusNote('Offline or Audius unreachable — showing local catalog candidates.');
      return;
    }
    setLiveCandidates(res.tracks);
    if (res.tracks.length === 0) {
      setAudiusNote(`No live Audius tracks found for "${q}".`);
    } else {
      setAudiusNote(`Found ${res.tracks.length} live Audius streams for "${q}".`);
    }
  };

  const handleLocalFilePick = (file: File | undefined) => {
    if (!file) return;
    const ext = file.name.split('.').pop()?.toUpperCase() || 'AUDIO';
    onLink(track.id, {
      mode: 'local',
      filePath: file.name,
      blobUrl: URL.createObjectURL(file),
      formatLabel: `Local · ${ext}`,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="link-unmatched-title"
    >
      <div className="flex max-h-[90dvh] w-full max-w-[560px] flex-col overflow-hidden rounded-2xl border border-[#28282C] bg-[#0e0e13] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#202024] px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 id="link-unmatched-title" className="font-display text-[17px] font-bold text-[#FCFCFC]">
              Link Local File / Match on Audius
            </h2>
            <p className="mt-0.5 truncate text-[12.5px] text-[#707070]">
              {track.title} · {track.artist}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close link track dialog"
            className="rounded-full p-1.5 text-[#707070] hover:bg-[#242428] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto border-b border-[#202024] px-4 py-3 sm:px-6">
          <div className="flex items-center gap-1 rounded-full border border-[#242428] bg-[#141418] p-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'audius'}
              onClick={() => setMode('audius')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                mode === 'audius'
                  ? 'bg-[#D01840] text-[#FCFCFC]'
                  : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
              }`}
            >
              <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Match on Audius</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'local'}
              onClick={() => setMode('local')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                mode === 'local'
                  ? 'bg-[#D01840] text-[#FCFCFC]'
                  : 'text-[#B8B8C0] hover:text-[#FCFCFC]'
              }`}
            >
              <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Link Local File</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          {mode === 'audius' ? (
            <div className="space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleLiveAudiusSearch();
                }}
                className="flex flex-col gap-2 sm:flex-row sm:items-center"
              >
                <div className="relative flex-1">
                  <label htmlFor="audius-match-search" className="sr-only">
                    Search Audius tracks to match
                  </label>
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#707070]"
                    aria-hidden="true"
                  />
                  <input
                    id="audius-match-search"
                    type="search"
                    value={audiusQuery}
                    onChange={(e) => setAudiusQuery(e.target.value)}
                    placeholder={`Search Audius (default: ${track.artist} ${track.title})`}
                    className="h-9.5 w-full rounded-xl border border-[#28282C] bg-[#16161b] pr-3 pl-9.5 text-[16px] text-[#FCFCFC] placeholder-[#707070] focus:border-[#F06078] focus:outline-none sm:text-[12.5px]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searchingAudius}
                  className="inline-flex h-9.5 shrink-0 items-center gap-1.5 rounded-full bg-[#D01840] px-3.5 text-[12px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-50"
                >
                  {searchingAudius ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>Search API</span>
                </button>
              </form>

              {audiusNote && (
                <p className="text-[12px] text-[#B8B8C0]" role="status">
                  {audiusNote}
                </p>
              )}

              <div className="divide-y divide-[#1d1d24] rounded-xl border border-[#202024] bg-[#121216]">
                {audiusCandidates.length === 0 ? (
                  <p className="px-4 py-8 text-center text-[12.5px] text-[#707070]">
                    No Audius tracks match your filter. Try Search API above.
                  </p>
                ) : (
                  audiusCandidates.map((cand) => (
                    <div
                      key={cand.id}
                      className="flex items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-[#18181f]"
                    >
                      <Artwork
                        artwork={cand.artwork}
                        alt={cand.album}
                        sizeClass="w-9 h-9"
                        roundedClass="rounded-md"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-[#FCFCFC]">{cand.title}</p>
                        <p className="truncate text-[11.5px] text-[#707070]">
                          {cand.artist} · {cand.genre} · {formatTime(cand.durationSec)}
                          {cand.id.startsWith('aud-live-') ? ' · Live' : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (cand.id.startsWith('aud-live-')) {
                            onAddOnlineTracks?.([cand]);
                          }
                          onLink(track.id, { mode: 'audius', matchedTrack: cand });
                          onClose();
                        }}
                        className="shrink-0 rounded-full bg-[#242428] px-3 py-1.5 text-[11.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#D01840]"
                      >
                        Match
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-[#34343c] bg-[#141418] px-6 py-6 text-center transition-colors hover:border-[#F06078]/60 hover:bg-[#1a1a20]">
                <FolderPlus className="h-6 w-6 text-[#F06078]" aria-hidden="true" />
                <span className="mt-2 text-[13px] font-semibold text-[#FCFCFC]">
                  Pick a local audio file
                </span>
                <span className="mt-0.5 text-[11.5px] text-[#707070]">
                  FLAC, WAV, ALAC, MP3, or M4A
                </span>
                <input
                  type="file"
                  accept="audio/*"
                  className="sr-only"
                  onChange={(e) => handleLocalFilePick(e.target.files?.[0])}
                />
              </label>

              <div>
                <p className="mb-2 text-[12px] font-medium text-[#B8B8C0]">
                  Or link an existing track from your local vault
                </p>
                <div className="max-h-[210px] divide-y divide-[#1d1d24] overflow-y-auto rounded-xl border border-[#202024] bg-[#121216]">
                  {localTracks.map((loc) => (
                    <div
                      key={loc.id}
                      className="flex items-center gap-3 px-3.5 py-2.5 transition-colors hover:bg-[#18181f]"
                    >
                      <Artwork
                        artwork={loc.artwork}
                        alt={loc.album}
                        sizeClass="w-8.5 h-8.5"
                        roundedClass="rounded-md"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-medium text-[#FCFCFC]">{loc.title}</p>
                        <p className="truncate text-[11px] text-[#707070]">
                          {loc.artist} · {loc.formatLabel}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onLink(track.id, {
                            mode: 'local',
                            filePath: loc.filePath ?? `${loc.artist} - ${loc.title}.flac`,
                            formatLabel: loc.formatLabel,
                            matchedTrackId: loc.id,
                          });
                          onClose();
                        }}
                        className="shrink-0 rounded-full bg-[#242428] px-3 py-1.5 text-[11.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#D01840]"
                      >
                        Link
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#202024] px-6 py-3.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenSpotify(track);
            }}
            className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:text-[#F85038]"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open in Spotify instead</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-4 py-1.5 text-[12.5px] font-medium text-[#B8B8C0] hover:bg-[#242428] hover:text-[#FCFCFC]"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

interface DeletePlaylistModalProps {
  playlist: Playlist;
  mode?: 'delete-local' | 'delete-collab' | 'leave-collab';
  onConfirm: (playlistId: string) => void;
  onClose: () => void;
}

export function DeletePlaylistModal({
  playlist,
  mode = 'delete-local',
  onConfirm,
  onClose,
}: DeletePlaylistModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isLeave = mode === 'leave-collab';
  const isDeleteCollab = mode === 'delete-collab';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-playlist-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[400px] overflow-hidden rounded-2xl border border-[#28282C] bg-[#0e0e13] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
          <h2 id="delete-playlist-title" className="font-display text-[16.5px] font-bold text-[#FCFCFC]">
            {isLeave
              ? 'Leave shared playlist?'
              : isDeleteCollab
              ? 'Delete shared playlist?'
              : 'Remove playlist?'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close remove playlist dialog"
            className="rounded-full p-1.5 text-[#787884] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-3 px-5 py-5">
          <p className="text-[13.5px] leading-relaxed text-[#B8B8C0]">
            {isLeave ? (
              <>
                You will leave{' '}
                <span className="font-semibold text-[#FCFCFC]">&ldquo;{playlist.name}&rdquo;</span>.
                Other collaborators keep their access, and you can rejoin later with an invite link.
              </>
            ) : isDeleteCollab ? (
              <>
                <span className="font-semibold text-[#FCFCFC]">&ldquo;{playlist.name}&rdquo;</span> ({playlist.trackIds.length}{' '}
                {playlist.trackIds.length === 1 ? 'track' : 'tracks'}) will be permanently deleted for you and all collaborators.
              </>
            ) : (
              <>
                <span className="font-semibold text-[#FCFCFC]">&ldquo;{playlist.name}&rdquo;</span> ({playlist.trackIds.length}{' '}
                {playlist.trackIds.length === 1 ? 'track' : 'tracks'}) will be removed from your playlists. Your liked and local tracks stay untouched.
              </>
            )}
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-white/[0.06] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
          >
            Cancel
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => {
              onConfirm(playlist.id);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#D01840] px-4 py-2 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F85038]"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {isLeave ? 'Leave Playlist' : isDeleteCollab ? 'Delete Shared' : 'Remove Playlist'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

export interface ClearOfflineConfirmTarget {
  mode: 'all' | 'playlist';
  playlistName?: string;
  count: number;
  totalBytes: number;
}

interface ClearOfflineModalProps {
  target: ClearOfflineConfirmTarget;
  formatBytes: (bytes: number) => string;
  onConfirm: () => void;
  onClose: () => void;
}

export function ClearOfflineModal({
  target,
  formatBytes,
  onConfirm,
  onClose,
}: ClearOfflineModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const title =
    target.mode === 'playlist'
      ? `Remove offline downloads?`
      : 'Remove all offline music?';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clear-offline-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[420px] overflow-hidden rounded-2xl border border-[#28282C] bg-[#0e0e13] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
          <h2 id="clear-offline-title" className="font-display text-[16.5px] font-bold text-[#FCFCFC]">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close remove offline dialog"
            className="rounded-full p-1.5 text-[#787884] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-3 px-5 py-5">
          <p className="text-[13.5px] leading-relaxed text-[#B8B8C0]">
            {target.mode === 'playlist' ? (
              <>
                Remove{' '}
                <span className="font-semibold text-[#FCFCFC]">
                  {target.count} offline {target.count === 1 ? 'track' : 'tracks'}
                </span>
                {target.totalBytes > 0 ? ` (${formatBytes(target.totalBytes)})` : ''} saved from{' '}
                <span className="font-semibold text-[#FCFCFC]">&ldquo;{target.playlistName}&rdquo;</span>?
                Your playlist tracks and favorites stay intact for online streaming.
              </>
            ) : (
              <>
                This will remove all{' '}
                <span className="font-semibold text-[#FCFCFC]">
                  {target.count} saved offline {target.count === 1 ? 'track' : 'tracks'}
                </span>
                {target.totalBytes > 0 ? ` (${formatBytes(target.totalBytes)})` : ''} from in-app offline storage. Your playlists and liked tracks stay untouched.
              </>
            )}
          </p>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-white/[0.06] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
          >
            Cancel
          </button>
          <button
            type="button"
            autoFocus
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#D01840] px-4 py-2 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F85038]"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{target.mode === 'playlist' ? 'Remove Offline' : 'Remove All'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

interface SharePlaylistModalProps {
  playlist: Playlist;
  tracks: Track[];
  shareUrl: string | null;
  loading: boolean;
  error: string | null;
  sharedBy: string;
  onSharedByChange: (name: string) => void;
  onCreateLink: () => void;
  onStartParty?: () => void;
  onClose: () => void;
}

export function SharePlaylistModal({
  playlist,
  tracks,
  shareUrl,
  loading,
  error,
  sharedBy,
  onSharedByChange,
  onCreateLink,
  onStartParty,
  onClose,
}: SharePlaylistModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const localCount = tracks.filter((t) => t.source === 'local').length;
  const playableOnlineCount = tracks.filter((t) => t.playable && t.source !== 'local').length;

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback handled cleanly by selecting the input
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-playlist-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-[480px] overflow-y-auto rounded-2xl border border-[#28282C] bg-[#0e0e13] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#D01840]/20 text-[#F06078]">
              <Share2 className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="share-playlist-title" className="font-display text-[16px] font-bold text-[#FCFCFC]">
                Share Playlist
              </h2>
              <p className="text-[11.5px] text-[#8e8e98]">
                Send a link so friends can preview, save, or start a party
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share playlist dialog"
            className="rounded-full p-1.5 text-[#787884] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-5">
          <div className="flex items-center gap-3.5 rounded-xl border border-white/[0.06] bg-[#14141c] p-3">
            <Artwork
              artwork={playlist.artwork}
              alt={playlist.name}
              sizeClass="h-12 w-12 shrink-0"
              roundedClass="rounded-lg"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold text-[#FCFCFC]">{playlist.name}</p>
              <p className="text-[12px] text-[#9898a2] tabular-nums">
                {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'} · {playableOnlineCount} playable online
              </p>
            </div>
          </div>

          {localCount > 0 && (
            <p className="rounded-lg border border-white/[0.06] bg-white/[0.03] px-3 py-2 text-[11.5px] text-[#b4b4c0]">
              {localCount} local audio {localCount === 1 ? 'file is' : 'files are'} shared as song metadata only — friends can auto-match them online or play them in Vesper.
            </p>
          )}

          <div>
            <label htmlFor="share-playlist-author" className="mb-1.5 block text-[12px] font-medium text-[#B8B8C0]">
              Shared by (optional)
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="share-playlist-author"
                type="text"
                maxLength={40}
                value={sharedBy}
                onChange={(e) => onSharedByChange(e.target.value)}
                placeholder="Your name"
                className="h-9.5 min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#16161f] px-3 text-[16px] text-[#FCFCFC] placeholder-[#686872] focus:border-[#F06078] focus:outline-none sm:text-[13px]"
              />
              <button
                type="button"
                disabled={loading || tracks.length === 0}
                onClick={onCreateLink}
                className="h-9.5 shrink-0 rounded-lg border border-white/[0.1] bg-[#1c1c26] px-3.5 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#262632] disabled:opacity-50"
              >
                {loading ? 'Generating…' : shareUrl ? 'Refresh Link' : 'Create Link'}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-[#F06078]/35 bg-[#D01840]/15 px-3 py-2 text-[12px] text-[#ffd4dc]">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="share-playlist-url" className="mb-1.5 block text-[12px] font-medium text-[#B8B8C0]">
              Shareable link
            </label>
            {loading && !shareUrl ? (
              <div className="flex h-10 items-center gap-2 rounded-lg border border-white/[0.08] bg-[#14141b] px-3 text-[12.5px] text-[#9898a2]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                <span>Creating share link…</span>
              </div>
            ) : shareUrl ? (
              <div className="space-y-2">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="share-playlist-url"
                    type="text"
                    readOnly
                    value={shareUrl}
                    onFocus={(e) => e.target.select()}
                    className="h-10 min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#14141b] px-3 font-mono text-[16px] text-[#FCFCFC] focus:border-[#F06078] focus:outline-none sm:text-[12px]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                </div>
                {shareUrl.includes('#sp=') && (
                  <p className="text-[11.5px] text-[#8e8e98]">
                    Direct link — works across web and desktop without a server.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[12px] text-[#7a7a86]">
                Click Create Link to generate a shareable playlist URL.
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-5 py-3.5">
          {onStartParty ? (
            <button
              type="button"
              onClick={onStartParty}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.07] px-3.5 py-2 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12]"
            >
              <Users className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
              <span>Start Party with Playlist</span>
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

interface SharedPlaylistPreviewModalProps {
  shared: SharedPlaylistPayload | null;
  loading: boolean;
  error: string | null;
  onSaveToPlaylists: (shared: SharedPlaylistPayload) => void;
  onPlayNow: (shared: SharedPlaylistPayload) => void;
  onStartParty: (shared: SharedPlaylistPayload) => void;
  onClose: () => void;
}

export function SharedPlaylistPreviewModal({
  shared,
  loading,
  error,
  onSaveToPlaylists,
  onPlayNow,
  onStartParty,
  onClose,
}: SharedPlaylistPreviewModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const previewTracks = useMemo(
    () => (shared ? shared.tracks.map(sharedTrackToTrack) : []),
    [shared]
  );
  const playableCount = previewTracks.filter((t) => t.playable).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shared-preview-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-[540px] flex-col overflow-hidden rounded-2xl border border-[#28282C] bg-[#0e0e13] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#D01840]/20 text-[#F06078]">
              <Link2 className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2 id="shared-preview-title" className="font-display text-[16px] font-bold text-[#FCFCFC]">
              Shared Playlist
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shared playlist dialog"
            className="rounded-full p-1.5 text-[#787884] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#F06078]" aria-hidden="true" />
              <p className="text-[13px] text-[#9898a2]">Loading shared playlist…</p>
            </div>
          ) : error || !shared ? (
            <div className="rounded-xl border border-[#F06078]/35 bg-[#D01840]/12 p-4 text-[13px] text-[#ffd4dc]">
              {error || 'This shared playlist could not be loaded.'}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-4 rounded-xl border border-white/[0.06] bg-[#14141c] p-3.5">
                <Artwork
                  artwork={{
                    imageUrl: shared.coverUrl,
                    palette: shared.palette,
                    motif: shared.motif,
                    monogram: shared.name.slice(0, 2).toUpperCase(),
                  }}
                  alt={shared.name}
                  sizeClass="h-16 w-16 shrink-0"
                  roundedClass="rounded-lg"
                />
                <div className="min-w-0 flex-1">
                  {shared.sharedBy && (
                    <p className="text-[11px] font-medium text-[#F06078]">
                      Shared by {shared.sharedBy}
                    </p>
                  )}
                  <h3 className="truncate font-display text-[18px] font-bold text-[#FCFCFC]">
                    {shared.name}
                  </h3>
                  {shared.description && (
                    <p className="mt-0.5 line-clamp-2 text-[12px] text-[#9898a2]">
                      {shared.description}
                    </p>
                  )}
                  <p className="mt-1 text-[11.5px] text-[#7c7c88] tabular-nums">
                    {shared.tracks.length} tracks · {playableCount} playable
                  </p>
                </div>
              </div>

              <div className="max-h-[280px] space-y-1 overflow-y-auto rounded-xl border border-white/[0.06] bg-[#111117] p-2">
                {previewTracks.map((t, idx) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 hover:bg-white/[0.04]"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span className="w-5 shrink-0 text-right font-mono text-[11px] text-[#666672]">
                        {idx + 1}
                      </span>
                      <Artwork
                        artwork={t.artwork}
                        alt={t.title}
                        sizeClass="h-8 w-8 shrink-0"
                        roundedClass="rounded"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-medium text-[#FCFCFC]">{t.title}</p>
                        <p className="truncate text-[11px] text-[#8e8e98]">{t.artist}</p>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-[#7a7a86] tabular-nums">
                      {formatTime(t.durationSec)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {shared && !loading && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-5 py-3.5">
            <button
              type="button"
              onClick={() => onStartParty(shared)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.07] px-3.5 py-2 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12]"
            >
              <Users className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
              <span>Start Party</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSaveToPlaylists(shared)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#1a1a23] px-3.5 py-2 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#252530]"
              >
                <Plus className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                <span>Save to Playlists</span>
              </button>
              <button
                type="button"
                onClick={() => onPlayNow(shared)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#D01840] px-4 py-2 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
              >
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Play Now</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface ShareTrackModalProps {
  track: Track;
  shareUrl: string | null;
  loading: boolean;
  error: string | null;
  sharedBy: string;
  onSharedByChange: (name: string) => void;
  onCreateLink: () => void;
  onClose: () => void;
}

export function ShareTrackModal({
  track,
  shareUrl,
  loading,
  error,
  sharedBy,
  onSharedByChange,
  onCreateLink,
  onClose,
}: ShareTrackModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback: user can copy directly from input field
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-track-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90dvh] w-full max-w-[460px] overflow-y-auto rounded-2xl border border-[#28282C] bg-[#0e0e13] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#D01840]/20 text-[#F06078]">
              <Share2 className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="share-track-title" className="font-display text-[16px] font-bold text-[#FCFCFC]">
                Share Track
              </h2>
              <p className="text-[11.5px] text-[#8e8e98]">
                Send a direct Vesper link to listen, queue, or save this song
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share track dialog"
            className="rounded-full p-1.5 text-[#787884] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-5">
          <div className="flex items-center gap-3.5 rounded-xl border border-white/[0.06] bg-[#14141c] p-3">
            <Artwork
              artwork={track.artwork}
              alt={track.title}
              sizeClass="h-12 w-12 shrink-0"
              roundedClass="rounded-lg"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-semibold text-[#FCFCFC]">
                {formatDisplayTitle(track.title, track.artist)}
              </p>
              <p className="truncate text-[12px] text-[#9898a2]">
                {formatDisplayArtist(track.artist)} ·{' '}
                <span className="font-mono tabular-nums">
                  {track.isPreview ? '0:30' : formatTime(track.durationSec)}
                </span>
              </p>
            </div>
          </div>

          {track.source === 'local' && (
            <p className="rounded-lg border border-white/[0.06] bg-white/[0.03] px-3 py-2 text-[11.5px] text-[#b4b4c0]">
              Local audio files share as song metadata only — friends can match or save this title in Vesper.
            </p>
          )}

          <div>
            <label htmlFor="share-track-author" className="mb-1.5 block text-[12px] font-medium text-[#B8B8C0]">
              Shared by (optional)
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="share-track-author"
                type="text"
                maxLength={40}
                value={sharedBy}
                onChange={(e) => onSharedByChange(e.target.value)}
                placeholder="Your name"
                className="h-9.5 min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#16161f] px-3 text-[16px] text-[#FCFCFC] placeholder-[#686872] focus:border-[#F06078] focus:outline-none sm:text-[13px]"
              />
              <button
                type="button"
                disabled={loading}
                onClick={onCreateLink}
                className="h-9.5 shrink-0 rounded-lg border border-white/[0.1] bg-[#1c1c26] px-3.5 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#262632] disabled:opacity-50 whitespace-nowrap"
              >
                {loading ? 'Generating…' : shareUrl ? 'Refresh Link' : 'Create Link'}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-[#F06078]/35 bg-[#D01840]/15 px-3 py-2 text-[12px] text-[#ffd4dc]">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="share-track-url" className="mb-1.5 block text-[12px] font-medium text-[#B8B8C0]">
              Shareable link
            </label>
            {loading && !shareUrl ? (
              <div className="flex h-10 items-center gap-2 rounded-lg border border-white/[0.08] bg-[#14141b] px-3 text-[12.5px] text-[#9898a2]">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F06078]" aria-hidden="true" />
                <span>Creating share link…</span>
              </div>
            ) : shareUrl ? (
              <div className="space-y-2">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="share-track-url"
                    type="text"
                    readOnly
                    value={shareUrl}
                    onFocus={(e) => e.target.select()}
                    className="h-10 min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#14141b] px-3 font-mono text-[16px] text-[#FCFCFC] focus:border-[#F06078] focus:outline-none sm:text-[12px]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                </div>
                {shareUrl.includes('#st=') && (
                  <p className="text-[11.5px] text-[#8e8e98]">
                    Direct link — works across web and desktop without a server.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-[12px] text-[#7a7a86]">
                Click Create Link to generate a shareable song URL.
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-white/[0.06] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-[12.5px] font-medium text-[#B8B8C0] transition-colors hover:bg-white/[0.06] hover:text-[#FCFCFC]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

interface SharedTrackPreviewModalProps {
  shared: SharedTrackPayload | null;
  loading: boolean;
  error: string | null;
  playlists?: Playlist[];
  likedTrackIds?: Set<string>;
  onPlayNow: (shared: SharedTrackPayload) => void;
  onQueueNext: (shared: SharedTrackPayload) => void;
  onToggleLike: (shared: SharedTrackPayload) => void;
  onAddToPlaylist?: (shared: SharedTrackPayload, playlistId: string) => void;
  onClose: () => void;
}

export function SharedTrackPreviewModal({
  shared,
  loading,
  error,
  playlists = [],
  likedTrackIds,
  onPlayNow,
  onQueueNext,
  onToggleLike,
  onAddToPlaylist,
  onClose,
}: SharedTrackPreviewModalProps) {
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>(playlists[0]?.id ?? '');
  const [addedToPlaylistName, setAddedToPlaylistName] = useState<string | null>(null);
  const [queuedNotice, setQueuedNotice] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!selectedPlaylistId && playlists[0]?.id) {
      setSelectedPlaylistId(playlists[0].id);
    }
  }, [playlists, selectedPlaylistId]);

  const track = useMemo(() => (shared ? sharedTrackToTrack(shared.track) : null), [shared]);
  const isLiked = Boolean(track && likedTrackIds?.has(track.id));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shared-track-preview-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-[490px] flex-col overflow-hidden rounded-2xl border border-[#28282C] bg-[#0e0e13] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#D01840]/20 text-[#F06078]">
              <Music2 className="h-4 w-4" aria-hidden="true" />
            </div>
            <h2 id="shared-track-preview-title" className="font-display text-[16px] font-bold text-[#FCFCFC]">
              Shared Song
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shared song dialog"
            className="rounded-full p-1.5 text-[#787884] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#F06078]" aria-hidden="true" />
              <p className="text-[13px] text-[#9898a2]">Loading shared song…</p>
            </div>
          ) : error || !shared || !track ? (
            <div className="rounded-xl border border-[#F06078]/35 bg-[#D01840]/12 p-4 text-[13px] text-[#ffd4dc]">
              {error || 'This shared song could not be loaded.'}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-4 rounded-xl border border-white/[0.06] bg-[#14141c] p-3.5">
                <Artwork
                  artwork={track.artwork}
                  alt={track.title}
                  sizeClass="h-18 w-18 shrink-0"
                  roundedClass="rounded-lg"
                />
                <div className="min-w-0 flex-1">
                  {shared.sharedBy && (
                    <p className="text-[11px] font-medium text-[#F06078]">
                      Shared by {shared.sharedBy}
                    </p>
                  )}
                  <h3 className="truncate font-display text-[17.5px] font-bold text-[#FCFCFC]">
                    {formatDisplayTitle(track.title, track.artist)}
                  </h3>
                  <p className="truncate text-[13px] text-[#b4b4c0]">
                    {formatDisplayArtist(track.artist)}
                  </p>
                  <p className="mt-1 font-mono text-[11.5px] text-[#7c7c88] tabular-nums">
                    {track.isPreview ? '0:30' : formatTime(track.durationSec)} ·{' '}
                    {track.playable ? track.formatLabel : 'Metadata only'}
                  </p>
                </div>
              </div>

              {playlists.length > 0 && onAddToPlaylist && (
                <div className="rounded-xl border border-white/[0.06] bg-[#111117] p-3">
                  <label htmlFor="shared-track-playlist" className="mb-1.5 block text-[11.5px] font-medium text-[#9e9eae]">
                    Save to a playlist
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <select
                      id="shared-track-playlist"
                      value={selectedPlaylistId}
                      onChange={(e) => {
                        setSelectedPlaylistId(e.target.value);
                        setAddedToPlaylistName(null);
                      }}
                      className="h-9 min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-[#16161f] px-2.5 text-[16px] text-[#FCFCFC] focus:border-[#F06078] focus:outline-none sm:text-[12.5px]"
                    >
                      {playlists.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          {pl.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!selectedPlaylistId}
                      onClick={() => {
                        if (!selectedPlaylistId) return;
                        onAddToPlaylist(shared, selectedPlaylistId);
                        const found = playlists.find((p) => p.id === selectedPlaylistId);
                        setAddedToPlaylistName(found?.name ?? 'Playlist');
                      }}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 text-[12px] font-semibold text-[#FCFCFC] transition-colors hover:bg-white/[0.14] disabled:opacity-40 whitespace-nowrap"
                    >
                      {addedToPlaylistName ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#70d69c]" aria-hidden="true" />
                          <span>Added</span>
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                          <span>Add</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {shared && !loading && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-5 py-3.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onQueueNext(shared);
                  setQueuedNotice(true);
                  window.setTimeout(() => setQueuedNotice(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.07] px-3 py-2 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.12] whitespace-nowrap"
              >
                <ListPlus className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                <span>{queuedNotice ? 'Queued' : 'Queue Next'}</span>
              </button>
              <button
                type="button"
                onClick={() => onToggleLike(shared)}
                aria-pressed={isLiked}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                  isLiked
                    ? 'bg-[#D01840]/25 text-[#F06078] ring-1 ring-[#F06078]/40'
                    : 'bg-white/[0.07] text-[#FCFCFC] hover:bg-white/[0.12]'
                }`}
              >
                <Heart className={`h-3.5 w-3.5 ${isLiked ? 'fill-current' : ''}`} aria-hidden="true" />
                <span>{isLiked ? 'Liked' : 'Save to Liked'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => onPlayNow(shared)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#D01840] px-4 py-2 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Play Now</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
