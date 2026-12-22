import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronRight,
  ImagePlus,
  LayoutGrid,
  Link2,
  ListMusic,
  Loader2,
  Palette,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { ArtworkVariant, Playlist, Track } from '../types/music';
import {
  buildPlaylistDraftResult,
  computePlaylistDraftStats,
  deriveAutoMonogram,
  getOtherPlaylistSources,
  getSmartTrackSuggestions,
  isCloudSyncableCoverUrl,
  mergeUniqueTrackIds,
  PLAYLIST_COVER_PRESETS,
  PLAYLIST_LOGO_MARKS,
  PLAYLIST_MOTIF_OPTIONS,
  resizeCoverImageFile,
  validateCoverImageUrl,
} from '../utils/playlistBuilder';
import {
  formatDisplayArtist,
  formatDisplayTitle,
  formatTime,
  formatTotalDuration,
  getSourceLabel,
  normalizeText,
} from '../utils/formatters';
import { isTrackAvailableOffline } from '../utils/offline';
import { runUnifiedSearch } from '../services/unifiedSearchService';
import { Artwork } from './Artwork';
import { ResilientCoverImg } from './ResilientCoverImg';

export type PlaylistBuilderMode = 'create' | 'edit' | 'add-tracks';
export type PlaylistPickerTab = 'search' | 'playlists' | 'library' | 'suggested';
type CoverTab = 'style' | 'upload' | 'link' | 'collage';

export interface PlaylistBuilderSubmitPayload {
  name: string;
  description: string;
  artwork: ArtworkVariant;
  useAutoCollage: boolean;
  trackIds: string[];
  newTracks: Track[];
}

export interface PlaylistBuilderModalProps {
  mode: PlaylistBuilderMode;
  initialPlaylist?: Playlist;
  initialPickerTab?: PlaylistPickerTab;
  allTracks: Track[];
  playlists: Playlist[];
  likedTrackIds: Set<string>;
  onSubmitCreate?: (payload: PlaylistBuilderSubmitPayload) => void;
  onSubmitEdit?: (
    playlistId: string,
    patch: {
      name: string;
      description: string;
      artwork: ArtworkVariant;
      useAutoCollage: boolean;
    }
  ) => void;
  onSubmitAddTracks?: (playlistId: string, incomingTracks: Track[]) => void;
  onClose: () => void;
}

