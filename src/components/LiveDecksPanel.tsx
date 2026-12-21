import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  FolderOpen,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  Waves,
} from 'lucide-react';
import type { Track } from '../types/music';
import { dualDeckEngine, type DeckEqState, type DeckId } from '../services/dualDeckEngine';
import {
  computeBpmSyncRate,
  computeCrossfaderGains,
  computeDeckCompatibility,
  computeLoopBounds,
  formatSweepLabel,
  type CrossfaderCurve,
  type LoopBounds,
} from '../utils/labsMixer';
import { formatDisplayArtist, formatDisplayTitle, formatTime } from '../utils/formatters';
import { Artwork } from './Artwork';

interface DeckMeta {
  id: string;
  title: string;
  artist: string;
  bpm: number | null;
  url: string;
  isLocalFile?: boolean;
  artwork?: Track['artwork'];
}

interface DeckUiState {
  meta: DeckMeta | null;
  isPlaying: boolean;
  currentTimeSec: number;
  durationSec: number;
  level: number;
  error: string | null;
  volume: number;
  rate: number;
  preservesPitch: boolean;
  sweep: number;
  echo: number;
  reverb: number;
  eq: DeckEqState;
  hotCues: Array<number | null>;
  loop: LoopBounds | null;
}

function makeDeckUiState(initialMeta: DeckMeta | null = null): DeckUiState {
  return {
    meta: initialMeta,
    isPlaying: false,
    currentTimeSec: 0,
    durationSec: 0,
    level: 0,
    error: null,
    volume: 0.9,
    rate: 1,
    preservesPitch: true,
    sweep: 0,
    echo: 0,
    reverb: 0,
    eq: {
      lowDb: 0,
      midDb: 0,
      highDb: 0,
      killLow: false,
      killMid: false,
      killHigh: false,
    },
    hotCues: [null, null, null, null],
    loop: null,
  };
}

function trackToDeckMeta(track: Track | null): DeckMeta | null {
  if (!track || !track.streamUrl) return null;
  return {
    id: track.id,
    title: formatDisplayTitle(track.title, track.artist),
    artist: formatDisplayArtist(track.artist),
    bpm: typeof track.bpm === 'number' && track.bpm > 40 ? Math.round(track.bpm) : null,
    url: track.streamUrl,
    artwork: track.artwork,
  };
}

function CompactSlider({
  id,
  label,
  value,
  min,
  max,
  step,
  display,
  accent = '#D01840',
  bipolar = false,
  disabled = false,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  accent?: string;
  bipolar?: boolean;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  const fillLeft = bipolar ? Math.min(50, pct) : 0;
  const fillWidth = bipolar ? Math.abs(pct - 50) : pct;

  return (
    <div className={`space-y-1 ${disabled ? 'opacity-40' : ''}`}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[11px] font-medium text-[#b4b4c4]">
          {label}
        </label>
        <span className="font-mono text-[10.5px] text-[#e4e4ee] tabular-nums">{display}</span>
      </div>
      <div className="relative flex h-4 items-center">
        <div className="pointer-events-none relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.1]">
          <div
            className="absolute inset-y-0 rounded-full"
            style={{
              left: `${fillLeft}%`,
              width: `${fillWidth}%`,
              backgroundColor: accent,
            }}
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
          className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 rounded-full bg-[#FCFCFC] shadow-[0_1px_4px_rgba(0,0,0,0.65)] ring-2"
          style={{ left: `${pct}%`, boxShadow: `0 0 0 2px ${accent}` }}
        />
      </div>
    </div>
  );
}

function DualSpectrumCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const buf = new Uint8Array(new ArrayBuffer(64));
    let rafId = 0;

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 360;
      const h = canvas.clientHeight || 40;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const live = dualDeckEngine.getMasterFrequencyData(buf);
      const bars = 40;
      const gap = 2.5;
      const barW = Math.max(2, (w - gap * (bars - 1)) / bars);

      for (let i = 0; i < bars; i++) {
        const level = live ? Math.max(0.08, Math.pow(buf[i % 48] / 255, 1.15)) : 0.08;
        const barH = Math.max(3, Math.round(level * (h - 6)));
        const x = i * (barW + gap);
        const y = (h - barH) / 2;
        const t = i / (bars - 1);
        ctx.fillStyle = live
          ? t < 0.5
            ? `rgba(240, 96, 120, ${0.42 + level * 0.58})`
            : `rgba(139, 184, 255, ${0.42 + level * 0.58})`
          : 'rgba(255, 255, 255, 0.14)';
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, 2);
        ctx.fill();
      }
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Master dual-deck audio spectrum"
      className="h-[40px] w-full rounded-md"
    />
  );
}

interface LiveDecksPanelProps {
  deckReadyTracks: Track[];
  initialPair?: [Track | null, Track | null] | null;
  onConsumeInitialPair?: () => void;
  onPauseMainPlayer?: () => void;
}

