import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  CopyPlus,
  FolderOpen,
  ListMusic,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Sparkles,
  Square,
  Volume2,
  Waves,
  X,
} from 'lucide-react';
import type { Playlist, Track } from '../types/music';
import { dualDeckEngine, type DeckEqState, type DeckId } from '../services/dualDeckEngine';
import {
  buildAutoMixQueue,
  computeAutoMixFrame,
  computeAutoMixRate,
  computeBpmSyncRate,
  computeCrossfaderGains,
  computeDeckCompatibility,
  computeLoopBounds,
  formatSweepLabel,
  getEffectiveAutoMixFadeSec,
  isDirectDeckTrack,
  shouldTriggerAutoMix,
  type AutoMixTransitionStyle,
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
  track?: Track;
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
  const url = track?.blobUrl || track?.streamUrl;
  if (!track || !url) return null;
  return {
    id: track.id,
    title: formatDisplayTitle(track.title, track.artist),
    artist: formatDisplayArtist(track.artist),
    bpm: typeof track.bpm === 'number' && track.bpm > 40 ? Math.round(track.bpm) : null,
    url,
    artwork: track.artwork,
    track,
  };
}

const AUTO_MIX_STYLES: Array<{ id: AutoMixTransitionStyle; label: string }> = [
  { id: 'smooth-blend', label: 'Smooth Blend' },
  { id: 'bass-swap', label: 'Bass Swap' },
  { id: 'filter-fade', label: 'Filter Fade' },
  { id: 'echo-out', label: 'Echo Out' },
];

const AUTO_MIX_DURATIONS = [6, 10, 14] as const;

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
          className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 rounded-full bg-[#FCFCFC]"
          style={{ left: `${pct}%`, boxShadow: `0 1px 4px rgba(0,0,0,0.65), 0 0 0 2px ${accent}` }}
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
  playlists?: Playlist[];
  likedTrackIds?: Set<string>;
  allTracks?: Track[];
  initialPair?: [Track | null, Track | null] | null;
  initialAutoMixQueue?: { tracks: Track[]; label: string } | null;
  onConsumeInitialPair?: () => void;
  onConsumeAutoMixQueue?: () => void;
  onPauseMainPlayer?: () => void;
}

