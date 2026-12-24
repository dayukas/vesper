import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  HardDriveDownload,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type { OfflineQualityPreference, Track } from '../types/music';
import { formatTime } from '../utils/formatters';
import {
  evaluateOfflineCandidate,
  formatBytes,
  getExpectedFullDurationSec,
  getProviderTierLabel,
  getTrackProviderKey,
  isPreviewOnlyTrack,
  isSavedTrackDurationMismatch,
  type OfflineCandidateEvaluation,
} from '../utils/offline';
import { buildCleanResolverQuery, getCleanTitleOnly } from '../services/fullTrackResolverService';
import { searchOfflineCandidatesForTrack } from '../services/offlineCacheService';
import { Artwork } from './Artwork';

interface DownloadSourcePickerModalProps {
  open: boolean;
  track: Track | null;
  initialMode?: 'offline' | 'file';
  allowPreviewFallback: boolean;
  quality: OfflineQualityPreference;
  disabledProviders: string[];
  strictMatch: boolean;
  onClose: () => void;
  onPauseMainPlayer?: () => void;
  onChooseOfflineCandidate: (track: Track, candidate: Track) => Promise<void> | void;
  onDownloadFileCandidate: (track: Track, candidate: Track) => Promise<void> | void;
}

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  audius: 'Audius',
  hearthis: 'HearThis.at',
  fma: 'Free Music Archive',
  archive: 'Internet Archive',
  phishin: 'Phish.in',
  openverse: 'Openverse',
  ccmixter: 'ccMixter',
  wikimedia: 'Wikimedia',
  itunes: 'iTunes',
  deezer: 'Deezer',
};

function formatDeltaLabel(deltaSec: number | null | undefined): string | null {
  if (deltaSec === null || deltaSec === undefined || !Number.isFinite(deltaSec)) return null;
  if (Math.abs(deltaSec) <= 3) return 'exact length';
  return `${deltaSec > 0 ? '+' : ''}${deltaSec}s`;
}