export function PlaylistBuilderModal({
  mode,
  initialPlaylist,
  initialPickerTab,
  allTracks,
  playlists,
  likedTrackIds,
  onSubmitCreate,
  onSubmitEdit,
  onSubmitAddTracks,
  onClose,
}: PlaylistBuilderModalProps) {
  const isEditMode = mode === 'edit';
  const isAddMode = mode === 'add-tracks';
  const isCreateMode = mode === 'create';

  const defaultPreset = PLAYLIST_COVER_PRESETS[0];

  const [name, setName] = useState(initialPlaylist?.name ?? '');
  const [description, setDescription] = useState(initialPlaylist?.description ?? '');
  const [palette, setPalette] = useState<[string, string, string]>(
    initialPlaylist?.artwork?.palette ?? defaultPreset.palette
  );
  const [motif, setMotif] = useState<ArtworkVariant['motif']>(
    initialPlaylist?.artwork?.motif ?? defaultPreset.motif
  );
  const [customMonogram, setCustomMonogram] = useState<string>(
    initialPlaylist?.artwork?.monogram ?? ''
  );
  const [useAutoCollage, setUseAutoCollage] = useState<boolean>(() => {
    if (!initialPlaylist) return false;
    if (initialPlaylist.artwork?.imageUrl) return false;
    return initialPlaylist.useAutoCollage !== false;
  });
  const [coverImageUrl, setCoverImageUrl] = useState<string | undefined>(
    initialPlaylist?.artwork?.imageUrl
  );
  const [coverUrlDraft, setCoverUrlDraft] = useState<string>(
    initialPlaylist?.artwork?.imageUrl && !initialPlaylist.artwork.imageUrl.startsWith('data:')
      ? initialPlaylist.artwork.imageUrl
      : ''
  );
  const [coverError, setCoverError] = useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);

  const [coverTab, setCoverTab] = useState<CoverTab>(() => {
    if (initialPlaylist?.artwork?.imageUrl) {
      return initialPlaylist.artwork.imageUrl.startsWith('data:') ? 'upload' : 'link';
    }
    if (initialPlaylist && initialPlaylist.useAutoCollage !== false) return 'collage';
    return 'style';
  });

  const [formError, setFormError] = useState<string | null>(null);

  // Track picker state
  const [pickerTab, setPickerTab] = useState<PlaylistPickerTab>(
    initialPickerTab ?? (isAddMode ? 'search' : 'playlists')
  );
  const [showSelectedPane, setShowSelectedPane] = useState(false);
  const [query, setQuery] = useState('');
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'liked' | 'offline'>('all');
  const [expandedSourceId, setExpandedSourceId] = useState<string | null>(null);
  const [onlineResults, setOnlineResults] = useState<Track[]>([]);
  const [onlineSearching, setOnlineSearching] = useState(false);
  const [onlineOffline, setOnlineOffline] = useState(false);
  const [onlineSearched, setOnlineSearched] = useState(false);

  // Store newly discovered online tracks so they persist in App state when saved
  const [discoveredTracks, setDiscoveredTracks] = useState<Map<string, Track>>(() => new Map());
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    isAddMode && initialPlaylist ? [] : []
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Keyboard Escape & initial focus
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (isAddMode) searchInputRef.current?.focus();
      else nameInputRef.current?.focus();
    }, 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isAddMode, onClose]);

  const combinedTrackById = useMemo(() => {
    const map = new Map<string, Track>();
    for (const t of allTracks) map.set(t.id, t);
    for (const [id, t] of discoveredTracks) {
      if (!map.has(id)) map.set(id, t);
    }
    return map;
  }, [allTracks, discoveredTracks]);

  const existingPlaylistIds = useMemo(
    () => (isAddMode && initialPlaylist ? initialPlaylist.trackIds : []),
    [isAddMode, initialPlaylist]
  );

  // Effective IDs already present (existing playlist songs + newly picked songs)
  const occupiedIds = useMemo(
    () => [...existingPlaylistIds, ...selectedIds],
    [existingPlaylistIds, selectedIds]
  );
  const occupiedIdSet = useMemo(() => new Set(occupiedIds), [occupiedIds]);
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  // Live online search via unifiedSearchService (respects keyless/Cloudflare/Tauri rules)
  useEffect(() => {
    if (isEditMode || pickerTab !== 'search' || showSelectedPane) return;
    const clean = query.trim();
    if (!clean) {
      setOnlineResults([]);
      setOnlineSearching(false);
      setOnlineOffline(false);
      setOnlineSearched(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setOnlineSearching(true);
      setOnlineOffline(false);
      setOnlineSearched(true);

      runUnifiedSearch({
        query: clean,
        localTracks: allTracks,
        playlists,
        signal: controller.signal,
        onUpdate: (snap) => {
          if (controller.signal.aborted) return;
          const playable = snap.tracks.filter((t) => t.playable && t.source !== 'radio' && !t.isLive);
          setOnlineResults(playable);
          setOnlineSearching(snap.pendingSources > 0);
          setOnlineOffline(snap.offline);
        },
        onDiscoveredTracks: (items) => {
          if (controller.signal.aborted || items.length === 0) return;
          setDiscoveredTracks((prev) => {
            const next = new Map(prev);
            for (const item of items) {
              if (!next.has(item.id)) next.set(item.id, item);
            }
            return next;
          });
        },
      });
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isEditMode, pickerTab, showSelectedPane, query, allTracks, playlists]);

  const otherSources = useMemo(
    () =>
      getOtherPlaylistSources(
        playlists,
        initialPlaylist?.id,
        combinedTrackById,
        likedTrackIds
      ),
    [playlists, initialPlaylist?.id, combinedTrackById, likedTrackIds]
  );

  // Auto-expand the first playlist source so users immediately see tracks inside other playlists
  useEffect(() => {
    if (expandedSourceId !== null || otherSources.length === 0) return;
    setExpandedSourceId(otherSources[0].id);
  }, [otherSources, expandedSourceId]);

  const filteredSources = useMemo(() => {
    const q = normalizeText(query);
    if (!q) return otherSources;
    return otherSources
      .map((src) => {
        const nameMatch = normalizeText(src.name).includes(q);
        if (nameMatch) return src;
        const matchedTracks = src.tracks.filter((t) =>
          normalizeText(`${t.title} ${t.artist}`).includes(q)
        );
        return matchedTracks.length > 0
          ? { ...src, tracks: matchedTracks, trackCount: matchedTracks.length }
          : null;
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [otherSources, query]);

  const filteredLibrary = useMemo(() => {
    const base = allTracks.filter((t) => {
      if (!t.playable || t.source === 'radio' || t.isLive) return false;
      if (libraryFilter === 'liked') return likedTrackIds.has(t.id);
      if (libraryFilter === 'offline') return isTrackAvailableOffline(t);
      return true;
    });
    const q = normalizeText(query);
    if (!q) return base.slice(0, 80);
    return base
      .filter((t) => normalizeText(`${t.title} ${t.artist} ${t.genre ?? ''}`).includes(q))
      .slice(0, 80);
  }, [allTracks, libraryFilter, likedTrackIds, query]);

  const suggestions = useMemo(
    () =>
      getSmartTrackSuggestions({
        selectedIds: occupiedIds,
        allTracks: Array.from(combinedTrackById.values()),
        trackById: combinedTrackById,
        likedTrackIds,
        limit: 18,
      }),
    [occupiedIds, combinedTrackById, likedTrackIds]
  );

  const selectedTracks = useMemo(
    () =>
      selectedIds
        .map((id) => combinedTrackById.get(id))
        .filter((t): t is Track => Boolean(t)),
    [selectedIds, combinedTrackById]
  );

  const draftStats = useMemo(
    () => computePlaylistDraftStats(selectedIds, combinedTrackById),
    [selectedIds, combinedTrackById]
  );

  const collageTrackPool = useMemo(() => {
    if (isEditMode && initialPlaylist) {
      return initialPlaylist.trackIds
        .map((id) => combinedTrackById.get(id))
        .filter((t): t is Track => Boolean(t));
    }
    return selectedTracks;
  }, [isEditMode, initialPlaylist, combinedTrackById, selectedTracks]);

  const previewCollageUrls = useMemo(() => {
    if (coverImageUrl || !useAutoCollage) return [];
    const urls: string[] = [];
    const seen = new Set<string>();
    for (const t of collageTrackPool) {
      const img = t.artwork?.imageUrl;
      if (img && !seen.has(img)) {
        seen.add(img);
        urls.push(img);
        if (urls.length >= 4) break;
      }
    }
    return urls.length >= 2 ? urls : [];
  }, [coverImageUrl, useAutoCollage, collageTrackPool]);

  const displayMonogram = useMemo(
    () => customMonogram.trim() || deriveAutoMonogram(name || initialPlaylist?.name || 'VP'),
    [customMonogram, name, initialPlaylist?.name]
  );

  const registerTrackIfNeeded = (track: Track) => {
    if (!allTracks.some((t) => t.id === track.id)) {
      setDiscoveredTracks((prev) => {
        if (prev.has(track.id)) return prev;
        const next = new Map(prev);
        next.set(track.id, track);
        return next;
      });
    }
  };

  const toggleTrackSelection = (track: Track) => {
    if (existingPlaylistIds.includes(track.id)) return;
    registerTrackIfNeeded(track);
    setSelectedIds((prev) => {
      if (prev.includes(track.id)) return prev.filter((id) => id !== track.id);
      return [...prev, track.id];
    });
  };

  const handleAddAllFromSource = (sourceTracks: Track[]) => {
    if (sourceTracks.length === 0) return;
    setDiscoveredTracks((prev) => {
      let changed = false;
      const next = new Map(prev);
      for (const t of sourceTracks) {
        if (!allTracks.some((x) => x.id === t.id) && !next.has(t.id)) {
          next.set(t.id, t);
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    const tempMap = new Map(combinedTrackById);
    for (const t of sourceTracks) tempMap.set(t.id, t);

    setSelectedIds((prev) => {
      const merged = mergeUniqueTrackIds(
        [...existingPlaylistIds, ...prev],
        sourceTracks.map((t) => t.id),
        tempMap
      );
      if (merged.addedIds.length === 0) return prev;
      return [...prev, ...merged.addedIds];
    });
  };

  const handleUploadFile = async (file: File | undefined) => {
    if (!file) return;
    setCoverError(null);
    setUploadingCover(true);
    try {
      const dataUrl = await resizeCoverImageFile(file, 320);
      setCoverImageUrl(dataUrl);
      setUseAutoCollage(false);
    } catch (err) {
      setCoverError(err instanceof Error ? err.message : 'Could not load that image.');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleApplyCoverUrl = () => {
    const trimmed = coverUrlDraft.trim();
    if (!trimmed) {
      setCoverImageUrl(undefined);
      setCoverError(null);
      return;
    }
    const check = validateCoverImageUrl(trimmed);
    if (!check.valid || !check.url) {
      setCoverError(check.error || 'Enter a valid image link.');
      return;
    }
    setCoverError(null);
    setCoverImageUrl(check.url);
    setUseAutoCollage(false);
  };

  const handleSelectCoverTab = (next: CoverTab) => {
    setCoverTab(next);
    setCoverError(null);
    if (next === 'collage') {
      setCoverImageUrl(undefined);
      setUseAutoCollage(true);
    } else if (next === 'style') {
      setCoverImageUrl(undefined);
      setUseAutoCollage(false);
    }
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();

    if (isAddMode && initialPlaylist) {
      const incomingTracks = selectedIds
        .map((id) => combinedTrackById.get(id))
        .filter((t): t is Track => Boolean(t));
      onSubmitAddTracks?.(initialPlaylist.id, incomingTracks);
      onClose();
      return;
    }

    const cleanName = name.trim();
    if (!cleanName) {
      setFormError('Enter a name for your playlist.');
      nameInputRef.current?.focus();
      return;
    }

    if (coverTab === 'link' && coverUrlDraft.trim()) {
      const check = validateCoverImageUrl(coverUrlDraft.trim());
      if (!check.valid) {
        setCoverError(check.error || 'Enter a valid image link.');
        return;
      }
    }

    const draft = buildPlaylistDraftResult({
      name: cleanName,
      description,
      palette,
      motif,
      monogram: customMonogram,
      imageUrl: coverImageUrl,
      useAutoCollage,
      trackIds: selectedIds,
    });

    if (isEditMode && initialPlaylist) {
      onSubmitEdit?.(initialPlaylist.id, {
        name: draft.name,
        description: draft.description,
        artwork: draft.artwork,
        useAutoCollage: draft.useAutoCollage,
      });
      onClose();
      return;
    }

    const newTracks = selectedIds
      .map((id) => discoveredTracks.get(id))
      .filter((t): t is Track => Boolean(t));

    onSubmitCreate?.({
      ...draft,
      newTracks,
    });
    onClose();
  };

  const renderTrackRow = (track: Track) => {
    const alreadyInPlaylist = existingPlaylistIds.includes(track.id);
    const isSelected = selectedIdSet.has(track.id);
    const active = alreadyInPlaylist || isSelected;
    return (
      <div
        key={track.id}
        className={`flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors ${
          active ? 'bg-white/[0.04]' : 'hover:bg-white/[0.05]'
        }`}
      >
        <Artwork
          artwork={track.artwork}
          alt={track.title}
          sizeClass="h-10 w-10"
          roundedClass="rounded-md"
          targetPx={120}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-[#FCFCFC]">
            {formatDisplayTitle(track.title, track.artist)}
          </p>
          <p className="truncate text-[11.5px] text-[#8A8A98] tabular-nums">
            {formatDisplayArtist(track.artist)}
            {' · '}
            {getSourceLabel(track.source, true)}
            {track.isPreview ? ' 30s' : ` · ${formatTime(track.durationSec)}`}
          </p>
        </div>
        <button
          type="button"
          disabled={alreadyInPlaylist}
          onClick={() => toggleTrackSelection(track)}
          aria-label={
            alreadyInPlaylist
              ? `${track.title} is already in this playlist`
              : isSelected
              ? `Remove ${track.title} from selection`
              : `Add ${track.title}`
          }
          className={`inline-flex h-8 min-w-[68px] shrink-0 items-center justify-center gap-1 rounded-full px-3 text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
            alreadyInPlaylist
              ? 'cursor-default bg-white/[0.05] text-[#7c7c8c]'
              : isSelected
              ? 'bg-[#D01840]/20 text-[#F06078] hover:bg-[#D01840]/35'
              : 'bg-white/[0.08] text-[#FCFCFC] hover:bg-[#D01840]'
          }`}
        >
          {alreadyInPlaylist ? (
            <span>In list</span>
          ) : isSelected ? (
            <>
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Added</span>
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add</span>
            </>
          )}
        </button>
      </div>
    );
  };

  const renderCoverStudio = () => (
    <div className="space-y-4">
      {/* Live Cover Preview */}
      <div className="flex items-center gap-4">
        <div className="relative h-[112px] w-[112px] shrink-0 overflow-hidden rounded-xl bg-[#0e0e14] ring-1 ring-white/[0.12] shadow-[0_14px_34px_-12px_rgba(0,0,0,0.85)] sm:h-[124px] sm:w-[124px]">
          {previewCollageUrls.length >= 2 ? (
            <div className="grid h-full w-full grid-cols-2 grid-rows-2">
              {[0, 1, 2, 3].map((slot) => (
                <ResilientCoverImg
                  key={`preview-slot-${slot}`}
                  src={previewCollageUrls[slot % previewCollageUrls.length]}
                  alt=""
                  decorative
                  priority
                  targetPx={200}
                  className="h-full w-full object-cover"
                  fallback={<div className="h-full w-full bg-[#1a1a24]" aria-hidden="true" />}
                />
              ))}
            </div>
          ) : (
            <Artwork
              artwork={{
                imageUrl: coverImageUrl,
                palette,
                motif,
                monogram: displayMonogram,
              }}
              alt={name || initialPlaylist?.name || 'Playlist cover preview'}
              sizeClass="h-full w-full"
              roundedClass="rounded-none"
              priority
              targetPx={320}
            />
          )}
          {coverImageUrl && (
            <button
              type="button"
              onClick={() => {
                setCoverImageUrl(undefined);
                setCoverUrlDraft('');
                setCoverTab('style');
                setUseAutoCollage(false);
              }}
              aria-label="Remove custom cover image"
              title="Remove image"
              className="absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-[#FCFCFC] backdrop-blur-sm transition-colors hover:bg-[#D01840]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#9A9AA8]">
            Cover &amp; Logo
          </p>
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Cover mode">
            {(
              [
                { id: 'style', label: 'Style', Icon: Palette },
                { id: 'upload', label: 'Upload', Icon: ImagePlus },
                { id: 'link', label: 'Link', Icon: Link2 },
                { id: 'collage', label: 'Collage', Icon: LayoutGrid },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = coverTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectCoverTab(id)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-white/[0.12] text-[#FCFCFC]'
                      : 'text-[#8E8E9E] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          <p className="text-[11.5px] leading-snug text-[#7C7C8C]">
            {coverTab === 'style'
              ? 'Custom colors, pattern, and initials or symbol.'
              : coverTab === 'upload'
              ? 'Choose a photo from your device.'
              : coverTab === 'link'
              ? 'Paste any public HTTPS image URL.'
              : 'Builds a 2×2 cover automatically once 2+ songs have art.'}
          </p>
        </div>
      </div>

      {/* Mode-specific Cover Controls */}
      {coverTab === 'style' && (
        <div className="space-y-3 rounded-xl bg-white/[0.025] p-3 ring-1 ring-white/[0.06]">
          <div className="grid grid-cols-8 gap-1.5">
            {PLAYLIST_COVER_PRESETS.map((preset) => {
              const selected =
                palette[0] === preset.palette[0] &&
                palette[1] === preset.palette[1] &&
                palette[2] === preset.palette[2];
              return (
                <button
                  key={preset.id}
                  type="button"
                  title={preset.label}
                  aria-label={`${preset.label} color theme`}
                  aria-pressed={selected}
                  onClick={() => {
                    setPalette(preset.palette);
                    setCoverImageUrl(undefined);
                    setUseAutoCollage(false);
                  }}
                  className={`mx-auto h-6.5 w-6.5 rounded-full transition-transform hover:scale-110 ${
                    selected ? 'ring-2 ring-[#FCFCFC] ring-offset-2 ring-offset-[#0E0E14]' : 'ring-1 ring-white/[0.18]'
                  }`}
                  style={{
                    background: `linear-gradient(135deg, ${preset.palette[1]} 0%, ${preset.palette[2]} 100%)`,
                  }}
                />
              );
            })}
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {PLAYLIST_MOTIF_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={motif === opt.id}
                onClick={() => {
                  setMotif(opt.id);
                  setCoverImageUrl(undefined);
                  setUseAutoCollage(false);
                }}
                className={`h-7.5 rounded-md px-2 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                  motif === opt.id
                    ? 'bg-[#D01840]/25 text-[#F06078]'
                    : 'bg-white/[0.04] text-[#9A9AA8] hover:bg-white/[0.08] hover:text-[#FCFCFC]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <label htmlFor="pl-monogram-input" className="text-[11.5px] font-medium text-[#9A9AA8] shrink-0">
                Initials / mark
              </label>
              <input
                id="pl-monogram-input"
                type="text"
                maxLength={4}
                value={customMonogram}
                onChange={(e) => {
                  setCustomMonogram(e.target.value);
                  setCoverImageUrl(undefined);
                  setUseAutoCollage(false);
                }}
                placeholder={deriveAutoMonogram(name || initialPlaylist?.name || 'VP')}
                className="h-8 w-20 rounded-md bg-[#16161e] px-2 text-center font-display text-[13px] font-bold text-[#FCFCFC] placeholder-[#6c6c7c] ring-1 ring-white/[0.08] focus:ring-[#F06078]/60 focus:outline-none"
              />
              {customMonogram && (
                <button
                  type="button"
                  onClick={() => setCustomMonogram('')}
                  className="ml-auto text-[11px] font-medium text-[#8A8A98] hover:text-[#FCFCFC]"
                >
                  Auto
                </button>
              )}
            </div>
            <div className="grid grid-cols-8 gap-1">
              {PLAYLIST_LOGO_MARKS.map((mark) => (
                <button
                  key={mark}
                  type="button"
                  onClick={() => {
                    setCustomMonogram(mark);
                    setCoverImageUrl(undefined);
                    setUseAutoCollage(false);
                  }}
                  aria-label={`Use ${mark} emblem`}
                  className={`flex h-7.5 w-full items-center justify-center rounded-md text-[13px] transition-colors ${
                    customMonogram === mark
                      ? 'bg-[#D01840]/30 text-[#FCFCFC]'
                      : 'bg-white/[0.04] text-[#B8B8C4] hover:bg-white/[0.1] hover:text-[#FCFCFC]'
                  }`}
                >
                  {mark}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {coverTab === 'upload' && (
        <div className="space-y-2 rounded-xl bg-white/[0.025] p-3 ring-1 ring-white/[0.06]">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(e) => {
              void handleUploadFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={uploadingCover}
            onClick={() => fileInputRef.current?.click()}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-white/[0.08] text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-white/[0.14] disabled:opacity-50"
          >
            {uploadingCover ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-[#F06078]" aria-hidden="true" />
                <span>Preparing image…</span>
              </>
            ) : (
              <>
                <ImagePlus className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
                <span>{coverImageUrl?.startsWith('data:') ? 'Replace photo' : 'Choose JPG, PNG, or WebP'}</span>
              </>
            )}
          </button>
          {coverImageUrl && !isCloudSyncableCoverUrl(coverImageUrl) && (
            <p className="text-[11px] leading-snug text-[#8D8D9E]">
              Uploaded images are saved on this device. Use Style or an HTTPS link to sync your cover everywhere.
            </p>
          )}
        </div>
      )}

      {coverTab === 'link' && (
        <div className="space-y-2 rounded-xl bg-white/[0.025] p-3 ring-1 ring-white/[0.06]">
          <div className="flex items-center gap-2">
            <input
              type="url"
              value={coverUrlDraft}
              onChange={(e) => {
                setCoverUrlDraft(e.target.value);
                if (coverError) setCoverError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleApplyCoverUrl();
                }
              }}
              placeholder="https://example.com/cover.jpg"
              aria-label="Cover image URL"
              className="h-9 min-w-0 flex-1 rounded-lg bg-[#16161e] px-3 text-[16px] text-[#FCFCFC] placeholder-[#6c6c7c] ring-1 ring-white/[0.08] focus:ring-[#F06078]/60 focus:outline-none sm:text-[12.5px]"
            />
            <button
              type="button"
              onClick={handleApplyCoverUrl}
              className="h-9 shrink-0 rounded-lg bg-white/[0.1] px-3 text-[12px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#D01840]"
            >
              Apply
            </button>
          </div>
          <p className="text-[11px] text-[#7c7c8c]">
            Public HTTPS image links sync across your signed-in devices.
          </p>
        </div>
      )}

      {coverError && (
        <p className="text-[12px] text-[#F85038]" role="alert">
          {coverError}
        </p>
      )}
    </div>
  );

  const renderDetailsFields = () => (
    <div className="space-y-3">
      <div>
        <div className="mb-1 flex items-center justify-between">
          <label htmlFor="pl-builder-name" className="text-[12px] font-medium text-[#C8C8D4]">
            Playlist name
          </label>
          <span className="text-[11px] text-[#70707e] tabular-nums">{name.length}/120</span>
        </div>
        <input
          ref={nameInputRef}
          id="pl-builder-name"
          type="text"
          maxLength={120}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (formError) setFormError(null);
          }}
          placeholder="e.g., Late Night Drive"
          className="h-10 w-full rounded-lg bg-[#15151d] px-3.5 text-[16px] font-medium text-[#FCFCFC] placeholder-[#6d6d7d] ring-1 ring-white/[0.09] transition-colors focus:ring-[#F06078]/70 focus:outline-none sm:text-[13.5px]"
        />
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between">
          <label htmlFor="pl-builder-desc" className="text-[12px] font-medium text-[#C8C8D4]">
            Description <span className="text-[#70707e]">(optional)</span>
          </label>
          <span className="text-[11px] text-[#70707e] tabular-nums">{description.length}/500</span>
        </div>
        <textarea
          id="pl-builder-desc"
          rows={2}
          maxLength={500}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Mood, occasion, or vibe..."
          className="w-full resize-none rounded-lg bg-[#15151d] px-3.5 py-2.5 text-[16px] text-[#FCFCFC] placeholder-[#6d6d7d] ring-1 ring-white/[0.09] transition-colors focus:ring-[#F06078]/70 focus:outline-none sm:text-[13px]"
        />
      </div>

      {formError && (
        <p className="text-[12px] text-[#F85038]" role="alert">
          {formError}
        </p>
      )}
    </div>
  );

  const renderMusicPicker = () => (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Picker Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 pt-3 sm:px-5">
        <div className="no-scrollbar flex items-center gap-4 overflow-x-auto" role="tablist" aria-label="Add music from">
          {(
            [
              { id: 'playlists', label: 'Playlists' },
              { id: 'search', label: 'Search' },
              { id: 'library', label: 'Library' },
              { id: 'suggested', label: 'Suggested' },
            ] as const
          ).map((item) => {
            const active = !showSelectedPane && pickerTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setShowSelectedPane(false);
                  setPickerTab(item.id);
                }}
                className={`relative shrink-0 pb-2.5 text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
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

        <button
          type="button"
          onClick={() => setShowSelectedPane((v) => !v)}
          className={`mb-2 inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition-colors tabular-nums whitespace-nowrap ${
            showSelectedPane
              ? 'bg-[#D01840] text-[#FCFCFC]'
              : selectedIds.length > 0
              ? 'bg-[#D01840]/20 text-[#F06078] hover:bg-[#D01840]/30'
              : 'bg-white/[0.05] text-[#848494] hover:text-[#FCFCFC]'
          }`}
        >
          <span>Selected ({selectedIds.length})</span>
        </button>
      </div>

      {/* Search / Filter Bar */}
      {!showSelectedPane && pickerTab !== 'suggested' && (
        <div className="space-y-2 border-b border-white/[0.05] px-4 py-2.5 sm:px-5">
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3 h-4 w-4 text-[#737384]"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="text"
              role="searchbox"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                pickerTab === 'search'
                  ? 'Search songs or artists online…'
                  : pickerTab === 'playlists'
                  ? 'Filter your playlists or songs inside…'
                  : 'Filter your library…'
              }
              className="h-9.5 w-full rounded-lg bg-[#15151d] pr-9 pl-9 text-[16px] text-[#FCFCFC] placeholder-[#6d6d7d] ring-1 ring-white/[0.08] focus:ring-[#F06078]/60 focus:outline-none sm:text-[13px]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2 flex h-6 w-6 items-center justify-center rounded-full text-[#848494] hover:bg-white/[0.1] hover:text-[#FCFCFC]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {pickerTab === 'library' && (
            <div className="flex items-center gap-1.5">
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
                  className={`rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors whitespace-nowrap ${
                    libraryFilter === f.id
                      ? 'bg-[#D01840]/25 text-[#F06078]'
                      : 'bg-white/[0.04] text-[#9A9AA8] hover:bg-white/[0.08] hover:text-[#FCFCFC]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Results Area */}
      <div className="min-h-[220px] flex-1 overflow-y-auto px-3 py-2.5 sm:px-4">
        {showSelectedPane ? (
          selectedTracks.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <ListMusic className="mb-2 h-7 w-7 text-[#5e5e6e]" aria-hidden="true" />
              <p className="text-[13px] font-medium text-[#d4d4de]">No songs selected yet</p>
              <p className="mt-1 text-[12px] text-[#7c7c8c]">
                Pick songs from your other playlists, search online, or browse Suggested.
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex items-center justify-between px-2 pb-1 text-[11.5px] text-[#8A8A98] tabular-nums">
                <span>
                  {draftStats.count} {draftStats.count === 1 ? 'track' : 'tracks'} ·{' '}
                  {formatTotalDuration(selectedTracks)}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-[#F06078] hover:underline"
                >
                  Clear all
                </button>
              </div>
              {selectedTracks.map((track, idx) => (
                <div
                  key={`sel-${track.id}`}
                  className="flex items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-white/[0.04]"
                >
                  <span className="w-5 text-center font-mono text-[11px] text-[#6d6d7d] tabular-nums">
                    {idx + 1}
                  </span>
                  <Artwork
                    artwork={track.artwork}
                    alt={track.title}
                    sizeClass="h-9 w-9"
                    roundedClass="rounded-md"
                    targetPx={120}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-[#FCFCFC]">
                      {formatDisplayTitle(track.title, track.artist)}
                    </p>
                    <p className="truncate text-[11.5px] text-[#8A8A98]">
                      {formatDisplayArtist(track.artist)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedIds((prev) => prev.filter((id) => id !== track.id))}
                    aria-label={`Remove ${track.title}`}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#8A8A98] transition-colors hover:bg-white/[0.08] hover:text-[#F85038]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )
        ) : pickerTab === 'playlists' ? (
          filteredSources.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <p className="text-[13.5px] font-medium text-[#d4d4de]">
                {otherSources.length === 0 ? 'No other playlists yet' : 'No matching playlists or tracks'}
              </p>
              <p className="mt-1 text-[12px] text-[#7c7c8c]">
                Switch to Search or Library to add songs directly.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredSources.map((src) => {
                const isExpanded = expandedSourceId === src.id || query.trim().length > 0;
                const remainingCount = src.tracks.filter((t) => !occupiedIdSet.has(t.id)).length;
                return (
                  <div
                    key={src.id}
                    className="overflow-hidden rounded-xl bg-white/[0.025] ring-1 ring-white/[0.06]"
                  >
                    <div className="flex items-center gap-3 px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSourceId((prev) => (prev === src.id ? null : src.id))
                        }
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <Artwork
                          artwork={src.artwork}
                          alt={src.name}
                          sizeClass="h-10 w-10"
                          roundedClass="rounded-md"
                          targetPx={120}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13.5px] font-semibold text-[#FCFCFC]">
                            {src.name}
                          </p>
                          <p className="truncate text-[11.5px] text-[#8A8A98] tabular-nums">
                            {src.trackCount} {src.trackCount === 1 ? 'track' : 'tracks'}
                            {src.origin === 'liked'
                              ? ' · Favorites'
                              : src.origin === 'curated'
                              ? ' · Curated'
                              : ''}
                          </p>
                        </div>
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-[#848494]" aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-[#848494]" aria-hidden="true" />
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={remainingCount === 0}
                        onClick={() => handleAddAllFromSource(src.tracks)}
                        className={`h-8 shrink-0 rounded-full px-3 text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                          remainingCount === 0
                            ? 'cursor-default bg-white/[0.05] text-[#7c7c8c]'
                            : 'bg-white/[0.1] text-[#FCFCFC] hover:bg-[#D01840]'
                        }`}
                      >
                        {remainingCount === 0 ? 'All added' : `Add all (${remainingCount})`}
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="divide-y divide-white/[0.04] border-t border-white/[0.05] px-1.5 py-1">
                        {src.tracks.map((track) => renderTrackRow(track))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : pickerTab === 'search' ? (
          <>
            {!onlineSearched && (
              <div className="px-4 py-12 text-center">
                <Search className="mx-auto mb-2 h-6 w-6 text-[#5e5e6e]" aria-hidden="true" />
                <p className="text-[13.5px] font-medium text-[#d4d4de]">
                  Search millions of songs online
                </p>
                <p className="mt-1 text-[12px] text-[#7c7c8c]">
                  Type a track title, artist, or mood to add it straight into this playlist.
                </p>
              </div>
            )}

            {onlineSearching && onlineResults.length === 0 && (
              <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-[#9c9cac]">
                <Loader2 className="h-4 w-4 animate-spin text-[#F06078]" aria-hidden="true" />
                <span>Searching sources…</span>
              </div>
            )}

            {onlineSearched && !onlineSearching && onlineResults.length === 0 && (
              <div className="px-4 py-12 text-center text-[13px] text-[#8d8d9b]">
                {onlineOffline
                  ? 'You appear to be offline. Try Library or Playlists.'
                  : `No playable tracks found for “${query.trim()}”.`}
              </div>
            )}

            {onlineResults.length > 0 && (
              <div className="divide-y divide-white/[0.04]">
                {onlineSearching && (
                  <div className="flex items-center gap-2 px-2.5 pb-1.5 text-[11.5px] text-[#8E8E9E]">
                    <Loader2 className="h-3 w-3 animate-spin text-[#F06078]" aria-hidden="true" />
                    <span>Loading more sources…</span>
                  </div>
                )}
                {onlineResults.slice(0, 35).map((track) => renderTrackRow(track))}
              </div>
            )}
          </>
        ) : pickerTab === 'library' ? (
          filteredLibrary.length === 0 ? (
            <div className="px-4 py-12 text-center text-[13px] text-[#8d8d9b]">
              No tracks match this filter.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.04]">
              {filteredLibrary.map((track) => renderTrackRow(track))}
            </div>
          )
        ) : (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 px-2.5 pb-1.5 text-[12px] text-[#9A9AA8]">
              <Sparkles className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
              <span>
                {occupiedIds.length > 0
                  ? 'Matches the artists, genre, and tempo already picked'
                  : 'Popular tracks to get your playlist started'}
              </span>
            </div>
            {suggestions.length === 0 ? (
              <div className="px-4 py-10 text-center text-[13px] text-[#8d8d9b]">
                All available suggestions are already added. Use Search to discover more.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.04]">
                {suggestions.map((track) => renderTrackRow(track))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  const modalTitle = isEditMode
    ? 'Edit cover & details'
    : isAddMode
    ? `Add songs to ${initialPlaylist?.name ?? 'playlist'}`
    : 'Create playlist';

  const modalMaxWidth = isCreateMode ? 'max-w-[940px]' : isAddMode ? 'max-w-[640px]' : 'max-w-[490px]';

  const modalContent = (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pl-builder-title"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-[#0B0B10] shadow-[0_28px_90px_rgba(0,0,0,0.88)] ring-1 ring-white/[0.1] sm:max-h-[88dvh] sm:rounded-2xl ${modalMaxWidth}`}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-3.5">
          <div className="min-w-0">
            <h2
              id="pl-builder-title"
              className="truncate font-display text-[17px] font-bold tracking-tight text-[#FCFCFC]"
            >
              {modalTitle}
            </h2>
            {isCreateMode && (
              <p className="mt-0.5 text-[12px] text-[#848494]">
                Pick a cover, add songs online, or pull tracks from your other playlists.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close playlist dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#B8B8C4] transition-colors hover:bg-white/[0.14] hover:text-[#FCFCFC]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        {isCreateMode ? (
          <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[340px_1fr] md:overflow-hidden">
            <div className="space-y-4 border-b border-white/[0.07] p-4 sm:p-5 md:overflow-y-auto md:border-r md:border-b-0">
              {renderCoverStudio()}
              {renderDetailsFields()}
            </div>
            <div className="flex min-h-[340px] flex-col md:min-h-0 md:overflow-hidden">
              {renderMusicPicker()}
            </div>
          </div>
        ) : isEditMode ? (
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
            {renderCoverStudio()}
            {renderDetailsFields()}
          </div>
        ) : (
          <div className="flex min-h-[360px] flex-1 flex-col overflow-hidden">
            {renderMusicPicker()}
          </div>
        )}

        {/* Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] bg-white/[0.02] px-5 py-3.5 pb-[calc(env(safe-area-inset-bottom,0px)+14px)] sm:pb-3.5">
          <div className="text-[12px] text-[#8E8E9E] tabular-nums">
            {isEditMode
              ? coverImageUrl && !isCloudSyncableCoverUrl(coverImageUrl)
                ? 'Local cover saved on this device'
                : 'Changes save immediately'
              : draftStats.count > 0
              ? `${draftStats.count} ${draftStats.count === 1 ? 'track' : 'tracks'} · ${formatTotalDuration(selectedTracks)}`
              : isAddMode
              ? 'Select songs to add'
              : 'You can add songs now or later'}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9.5 rounded-full px-4 text-[13px] font-medium text-[#B8B8C4] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isAddMode && selectedIds.length === 0}
              className="inline-flex h-9.5 items-center gap-1.5 rounded-full bg-[#D01840] px-5 text-[13px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-40"
            >
              <span>
                {isEditMode
                  ? 'Save changes'
                  : isAddMode
                  ? selectedIds.length > 0
                    ? `Add ${selectedIds.length} ${selectedIds.length === 1 ? 'song' : 'songs'}`
                    : 'Add songs'
                  : selectedIds.length > 0
                  ? `Create (${selectedIds.length})`
                  : 'Create Playlist'}
              </span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
