import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  AudioWaveform,
  BookmarkPlus,
  Disc3,
  FlaskConical,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Shuffle,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import type { Playlist, Track } from '../types/music';
import { audioEngine } from '../services/audioEngine';
import {
  buildLabMix,
  DEFAULT_LAB_STATE,
  formatCutoffHz,
  formatSweepLabel,
  isDirectDeckTrack,
  LAB_PRESETS,
  loadCustomLabPresets,
  saveCustomLabPresets,
  type LabEffectState,
  type LabPreset,
  type MixFlowStyle,
} from '../utils/labsMixer';
import { formatDisplayArtist, formatDisplayTitle, formatTime } from '../utils/formatters';
import { isTrackAvailableOffline } from '../utils/offline';
import { Artwork } from './Artwork';
import { LiveDecksPanel } from './LiveDecksPanel';
import { LabTrackPickerModal } from './LabTrackPickerModal';

type LabsTab = 'sound' | 'decks' | 'mixer';
type LabsPickerMode = 'sound' | 'mixer-a' | 'mixer-b' | null;

interface LabsViewProps {
  tracks: Track[];
  playlists: Playlist[];
  likedTrackIds: Set<string>;
  currentTrack: Track | null;
  isPlaying: boolean;
  labEffects: LabEffectState;
  onChangeLabEffects: (next: LabEffectState) => void;
  onPlayTrack: (track: Track, contextTracks: Track[], contextLabel?: string) => void;
  onTogglePlay: () => void;
  onPauseMainPlayer?: () => void;
  onSaveMixAsPlaylist: (name: string, tracks: Track[]) => void;
}

const FLOW_STYLES: Array<{ id: MixFlowStyle; label: string; hint: string }> = [
  { id: 'bpm-bridge', label: 'BPM Bridge', hint: 'Smooth tempo & energy flow' },
  { id: 'alternating', label: 'Alternate', hint: 'Weave A and B back-and-forth' },
  { id: 'smooth-arc', label: 'Smooth Arc', hint: 'Build to peak, land softly' },
  { id: 'peak-energy', label: 'Ramp Up', hint: 'Calm start into high energy' },
  { id: 'chill-fade', label: 'Cool Down', hint: 'High start fading mellow' },
  { id: 'random-fusion', label: 'Fusion', hint: 'Shuffled with artist spacing' },
];

const MIX_LENGTHS = [12, 20, 30, 50] as const;

const QUICK_MACRO_IDS = [
  'original',
  'slowed-reverb',
  'sped-up',
  'lofi-night',
  'club-bass',
  'echo-chamber',
] as const;

const CUSTOM_A_ID = 'custom:a';
const CUSTOM_B_ID = 'custom:b';

function estimateTrackEnergy(track: Track): number {
  if (typeof track.energy === 'number' && Number.isFinite(track.energy)) {
    return Math.max(0.18, Math.min(1, track.energy));
  }
  if (typeof track.bpm === 'number' && track.bpm > 40) {
    return Math.max(0.2, Math.min(0.98, (track.bpm - 65) / 95));
  }
  return 0.55;
}

function LabSpectrumMeter({ isPlaying, activeEffect }: { isPlaying: boolean; activeEffect: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const buffer = new Uint8Array(new ArrayBuffer(64));
    let rafId = 0;
    let phase = 0;

    const render = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = canvas.clientWidth || 320;
      const height = canvas.clientHeight || 52;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const hasLiveData = isPlaying && audioEngine.getFrequencyData(buffer);
      let maxBin = 0;
      if (hasLiveData) {
        for (let i = 0; i < 40; i++) {
          if (buffer[i] > maxBin) maxBin = buffer[i];
        }
      }

      const barCount = 40;
      const gap = 3;
      const barW = Math.max(2, (width - gap * (barCount - 1)) / barCount);
      phase += isPlaying ? 0.08 : 0.02;

      for (let i = 0; i < barCount; i++) {
        let level = 0.08;
        if (hasLiveData && maxBin > 2) {
          level = Math.max(0.08, Math.pow(buffer[i] / 255, 1.15));
        } else if (isPlaying) {
          const wave = Math.sin(phase + i * 0.42) * 0.5 + 0.5;
          const mid = 1 - Math.abs(i / (barCount - 1) - 0.35) * 1.1;
          level = Math.max(0.1, wave * Math.max(0.2, mid) * (activeEffect ? 0.72 : 0.52));
        } else {
          level = 0.06 + (Math.sin(i * 0.5 + phase) * 0.5 + 0.5) * 0.06;
        }

        const barH = Math.max(3, Math.round(level * (height - 8)));
        const x = i * (barW + gap);
        const y = height - barH;

        const grad = ctx.createLinearGradient(0, y, 0, height);
        if (isPlaying) {
          grad.addColorStop(0, activeEffect ? '#F06078' : '#e04264');
          grad.addColorStop(1, 'rgba(208, 24, 64, 0.25)');
        } else {
          grad.addColorStop(0, 'rgba(255, 255, 255, 0.2)');
          grad.addColorStop(1, 'rgba(255, 255, 255, 0.05)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, 2);
        ctx.fill();
      }

      if (isPlaying) {
        rafId = window.requestAnimationFrame(render);
      }
    };

    render();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, activeEffect]);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Live audio spectrum"
      className="h-[52px] w-full rounded-md"
    />
  );
}