export function DownloadSourcePickerModal({
  open,
  track,
  initialMode = 'offline',
  allowPreviewFallback,
  quality,
  disabledProviders,
  strictMatch,
  onClose,
  onPauseMainPlayer,
  onChooseOfflineCandidate,
  onDownloadFileCandidate,
}: DownloadSourcePickerModalProps) {
  const [query, setQuery] = useState('');
  const [includePreviews, setIncludePreviews] = useState(allowPreviewFallback);
  const [useStrictMatch, setUseStrictMatch] = useState(strictMatch);
  const [showAllUnverified, setShowAllUnverified] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Track[]>([]);
  const [verifiedCount, setVerifiedCount] = useState(0);
  const [savingUrl, setSavingUrl] = useState<string | null>(null);
  const [savingMode, setSavingMode] = useState<'offline' | 'file' | null>(null);
  const [auditionUrl, setAuditionUrl] = useState<string | null>(null);
  const [auditionLoading, setAuditionLoading] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const stopAudition = () => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    setAuditionUrl(null);
    setAuditionLoading(false);
  };

  useEffect(() => {
    if (!open || !track) {
      abortRef.current?.abort();
      stopAudition();
      return;
    }
    const defaultQuery = buildCleanResolverQuery(track.title, track.artist) || track.title;
    setQuery(defaultQuery);
    setIncludePreviews(allowPreviewFallback);
    setUseStrictMatch(strictMatch);
    setShowAllUnverified(false);
    setError(null);
    setCandidates([]);
    setVerifiedCount(0);
    setSavingUrl(null);
    setSavingMode(null);
    stopAudition();

    const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
    void runSearch(defaultQuery, {
      previews: allowPreviewFallback,
      strict: strictMatch,
      unverified: false,
      targetTrack: track,
    });

    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
      stopAudition();
    };
    // Intentionally reset only when opening or switching track
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, track?.id]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopAudition();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const runSearch = async (
    nextQuery: string,
    opts?: { previews?: boolean; strict?: boolean; unverified?: boolean; targetTrack?: Track }
  ) => {
    const activeTrack = opts?.targetTrack ?? track;
    if (!activeTrack) return;
    const clean = nextQuery.trim();
    if (!clean) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    stopAudition();

    setLoading(true);
    setError(null);
    try {
      const res = await searchOfflineCandidatesForTrack(activeTrack, clean, {
        allowPreviewFallback: opts?.previews ?? includePreviews,
        quality,
        disabledProviders,
        strictMatch: opts?.strict ?? useStrictMatch,
        includeUnverified: opts?.unverified ?? showAllUnverified,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setCandidates(res.tracks);
      setVerifiedCount(res.verifiedCount ?? 0);
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to search download sources.');
      setCandidates([]);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const toggleAudition = (cand: Track) => {
    const url = cand.streamUrl;
    if (!url) return;
    if (auditionUrl === url) {
      stopAudition();
      return;
    }
    onPauseMainPlayer?.();
    let audio = audioRef.current;
    if (!audio) {
      audio = new Audio();
      audio.preload = 'none';
      audio.addEventListener('ended', () => {
        setAuditionUrl(null);
        setAuditionLoading(false);
      });
      audio.addEventListener('error', () => {
        setAuditionUrl(null);
        setAuditionLoading(false);
        setError('Could not preview that source directly in-app. Try another source or save it.');
      });
      audio.addEventListener('playing', () => setAuditionLoading(false));
      audioRef.current = audio;
    }
    setError(null);
    setAuditionUrl(url);
    setAuditionLoading(true);
    audio.src = url;
    void audio.play().catch(() => {
      setAuditionLoading(false);
      setAuditionUrl(null);
    });
  };

  const evaluatedRows = useMemo(() => {
    if (!track) return [] as Array<{ cand: Track; evalStrict: OfflineCandidateEvaluation; evalRelaxed: OfflineCandidateEvaluation }>;
    return candidates.map((cand) => ({
      cand,
      evalStrict: evaluateOfflineCandidate(track, cand, {
        allowPreviewFallback: includePreviews,
        quality,
        disabledProviders,
        strictMatch: useStrictMatch,
        relaxed: false,
      }),
      evalRelaxed: evaluateOfflineCandidate(track, cand, {
        allowPreviewFallback: includePreviews,
        quality,
        disabledProviders,
        strictMatch: false,
        relaxed: true,
      }),
    }));
  }, [candidates, track, includePreviews, quality, disabledProviders, useStrictMatch]);

  if (!open || !track) return null;

  const expectedSec = getExpectedFullDurationSec(track);
  const currentMismatch = isSavedTrackDurationMismatch(track);
  const titleOnly = getCleanTitleOnly(track.title) || track.title;
  const artistTitleQuery = buildCleanResolverQuery(track.title, track.artist) || track.title;

  const handleSave = async (cand: Track) => {
    if (!cand.streamUrl || savingUrl) return;
    stopAudition();
    setSavingUrl(cand.streamUrl);
    setSavingMode('offline');
    try {
      await onChooseOfflineCandidate(track, cand);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save that source offline.');
    } finally {
      setSavingUrl(null);
      setSavingMode(null);
    }
  };

  const handleDownloadFile = async (cand: Track) => {
    if (!cand.streamUrl || savingUrl) return;
    stopAudition();
    setSavingUrl(cand.streamUrl);
    setSavingMode('file');
    try {
      await onDownloadFileCandidate(track, cand);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not download file from that source.');
    } finally {
      setSavingUrl(null);
      setSavingMode(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="download-source-picker-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          stopAudition();
          onClose();
        }
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/[0.1] bg-[#101015] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <Artwork artwork={track.artwork} alt={track.title} sizeClass="h-12 w-12" roundedClass="rounded-lg" />
            <div className="min-w-0">
              <h2
                id="download-source-picker-title"
                className="truncate font-display text-[17px] font-semibold text-[#FCFCFC]"
              >
                Choose Download Source
              </h2>
              <p className="mt-0.5 truncate text-[12.5px] text-[#9696a4]">
                <span className="text-[#d4d4de]">{track.title}</span> · {track.artist}
                {expectedSec > 0 && (
                  <span className="ml-1.5 font-mono text-[#7c7c88] tabular-nums">
                    · Expected {formatTime(expectedSec)}
                  </span>
                )}
              </p>
              {track.offlineCached && (
                <p
                  className={`mt-1 inline-flex items-center gap-1.5 text-[11.5px] ${
                    currentMismatch.mismatch ? 'text-[#ff9385]' : 'text-[#70d69c]'
                  }`}
                >
                  {currentMismatch.mismatch ? (
                    <>
                      <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>
                        Current copy is {formatTime(track.durationSec)} (
                        {currentMismatch.deltaSec && currentMismatch.deltaSec > 0 ? '+' : ''}
                        {currentMismatch.deltaSec}s off expected length) — pick the right version below.
                      </span>
                    </>
                  ) : (
                    <>
                      <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>
                        Saved offline · {formatTime(track.durationSec)}
                        {track.offlineSizeBytes ? ` · ${formatBytes(track.offlineSizeBytes)}` : ''}
                      </span>
                    </>
                  )}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopAudition();
              onClose();
            }}
            aria-label="Close choose download source modal"
            className="rounded-full p-1.5 text-[#7c7c88] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>

        {/* Search Controls */}
        <div className="border-b border-white/[0.06] bg-[#0c0c10] px-5 py-3.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch(query);
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-[#707078]"
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search artist and song title..."
                aria-label="Search audio source query"
                className="h-9.5 w-full rounded-full border border-white/[0.1] bg-[#14141b] pr-8 pl-9.5 text-[14px] text-[#FCFCFC] placeholder-[#707078] focus:border-white/30 focus:outline-none sm:text-[13px]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear source search query"
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-[#707078] hover:text-[#FCFCFC]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={loading || !query.trim()}
              className="inline-flex h-9.5 shrink-0 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#e82952] disabled:opacity-45 whitespace-nowrap"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Search className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>Search</span>
            </button>
          </form>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#8e8e98]">
              <span>Quick query:</span>
              <button
                type="button"
                onClick={() => {
                  setQuery(artistTitleQuery);
                  void runSearch(artistTitleQuery);
                }}
                className="text-[#c8c8d4] underline-offset-4 hover:text-[#F06078] hover:underline whitespace-nowrap"
              >
                Artist + Title
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuery(titleOnly);
                  void runSearch(titleOnly);
                }}
                className="text-[#c8c8d4] underline-offset-4 hover:text-[#F06078] hover:underline whitespace-nowrap"
              >
                Title only
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[#b8b8c4]">
              <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={useStrictMatch}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setUseStrictMatch(next);
                    void runSearch(query, { strict: next });
                  }}
                  className="h-3.5 w-3.5 accent-[#D01840]"
                />
                <span>Strict match</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={includePreviews}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setIncludePreviews(next);
                    void runSearch(query, { previews: next });
                  }}
                  className="h-3.5 w-3.5 accent-[#D01840]"
                />
                <span>30s previews</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={showAllUnverified}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setShowAllUnverified(next);
                    void runSearch(query, { unverified: next });
                  }}
                  className="h-3.5 w-3.5 accent-[#D01840]"
                />
                <span>Show all</span>
              </label>
            </div>
          </div>
        </div>

        {/* Results */}
        <div className="min-h-[240px] flex-1 overflow-y-auto px-5 py-3">
          {error && (
            <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-[#F85038]/30 bg-[#1c1112] px-3 py-2 text-[12px] text-[#ff9385]">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                aria-label="Dismiss error"
                className="text-[#b58a85] hover:text-[#FCFCFC]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {loading ? (
            <div className="flex flex-col items-center justify-center gap-2 py-14 text-[13px] text-[#9696a4]">
              <Loader2 className="h-5 w-5 animate-spin text-[#F06078]" aria-hidden="true" />
              <span>Searching downloadable sources…</span>
            </div>
          ) : evaluatedRows.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <p className="text-[13.5px] text-[#d4d4de]">
                No matching sources found for &ldquo;{query}&rdquo;.
              </p>
              <p className="max-w-md text-[12px] text-[#8e8e98]">
                Try turning off <strong className="text-[#FCFCFC]">Strict match</strong>, enabling{' '}
                <strong className="text-[#FCFCFC]">30s previews</strong>, or checking{' '}
                <strong className="text-[#FCFCFC]">Show all</strong> to browse raw results.
              </p>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                {useStrictMatch && (
                  <button
                    type="button"
                    onClick={() => {
                      setUseStrictMatch(false);
                      void runSearch(query, { strict: false });
                    }}
                    className="rounded-full bg-white/[0.08] px-3.5 py-1.5 text-[12px] font-medium text-[#FCFCFC] hover:bg-white/[0.14]"
                  >
                    Try relaxed match
                  </button>
                )}
                {!includePreviews && (
                  <button
                    type="button"
                    onClick={() => {
                      setIncludePreviews(true);
                      void runSearch(query, { previews: true });
                    }}
                    className="rounded-full bg-white/[0.08] px-3.5 py-1.5 text-[12px] font-medium text-[#FCFCFC] hover:bg-white/[0.14]"
                  >
                    Include 30s previews
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowAllUnverified(true);
                    void runSearch(query, { unverified: true });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#D01840] px-3.5 py-1.5 text-[12px] font-medium text-[#FCFCFC] hover:bg-[#e82952]"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Show all results</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="mb-2 text-[11.5px] text-[#7c7c88] tabular-nums">
                {evaluatedRows.length} source{evaluatedRows.length === 1 ? '' : 's'}
                {verifiedCount > 0 ? ` · ${verifiedCount} verified match${verifiedCount === 1 ? '' : 'es'}` : ''}
                {' · Click play to preview before saving'}
              </p>

              <div className="divide-y divide-white/[0.06]">
                {evaluatedRows.map(({ cand, evalStrict, evalRelaxed }) => {
                  const providerKey = getTrackProviderKey(cand);
                  const providerName = PROVIDER_DISPLAY_NAMES[providerKey] ?? providerKey;
                  const tierLabel = getProviderTierLabel(providerKey);
                  const isPreview = isPreviewOnlyTrack(cand);
                  const activeEval = evalStrict.accepted ? evalStrict : evalRelaxed;
                  const isAuditioning = auditionUrl === cand.streamUrl;
                  const isBusy = savingUrl === cand.streamUrl;
                  const deltaSec =
                    !isPreview && expectedSec > 45 && cand.durationSec > 45
                      ? Math.round(cand.durationSec - expectedSec)
                      : null;
                  const deltaLabel = formatDeltaLabel(deltaSec);
                  const lengthWarn = deltaSec !== null && Math.abs(deltaSec) > 25;

                  return (
                    <div
                      key={cand.streamUrl || cand.id}
                      className="flex flex-wrap items-center gap-3 py-3 sm:flex-nowrap"
                    >
                      <button
                        type="button"
                        onClick={() => toggleAudition(cand)}
                        aria-label={isAuditioning ? `Pause preview of ${cand.title}` : `Preview ${cand.title} from ${providerName}`}
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                          isAuditioning
                            ? 'bg-[#D01840] text-[#FCFCFC]'
                            : 'bg-white/[0.08] text-[#FCFCFC] hover:bg-white/[0.16]'
                        }`}
                      >
                        {isAuditioning && auditionLoading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : isAuditioning ? (
                          <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        ) : (
                          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-medium text-[#FCFCFC]">
                          {cand.title}
                        </p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-[#8e8e98]">
                          <span className="truncate text-[#b8b8c4]">{cand.artist}</span>
                          <span aria-hidden="true">·</span>
                          <span>{providerName}</span>
                          <span className="text-[#6c6c78]">({tierLabel})</span>
                          {cand.formatLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{cand.formatLabel}</span>
                            </>
                          )}
                        </p>
                        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] tabular-nums">
                          {isPreview ? (
                            <span className="font-medium text-[#F06078]">30s official preview</span>
                          ) : (
                            <span className={lengthWarn ? 'font-medium text-[#ff9385]' : 'text-[#70d69c]'}>
                              {cand.durationSec > 0 ? formatTime(cand.durationSec) : 'Full audio'}
                              {deltaLabel ? ` (${deltaLabel})` : ''}
                            </span>
                          )}
                          <span aria-hidden="true" className="text-[#555560]">·</span>
                          {evalStrict.accepted ? (
                            <span
                              className={
                                activeEval.matchPercent >= 88
                                  ? 'text-[#70d69c]'
                                  : activeEval.matchPercent >= 74
                                  ? 'text-[#d4d4de]'
                                  : 'text-[#e8b86d]'
                              }
                            >
                              {activeEval.matchLabel} · {activeEval.matchPercent}%
                            </span>
                          ) : evalRelaxed.accepted ? (
                            <span className="text-[#e8b86d]">
                              {evalStrict.rejectReason || `Relaxed match · ${evalRelaxed.matchPercent}%`}
                            </span>
                          ) : (
                            <span className="text-[#ff9385]">
                              {evalStrict.rejectReason || 'Unverified match'}
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5 pl-12 sm:pl-0">
                        <button
                          type="button"
                          disabled={Boolean(savingUrl)}
                          onClick={() => void handleSave(cand)}
                          className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors whitespace-nowrap disabled:opacity-50 ${
                            initialMode === 'offline'
                              ? 'bg-[#D01840] text-[#FCFCFC] hover:bg-[#e82952]'
                              : 'bg-white/[0.08] text-[#FCFCFC] hover:bg-white/[0.15]'
                          }`}
                        >
                          {isBusy && savingMode === 'offline' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <HardDriveDownload className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{track.offlineCached ? 'Replace' : 'Save Offline'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(savingUrl)}
                          onClick={() => void handleDownloadFile(cand)}
                          title="Download audio file to device"
                          aria-label={`Download ${cand.title} file from ${providerName}`}
                          className={`inline-flex h-8 items-center justify-center rounded-full px-2.5 text-[12px] font-medium transition-colors whitespace-nowrap disabled:opacity-50 ${
                            initialMode === 'file'
                              ? 'bg-[#70d69c] text-[#070709] hover:bg-[#8be4b1]'
                              : 'bg-white/[0.06] text-[#B8B8C0] hover:bg-white/[0.14] hover:text-[#70d69c]'
                          }`}
                        >
                          {isBusy && savingMode === 'file' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          {initialMode === 'file' && <span className="ml-1">File</span>}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