export function LiveDecksPanel({
  deckReadyTracks,
  initialPair = null,
  onConsumeInitialPair,
  onPauseMainPlayer,
}: LiveDecksPanelProps) {
  const [deckA, setDeckA] = useState<DeckUiState>(() =>
    makeDeckUiState(trackToDeckMeta(deckReadyTracks[0] ?? null))
  );
  const [deckB, setDeckB] = useState<DeckUiState>(() =>
    makeDeckUiState(trackToDeckMeta(deckReadyTracks[1] ?? deckReadyTracks[0] ?? null))
  );
  const [crossfader, setCrossfader] = useState(0.5);
  const [curve, setCurve] = useState<CrossfaderCurve>('equal-power');
  const [masterVol, setMasterVol] = useState(0.85);
  const [transitionActive, setTransitionActive] = useState<string | null>(null);
  const [autoDj, setAutoDj] = useState(false);
  const [dragOverDeck, setDragOverDeck] = useState<DeckId | null>(null);

  const fileInputARef = useRef<HTMLInputElement | null>(null);
  const fileInputBRef = useRef<HTMLInputElement | null>(null);
  const transitionRafRef = useRef<number | null>(null);
  const loadedUrlsRef = useRef<{ A: string | null; B: string | null }>({ A: null, B: null });
  const autoDjFiredRef = useRef<string | null>(null);

  const loadMetaIntoDeck = useCallback((id: DeckId, meta: DeckMeta, isObjectUrl = false) => {
    dualDeckEngine.loadDeck(id, meta.url, { isObjectUrl });
    loadedUrlsRef.current[id] = meta.url;
    autoDjFiredRef.current = null;
    const setter = id === 'A' ? setDeckA : setDeckB;
    setter((prev) => ({
      ...prev,
      meta,
      isPlaying: false,
      currentTimeSec: 0,
      durationSec: 0,
      error: null,
      hotCues: [null, null, null, null],
      loop: null,
    }));
  }, []);

  // Load initial tracks once when deckReadyTracks becomes populated
  useEffect(() => {
    if (!loadedUrlsRef.current.A && deckReadyTracks[0]?.streamUrl) {
      const meta = trackToDeckMeta(deckReadyTracks[0]);
      if (meta) loadMetaIntoDeck('A', meta);
    }
    if (!loadedUrlsRef.current.B) {
      const second = deckReadyTracks[1] ?? deckReadyTracks[0];
      const meta = trackToDeckMeta(second ?? null);
      if (meta) loadMetaIntoDeck('B', meta);
    }
  }, [deckReadyTracks, loadMetaIntoDeck]);

  // Accept 1-click "Load into Live Decks" pair from Mix Builder
  useEffect(() => {
    if (!initialPair) return;
    const [tA, tB] = initialPair;
    const metaA = trackToDeckMeta(tA);
    const metaB = trackToDeckMeta(tB);
    if (metaA) loadMetaIntoDeck('A', metaA);
    if (metaB) loadMetaIntoDeck('B', metaB);
    onConsumeInitialPair?.();
  }, [initialPair, loadMetaIntoDeck, onConsumeInitialPair]);

  // Poll live deck clocks and peak meters smoothly
  useEffect(() => {
    const id = window.setInterval(() => {
      const snapA = dualDeckEngine.getDeckSnapshot('A');
      const snapB = dualDeckEngine.getDeckSnapshot('B');
      const lvlA = dualDeckEngine.getDeckLevel('A');
      const lvlB = dualDeckEngine.getDeckLevel('B');
      setDeckA((prev) => ({
        ...prev,
        isPlaying: snapA.isPlaying,
        currentTimeSec: snapA.currentTimeSec,
        durationSec: snapA.durationSec || prev.durationSec,
        level: lvlA,
        error: snapA.error,
      }));
      setDeckB((prev) => ({
        ...prev,
        isPlaying: snapB.isPlaying,
        currentTimeSec: snapB.currentTimeSec,
        durationSec: snapB.durationSec || prev.durationSec,
        level: lvlB,
        error: snapB.error,
      }));
    }, 100);
    return () => {
      window.clearInterval(id);
      if (transitionRafRef.current) window.cancelAnimationFrame(transitionRafRef.current);
    };
  }, []);

  const stopTransition = () => {
    if (transitionRafRef.current) {
      window.cancelAnimationFrame(transitionRafRef.current);
      transitionRafRef.current = null;
    }
    setTransitionActive(null);
  };

  const handleSelectTrack = (id: DeckId, trackId: string) => {
    const t = deckReadyTracks.find((x) => x.id === trackId);
    const meta = trackToDeckMeta(t ?? null);
    if (meta) loadMetaIntoDeck(id, meta);
  };

  const handleFileUpload = (id: DeckId, file: File | undefined) => {
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 48);
    loadMetaIntoDeck(
      id,
      {
        id: `local-${id}-${Date.now()}`,
        title: cleanName,
        artist: 'Local audio file',
        bpm: null,
        url: objectUrl,
        isLocalFile: true,
      },
      true
    );
  };

  const handleToggleDeckPlay = async (id: DeckId) => {
    const state = id === 'A' ? deckA : deckB;
    if (state.isPlaying) {
      dualDeckEngine.pauseDeck(id);
      return;
    }
    onPauseMainPlayer?.();
    if (!state.meta) return;
    if (loadedUrlsRef.current[id] !== state.meta.url) {
      dualDeckEngine.loadDeck(id, state.meta.url, { isObjectUrl: state.meta.isLocalFile });
      loadedUrlsRef.current[id] = state.meta.url;
    }
    await dualDeckEngine.playDeck(id);
  };

  const updateDeckEq = (id: DeckId, patch: Partial<DeckEqState>) => {
    const setter = id === 'A' ? setDeckA : setDeckB;
    setter((prev) => {
      const nextEq = { ...prev.eq, ...patch };
      dualDeckEngine.setDeckEq(id, nextEq);
      return { ...prev, eq: nextEq };
    });
  };

  const updateDeckSweep = (id: DeckId, sweep: number) => {
    dualDeckEngine.setDeckFilter(id, sweep);
    (id === 'A' ? setDeckA : setDeckB)((prev) => ({ ...prev, sweep }));
  };

  const updateDeckRate = (id: DeckId, rate: number, preservesPitch: boolean) => {
    dualDeckEngine.setDeckRate(id, rate, preservesPitch);
    (id === 'A' ? setDeckA : setDeckB)((prev) => ({ ...prev, rate, preservesPitch }));
  };

  const updateDeckEcho = (id: DeckId, echo: number) => {
    dualDeckEngine.setDeckEcho(id, echo);
    (id === 'A' ? setDeckA : setDeckB)((prev) => ({ ...prev, echo }));
  };

  const updateDeckReverb = (id: DeckId, reverb: number) => {
    dualDeckEngine.setDeckReverb(id, reverb);
    (id === 'A' ? setDeckA : setDeckB)((prev) => ({ ...prev, reverb }));
  };

  const updateDeckVolume = (id: DeckId, volume: number) => {
    dualDeckEngine.setDeckVolume(id, volume);
    (id === 'A' ? setDeckA : setDeckB)((prev) => ({ ...prev, volume }));
  };

  const handleSyncBpm = (id: DeckId) => {
    const source = id === 'A' ? deckA : deckB;
    const target = id === 'A' ? deckB : deckA;
    if (source.meta?.bpm && target.meta?.bpm) {
      const effectiveTargetBpm = target.meta.bpm * target.rate;
      const synced = computeBpmSyncRate(source.meta.bpm, effectiveTargetBpm);
      updateDeckRate(id, synced, true);
    } else {
      updateDeckRate(id, target.rate, source.preservesPitch);
    }
  };

  const handleCrossfader = (pos: number, nextCurve?: CrossfaderCurve) => {
    const c = nextCurve ?? curve;
    setCrossfader(pos);
    if (nextCurve) setCurve(nextCurve);
    dualDeckEngine.setCrossfader(pos, c);
  };

  const handleSwapBass = () => {
    const aKilled = deckA.eq.killLow;
    const bKilled = deckB.eq.killLow;
    if (aKilled === bKilled) {
      // Drop A's bass so B takes the low end
      updateDeckEq('A', { killLow: true });
      updateDeckEq('B', { killLow: false });
    } else {
      updateDeckEq('A', { killLow: !aKilled });
      updateDeckEq('B', { killLow: !bKilled });
    }
  };

  const runAutoBlend = async (mode: 'a-to-b' | 'b-to-a' | 'echo-out' | 'filter-swap') => {
    stopTransition();
    onPauseMainPlayer?.();

    const targetPos = mode === 'b-to-a' ? 0 : 1;
    const startPos = crossfader;
    const durationMs = mode === 'echo-out' ? 2800 : 3800;

    if (mode === 'b-to-a') {
      if (deckA.meta && !deckA.isPlaying) await dualDeckEngine.playDeck('A');
    } else if (deckB.meta && !deckB.isPlaying) {
      await dualDeckEngine.playDeck('B');
    }

    if (mode === 'echo-out') {
      updateDeckEcho('A', 0.78);
      updateDeckReverb('A', 0.52);
    }

    setTransitionActive(mode);
    const startTime = performance.now();

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const nextPos = startPos + (targetPos - startPos) * eased;
      handleCrossfader(nextPos);

      if (mode === 'filter-swap') {
        updateDeckSweep('A', -0.78 * eased);
        updateDeckSweep('B', 0.52 * (1 - eased));
      }

      if (t < 1) {
        transitionRafRef.current = window.requestAnimationFrame(tick);
      } else {
        transitionRafRef.current = null;
        setTransitionActive(null);
        if (mode === 'echo-out') {
          dualDeckEngine.pauseDeck('A');
          updateDeckEcho('A', 0);
          updateDeckReverb('A', 0);
        }
        if (mode === 'filter-swap') {
          updateDeckSweep('B', 0);
        }
      }
    };

    transitionRafRef.current = window.requestAnimationFrame(tick);
  };

  const handleSwapDecks = () => {
    stopTransition();
    const metaA = deckA.meta;
    const metaB = deckB.meta;
    if (metaB) loadMetaIntoDeck('A', metaB, Boolean(metaB.isLocalFile));
    if (metaA) loadMetaIntoDeck('B', metaA, Boolean(metaA.isLocalFile));
  };

  const handleHotCue = (id: DeckId, slot: number, clearOnly = false) => {
    const state = id === 'A' ? deckA : deckB;
    const setter = id === 'A' ? setDeckA : setDeckB;
    if (clearOnly) {
      setter((prev) => {
        const next = [...prev.hotCues];
        next[slot] = null;
        return { ...prev, hotCues: next };
      });
      return;
    }
    const existing = state.hotCues[slot];
    if (existing !== null) {
      dualDeckEngine.seekDeck(id, existing);
    } else if (state.meta) {
      const snap = dualDeckEngine.getDeckSnapshot(id);
      const t = Math.max(0, Math.round(snap.currentTimeSec * 10) / 10);
      setter((prev) => {
        const next = [...prev.hotCues];
        next[slot] = t;
        return { ...prev, hotCues: next };
      });
    }
  };

  const handleSetLoop = (id: DeckId, lengthSec: number | null) => {
    const state = id === 'A' ? deckA : deckB;
    const setter = id === 'A' ? setDeckA : setDeckB;
    if (lengthSec === null) {
      dualDeckEngine.clearDeckLoop(id);
      setter((prev) => ({ ...prev, loop: null }));
      return;
    }
    const snap = dualDeckEngine.getDeckSnapshot(id);
    const effectiveDur = snap.durationSec > 1 ? snap.durationSec : state.durationSec;
    const bounds = computeLoopBounds(snap.currentTimeSec, lengthSec, effectiveDur);
    if (bounds) {
      dualDeckEngine.setDeckLoop(id, bounds.startSec, bounds.endSec);
      setter((prev) => ({ ...prev, loop: bounds }));
    }
  };

  // Auto-DJ: smoothly crossfade to the opposite deck when the active track approaches its final 10 seconds
  useEffect(() => {
    if (!autoDj || transitionActive) return;
    if (
      deckA.isPlaying &&
      deckA.meta &&
      deckB.meta &&
      crossfader < 0.35 &&
      deckA.durationSec > 20 &&
      deckA.durationSec - deckA.currentTimeSec <= 10 &&
      autoDjFiredRef.current !== `A:${deckA.meta.id}`
    ) {
      autoDjFiredRef.current = `A:${deckA.meta.id}`;
      void runAutoBlend('a-to-b');
    } else if (
      deckB.isPlaying &&
      deckB.meta &&
      deckA.meta &&
      crossfader > 0.65 &&
      deckB.durationSec > 20 &&
      deckB.durationSec - deckB.currentTimeSec <= 10 &&
      autoDjFiredRef.current !== `B:${deckB.meta.id}`
    ) {
      autoDjFiredRef.current = `B:${deckB.meta.id}`;
      void runAutoBlend('b-to-a');
    }
  });

  const gains = useMemo(
    () => computeCrossfaderGains(crossfader, curve),
    [crossfader, curve]
  );

  const compat = useMemo(
    () => computeDeckCompatibility(deckA.meta?.bpm, deckA.rate, deckB.meta?.bpm, deckB.rate),
    [deckA.meta?.bpm, deckA.rate, deckB.meta?.bpm, deckB.rate]
  );

  const renderDeck = (id: DeckId, state: DeckUiState) => {
    const isA = id === 'A';
    const accent = isA ? '#F06078' : '#8bb8ff';
    const accentSolid = isA ? '#D01840' : '#3b82f6';
    const effectiveBpm = state.meta?.bpm ? Math.round(state.meta.bpm * state.rate) : null;
    const progressPct =
      state.durationSec > 0 ? Math.min(100, (state.currentTimeSec / state.durationSec) * 100) : 0;

    return (
      <article
        onDragOver={(e) => {
          e.preventDefault();
          if (dragOverDeck !== id) setDragOverDeck(id);
        }}
        onDragLeave={() => {
          if (dragOverDeck === id) setDragOverDeck(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragOverDeck(null);
          const file = e.dataTransfer.files?.[0];
          if (file && (file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(file.name))) {
            handleFileUpload(id, file);
          }
        }}
        className={`flex min-w-0 flex-col gap-2.5 rounded-xl bg-white/[0.032] p-3.5 ring-1 transition-colors ${
          dragOverDeck === id
            ? isA
              ? 'bg-[#D01840]/12 ring-2 ring-[#F06078]'
              : 'bg-[#3b82f6]/12 ring-2 ring-[#8bb8ff]'
            : isA
            ? 'ring-[#F06078]/20'
            : 'ring-[#8bb8ff]/20'
        }`}
      >
        {/* Deck Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md font-mono text-[12px] font-bold"
              style={{
                backgroundColor: isA ? 'rgba(208,24,64,0.22)' : 'rgba(59,130,246,0.22)',
                color: accent,
              }}
            >
              {id}
            </span>
            <span className="font-display text-[13.5px] font-bold text-[#FCFCFC]">
              Deck {id}
            </span>
            {effectiveBpm && (
              <span className="font-mono text-[11px] text-[#9c9cac] tabular-nums">
                {effectiveBpm} BPM
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleSyncBpm(id)}
              title="Match tempo to the other deck"
              className="rounded-md bg-white/[0.07] px-2 py-1 font-mono text-[10.5px] font-semibold text-[#e0e0ec] transition-colors hover:bg-white/[0.14]"
            >
              SYNC
            </button>
            <button
              type="button"
              onClick={() => (isA ? fileInputARef.current?.click() : fileInputBRef.current?.click())}
              title="Load a local MP3/WAV/OGG file onto this deck"
              className="inline-flex items-center gap-1 rounded-md bg-white/[0.07] px-2 py-1 text-[11px] font-medium text-[#d4d4de] transition-colors hover:bg-white/[0.14] whitespace-nowrap"
            >
              <FolderOpen className="h-3 w-3" aria-hidden="true" />
              <span>File</span>
            </button>
            <input
              ref={isA ? fileInputARef : fileInputBRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                handleFileUpload(id, e.target.files?.[0]);
                e.currentTarget.value = '';
              }}
            />
          </div>
        </div>

        {/* Track Picker */}
        <select
          aria-label={`Select track for Deck ${id}`}
          value={state.meta?.isLocalFile ? '__local__' : state.meta?.id ?? ''}
          onChange={(e) => {
            if (e.target.value && e.target.value !== '__local__') {
              handleSelectTrack(id, e.target.value);
            }
          }}
          className="h-8.5 w-full rounded-lg bg-[#101016] px-2.5 text-[12.5px] text-[#FCFCFC] ring-1 ring-white/[0.1] focus:ring-[#F06078]/60 focus:outline-none"
        >
          {state.meta?.isLocalFile && (
            <option value="__local__">Local: {state.meta.title}</option>
          )}
          {deckReadyTracks.length === 0 ? (
            <option value="">No direct stream loaded — click File to add MP3/WAV</option>
          ) : (
            deckReadyTracks.map((t) => (
              <option key={`${id}-${t.id}`} value={t.id}>
                {formatDisplayTitle(t.title, t.artist)} — {formatDisplayArtist(t.artist)}
                {typeof t.bpm === 'number' && t.bpm > 40 ? ` (${Math.round(t.bpm)} BPM)` : ''}
              </option>
            ))
          )}
        </select>

        {/* Transport & Waveform Scrubber */}
        <div className="flex items-center gap-3 rounded-lg bg-black/25 p-2.5">
          <button
            type="button"
            disabled={!state.meta}
            onClick={() => void handleToggleDeckPlay(id)}
            aria-label={state.isPlaying ? `Pause Deck ${id}` : `Play Deck ${id}`}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#FCFCFC] transition-transform hover:scale-105 disabled:opacity-40"
            style={{ backgroundColor: accentSolid }}
          >
            {state.isPlaying ? (
              <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
            ) : (
              <Play className="ml-0.5 h-4 w-4 fill-current" aria-hidden="true" />
            )}
          </button>

          {state.meta?.artwork && (
            <div className="hidden h-9 w-9 shrink-0 overflow-hidden rounded sm:block">
              <Artwork
                artwork={state.meta.artwork}
                alt={state.meta.title}
                sizeClass="h-9 w-9"
                roundedClass="rounded"
              />
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-[12.5px] font-semibold text-[#FCFCFC]">
                {state.meta?.title ?? 'Empty Deck'}
              </p>
              <span className="shrink-0 font-mono text-[10.5px] text-[#8a8a9a] tabular-nums">
                {formatTime(state.currentTimeSec)} / {formatTime(state.durationSec)}
              </span>
            </div>

            <div className="relative flex h-3.5 items-center">
              <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.12]">
                {state.loop && state.durationSec > 0 && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-y-0 rounded-full bg-white/30"
                    style={{
                      left: `${(state.loop.startSec / state.durationSec) * 100}%`,
                      width: `${Math.max(2, ((state.loop.endSec - state.loop.startSec) / state.durationSec) * 100)}%`,
                    }}
                  />
                )}
                <div
                  className="h-full rounded-full transition-[width] duration-75"
                  style={{ width: `${progressPct}%`, backgroundColor: accent }}
                />
                {state.durationSec > 0 &&
                  state.hotCues.map((cue, idx) =>
                    cue !== null ? (
                      <span
                        key={`${id}-marker-${idx}`}
                        aria-hidden="true"
                        className="absolute top-1/2 h-2.5 w-[2px] -translate-y-1/2 bg-[#FCFCFC]"
                        style={{ left: `${Math.min(99, (cue / state.durationSec) * 100)}%` }}
                      />
                    ) : null
                  )}
              </div>
              <input
                type="range"
                aria-label={`Seek Deck ${id}`}
                min={0}
                max={Math.max(1, Math.floor(state.durationSec || 1))}
                step={0.5}
                value={state.currentTimeSec}
                disabled={state.durationSec <= 0}
                onChange={(e) => dualDeckEngine.seekDeck(id, parseFloat(e.target.value))}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
            </div>

            {/* Live Channel Peak Meter */}
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className="h-full rounded-full transition-[width] duration-75"
                style={{
                  width: `${Math.round(state.level * 100)}%`,
                  background: `linear-gradient(90deg, ${accentSolid} 0%, ${accent} 80%, #ff9eb0 100%)`,
                }}
              />
            </div>
          </div>
        </div>

        {state.error && (
          <p className="text-[11.5px] leading-snug text-[#ff9ea9]">{state.error}</p>
        )}

        {/* Hot Cues & Instant Loop Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2">
          <div className="flex items-center gap-1" role="group" aria-label={`Hot cues for Deck ${id}`}>
            <span className="mr-0.5 text-[10px] font-semibold tracking-[0.08em] text-[#7c7c8c] uppercase">Cue</span>
            {state.hotCues.map((cue, slot) => {
              const set = cue !== null;
              return (
                <button
                  key={`${id}-cue-${slot}`}
                  type="button"
                  disabled={!state.meta}
                  onClick={(e) => handleHotCue(id, slot, e.shiftKey)}
                  title={
                    set
                      ? `Jump to ${formatTime(cue)} (Shift+click to clear)`
                      : `Set Hot Cue ${slot + 1} at current position`
                  }
                  className={`h-6 min-w-[28px] rounded px-1.5 font-mono text-[10.5px] font-semibold transition-colors disabled:opacity-40 ${
                    set
                      ? isA
                        ? 'bg-[#D01840]/35 text-[#FCFCFC] ring-1 ring-[#F06078]/60'
                        : 'bg-[#3b82f6]/35 text-[#FCFCFC] ring-1 ring-[#8bb8ff]/60'
                      : 'bg-white/[0.05] text-[#8d8d9e] hover:bg-white/[0.12] hover:text-[#FCFCFC]'
                  }`}
                >
                  {set ? `${slot + 1}` : `+${slot + 1}`}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1" role="group" aria-label={`Loop length for Deck ${id}`}>
            <span className="mr-0.5 text-[10px] font-semibold tracking-[0.08em] text-[#7c7c8c] uppercase">Loop</span>
            {([2, 4, 8] as const).map((len) => {
              const active = state.loop && Math.round(state.loop.lengthSec) === len;
              return (
                <button
                  key={`${id}-loop-${len}`}
                  type="button"
                  disabled={!state.meta || state.durationSec <= 1}
                  onClick={() => handleSetLoop(id, active ? null : len)}
                  className={`h-6 rounded px-1.5 font-mono text-[10.5px] font-semibold transition-colors disabled:opacity-40 ${
                    active
                      ? isA
                        ? 'bg-[#D01840] text-[#FCFCFC]'
                        : 'bg-[#3b82f6] text-[#FCFCFC]'
                      : 'bg-white/[0.05] text-[#8d8d9e] hover:bg-white/[0.12] hover:text-[#FCFCFC]'
                  }`}
                >
                  {len}s
                </button>
              );
            })}
            {state.loop && (
              <button
                type="button"
                onClick={() => handleSetLoop(id, null)}
                className="h-6 rounded bg-white/[0.1] px-1.5 font-mono text-[10px] font-semibold text-[#FCFCFC] hover:bg-white/[0.2]"
              >
                Off
              </button>
            )}
          </div>
        </div>

        {/* Channel Controls Grid */}
        <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
          <CompactSlider
            id={`deck-${id}-vol`}
            label="Channel Vol"
            value={Math.round(state.volume * 100)}
            min={0}
            max={100}
            step={1}
            display={`${Math.round(state.volume * 100)}%`}
            accent={accentSolid}
            onChange={(v) => updateDeckVolume(id, v / 100)}
          />
          <CompactSlider
            id={`deck-${id}-rate`}
            label="Speed"
            value={state.rate}
            min={0.65}
            max={1.5}
            step={0.01}
            display={`${state.rate.toFixed(2)}×`}
            accent={accentSolid}
            onChange={(v) => updateDeckRate(id, v, state.preservesPitch)}
          />
          <CompactSlider
            id={`deck-${id}-sweep`}
            label="Sweep Filter"
            value={state.sweep}
            min={-1}
            max={1}
            step={0.02}
            bipolar
            display={formatSweepLabel(state.sweep)}
            accent={accent}
            onChange={(v) => updateDeckSweep(id, v)}
          />
          <CompactSlider
            id={`deck-${id}-echo`}
            label="Echo Send"
            value={Math.round(state.echo * 100)}
            min={0}
            max={100}
            step={1}
            display={`${Math.round(state.echo * 100)}%`}
            accent={accent}
            onChange={(v) => updateDeckEcho(id, v / 100)}
          />
        </div>

        {/* 3-Band EQ + Instant Hardware-Style KILL Switches */}
        <div className="space-y-2 border-t border-white/[0.06] pt-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-semibold tracking-[0.1em] text-[#848494] uppercase">
              EQ &amp; Kill
            </span>
            <button
              type="button"
              onClick={() => updateDeckRate(id, state.rate, !state.preservesPitch)}
              className="text-[10.5px] font-medium text-[#9e9eb0] hover:text-[#FCFCFC]"
            >
              Pitch Lock: <span className={state.preservesPitch ? 'text-[#70d69c]' : 'text-[#F06078]'}>{state.preservesPitch ? 'On' : 'Off'}</span>
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { band: 'Low', dbKey: 'lowDb', killKey: 'killLow' },
                { band: 'Mid', dbKey: 'midDb', killKey: 'killMid' },
                { band: 'High', dbKey: 'highDb', killKey: 'killHigh' },
              ] as const
            ).map(({ band, dbKey, killKey }) => {
              const killed = state.eq[killKey];
              return (
                <div key={`${id}-${band}`} className="space-y-1.5">
                  <CompactSlider
                    id={`deck-${id}-${band}`}
                    label={band}
                    value={state.eq[dbKey]}
                    min={-12}
                    max={9}
                    step={0.5}
                    bipolar
                    disabled={killed}
                    display={killed ? 'OFF' : `${state.eq[dbKey] > 0 ? '+' : ''}${state.eq[dbKey].toFixed(0)}`}
                    accent={accentSolid}
                    onChange={(v) => updateDeckEq(id, { [dbKey]: v })}
                  />
                  <button
                    type="button"
                    aria-pressed={killed}
                    onClick={() => updateDeckEq(id, { [killKey]: !killed })}
                    className={`w-full rounded py-1 font-mono text-[10px] font-bold tracking-[0.06em] uppercase transition-colors ${
                      killed
                        ? 'bg-[#D01840] text-[#FCFCFC]'
                        : 'bg-white/[0.06] text-[#9e9eae] hover:bg-white/[0.12] hover:text-[#FCFCFC]'
                    }`}
                  >
                    {killed ? `${band} Killed` : `Kill ${band}`}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-4">
      {/* Dual Deck Grid */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {renderDeck('A', deckA)}
        {renderDeck('B', deckB)}
      </div>

      {/* Master Crossfader & Auto-Transition Console */}
      <section className="space-y-3.5 rounded-xl bg-white/[0.035] p-4 ring-1 ring-white/[0.07]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Waves className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
            <h2 className="font-display text-[14px] font-bold text-[#FCFCFC]">
              Master Crossfader
            </h2>
            <span className="font-mono text-[11px] text-[#8a8a9c] tabular-nums">
              A {Math.round(gains.gainA * 100)}% · B {Math.round(gains.gainB * 100)}%
            </span>
            <span
              className={`font-mono text-[11px] tabular-nums ${
                compat.status === 'locked'
                  ? 'text-[#70d69c]'
                  : compat.status === 'blend-ready'
                  ? 'text-[#9bd0ff]'
                  : compat.status === 'sync-needed'
                  ? 'text-[#F06078]'
                  : 'text-[#767686]'
              }`}
            >
              · {compat.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSwapDecks}
              title="Swap tracks between Deck A and Deck B"
              className="inline-flex h-7 items-center gap-1 rounded-md bg-white/[0.06] px-2 text-[11px] font-medium text-[#d4d4de] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC]"
            >
              <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
              <span>Swap</span>
            </button>
            <button
              type="button"
              aria-pressed={autoDj}
              onClick={() => setAutoDj((v) => !v)}
              title="Automatically blend to the other deck in the last 10 seconds"
              className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition-colors ${
                autoDj
                  ? 'bg-[#D01840] text-[#FCFCFC]'
                  : 'bg-white/[0.06] text-[#b4b4c4] hover:bg-white/[0.12]'
              }`}
            >
              <span>Auto-DJ: {autoDj ? 'On' : 'Off'}</span>
            </button>
            <div className="flex items-center gap-1" role="group" aria-label="Crossfader curve">
              {(
                [
                  { id: 'equal-power', label: 'Smooth' },
                  { id: 'linear', label: 'Linear' },
                  { id: 'sharp-cut', label: 'Cut' },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleCrossfader(crossfader, c.id)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    curve === c.id
                      ? 'bg-[#FCFCFC] text-[#070709]'
                      : 'bg-white/[0.06] text-[#b4b4c4] hover:bg-white/[0.12]'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="flex w-[124px] items-center gap-2">
              <Volume2 className="h-3.5 w-3.5 shrink-0 text-[#9c9cac]" aria-hidden="true" />
              <input
                type="range"
                aria-label="Master volume"
                min={0}
                max={100}
                step={1}
                value={Math.round(masterVol * 100)}
                onChange={(e) => {
                  const v = parseFloat(e.target.value) / 100;
                  setMasterVol(v);
                  dualDeckEngine.setMasterVolume(v);
                }}
                className="h-1.5 w-full cursor-pointer accent-[#D01840]"
              />
            </div>
          </div>
        </div>

        <DualSpectrumCanvas />

        {/* Crossfader Throw */}
        <div className="flex items-center gap-3">
          <span className="font-mono text-[12px] font-bold text-[#F06078]">A</span>
          <div className="relative flex h-7 flex-1 items-center">
            <div className="h-2 w-full rounded-full bg-gradient-to-r from-[#D01840]/55 via-white/[0.14] to-[#3b82f6]/55" />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-1/2 h-4 w-px -translate-x-1/2 -translate-y-1/2 bg-white/40"
            />
            <input
              id="live-crossfader"
              type="range"
              aria-label="Crossfader between Deck A and Deck B"
              min={0}
              max={100}
              step={1}
              value={Math.round(crossfader * 100)}
              onChange={(e) => {
                stopTransition();
                handleCrossfader(parseFloat(e.target.value) / 100);
              }}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 h-6 w-4 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-[#FCFCFC] shadow-[0_2px_10px_rgba(0,0,0,0.75)] ring-1 ring-black/40"
              style={{ left: `${crossfader * 100}%` }}
            />
          </div>
          <span className="font-mono text-[12px] font-bold text-[#8bb8ff]">B</span>
        </div>

        {/* One-Click Auto-Transitions */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => void runAutoBlend('a-to-b')}
            className="vesper-crimson-glow inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[#D01840] px-3.5 text-[12px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709]"
          >
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{transitionActive === 'a-to-b' ? 'Blending…' : 'Blend A → B'}</span>
          </button>
          <button
            type="button"
            onClick={() => void runAutoBlend('b-to-a')}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[#3b82f6]/25 px-3.5 text-[12px] font-semibold text-[#cfe0ff] transition-colors hover:bg-[#3b82f6]/40"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{transitionActive === 'b-to-a' ? 'Blending…' : 'Blend B → A'}</span>
          </button>
          <button
            type="button"
            onClick={() => void runAutoBlend('echo-out')}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.15]"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
            <span>Echo-Out Drop</span>
          </button>
          <button
            type="button"
            onClick={() => void runAutoBlend('filter-swap')}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.15]"
          >
            <Waves className="h-3.5 w-3.5 text-[#8bb8ff]" aria-hidden="true" />
            <span>Filter Swap</span>
          </button>
          <button
            type="button"
            onClick={handleSwapBass}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.15]"
          >
            <span>Swap Bass</span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopTransition();
              handleCrossfader(0.5);
              updateDeckSweep('A', 0);
              updateDeckSweep('B', 0);
              updateDeckEq('A', { lowDb: 0, midDb: 0, highDb: 0, killLow: false, killMid: false, killHigh: false });
              updateDeckEq('B', { lowDb: 0, midDb: 0, highDb: 0, killLow: false, killMid: false, killHigh: false });
            }}
            className="ml-auto inline-flex h-8.5 items-center gap-1.5 rounded-full bg-white/[0.05] px-3 text-[12px] font-medium text-[#b4b4c4] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Center Reset</span>
          </button>
        </div>

        <p className="text-[11.5px] text-[#848494]">
          Equal-power dual-deck Web Audio mixer. Drop any MP3/WAV onto Deck A or B (or click <span className="text-[#c8c8d6]">File</span>), Shift+click a cue pad to clear it, or toggle <span className="text-[#c8c8d6]">Auto-DJ</span> for automatic handoffs.
        </p>
      </section>
    </div>
  );
}