function LabSlider({
  id,
  label,
  value,
  min,
  max,
  step,
  displayValue,
  onChange,
  bipolar = false,
  disabled = false,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  displayValue: string;
  onChange: (value: number) => void;
  bipolar?: boolean;
  disabled?: boolean;
}) {
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  const fillLeft = bipolar ? Math.min(50, pct) : 0;
  const fillWidth = bipolar ? Math.abs(pct - 50) : pct;

  return (
    <div className={`space-y-1.5 ${disabled ? 'opacity-45' : ''}`}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[12.5px] font-medium text-[#d4d4de]">
          {label}
        </label>
        <span className="font-mono text-[11.5px] font-medium text-[#F06078] tabular-nums">
          {displayValue}
        </span>
      </div>
      <div className="relative flex h-5 items-center">
        <div className="pointer-events-none relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.1]">
          <div
            className="absolute inset-y-0 rounded-full bg-[#D01840]"
            style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }}
          />
        </div>
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 rounded-full bg-[#FCFCFC] shadow-[0_2px_6px_rgba(0,0,0,0.65)] ring-2 ring-[#D01840]"
          style={{ left: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function LabsView({
  tracks,
  playlists,
  likedTrackIds,
  currentTrack,
  isPlaying,
  labEffects,
  onChangeLabEffects,
  onPlayTrack,
  onTogglePlay,
  onPauseMainPlayer,
  onSaveMixAsPlaylist,
}: LabsViewProps) {
  const [activeTab, setActiveTab] = useState<LabsTab>('decks');
  const [pickerMode, setPickerMode] = useState<LabsPickerMode>(null);
  const [customPresets, setCustomPresets] = useState<LabPreset[]>(() => loadCustomLabPresets());
  const [newPresetName, setNewPresetName] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);
  const [autoMixQueueToLoad, setAutoMixQueueToLoad] = useState<{ tracks: Track[]; label: string } | null>(null);
  const [fxBypassed, setFxBypassed] = useState(false);
  const savedFxRef = useRef<LabEffectState | null>(null);

  const trackById = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const playableTracks = useMemo(() => tracks.filter((t) => t.playable), [tracks]);
  const directStreamTracks = useMemo(
    () => playableTracks.filter((t) => isDirectDeckTrack(t)),
    [playableTracks]
  );

  // Mix Builder custom hand-picked tracks (no random dump fallback!)
  const [customSetA, setCustomSetA] = useState<Track[]>([]);
  const [customSetB, setCustomSetB] = useState<Track[]>([]);

  const collectionOptions = useMemo(() => {
    const opts: Array<{ id: string; label: string; tracks: Track[] }> = [];
    for (const pl of playlists) {
      const plTracks = pl.trackIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t && t.playable));
      if (plTracks.length > 0) {
        opts.push({ id: `pl:${pl.id}`, label: pl.name, tracks: plTracks });
      }
    }
    const likedTracks = playableTracks.filter((t) => likedTrackIds.has(t.id));
    if (likedTracks.length > 0) {
      opts.push({ id: 'sys:liked', label: 'Liked Songs', tracks: likedTracks });
    }
    const offlineTracks = playableTracks.filter((t) => isTrackAvailableOffline(t));
    if (offlineTracks.length > 0) {
      opts.push({ id: 'sys:offline', label: 'Offline Library', tracks: offlineTracks });
    }
    return opts;
  }, [playlists, trackById, playableTracks, likedTrackIds]);

  const deckAOptions = useMemo(
    () => [
      { id: CUSTOM_A_ID, label: 'Custom picks A', tracks: customSetA },
      ...collectionOptions,
    ],
    [customSetA, collectionOptions]
  );

  const deckBOptions = useMemo(
    () => [
      { id: CUSTOM_B_ID, label: 'Custom picks B', tracks: customSetB },
      ...collectionOptions,
    ],
    [customSetB, collectionOptions]
  );

  const [deckAId, setDeckAId] = useState<string>(() => collectionOptions[0]?.id ?? CUSTOM_A_ID);
  const [deckBId, setDeckBId] = useState<string>(() => collectionOptions[1]?.id ?? CUSTOM_B_ID);
  const [ratioB, setRatioB] = useState(0.5);
  const [flowStyle, setFlowStyle] = useState<MixFlowStyle>('bpm-bridge');
  const [maxTracks, setMaxTracks] = useState<number>(20);
  const [mixSeed, setMixSeed] = useState<number>(17);
  const [mixName, setMixName] = useState('');

  // Keep selected IDs valid if playlists are deleted
  useEffect(() => {
    if (!deckAOptions.some((o) => o.id === deckAId)) {
      setDeckAId(collectionOptions[0]?.id ?? CUSTOM_A_ID);
    }
    if (!deckBOptions.some((o) => o.id === deckBId)) {
      setDeckBId(collectionOptions[1]?.id ?? CUSTOM_B_ID);
    }
  }, [deckAOptions, deckBOptions, collectionOptions, deckAId, deckBId]);

  const deckA = useMemo(
    () => deckAOptions.find((o) => o.id === deckAId) ?? deckAOptions[0],
    [deckAOptions, deckAId]
  );
  const deckB = useMemo(
    () => deckBOptions.find((o) => o.id === deckBId) ?? deckBOptions[0],
    [deckBOptions, deckBId]
  );

  const defaultMixName = useMemo(() => {
    const aHas = deckA.tracks.length > 0;
    const bHas = deckB.tracks.length > 0;
    if (!aHas && !bHas) return 'Labs Mix';
    if (aHas && bHas && deckA.id !== deckB.id) {
      return `${deckA.label} × ${deckB.label}`.slice(0, 48);
    }
    return `${(aHas ? deckA : deckB).label} Mix`.slice(0, 48);
  }, [deckA, deckB]);

  const mixResult = useMemo(
    () =>
      buildLabMix(deckA.tracks, deckB.tracks, {
        ratioB,
        maxTracks,
        flowStyle,
        seed: mixSeed,
      }),
    [deckA.tracks, deckB.tracks, ratioB, maxTracks, flowStyle, mixSeed]
  );

  const directInMix = useMemo(
    () => mixResult.tracks.filter((t) => isDirectDeckTrack(t)),
    [mixResult.tracks]
  );

  const isYouTubeActive = currentTrack?.source === 'youtube';
  const stereoWidth = labEffects.stereoWidth ?? 1;
  const hasActiveEffect =
    Math.abs(labEffects.speed - 1) > 0.01 ||
    labEffects.reverbMix > 0.01 ||
    labEffects.delayMix > 0.01 ||
    labEffects.warmth > 0.01 ||
    Math.abs(labEffects.filterSweep) > 0.02 ||
    labEffects.filterCutoffHz < 19500 ||
    Math.abs(labEffects.bassDb) > 0.1 ||
    Math.abs(labEffects.midDb) > 0.1 ||
    Math.abs(labEffects.trebleDb) > 0.1 ||
    Math.abs(stereoWidth - 1) > 0.02 ||
    !labEffects.preservesPitch;

  const allPresets = useMemo(() => [...LAB_PRESETS, ...customPresets], [customPresets]);
  const quickMacros = useMemo(
    () =>
      QUICK_MACRO_IDS.map((id) => LAB_PRESETS.find((p) => p.id === id)).filter(
        (p): p is LabPreset => Boolean(p)
      ),
    []
  );

  const applyPreset = (preset: LabPreset) => {
    setFxBypassed(false);
    savedFxRef.current = null;
    onChangeLabEffects({
      ...preset.state,
      presetId: preset.id,
    });
  };

  const updateEffect = <K extends keyof LabEffectState>(key: K, value: LabEffectState[K]) => {
    setFxBypassed(false);
    savedFxRef.current = null;
    onChangeLabEffects({
      ...labEffects,
      [key]: value,
      presetId: null,
    });
  };

  const toggleFxBypass = () => {
    if (!fxBypassed) {
      savedFxRef.current = labEffects;
      setFxBypassed(true);
      onChangeLabEffects({ ...DEFAULT_LAB_STATE, presetId: 'original' });
    } else {
      const restore = savedFxRef.current;
      setFxBypassed(false);
      savedFxRef.current = null;
      if (restore) onChangeLabEffects(restore);
    }
  };

  const handleSaveCustomPreset = () => {
    const clean = newPresetName.trim().slice(0, 28);
    if (!clean) return;
    const preset: LabPreset = {
      id: `custom-${Date.now().toString(36)}`,
      name: clean,
      description: `${labEffects.speed.toFixed(2)}× · ${Math.round(labEffects.reverbMix * 100)}% verb · ${Math.round(labEffects.delayMix * 100)}% echo`,
      isCustom: true,
      state: {
        speed: labEffects.speed,
        preservesPitch: labEffects.preservesPitch,
        reverbMix: labEffects.reverbMix,
        filterCutoffHz: labEffects.filterCutoffHz,
        filterSweep: labEffects.filterSweep,
        delayMix: labEffects.delayMix,
        delayTimeMs: labEffects.delayTimeMs,
        delayFeedback: labEffects.delayFeedback,
        warmth: labEffects.warmth,
        bassDb: labEffects.bassDb,
        midDb: labEffects.midDb,
        trebleDb: labEffects.trebleDb,
        stereoWidth: labEffects.stereoWidth ?? 1,
      },
    };
    const next = [preset, ...customPresets].slice(0, 12);
    setCustomPresets(next);
    saveCustomLabPresets(next);
    onChangeLabEffects({ ...labEffects, presetId: preset.id });
    setNewPresetName('');
    setSavingPreset(false);
  };

  const handleDeleteCustomPreset = (id: string) => {
    const next = customPresets.filter((p) => p.id !== id);
    setCustomPresets(next);
    saveCustomLabPresets(next);
    if (labEffects.presetId === id) {
      onChangeLabEffects({ ...labEffects, presetId: null });
    }
  };

  const handleAutoMixInDecks = () => {
    if (directInMix.length === 0) return;
    setAutoMixQueueToLoad({
      tracks: directInMix,
      label: mixName.trim() || defaultMixName,
    });
    setActiveTab('decks');
  };

  const handleSwapBuilderSides = () => {
    const prevAId = deckAId;
    const prevBId = deckBId;
    const prevCustomA = customSetA;
    const prevCustomB = customSetB;

    const nextA = prevBId === CUSTOM_B_ID ? CUSTOM_A_ID : prevBId;
    const nextB = prevAId === CUSTOM_A_ID ? CUSTOM_B_ID : prevAId;

    if (prevAId === CUSTOM_A_ID || prevBId === CUSTOM_B_ID) {
      setCustomSetA(prevCustomB);
      setCustomSetB(prevCustomA);
    }
    setDeckAId(nextA);
    setDeckBId(nextB);
  };

  const handlePickerSelect = (track: Track) => {
    if (pickerMode === 'sound') {
      onPlayTrack(track, [track], 'Sound Lab');
      setPickerMode(null);
      return;
    }
    if (pickerMode === 'mixer-a') {
      setCustomSetA((prev) => (prev.some((t) => t.id === track.id) ? prev : [...prev, track]));
      setDeckAId(CUSTOM_A_ID);
      setPickerMode(null);
      return;
    }
    if (pickerMode === 'mixer-b') {
      setCustomSetB((prev) => (prev.some((t) => t.id === track.id) ? prev : [...prev, track]));
      setDeckBId(CUSTOM_B_ID);
      setPickerMode(null);
    }
  };

  return (
    <div className="vesper-view-enter mx-auto max-w-[1180px] min-w-0 space-y-5 px-4 pt-4 pb-10 sm:px-5 sm:pt-5 sm:pb-12 xl:px-6">
      {/* Compact Header */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.06] pb-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[#F06078]">
            <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="text-[11px] font-semibold tracking-[0.14em] uppercase">
              Labs
            </span>
          </div>
          <h1 className="mt-1 font-display text-[23px] leading-tight font-bold tracking-[-0.025em] text-[#FCFCFC]">
            DJ Mixer &amp; Sound Lab
          </h1>
          <p className="mt-0.5 text-[12.5px] text-[#8d8d9b]">
            Pick or search your own tracks to mix live, apply studio FX, or blend playlists.
          </p>
        </div>

        {/* Underline mode tabs */}
        <div className="no-scrollbar flex w-full items-center gap-5 overflow-x-auto sm:w-auto sm:overflow-visible" role="tablist" aria-label="Labs tools">
          {(
            [
              { id: 'decks', label: 'Live Decks', icon: Disc3 },
              { id: 'sound', label: 'Sound Lab', icon: Sliders },
              { id: 'mixer', label: 'Mix Builder', icon: AudioWaveform },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex shrink-0 items-center gap-1.5 pb-1.5 text-[13px] font-semibold transition-colors whitespace-nowrap ${
                  active ? 'text-[#FCFCFC]' : 'text-[#848494] hover:text-[#FCFCFC]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
                {active && (
                  <span
                    className="absolute right-0 bottom-0 left-0 h-[2px] rounded-full bg-[#D01840] sm:-bottom-[15px]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>
      </header>

      <div className={activeTab === 'decks' ? 'block' : 'hidden'}>
        <LiveDecksPanel
          isActive={activeTab === 'decks'}
          deckReadyTracks={directStreamTracks}
          playlists={playlists}
          likedTrackIds={likedTrackIds}
          allTracks={tracks}
          initialAutoMixQueue={autoMixQueueToLoad}
          onConsumeAutoMixQueue={() => setAutoMixQueueToLoad(null)}
          onPauseMainPlayer={onPauseMainPlayer}
        />
      </div>

      {activeTab === 'sound' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="space-y-4 lg:col-span-8">
            <div className="rounded-xl bg-white/[0.03] p-4 ring-1 ring-white/[0.06]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  {currentTrack ? (
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#111116]">
                      <Artwork
                        artwork={currentTrack.artwork}
                        alt={currentTrack.title}
                        sizeClass="h-12 w-12"
                        roundedClass="rounded-lg"
                      />
                    </div>
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[#181016] text-[#F06078]">
                      <FlaskConical className="h-5 w-5" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-display text-[14.5px] font-bold text-[#FCFCFC]">
                      {currentTrack
                        ? formatDisplayTitle(currentTrack.title, currentTrack.artist)
                        : 'No track selected'}
                    </p>
                    <p className="truncate text-[12px] text-[#8d8d9b]">
                      {currentTrack
                        ? formatDisplayArtist(currentTrack.artist)
                        : 'Choose or search a track to shape live'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {currentTrack ? (
                    <>
                      <button
                        type="button"
                        onClick={onTogglePlay}
                        className="vesper-crimson-glow inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
                      >
                        {isPlaying ? (
                          <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        ) : (
                          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        )}
                        <span>{isPlaying ? 'Pause' : 'Play'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPickerMode('sound')}
                        className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-white/[0.06] px-3 text-[12px] font-medium text-[#d4d4de] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC]"
                      >
                        <Search className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Change</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPickerMode('sound')}
                      className="vesper-crimson-glow inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
                    >
                      <Search className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Choose or search</span>
                    </button>
                  )}

                  <button
                    type="button"
                    aria-pressed={fxBypassed}
                    onClick={toggleFxBypass}
                    disabled={!hasActiveEffect && !fxBypassed}
                    title="Compare dry original audio against your active Sound Lab effects"
                    className={`inline-flex h-8.5 items-center gap-1 rounded-full px-3 text-[12px] font-medium transition-colors disabled:opacity-40 ${
                      fxBypassed
                        ? 'bg-[#D01840]/25 text-[#F06078] ring-1 ring-[#F06078]/50'
                        : 'bg-white/[0.06] text-[#c8c8d4] hover:bg-white/[0.12] hover:text-[#FCFCFC]'
                    }`}
                  >
                    <span>{fxBypassed ? 'Dry' : 'A/B'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFxBypassed(false);
                      savedFxRef.current = null;
                      onChangeLabEffects(DEFAULT_LAB_STATE);
                    }}
                    disabled={!hasActiveEffect && !fxBypassed}
                    className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-white/[0.06] px-3 text-[12px] font-medium text-[#c8c8d4] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC] disabled:opacity-40"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                </div>
              </div>

              <div className="mt-3.5">
                <LabSpectrumMeter isPlaying={isPlaying} activeEffect={hasActiveEffect} />
              </div>

              {/* Quick 1-click FX macros */}
              <div className="no-scrollbar mt-3 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {quickMacros.map((macro) => {
                  const active = labEffects.presetId === macro.id;
                  return (
                    <button
                      key={macro.id}
                      type="button"
                      onClick={() => applyPreset(macro)}
                      className={`shrink-0 rounded-md px-2.5 py-1 text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#D01840] text-[#FCFCFC]'
                          : 'bg-white/[0.06] text-[#c8c8d4] hover:bg-white/[0.12] hover:text-[#FCFCFC]'
                      }`}
                    >
                      {macro.name === 'Late Night Lo-Fi' ? 'Lo-Fi' : macro.name === 'Echo Chamber' ? 'Echo' : macro.name}
                    </button>
                  );
                })}
              </div>

              {isYouTubeActive && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 text-[12px] text-[#a0a0ae]">
                  <span>
                    Speed works live on YouTube streams. Echo, reverb, warmth, sweep, and EQ need a direct stream or local file.
                  </span>
                  <button
                    type="button"
                    onClick={() => setPickerMode('sound')}
                    className="shrink-0 font-semibold text-[#F06078] hover:underline whitespace-nowrap"
                  >
                    Pick direct stream
                  </button>
                </div>
              )}
            </div>

            {/* Sliders Console */}
            <div className="grid grid-cols-1 gap-x-6 gap-y-5 rounded-xl bg-white/[0.03] p-4 ring-1 ring-white/[0.06] sm:grid-cols-2">
              <div className="space-y-3.5">
                <h2 className="text-[11px] font-semibold tracking-[0.12em] text-[#848494] uppercase">
                  Motion &amp; Tone
                </h2>

                <LabSlider
                  id="lab-speed"
                  label="Playback Speed"
                  value={labEffects.speed}
                  min={0.65}
                  max={1.5}
                  step={0.01}
                  displayValue={`${labEffects.speed.toFixed(2)}×`}
                  onChange={(v) => updateEffect('speed', v)}
                />

                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-medium text-[#d4d4de]">Pitch Lock</p>
                    <p className="text-[11px] text-[#7e7e8c]">
                      Off gives classic slowed/sped-up tape pitch
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={labEffects.preservesPitch}
                    onClick={() => updateEffect('preservesPitch', !labEffects.preservesPitch)}
                    className={`relative h-5.5 w-10 shrink-0 rounded-full transition-colors ${
                      labEffects.preservesPitch ? 'bg-[#D01840]' : 'bg-white/[0.14]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`absolute top-0.5 h-4.5 w-4.5 rounded-full bg-[#FCFCFC] transition-transform ${
                        labEffects.preservesPitch ? 'left-[20px]' : 'left-0.5'
                      }`}
                    />
                  </button>
                </div>

                <LabSlider
                  id="lab-sweep"
                  label="DJ Sweep Filter"
                  value={labEffects.filterSweep}
                  min={-1}
                  max={1}
                  step={0.02}
                  bipolar
                  displayValue={formatSweepLabel(labEffects.filterSweep)}
                  onChange={(v) => updateEffect('filterSweep', v)}
                />

                <LabSlider
                  id="lab-filter"
                  label="Warmth Cutoff"
                  value={labEffects.filterCutoffHz}
                  min={800}
                  max={20000}
                  step={100}
                  displayValue={formatCutoffHz(labEffects.filterCutoffHz)}
                  onChange={(v) => updateEffect('filterCutoffHz', v)}
                />

                <LabSlider
                  id="lab-warmth"
                  label="Tape Saturation"
                  value={Math.round(labEffects.warmth * 100)}
                  min={0}
                  max={100}
                  step={1}
                  displayValue={`${Math.round(labEffects.warmth * 100)}%`}
                  onChange={(v) => updateEffect('warmth', v / 100)}
                />
              </div>

              <div className="space-y-3.5">
                <h2 className="text-[11px] font-semibold tracking-[0.12em] text-[#848494] uppercase">
                  Space, Echo &amp; EQ
                </h2>

                <LabSlider
                  id="lab-reverb"
                  label="Hall Reverb"
                  value={Math.round(labEffects.reverbMix * 100)}
                  min={0}
                  max={100}
                  step={1}
                  displayValue={`${Math.round(labEffects.reverbMix * 100)}%`}
                  onChange={(v) => updateEffect('reverbMix', v / 100)}
                />

                <LabSlider
                  id="lab-delay-mix"
                  label="Echo / Delay"
                  value={Math.round(labEffects.delayMix * 100)}
                  min={0}
                  max={100}
                  step={1}
                  displayValue={`${Math.round(labEffects.delayMix * 100)}%`}
                  onChange={(v) => updateEffect('delayMix', v / 100)}
                />

                <div className="grid grid-cols-2 gap-3">
                  <LabSlider
                    id="lab-delay-time"
                    label="Echo Time"
                    value={labEffects.delayTimeMs}
                    min={120}
                    max={650}
                    step={10}
                    displayValue={`${labEffects.delayTimeMs} ms`}
                    onChange={(v) => updateEffect('delayTimeMs', v)}
                  />
                  <LabSlider
                    id="lab-delay-fb"
                    label="Feedback"
                    value={Math.round(labEffects.delayFeedback * 100)}
                    min={0}
                    max={75}
                    step={1}
                    displayValue={`${Math.round(labEffects.delayFeedback * 100)}%`}
                    onChange={(v) => updateEffect('delayFeedback', v / 100)}
                  />
                </div>

                <div className="grid grid-cols-3 gap-2.5 pt-0.5">
                  <LabSlider
                    id="lab-bass"
                    label="Bass"
                    value={labEffects.bassDb}
                    min={-6}
                    max={6}
                    step={0.5}
                    bipolar
                    displayValue={`${labEffects.bassDb > 0 ? '+' : ''}${Number.isInteger(labEffects.bassDb) ? labEffects.bassDb : labEffects.bassDb.toFixed(1)}dB`}
                    onChange={(v) => updateEffect('bassDb', v)}
                  />
                  <LabSlider
                    id="lab-mid"
                    label="Mid"
                    value={labEffects.midDb}
                    min={-6}
                    max={6}
                    step={0.5}
                    bipolar
                    displayValue={`${labEffects.midDb > 0 ? '+' : ''}${Number.isInteger(labEffects.midDb) ? labEffects.midDb : labEffects.midDb.toFixed(1)}dB`}
                    onChange={(v) => updateEffect('midDb', v)}
                  />
                  <LabSlider
                    id="lab-treble"
                    label="Treble"
                    value={labEffects.trebleDb}
                    min={-6}
                    max={6}
                    step={0.5}
                    bipolar
                    displayValue={`${labEffects.trebleDb > 0 ? '+' : ''}${Number.isInteger(labEffects.trebleDb) ? labEffects.trebleDb : labEffects.trebleDb.toFixed(1)}dB`}
                    onChange={(v) => updateEffect('trebleDb', v)}
                  />
                </div>

                <LabSlider
                  id="lab-stereo-width"
                  label="Stereo Width"
                  value={Math.round(stereoWidth * 100)}
                  min={0}
                  max={150}
                  step={5}
                  displayValue={
                    Math.round(stereoWidth * 100) === 0
                      ? 'Mono'
                      : Math.round(stereoWidth * 100) === 100
                      ? '100% Natural'
                      : `${Math.round(stereoWidth * 100)}%`
                  }
                  onChange={(v) => updateEffect('stereoWidth', v / 100)}
                />

                <div className="pt-1">
                  {savingPreset ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSaveCustomPreset();
                      }}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="text"
                        value={newPresetName}
                        onChange={(e) => setNewPresetName(e.target.value)}
                        placeholder="Preset name…"
                        maxLength={28}
                        autoFocus
                        className="h-8 min-w-0 flex-1 rounded-md bg-white/[0.06] px-2.5 text-[16px] text-[#FCFCFC] placeholder-[#727280] ring-1 ring-white/[0.08] focus:ring-[#F06078]/60 focus:outline-none sm:text-[12.5px]"
                      />
                      <button
                        type="submit"
                        className="h-8 rounded-md bg-[#D01840] px-3 text-[12px] font-semibold text-[#FCFCFC] hover:bg-[#F06078] hover:text-[#070709]"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setSavingPreset(false)}
                        className="h-8 rounded-md px-2 text-[12px] text-[#8a8a98] hover:text-[#FCFCFC]"
                      >
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setSavingPreset(true)}
                      className="inline-flex h-8.5 items-center gap-1.5 rounded-md bg-white/[0.055] px-3 text-[12px] font-medium text-[#d4d4de] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC]"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                      <span>Save as custom preset</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* All Presets */}
          <aside className="space-y-2.5 lg:col-span-4">
            <h2 className="text-[11px] font-semibold tracking-[0.12em] text-[#848494] uppercase">
              All Presets ({allPresets.length})
            </h2>
            <div className="grid max-h-[520px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 lg:grid-cols-1">
              {allPresets.map((preset) => {
                const active = labEffects.presetId === preset.id;
                return (
                  <div
                    key={preset.id}
                    className={`group relative flex items-center justify-between gap-2 rounded-lg px-3 py-2 transition-colors ${
                      active
                        ? 'bg-[#241018] ring-1 ring-[#F06078]/40'
                        : 'bg-white/[0.04] ring-1 ring-white/[0.04] hover:bg-white/[0.08]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className="absolute inset-0 z-10 cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F06078]"
                      aria-label={`Apply ${preset.name} preset`}
                    />
                    <div className="pointer-events-none min-w-0 flex-1">
                      <p
                        className={`truncate font-display text-[12.5px] font-bold ${
                          active ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                        }`}
                      >
                        {preset.name}
                      </p>
                      <p className="truncate text-[10.5px] text-[#8a8a98]">{preset.description}</p>
                    </div>
                    <span className="pointer-events-none shrink-0 font-mono text-[10.5px] text-[#9a9aa8] tabular-nums">
                      {preset.state.speed.toFixed(2)}×
                    </span>
                    {preset.isCustom && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCustomPreset(preset.id);
                        }}
                        aria-label={`Delete preset ${preset.name}`}
                        className="relative z-20 flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#787884] opacity-70 transition-colors hover:bg-[#F85038]/15 hover:text-[#F85038] hover:opacity-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </aside>
        </div>
      )}

      {activeTab === 'mixer' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Mix Controls */}
          <section className="space-y-3 rounded-xl bg-white/[0.03] p-4 ring-1 ring-white/[0.06] lg:col-span-5">
            <div className="space-y-2.5">
              {/* Side A */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="mix-deck-a"
                    className="text-[11.5px] font-semibold text-[#F06078] uppercase"
                  >
                    Side A · {Math.round((1 - ratioB) * 100)}%
                  </label>
                  <button
                    type="button"
                    onClick={() => setPickerMode('mixer-a')}
                    className="inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-[#d4d4de] hover:bg-white/[0.14] hover:text-[#FCFCFC]"
                  >
                    <Plus className="h-3 w-3 text-[#F06078]" aria-hidden="true" />
                    <span>Add Track</span>
                  </button>
                </div>
                <select
                  id="mix-deck-a"
                  value={deckAId}
                  onChange={(e) => setDeckAId(e.target.value)}
                  className="h-9 w-full rounded-lg bg-[#111116] px-2.5 text-[16px] text-[#FCFCFC] ring-1 ring-white/[0.1] focus:ring-[#F06078]/60 focus:outline-none sm:text-[13px]"
                >
                  {deckAOptions.map((opt) => (
                    <option key={`a-${opt.id}`} value={opt.id}>
                      {opt.label} ({opt.tracks.length})
                    </option>
                  ))}
                </select>
                {deckAId === CUSTOM_A_ID && customSetA.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {customSetA.map((t) => (
                      <button
                        key={`ca-${t.id}`}
                        type="button"
                        onClick={() => setCustomSetA((prev) => prev.filter((x) => x.id !== t.id))}
                        title="Remove from Side A"
                        className="inline-flex max-w-full items-center gap-1 rounded bg-[#D01840]/18 px-2 py-0.5 text-[11px] text-[#f5b4c1] hover:bg-[#D01840]/30"
                      >
                        <span className="truncate">{formatDisplayTitle(t.title, t.artist)}</span>
                        <X className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Swap A <-> B */}
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={handleSwapBuilderSides}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1 text-[11px] font-medium text-[#b4b4c4] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC]"
                >
                  <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
                  <span>Swap A ↔ B</span>
                </button>
              </div>

              {/* Side B */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="mix-deck-b"
                    className="text-[11.5px] font-semibold text-[#8bb8ff] uppercase"
                  >
                    Side B · {Math.round(ratioB * 100)}%
                  </label>
                  <button
                    type="button"
                    onClick={() => setPickerMode('mixer-b')}
                    className="inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-[#d4d4de] hover:bg-white/[0.14] hover:text-[#FCFCFC]"
                  >
                    <Plus className="h-3 w-3 text-[#8bb8ff]" aria-hidden="true" />
                    <span>Add Track</span>
                  </button>
                </div>
                <select
                  id="mix-deck-b"
                  value={deckBId}
                  onChange={(e) => setDeckBId(e.target.value)}
                  className="h-9 w-full rounded-lg bg-[#111116] px-2.5 text-[16px] text-[#FCFCFC] ring-1 ring-white/[0.1] focus:ring-[#F06078]/60 focus:outline-none sm:text-[13px]"
                >
                  {deckBOptions.map((opt) => (
                    <option key={`b-${opt.id}`} value={opt.id}>
                      {opt.label} ({opt.tracks.length})
                    </option>
                  ))}
                </select>
                {deckBId === CUSTOM_B_ID && customSetB.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {customSetB.map((t) => (
                      <button
                        key={`cb-${t.id}`}
                        type="button"
                        onClick={() => setCustomSetB((prev) => prev.filter((x) => x.id !== t.id))}
                        title="Remove from Side B"
                        className="inline-flex max-w-full items-center gap-1 rounded bg-[#3b82f6]/18 px-2 py-0.5 text-[11px] text-[#b9d4ff] hover:bg-[#3b82f6]/30"
                      >
                        <span className="truncate">{formatDisplayTitle(t.title, t.artist)}</span>
                        <X className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <LabSlider
              id="mix-ratio"
              label="Blend Balance (A ↔ B)"
              value={Math.round(ratioB * 100)}
              min={0}
              max={100}
              step={5}
              displayValue={`${100 - Math.round(ratioB * 100)} / ${Math.round(ratioB * 100)}`}
              onChange={(v) => setRatioB(v / 100)}
            />

            <div className="space-y-1.5">
              <p className="text-[12px] font-medium text-[#d4d4de]">Transition Order</p>
              <div className="grid grid-cols-2 gap-1.5">
                {FLOW_STYLES.map((style) => {
                  const active = flowStyle === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => setFlowStyle(style.id)}
                      title={style.hint}
                      className={`rounded-md px-2.5 py-2 text-left transition-colors ${
                        active
                          ? 'bg-[#D01840]/25 text-[#FCFCFC] ring-1 ring-[#F06078]/50'
                          : 'bg-white/[0.04] text-[#b4b4c0] hover:bg-white/[0.08] hover:text-[#FCFCFC]'
                      }`}
                    >
                      <span className="block text-[12px] font-semibold">{style.label}</span>
                      <span className="block truncate text-[10.5px] text-[#848494]">{style.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[#d4d4de]">Length</span>
              <div className="flex items-center gap-1">
                {MIX_LENGTHS.map((len) => (
                  <button
                    key={len}
                    type="button"
                    onClick={() => setMaxTracks(len)}
                    className={`h-7 rounded-md px-2.5 font-mono text-[11.5px] font-medium tabular-nums transition-colors ${
                      maxTracks === len
                        ? 'bg-[#FCFCFC] text-[#070709]'
                        : 'bg-white/[0.06] text-[#b4b4c0] hover:bg-white/[0.12]'
                    }`}
                  >
                    {len}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="mix-name" className="mb-1 block text-[12px] font-medium text-[#d4d4de]">
                Mix Name
              </label>
              <input
                id="mix-name"
                type="text"
                value={mixName}
                onChange={(e) => setMixName(e.target.value)}
                placeholder={defaultMixName}
                maxLength={48}
                className="h-9 w-full rounded-lg bg-[#111116] px-2.5 text-[16px] text-[#FCFCFC] placeholder-[#727280] ring-1 ring-white/[0.1] focus:ring-[#F06078]/60 focus:outline-none sm:text-[13px]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={mixResult.tracks.length === 0}
                onClick={() =>
                  onPlayTrack(
                    mixResult.tracks[0],
                    mixResult.tracks,
                    mixName.trim() || defaultMixName
                  )
                }
                className="vesper-crimson-glow inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12.5px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] disabled:opacity-40 whitespace-nowrap"
              >
                <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Play Mix</span>
              </button>
              <button
                type="button"
                disabled={mixResult.tracks.length === 0}
                onClick={() =>
                  onSaveMixAsPlaylist(mixName.trim() || defaultMixName, mixResult.tracks)
                }
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 text-[12.5px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.14] disabled:opacity-40 whitespace-nowrap"
              >
                <BookmarkPlus className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                <span>Save</span>
              </button>
              <button
                type="button"
                disabled={mixResult.tracks.length < 2}
                onClick={() => setMixSeed((s) => s + 13)}
                aria-label="Remix track order"
                title="Remix order"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.06] text-[#c8c8d4] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC] disabled:opacity-40"
              >
                <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {directInMix.length > 0 && (
              <button
                type="button"
                onClick={handleAutoMixInDecks}
                className="flex h-8.5 w-full items-center justify-center gap-1.5 rounded-lg bg-white/[0.055] text-[12px] font-medium text-[#d4d4de] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC] whitespace-nowrap"
              >
                <Disc3 className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                <span>Auto-Mix {directInMix.length} Direct Tracks in Decks</span>
              </button>
            )}
          </section>

          {/* Energy Curve + Preview Track List */}
          <section className="space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-[16px] font-bold text-[#FCFCFC]">
                Preview ({mixResult.items.length} tracks)
              </h2>
              <p className="font-mono text-[11.5px] text-[#8a8a98] tabular-nums">
                {formatTime(mixResult.totalDurationSec)}
                {mixResult.avgBpm ? ` · ~${mixResult.avgBpm} BPM` : ''}
                {mixResult.transitionScore !== null ? ` · Flow ${mixResult.transitionScore}%` : ''}
              </p>
            </div>

            {/* Interactive Energy Curve Mini-Chart */}
            {mixResult.items.length > 1 && (
              <div className="rounded-xl bg-white/[0.03] px-3.5 pt-2.5 pb-3 ring-1 ring-white/[0.06]">
                <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#848494]">
                  <span>Energy Flow (click a bar to play)</span>
                  <span className="font-mono tabular-nums">
                    <span className="text-[#F06078]">A</span> · <span className="text-[#8bb8ff]">B</span>
                  </span>
                </div>
                <div className="flex h-[56px] items-end gap-1" role="list" aria-label="Mix energy curve">
                  {mixResult.items.map((item, idx) => {
                    const energy = estimateTrackEnergy(item.track);
                    const isCurrent = currentTrack?.id === item.track.id;
                    const heightPct = Math.round(energy * 100);
                    return (
                      <button
                        key={`bar-${item.track.id}-${idx}`}
                        type="button"
                        role="listitem"
                        onClick={() =>
                          onPlayTrack(
                            item.track,
                            mixResult.tracks,
                            mixName.trim() || defaultMixName
                          )
                        }
                        title={`${idx + 1}. ${formatDisplayTitle(item.track.title, item.track.artist)}${
                          typeof item.track.bpm === 'number' && item.track.bpm > 40
                            ? ` · ${Math.round(item.track.bpm)} BPM`
                            : ''
                        }`}
                        className="group flex h-full flex-1 items-end focus:outline-none"
                      >
                        <span
                          className={`w-full rounded-t-sm transition-all ${
                            item.deck === 'A'
                              ? isCurrent
                                ? 'bg-[#FCFCFC]'
                                : 'bg-[#D01840]/80 group-hover:bg-[#F06078]'
                              : isCurrent
                              ? 'bg-[#FCFCFC]'
                              : 'bg-[#3b82f6]/75 group-hover:bg-[#8bb8ff]'
                          }`}
                          style={{ height: `${heightPct}%`, minHeight: '8px' }}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {mixResult.items.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-white/[0.1] bg-white/[0.02] px-5 py-12 text-center">
                <div>
                  <p className="text-[13.5px] font-semibold text-[#d4d4de]">
                    Pick playlists or search songs to build a mix
                  </p>
                  <p className="mt-1 text-[12px] text-[#848494]">
                    Mix Builder blends only the music you choose — no random library tracks.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPickerMode('mixer-a')}
                    className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[#D01840] px-4 text-[12px] font-semibold text-[#FCFCFC] hover:bg-[#F06078] hover:text-[#070709]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add to Side A</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerMode('mixer-b')}
                    className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[#3b82f6]/25 px-4 text-[12px] font-semibold text-[#cfe0ff] hover:bg-[#3b82f6]/40"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add to Side B</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="max-h-[460px] divide-y divide-white/[0.04] overflow-y-auto rounded-xl bg-white/[0.025] ring-1 ring-white/[0.06]">
                {mixResult.items.map((item, idx) => {
                  const isCurrent = currentTrack?.id === item.track.id;
                  const active = isCurrent && isPlaying;
                  const tr = item.transitionFromPrev;
                  const trColor =
                    tr?.label === 'Seamless'
                      ? 'text-[#70d69c]'
                      : tr?.label === 'Smooth'
                      ? 'text-[#9bd0ff]'
                      : tr?.label === 'Jump'
                      ? 'text-[#f89e8e]'
                      : 'text-[#8e8ea0]';

                  return (
                    <button
                      key={`${item.track.id}-${idx}`}
                      type="button"
                      onClick={() =>
                        onPlayTrack(
                          item.track,
                          mixResult.tracks,
                          mixName.trim() || defaultMixName
                        )
                      }
                      className={`group flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors ${
                        isCurrent ? 'bg-[#211017]' : 'hover:bg-white/[0.05]'
                      }`}
                    >
                      <span className="w-5 shrink-0 text-center font-mono text-[11px] text-[#6e6e7c] tabular-nums">
                        {active ? '▸' : idx + 1}
                      </span>
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded font-mono text-[10.5px] font-bold ${
                          item.deck === 'A'
                            ? 'bg-[#D01840]/25 text-[#F06078]'
                            : 'bg-[#3b82f6]/20 text-[#8bb8ff]'
                        }`}
                      >
                        {item.deck}
                      </span>
                      <div className="h-9 w-9 shrink-0 overflow-hidden rounded bg-[#121218]">
                        <Artwork
                          artwork={item.track.artwork}
                          alt={item.track.title}
                          sizeClass="h-9 w-9"
                          roundedClass="rounded"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p
                          className={`truncate text-[13px] font-semibold ${
                            isCurrent ? 'text-[#F06078]' : 'text-[#FCFCFC]'
                          }`}
                        >
                          {formatDisplayTitle(item.track.title, item.track.artist)}
                        </p>
                        <p className="truncate text-[11.5px] text-[#848494]">
                          {formatDisplayArtist(item.track.artist)}
                        </p>
                      </div>
                      {tr && (
                        <span className={`hidden shrink-0 font-mono text-[10.5px] tabular-nums sm:inline ${trColor}`}>
                          {tr.bpmDelta !== null ? `±${tr.bpmDelta} · ` : ''}
                          {tr.label}
                        </span>
                      )}
                      {typeof item.track.bpm === 'number' && item.track.bpm > 40 && (
                        <span className="hidden shrink-0 font-mono text-[10.5px] text-[#7c7c8c] tabular-nums md:inline">
                          {Math.round(item.track.bpm)}
                        </span>
                      )}
                      <span className="shrink-0 font-mono text-[11.5px] text-[#787886] tabular-nums">
                        {item.track.isPreview ? '0:30' : formatTime(item.track.durationSec)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      <LabTrackPickerModal
        open={pickerMode !== null}
        title={
          pickerMode === 'sound'
            ? 'Choose Track for Sound Lab'
            : pickerMode === 'mixer-a'
            ? 'Add Track to Side A'
            : 'Add Track to Side B'
        }
        subtitle={
          pickerMode === 'sound'
            ? 'Search online direct streams or choose from your library for full live FX.'
            : 'Pick any song to blend into your custom mix.'
        }
        actionLabel={pickerMode === 'sound' ? 'Play' : 'Add'}
        directOnly={pickerMode === 'sound'}
        libraryTracks={tracks}
        playlists={playlists}
        likedTrackIds={likedTrackIds}
        onSelectTrack={handlePickerSelect}
        onClose={() => setPickerMode(null)}
      />
    </div>
  );
}
