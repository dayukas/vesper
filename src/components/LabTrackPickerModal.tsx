import { useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen, Loader2, Search, X } from 'lucide-react';
import type { Playlist, Track } from '../types/music';
import { deezerService } from '../services/deezerService';
import { isDirectDeckTrack } from '../utils/labsMixer';
import { formatDisplayArtist, formatDisplayTitle, formatTime, normalizeText } from '../utils/formatters';
import { isTrackAvailableOffline } from '../utils/offline';
import { Artwork } from './Artwork';

type PickerTab = 'search' | 'library';
type LibraryFilter = 'all' | 'liked' | 'offline' | `pl:${string}`;

export interface LabTrackPickerModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  actionLabel?: string;
  /** When true, only direct Web-Audio streamable tracks (no YouTube iframes) are shown. */
  directOnly?: boolean;
  libraryTracks: Track[];
  playlists?: Playlist[];
  likedTrackIds?: Set<string>;
  onSelectTrack: (track: Track) => void;
  onPickLocalFile?: () => void;
  onClose: () => void;
}

export function LabTrackPickerModal({
  open,
  title,
  subtitle,
  actionLabel = 'Load',
  directOnly = true,
  libraryTracks,
  playlists = [],
  likedTrackIds,
  onSelectTrack,
  onPickLocalFile,
  onClose,
}: LabTrackPickerModalProps) {
  const [tab, setTab] = useState<PickerTab>('search');
  const [query, setQuery] = useState('');
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>('all');
  const [onlineResults, setOnlineResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Focus input on open and close on Escape
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => inputRef.current?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  // Debounced online search (Deezer direct previews safe for Web Audio FX & dual-deck)
  useEffect(() => {
    if (!open || tab !== 'search') return;
    const clean = query.trim();
    if (!clean) {
      setOnlineResults([]);
      setSearching(false);
      setSearchError(null);
      setHasSearched(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      const res = await deezerService.searchTracks(clean, 18, controller.signal);
      if (controller.signal.aborted) return;
      const filtered = directOnly
        ? res.tracks.filter((t) => isDirectDeckTrack(t))
        : res.tracks.filter((t) => t.playable);
      setOnlineResults(filtered);
      setHasSearched(true);
      setSearching(false);
      if (!res.online) {
        setSearchError('Online catalog unavailable right now. Try My Library or a local file.');
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, tab, query, directOnly]);

  const trackById = useMemo(
    () => new Map(libraryTracks.map((t) => [t.id, t])),
    [libraryTracks]
  );

  const eligibleLibraryTracks = useMemo(() => {
    return libraryTracks.filter((t) => (directOnly ? isDirectDeckTrack(t) : t.playable));
  }, [libraryTracks, directOnly]);

  const visiblePlaylists = useMemo(() => {
    return playlists
      .map((pl) => ({
        pl,
        count: pl.trackIds.reduce((acc, id) => {
          const t = trackById.get(id);
          if (!t) return acc;
          return acc + ((directOnly ? isDirectDeckTrack(t) : t.playable) ? 1 : 0);
        }, 0),
      }))
      .filter((entry) => entry.count > 0);
  }, [playlists, trackById, directOnly]);

  const filteredLibrary = useMemo(() => {
    let base: Track[] = eligibleLibraryTracks;
    if (libraryFilter === 'liked' && likedTrackIds) {
      base = eligibleLibraryTracks.filter((t) => likedTrackIds.has(t.id));
    } else if (libraryFilter === 'offline') {
      base = eligibleLibraryTracks.filter((t) => isTrackAvailableOffline(t));
    } else if (libraryFilter.startsWith('pl:')) {
      const plId = libraryFilter.slice(3);
      const pl = playlists.find((p) => p.id === plId);
      base = pl
        ? pl.trackIds
            .map((id) => trackById.get(id))
            .filter((t): t is Track => Boolean(t && (directOnly ? isDirectDeckTrack(t) : t.playable)))
        : [];
    }

    const q = normalizeText(query);
    if (!q) return base;
    return base.filter((t) => {
      const hay = normalizeText(`${t.title} ${t.artist} ${t.album ?? ''} ${t.genre ?? ''}`);
      return hay.includes(q);
    });
  }, [eligibleLibraryTracks, libraryFilter, likedTrackIds, playlists, trackById, directOnly, query]);

  if (!open) return null;

  const displayedTracks = tab === 'search' ? onlineResults : filteredLibrary;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-[580px] flex-col overflow-hidden rounded-2xl bg-[#0B0B10] shadow-[0_24px_80px_rgba(0,0,0,0.85)] ring-1 ring-white/[0.1]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.06] px-5 pt-4 pb-3">
          <div className="min-w-0">
            <h2 className="truncate font-display text-[17px] font-bold text-[#FCFCFC]">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-[12px] text-[#8d8d9b]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close track picker"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#b4b4c4] transition-colors hover:bg-white/[0.14] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Tabs & Search */}
        <div className="space-y-3 border-b border-white/[0.06] px-5 py-3">
          <div className="flex items-center gap-5">
            {(
              [
                { id: 'search', label: 'Search Online' },
                { id: 'library', label: `My Library (${eligibleLibraryTracks.length})` },
              ] as const
            ).map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`relative pb-1 text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
                    active ? 'text-[#FCFCFC]' : 'text-[#848494] hover:text-[#FCFCFC]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute right-0 -bottom-[1px] left-0 h-[2px] rounded-full bg-[#D01840]"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3 h-4 w-4 text-[#7c7c8c]"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                tab === 'search'
                  ? 'Search song or artist to mix…'
                  : 'Filter your library…'
              }
              className="h-10 w-full rounded-lg bg-[#14141c] pr-9 pl-9 text-[16px] text-[#FCFCFC] placeholder-[#727282] ring-1 ring-white/[0.08] focus:ring-[#F06078]/60 focus:outline-none sm:text-[13px]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 flex h-6 w-6 items-center justify-center rounded-full text-[#848494] hover:bg-white/[0.1] hover:text-[#FCFCFC]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {tab === 'library' && (
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'liked', label: 'Liked' },
                  { id: 'offline', label: 'Offline' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLibraryFilter(f.id)}
                  className={`shrink-0 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                    libraryFilter === f.id
                      ? 'bg-[#D01840]/25 text-[#F06078] ring-1 ring-[#F06078]/45'
                      : 'bg-white/[0.05] text-[#b4b4c4] hover:bg-white/[0.1] hover:text-[#FCFCFC]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
              {visiblePlaylists.map(({ pl, count }) => {
                const key: LibraryFilter = `pl:${pl.id}`;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setLibraryFilter(key)}
                    className={`shrink-0 rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                      libraryFilter === key
                        ? 'bg-[#D01840]/25 text-[#F06078] ring-1 ring-[#F06078]/45'
                        : 'bg-white/[0.05] text-[#b4b4c4] hover:bg-white/[0.1] hover:text-[#FCFCFC]'
                    }`}
                  >
                    {pl.name} ({count})
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Results */}
        <div className="min-h-[180px] flex-1 overflow-y-auto px-3 py-2 sm:min-h-[240px]">
          {tab === 'search' && searching && (
            <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-[#9c9cac]">
              <Loader2 className="h-4 w-4 animate-spin text-[#F06078]" aria-hidden="true" />
              <span>Searching catalog…</span>
            </div>
          )}

          {tab === 'search' && !searching && searchError && (
            <div className="px-4 py-10 text-center text-[13px] text-[#f89e8e]">
              {searchError}
            </div>
          )}

          {tab === 'search' && !searching && !searchError && !hasSearched && (
            <div className="px-4 py-12 text-center">
              <p className="text-[13.5px] font-medium text-[#d4d4de]">
                Search any song or artist
              </p>
              <p className="mt-1 text-[12px] text-[#7c7c8c]">
                {directOnly
                  ? 'Shows direct-stream tracks that support live EQ, FX, and crossfading.'
                  : 'Results can be added straight into your mix or played live.'}
              </p>
            </div>
          )}

          {tab === 'search' && !searching && !searchError && hasSearched && displayedTracks.length === 0 && (
            <div className="px-4 py-10 text-center text-[13px] text-[#8d8d9b]">
              No matching tracks found for &ldquo;{query.trim()}&rdquo;.
            </div>
          )}

          {tab === 'library' && displayedTracks.length === 0 && (
            <div className="px-4 py-10 text-center">
              <p className="text-[13.5px] font-medium text-[#d4d4de]">
                No tracks match this filter
              </p>
              <p className="mt-1 text-[12px] text-[#7c7c8c]">
                {directOnly
                  ? 'Switch to Search Online or load a local MP3/WAV file below.'
                  : 'Try Search Online to find any track you want.'}
              </p>
            </div>
          )}

          {(!searching || tab === 'library') && displayedTracks.length > 0 && (
            <div className="divide-y divide-white/[0.04]">
              {displayedTracks.map((track) => (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => onSelectTrack(track)}
                  className="group flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/[0.06]"
                >
                  <div className="h-10 w-10 shrink-0 overflow-hidden rounded-md bg-[#16161e]">
                    <Artwork
                      artwork={track.artwork}
                      alt={track.title}
                      sizeClass="h-10 w-10"
                      roundedClass="rounded-md"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-[#FCFCFC]">
                      {formatDisplayTitle(track.title, track.artist)}
                    </p>
                    <p className="truncate text-[11.5px] text-[#8d8d9b]">
                      {formatDisplayArtist(track.artist)}
                      {typeof track.bpm === 'number' && track.bpm > 40 ? ` · ${Math.round(track.bpm)} BPM` : ''}
                      {track.isPreview ? ' · 0:30 preview' : ` · ${formatTime(track.durationSec)}`}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-md bg-white/[0.08] px-2.5 py-1 text-[11.5px] font-semibold text-[#FCFCFC] transition-colors group-hover:bg-[#D01840] whitespace-nowrap">
                    {actionLabel}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        {onPickLocalFile && (
          <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] bg-white/[0.02] px-5 py-2.5">
            <span className="text-[11.5px] text-[#7c7c8c]">
              Want full-length offline audio with zero limits?
            </span>
            <button
              type="button"
              onClick={() => {
                onClose();
                onPickLocalFile();
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-white/[0.08] px-2.5 py-1.5 text-[11.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-white/[0.15] whitespace-nowrap"
            >
              <FolderOpen className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
              <span>Local File</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