export function LiveDecksPanel({
  deckReadyTracks,
  playlists = [],
  likedTrackIds,
  allTracks = [],
  initialPair = null,
  initialAutoMixQueue = null,
  onConsumeInitialPair,
  onConsumeAutoMixQueue,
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
  const [dragOverDeck, setDragOverDeck] = useState<DeckId | null>(null);

  // Continuous Auto-Mix State
  const [autoMixSourceId, setAutoMixSourceId] = useState<string>('all-direct');
  const [customSourceQueue, setCustomSourceQueue] = useState<{ tracks: Track[]; label: string } | null>(null);
  const [autoMixStyle, setAutoMixStyle] = useState<AutoMixTransitionStyle>('smooth-blend');
  const [autoMixDurationSec, setAutoMixDurationSec] = useState<number>(10);
  const [autoMixBpmSync, setAutoMixBpmSync] = useState<boolean>(true);
  const [autoMixSmartOrder, setAutoMixSmartOrder] = useState<boolean>(true);
  const [autoMixActive, setAutoMixActive] = useState<boolean>(false);
  const [autoMixQueue, setAutoMixQueue] = useState<Track[]>([]);
  const [autoMixCursor, setAutoMixCursor] = useState<number>(0);

  const fileInputARef = useRef<HTMLInputElement | null>(null);
  const fileInputBRef = useRef<HTMLInputElement | null>(null);
  const transitionRafRef = useRef<number | null>(null);
  const loadedUrlsRef = useRef<{ A: string | null; B: string | null }>({ A: null, B: null });
  const activeAutoDeckRef = useRef<DeckId>('A');
  const autoMixTriggeredRef = useRef<string | null>(null);

  // Keep fresh mutable refs for RAF & ended-callback safety
  const stateRef = useRef({
    deckA,
    deckB,
    crossfader,
    transitionActive,
    autoMixActive,
    autoMixQueue,
    autoMixCursor,
    autoMixStyle,
    autoMixDurationSec,
    autoMixBpmSync,
  });
  stateRef.current = {
    deckA,
    deckB,
    crossfader,
    transitionActive,
    autoMixActive,
    autoMixQueue,
    autoMixCursor,
    autoMixStyle,
    autoMixDurationSec,
    autoMixBpmSync,
  };

  const trackPool = allTracks.length > 0 ? allTracks : deckReadyTracks;
  const trackById = useMemo(() => new Map(trackPool.map((t) => [t.id, t])), [trackPool]);

  const autoMixSources = useMemo(() => {
    const sources: Array<{ id: string; label: string; tracks: Track[] }> = [];
    if (customSourceQueue && customSourceQueue.tracks.length > 0) {
      sources.push({
        id: 'custom',
        label: `Mix Builder: ${customSourceQueue.label}`,
        tracks: customSourceQueue.tracks,
      });
    }
    const directAll = deckReadyTracks.filter((t) => isDirectDeckTrack(t));
    if (directAll.length > 0) {
      sources.push({ id: 'all-direct', label: 'All Direct Mixable Tracks', tracks: directAll });
    }
    if (likedTrackIds && likedTrackIds.size > 0) {
      const likedDirect = trackPool.filter((t) => likedTrackIds.has(t.id) && isDirectDeckTrack(t));
      if (likedDirect.length > 0) {
        sources.push({ id: 'liked', label: 'Liked Songs (Direct)', tracks: likedDirect });
      }
    }
    for (const pl of playlists) {
      const plDirect = pl.trackIds
        .map((id) => trackById.get(id))
        .filter((t): t is Track => Boolean(t && isDirectDeckTrack(t)));
      if (plDirect.length > 0) {
        sources.push({ id: `pl:${pl.id}`, label: pl.name, tracks: plDirect });
      }
    }
    return sources;
  }, [customSourceQueue, deckReadyTracks, likedTrackIds, trackPool, playlists, trackById]);

  const selectedSourceTracks = useMemo(() => {
    const match = autoMixSources.find((s) => s.id === autoMixSourceId) ?? autoMixSources[0];
    return match?.tracks ?? deckReadyTracks;
  }, [autoMixSources, autoMixSourceId, deckReadyTracks]);

  const loadMetaIntoDeck = useCallback((id: DeckId, meta: DeckMeta, isObjectUrl = false) => {
    dualDeckEngine.loadDeck(id, meta.url, { isObjectUrl });
    loadedUrlsRef.current[id] = meta.url;
    autoMixTriggeredRef.current = null;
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

  // Accept 1-click pair from Mix Builder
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
      dualDeckEngine.setDeckEndedHandler(null);
      dualDeckEngine.pauseAll();
    };
  }, []);

  const stopTransition = useCallback(() => {
    if (transitionRafRef.current) {
      window.cancelAnimationFrame(transitionRafRef.current);
      transitionRafRef.current = null;
    }
    setTransitionActive(null);
  }, []);

  const handleSelectTrack = (id: DeckId, trackId: string) => {
    const t = deckReadyTracks.find((x) => x.id === trackId) ?? trackById.get(trackId);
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

  const updateDeckEq = useCallback((id: DeckId, patch: Partial<DeckEqState>) => {
    const setter = id === 'A' ? setDeckA : setDeckB;
    setter((prev) => {
      const nextEq = { ...prev.eq, ...patch };
      dualDeckEngine.setDeckEq(id, nextEq);
      return { ...prev, eq: nextEq };
    });
  }, []);

  const updateDeckSweep = useCallback((id: DeckId, sweep: number) => {
    dualDeckEngine.setDeckFilter(id, sweep);
    (id === 'A' ? setDeckA : setDeckB)((prev) => ({ ...prev, sweep }));
  }, []);

  const updateDeckRate = useCallback((id: DeckId, rate: number, preservesPitch: boolean) => {
    dualDeckEngine.setDeckRate(id, rate, preservesPitch);
    (id === 'A' ? setDeckA : setDeckB)((prev) => ({ ...prev, rate, preservesPitch }));
  }, []);

  const updateDeckEcho = useCallback((id: DeckId, echo: number) => {
    dualDeckEngine.setDeckEcho(id, echo);
    (id === 'A' ? setDeckA : setDeckB)((prev) => ({ ...prev, echo }));
  }, []);

  const updateDeckReverb = useCallback((id: DeckId, reverb: number) => {
    dualDeckEngine.setDeckReverb(id, reverb);
    (id === 'A' ? setDeckA : setDeckB)((prev) => ({ ...prev, reverb }));
  }, []);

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

  const handleInstantDouble = (fromId: DeckId) => {
    const source = fromId === 'A' ? deckA : deckB;
    if (!source.meta) return;
    const toId: DeckId = fromId === 'A' ? 'B' : 'A';
    loadMetaIntoDeck(toId, source.meta, Boolean(source.meta.isLocalFile));
    updateDeckRate(toId, source.rate, source.preservesPitch);
  };

  const handleCrossfader = useCallback(
    (pos: number, nextCurve?: CrossfaderCurve) => {
      const c = nextCurve ?? curve;
      setCrossfader(pos);
      if (nextCurve) setCurve(nextCurve);
      dualDeckEngine.setCrossfader(pos, c);
    },
    [curve]
  );

  const handleSwapBass = () => {
    const aKilled = deckA.eq.killLow;
    const bKilled = deckB.eq.killLow;
    if (aKilled === bKilled) {
      updateDeckEq('A', { killLow: true });
      updateDeckEq('B', { killLow: false });
    } else {
      updateDeckEq('A', { killLow: !aKilled });
      updateDeckEq('B', { killLow: !bKilled });
    }
  };

  const resetDeckEffectsNeutral = useCallback(
    (id: DeckId) => {
      updateDeckSweep(id, 0);
      updateDeckEcho(id, 0);
      updateDeckReverb(id, 0);
      updateDeckEq(id, { lowDb: 0, killLow: false });
    },
    [updateDeckEcho, updateDeckEq, updateDeckReverb, updateDeckSweep]
  );

  const triggerAutoMixTransition = useCallback(
    async (fromDeck: DeckId, toDeck: DeckId, isManual = false) => {
      stopTransition();
      onPauseMainPlayer?.();

      const snap = stateRef.current;
      const outState = fromDeck === 'A' ? snap.deckA : snap.deckB;
      const inState = toDeck === 'A' ? snap.deckA : snap.deckB;
      if (!inState.meta) return;

      if (snap.autoMixBpmSync && inState.meta.track && outState.meta?.track) {
        const syncedRate = computeAutoMixRate(inState.meta.track, outState.meta.track, outState.rate);
        updateDeckRate(toDeck, syncedRate, true);
      }

      if (loadedUrlsRef.current[toDeck] !== inState.meta.url) {
        dualDeckEngine.loadDeck(toDeck, inState.meta.url, { isObjectUrl: inState.meta.isLocalFile });
        loadedUrlsRef.current[toDeck] = inState.meta.url;
      }

      await dualDeckEngine.playDeck(toDeck);
      const style = snap.autoMixStyle;
      const durationMs = (isManual ? Math.min(4.2, snap.autoMixDurationSec) : snap.autoMixDurationSec) * 1000;
      const startTime = performance.now();
      setTransitionActive(`automix-${fromDeck}-to-${toDeck}`);

      const tick = (now: number) => {
        const t = Math.min(1, (now - startTime) / Math.max(800, durationMs));
        const frame = computeAutoMixFrame(t, style, fromDeck);

        handleCrossfader(frame.crossfaderPos);
        updateDeckEq(fromDeck, { lowDb: frame.outgoingLowDb });
        updateDeckEq(toDeck, { lowDb: frame.incomingLowDb });
        updateDeckSweep(fromDeck, frame.outgoingSweep);
        updateDeckSweep(toDeck, frame.incomingSweep);
        updateDeckEcho(fromDeck, frame.outgoingEcho);
        updateDeckReverb(fromDeck, frame.outgoingReverb);

        if (t < 1) {
          transitionRafRef.current = window.requestAnimationFrame(tick);
        } else {
          transitionRafRef.current = null;
          setTransitionActive(null);
          dualDeckEngine.pauseDeck(fromDeck);
          resetDeckEffectsNeutral(fromDeck);
          resetDeckEffectsNeutral(toDeck);

          activeAutoDeckRef.current = toDeck;
          autoMixTriggeredRef.current = null;

          const curSnap = stateRef.current;
          if (curSnap.autoMixActive && curSnap.autoMixQueue.length > 0) {
            const nextCursor = (curSnap.autoMixCursor + 1) % curSnap.autoMixQueue.length;
            setAutoMixCursor(nextCursor);
            const queuedTrack =
              curSnap.autoMixQueue.length > 1
                ? curSnap.autoMixQueue[(nextCursor + 1) % curSnap.autoMixQueue.length]
                : null;
            if (queuedTrack) {
              const queuedMeta = trackToDeckMeta(queuedTrack);
              if (queuedMeta) {
                loadMetaIntoDeck(fromDeck, queuedMeta);
                const incomingTrack = curSnap.autoMixQueue[nextCursor];
                if (curSnap.autoMixBpmSync && incomingTrack) {
                  const synced = computeAutoMixRate(
                    queuedTrack,
                    incomingTrack,
                    toDeck === 'A' ? curSnap.deckA.rate : curSnap.deckB.rate
                  );
                  updateDeckRate(fromDeck, synced, true);
                } else {
                  updateDeckRate(fromDeck, 1, true);
                }
              }
            }
          }
        }
      };

      transitionRafRef.current = window.requestAnimationFrame(tick);
    },
    [
      handleCrossfader,
      loadMetaIntoDeck,
      onPauseMainPlayer,
      resetDeckEffectsNeutral,
      stopTransition,
      updateDeckEcho,
      updateDeckEq,
      updateDeckRate,
      updateDeckReverb,
      updateDeckSweep,
    ]
  );

  const startAutoMix = useCallback(
    async (explicitTracks?: Track[], explicitLabel?: string) => {
      stopTransition();
      onPauseMainPlayer?.();

      const sourcePool = explicitTracks && explicitTracks.length > 0 ? explicitTracks : selectedSourceTracks;
      if (explicitTracks && explicitTracks.length > 0) {
        setCustomSourceQueue({
          tracks: explicitTracks,
          label: explicitLabel || 'Mix Builder',
        });
        setAutoMixSourceId('custom');
      }

      const built = buildAutoMixQueue(sourcePool, {
        smartOrder: explicitTracks ? false : autoMixSmartOrder,
      });
      if (built.length === 0) return;

      const first = built[0];
      const second = built[1] ?? null;
      const metaA = trackToDeckMeta(first);
      if (!metaA) return;

      loadMetaIntoDeck('A', metaA);
      updateDeckRate('A', 1, true);
      resetDeckEffectsNeutral('A');

      if (second) {
        const metaB = trackToDeckMeta(second);
        if (metaB) {
          loadMetaIntoDeck('B', metaB);
          resetDeckEffectsNeutral('B');
          if (autoMixBpmSync) {
            updateDeckRate('B', computeAutoMixRate(second, first, 1), true);
          } else {
            updateDeckRate('B', 1, true);
          }
        }
      }

      activeAutoDeckRef.current = 'A';
      autoMixTriggeredRef.current = null;
      setAutoMixQueue(built);
      setAutoMixCursor(0);
      setAutoMixActive(true);
      handleCrossfader(0);

      await dualDeckEngine.playDeck('A');
    },
    [
      autoMixBpmSync,
      autoMixSmartOrder,
      handleCrossfader,
      loadMetaIntoDeck,
      onPauseMainPlayer,
      resetDeckEffectsNeutral,
      selectedSourceTracks,
      stopTransition,
      updateDeckRate,
    ]
  );

  const stopAutoMix = useCallback(() => {
    setAutoMixActive(false);
    autoMixTriggeredRef.current = null;
    stopTransition();
  }, [stopTransition]);

  // Accept full Mix Builder queue handoff and immediately launch Auto-Mix
  useEffect(() => {
    if (!initialAutoMixQueue) return;
    if (initialAutoMixQueue.tracks.length > 0) {
      void startAutoMix(initialAutoMixQueue.tracks, initialAutoMixQueue.label);
    }
    onConsumeAutoMixQueue?.();
  }, [initialAutoMixQueue, onConsumeAutoMixQueue, startAutoMix]);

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

  // Continuous Auto-Mix monitor & safety deck-ended handler
  useEffect(() => {
    dualDeckEngine.setDeckEndedHandler((endedDeck) => {
      const s = stateRef.current;
      if (!s.autoMixActive || s.transitionActive) return;
      if (endedDeck !== activeAutoDeckRef.current) return;
      const toDeck: DeckId = endedDeck === 'A' ? 'B' : 'A';
      const inMeta = toDeck === 'A' ? s.deckA.meta : s.deckB.meta;
      if (!inMeta) return;
      autoMixTriggeredRef.current = `${endedDeck}:${endedDeck === 'A' ? s.deckA.meta?.id : s.deckB.meta?.id}`;
      void triggerAutoMixTransition(endedDeck, toDeck, true);
    });
  }, [triggerAutoMixTransition]);

  useEffect(() => {
    if (!autoMixActive || transitionActive) return;
    const activeDeck = activeAutoDeckRef.current;
    const activeState = activeDeck === 'A' ? deckA : deckB;
    const targetDeck: DeckId = activeDeck === 'A' ? 'B' : 'A';
    const targetState = targetDeck === 'A' ? deckA : deckB;
    if (!activeState.isPlaying || !activeState.meta || !targetState.meta) return;

    const triggerKey = `${activeDeck}:${activeState.meta.id}:${autoMixCursor}`;
    const effectiveFade = getEffectiveAutoMixFadeSec(activeState.durationSec, autoMixDurationSec);
    if (
      shouldTriggerAutoMix(
        activeState.currentTimeSec,
        activeState.durationSec,
        effectiveFade,
        autoMixTriggeredRef.current === triggerKey
      )
    ) {
      autoMixTriggeredRef.current = triggerKey;
      void triggerAutoMixTransition(activeDeck, targetDeck, false);
    }
  }, [
    autoMixActive,
    autoMixCursor,
    autoMixDurationSec,
    deckA,
    deckB,
    transitionActive,
    triggerAutoMixTransition,
  ]);

  const upNextTracks = useMemo(() => {
    if (autoMixQueue.length <= 1) return [];
    const list: Array<{ track: Track; queueIndex: number; offset: number }> = [];
    const maxShow = Math.min(5, autoMixQueue.length - 1);
    for (let offset = 1; offset <= maxShow; offset++) {
      const idx = (autoMixCursor + offset) % autoMixQueue.length;
      list.push({ track: autoMixQueue[idx], queueIndex: idx, offset });
    }
    return list;
  }, [autoMixQueue, autoMixCursor]);

  const promoteUpNextTrack = (queueIndex: number) => {
    if (autoMixQueue.length <= 1) return;
    const nextSlotIdx = (autoMixCursor + 1) % autoMixQueue.length;
    if (queueIndex === nextSlotIdx) return;
    const updated = [...autoMixQueue];
    const [picked] = updated.splice(queueIndex, 1);
    const insertAt = queueIndex < nextSlotIdx ? nextSlotIdx - 1 : nextSlotIdx;
    updated.splice(insertAt, 0, picked);
    setAutoMixQueue(updated);

    const standbyDeck: DeckId = activeAutoDeckRef.current === 'A' ? 'B' : 'A';
    const meta = trackToDeckMeta(picked);
    if (meta) {
      loadMetaIntoDeck(standbyDeck, meta);
      const currentOut = autoMixQueue[autoMixCursor];
      if (autoMixBpmSync && currentOut) {
        const outRate = activeAutoDeckRef.current === 'A' ? deckA.rate : deckB.rate;
        updateDeckRate(standbyDeck, computeAutoMixRate(picked, currentOut, outRate), true);
      }
    }
  };

  const removeUpNextTrack = (queueIndex: number) => {
    if (autoMixQueue.length <= 2) return;
    const updated = autoMixQueue.filter((_, i) => i !== queueIndex);
    let nextCursor = autoMixCursor;
    if (queueIndex < autoMixCursor) nextCursor = Math.max(0, autoMixCursor - 1);
    nextCursor = nextCursor % updated.length;
    setAutoMixQueue(updated);
    setAutoMixCursor(nextCursor);

    const standbyDeck: DeckId = activeAutoDeckRef.current === 'A' ? 'B' : 'A';
    const upcoming = updated[(nextCursor + 1) % updated.length];
    const meta = trackToDeckMeta(upcoming ?? null);
    if (meta && loadedUrlsRef.current[standbyDeck] !== meta.url) {
      loadMetaIntoDeck(standbyDeck, meta);
    }
  };

  const activeDeckUi = activeAutoDeckRef.current === 'A' ? deckA : deckB;
  const remainingSec =
    activeDeckUi.durationSec > 0
      ? Math.max(0, Math.round(activeDeckUi.durationSec - activeDeckUi.currentTimeSec))
      : null;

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
              disabled={!state.meta}
              onClick={() => handleInstantDouble(id)}
              title={`Instant Double onto Deck ${isA ? 'B' : 'A'}`}
              className="inline-flex items-center gap-1 rounded-md bg-white/[0.07] px-2 py-1 font-mono text-[10.5px] font-medium text-[#d4d4de] transition-colors hover:bg-white/[0.14] hover:text-[#FCFCFC] disabled:opacity-40 whitespace-nowrap"
            >
              <CopyPlus className="h-3 w-3" aria-hidden="true" />
              <span>{isA ? '→ B' : '← A'}</span>
            </button>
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
              className="inline-flex h-7 items-center gap-1 rounded-md bg-white/[0.06] px-2 text-[11px] font-medium text-[#d4d4de] transition-colors hover:bg-white/[0.12] hover:text-[#FCFCFC] whitespace-nowrap"
            >
              <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
              <span>Swap</span>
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
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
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
            className="vesper-crimson-glow inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[#D01840] px-3.5 text-[12px] font-semibold text-[#FCFCFC] transition-colors hover:bg-[#F06078] hover:text-[#070709] whitespace-nowrap"
          >
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{transitionActive === 'a-to-b' ? 'Blending…' : 'Blend A → B'}</span>
          </button>
          <button
            type="button"
            onClick={() => void runAutoBlend('b-to-a')}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-[#3b82f6]/25 px-3.5 text-[12px] font-semibold text-[#cfe0ff] transition-colors hover:bg-[#3b82f6]/40 whitespace-nowrap"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{transitionActive === 'b-to-a' ? 'Blending…' : 'Blend B → A'}</span>
          </button>
          <button
            type="button"
            onClick={() => void runAutoBlend('echo-out')}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.15] whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
            <span>Echo-Out Drop</span>
          </button>
          <button
            type="button"
            onClick={() => void runAutoBlend('filter-swap')}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.15] whitespace-nowrap"
          >
            <Waves className="h-3.5 w-3.5 text-[#8bb8ff]" aria-hidden="true" />
            <span>Filter Swap</span>
          </button>
          <button
            type="button"
            onClick={handleSwapBass}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 text-[12px] font-medium text-[#FCFCFC] transition-colors hover:bg-white/[0.15] whitespace-nowrap"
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
            className="ml-auto inline-flex h-8.5 items-center gap-1.5 rounded-full bg-white/[0.05] px-3 text-[12px] font-medium text-[#b4b4c4] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC] whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Center Reset</span>
          </button>
        </div>

        <p className="text-[11.5px] text-[#848494]">
          Equal-power dual-deck Web Audio mixer. Drop any MP3/WAV onto Deck A or B (or click <span className="text-[#c8c8d6]">File</span>), Shift+click a cue pad to clear it, or launch continuous <span className="text-[#c8c8d6]">Auto-Mix</span> below.
        </p>
      </section>

      {/* Continuous Auto-Mix Queue Engine */}
      <section className="space-y-3.5 rounded-xl bg-white/[0.032] p-4 ring-1 ring-white/[0.07]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <ListMusic className="h-4 w-4 text-[#F06078]" aria-hidden="true" />
            <h2 className="font-display text-[14.5px] font-bold text-[#FCFCFC]">
              Auto-Mix Console
            </h2>
            <span className="font-mono text-[11px] text-[#8e8e9e] tabular-nums">
              {autoMixActive
                ? transitionActive?.startsWith('automix-')
                  ? 'Transitioning to next deck…'
                  : remainingSec !== null
                  ? `Playing Deck ${activeAutoDeckRef.current} · Next blend in ~${Math.max(
                      0,
                      Math.round(remainingSec - getEffectiveAutoMixFadeSec(activeDeckUi.durationSec, autoMixDurationSec))
                    )}s`
                  : `Auto-Mix Active · Deck ${activeAutoDeckRef.current}`
                : `${selectedSourceTracks.length} direct tracks ready`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {autoMixActive && (
              <button
                type="button"
                disabled={Boolean(transitionActive) || autoMixQueue.length < 2}
                onClick={() => {
                  const from = activeAutoDeckRef.current;
                  const to: DeckId = from === 'A' ? 'B' : 'A';
                  void triggerAutoMixTransition(from, to, true);
                }}
                className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 text-[12px] font-semibold text-[#FCFCFC] transition-colors hover:bg-white/[0.15] disabled:opacity-40 whitespace-nowrap"
              >
                <SkipForward className="h-3.5 w-3.5 text-[#F06078]" aria-hidden="true" />
                <span>Mix Next Now</span>
              </button>
            )}
            <button
              type="button"
              disabled={!autoMixActive && selectedSourceTracks.length === 0}
              onClick={() => {
                if (autoMixActive) stopAutoMix();
                else void startAutoMix();
              }}
              className={`inline-flex h-8.5 items-center gap-1.5 rounded-lg px-3.5 text-[12px] font-semibold transition-colors disabled:opacity-40 whitespace-nowrap ${
                autoMixActive
                  ? 'bg-white/[0.1] text-[#FCFCFC] ring-1 ring-[#F06078]/50 hover:bg-white/[0.16]'
                  : 'vesper-crimson-glow bg-[#D01840] text-[#FCFCFC] hover:bg-[#F06078] hover:text-[#070709]'
              }`}
            >
              {autoMixActive ? (
                <>
                  <Square className="h-3 w-3 fill-current text-[#F06078]" aria-hidden="true" />
                  <span>Stop Auto-Mix</span>
                </>
              ) : (
                <>
                  <Play className="ml-0.5 h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Start Auto-Mix</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Auto-Mix Controls Row */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <label htmlFor="automix-source" className="mb-1 block text-[11px] font-medium text-[#9c9cac]">
              Music Source
            </label>
            <select
              id="automix-source"
              value={autoMixSourceId}
              onChange={(e) => setAutoMixSourceId(e.target.value)}
              className="h-8.5 w-full rounded-lg bg-[#101016] px-2.5 text-[12.5px] text-[#FCFCFC] ring-1 ring-white/[0.1] focus:ring-[#F06078]/60 focus:outline-none"
            >
              {autoMixSources.length === 0 ? (
                <option value="all-direct">No direct-stream playlists available</option>
              ) : (
                autoMixSources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.label} ({src.tracks.length})
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="lg:col-span-4">
            <span className="mb-1 block text-[11px] font-medium text-[#9c9cac]">
              Transition Style
            </span>
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
              {AUTO_MIX_STYLES.map((st) => {
                const active = autoMixStyle === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setAutoMixStyle(st.id)}
                    className={`h-8.5 rounded-md px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#D01840]/25 text-[#FCFCFC] ring-1 ring-[#F06078]/60'
                        : 'bg-white/[0.05] text-[#b4b4c4] hover:bg-white/[0.1] hover:text-[#FCFCFC]'
                    }`}
                  >
                    {st.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3 lg:col-span-4">
            <div>
              <span className="mb-1 block text-[11px] font-medium text-[#9c9cac]">
                Fade Duration
              </span>
              <div className="flex items-center gap-1">
                {AUTO_MIX_DURATIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setAutoMixDurationSec(sec)}
                    className={`h-8.5 rounded-md px-2.5 font-mono text-[11px] font-semibold tabular-nums transition-colors ${
                      autoMixDurationSec === sec
                        ? 'bg-[#FCFCFC] text-[#070709]'
                        : 'bg-white/[0.06] text-[#b4b4c4] hover:bg-white/[0.12]'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5 pb-0.5">
              <button
                type="button"
                aria-pressed={autoMixBpmSync}
                onClick={() => setAutoMixBpmSync((v) => !v)}
                className={`h-8.5 rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  autoMixBpmSync
                    ? 'bg-[#D01840]/25 text-[#F06078] ring-1 ring-[#F06078]/50'
                    : 'bg-white/[0.06] text-[#9e9eae] hover:bg-white/[0.12]'
                }`}
              >
                BPM Sync: {autoMixBpmSync ? 'On' : 'Off'}
              </button>
              <button
                type="button"
                aria-pressed={autoMixSmartOrder}
                onClick={() => setAutoMixSmartOrder((v) => !v)}
                className={`h-8.5 rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  autoMixSmartOrder
                    ? 'bg-[#D01840]/25 text-[#F06078] ring-1 ring-[#F06078]/50'
                    : 'bg-white/[0.06] text-[#9e9eae] hover:bg-white/[0.12]'
                }`}
              >
                Smart Order: {autoMixSmartOrder ? 'On' : 'Off'}
              </button>
            </div>
          </div>
        </div>

        {/* Up Next Queue Strip */}
        {upNextTracks.length > 0 && (
          <div className="space-y-2 border-t border-white/[0.06] pt-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-[0.08em] text-[#848494] uppercase">
                Up Next in Auto-Mix ({upNextTracks.length} queued)
              </span>
              <span className="text-[11px] text-[#7c7c8c]">
                Click any track to cue it next
              </span>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {upNextTracks.map(({ track, queueIndex, offset }) => (
                <div
                  key={`${track.id}-${queueIndex}`}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 ring-1 transition-colors ${
                    offset === 1
                      ? 'bg-[#D01840]/12 ring-[#F06078]/35'
                      : 'bg-white/[0.03] ring-white/[0.06] hover:bg-white/[0.06]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => promoteUpNextTrack(queueIndex)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    title={offset === 1 ? 'Cued on standby deck' : 'Click to cue as next track'}
                  >
                    <span className="min-w-[32px] shrink-0 font-mono text-[10.5px] font-bold text-[#F06078] tabular-nums">
                      {offset === 1 ? 'NEXT' : `+${offset}`}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] font-medium text-[#FCFCFC]">
                        {formatDisplayTitle(track.title, track.artist)}
                      </p>
                      <p className="truncate text-[10.5px] text-[#8d8d9b]">
                        {formatDisplayArtist(track.artist)}
                        {typeof track.bpm === 'number' && track.bpm > 40 ? ` · ${Math.round(track.bpm)} BPM` : ''}
                      </p>
                    </div>
                  </button>
                  {autoMixQueue.length > 2 && (
                    <button
                      type="button"
                      onClick={() => removeUpNextTrack(queueIndex)}
                      aria-label={`Remove ${track.title} from Auto-Mix queue`}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#787886] transition-colors hover:bg-white/[0.1] hover:text-[#FCFCFC]"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
