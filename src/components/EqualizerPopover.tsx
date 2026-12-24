import { useMemo } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { EQSettings } from '../types/music';

interface EqualizerPopoverProps {
  eq: EQSettings;
  onChange: (eq: EQSettings) => void;
  onClose: () => void;
  openDirection?: 'up' | 'down';
}

const PRESET_LIST: Array<{
  key: Exclude<EQSettings['preset'], 'Custom'>;
  shortLabel: string;
  bassDb: number;
  midDb: number;
  trebleDb: number;
}> = [
  { key: 'Flat', shortLabel: 'Flat', bassDb: 0, midDb: 0, trebleDb: 0 },
  { key: 'Warm', shortLabel: 'Warm', bassDb: 2, midDb: 0, trebleDb: 1.5 },
  { key: 'Bass Boost', shortLabel: 'Bass', bassDb: 5, midDb: -1, trebleDb: 1 },
  { key: 'Vocal', shortLabel: 'Vocal', bassDb: -1, midDb: 3.5, trebleDb: 2 },
  { key: 'Late Night', shortLabel: 'Night', bassDb: 1.5, midDb: -1.5, trebleDb: -2 },
];

const BANDS: Array<{ key: 'bassDb' | 'midDb' | 'trebleDb'; label: string; hz: string }> = [
  { key: 'bassDb', label: 'Bass', hz: '180 Hz' },
  { key: 'midDb', label: 'Mid', hz: '1 kHz' },
  { key: 'trebleDb', label: 'Treble', hz: '3.8 kHz' },
];

/**
 * Generates a smooth SVG path representing the 3-band EQ frequency response curve.
 */
function buildEqCurvePaths(bassDb: number, midDb: number, trebleDb: number) {
  const width = 288;
  const height = 56;
  const midY = height / 2;
  const maxDb = 6;
  const toY = (db: number) => midY - (Math.max(-maxDb, Math.min(maxDb, db)) / maxDb) * (midY - 8);

  // Sample 32 points using smooth Gaussian / shelf weighting across log frequency space
  const points: Array<{ x: number; y: number }> = [];
  const steps = 32;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps; // 0 = sub/low, 0.5 = mid, 1 = high
    const lowW = 1 / (1 + Math.exp((t - 0.27) * 14));
    const midW = Math.exp(-Math.pow((t - 0.5) / 0.2, 2));
    const highW = 1 / (1 + Math.exp(-(t - 0.73) * 14));
    const db = bassDb * lowW + midDb * midW + trebleDb * highW;
    points.push({ x: t * width, y: toY(db) });
  }

  let line = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const cx = (prev.x + curr.x) / 2;
    line += ` Q ${prev.x.toFixed(1)} ${prev.y.toFixed(1)} ${cx.toFixed(1)} ${((prev.y + curr.y) / 2).toFixed(1)}`;
  }
  const last = points[points.length - 1];
  line += ` T ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;

  const area = `${line} L ${width} ${height} L 0 ${height} Z`;
  return { width, height, midY, line, area };
}

export function EqualizerPopover({ eq, onChange, onClose, openDirection = 'up' }: EqualizerPopoverProps) {
  const isFlat = eq.bassDb === 0 && eq.midDb === 0 && eq.trebleDb === 0;

  const curve = useMemo(
    () => buildEqCurvePaths(eq.bassDb, eq.midDb, eq.trebleDb),
    [eq.bassDb, eq.midDb, eq.trebleDb]
  );

  const applyPreset = (preset: (typeof PRESET_LIST)[number]) => {
    onChange({
      ...eq,
      enabled: true,
      preset: preset.key,
      bassDb: preset.bassDb,
      midDb: preset.midDb,
      trebleDb: preset.trebleDb,
    });
  };

  const updateBand = (band: 'bassDb' | 'midDb' | 'trebleDb', value: number) => {
    onChange({
      ...eq,
      enabled: true,
      preset: 'Custom',
      [band]: value,
    });
  };

  const handleReset = () => {
    onChange({
      ...eq,
      preset: 'Flat',
      bassDb: 0,
      midDb: 0,
      trebleDb: 0,
    });
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] md:hidden"
        aria-hidden="true"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-label="Audio Equalizer"
        className={`vesper-glass-popover fixed inset-x-3 bottom-[calc(12px+env(safe-area-inset-bottom))] z-50 max-h-[82dvh] overflow-y-auto rounded-2xl border border-white/[0.09] bg-[#121217] p-4 shadow-[0_24px_60px_-18px_rgba(0,0,0,0.88)] md:absolute md:inset-x-auto md:right-0 ${
          openDirection === 'down' ? 'md:top-11 md:bottom-auto' : 'md:bottom-11 md:top-auto'
        } md:z-50 md:max-h-none md:w-[340px] md:overflow-visible`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-2 pb-3">
          <div>
            <h3 className="font-display text-[14.5px] font-semibold tracking-[-0.01em] text-[#FCFCFC]">
              Equalizer
            </h3>
            <p className="mt-0.5 text-[11.5px] text-[#858594]">
              {eq.enabled ? eq.preset : 'Bypassed'} · 3-band curve
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {!isFlat && (
              <button
                type="button"
                onClick={handleReset}
                title="Reset all bands to 0 dB"
                aria-label="Reset equalizer to flat"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#858594] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC] md:h-7 md:w-7"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              role="switch"
              aria-checked={eq.enabled}
              aria-label="Toggle equalizer"
              onClick={() => onChange({ ...eq, enabled: !eq.enabled })}
              className={`relative h-[22px] w-10 shrink-0 rounded-full transition-colors duration-150 ${
                eq.enabled ? 'bg-[var(--vesper-accent-deep)]' : 'bg-white/[0.14]'
              }`}
            >
              <span
                className={`absolute top-[2px] left-[2px] h-[18px] w-[18px] rounded-full bg-[#FCFCFC] shadow-sm transition-transform duration-150 ${
                  eq.enabled ? 'translate-x-[18px]' : 'translate-x-0'
                }`}
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close equalizer"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#858594] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC] md:h-7 md:w-7"
            >
              <X className="h-4 w-4 md:h-3.5 md:w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Live Frequency Response Curve */}
        <div className="relative overflow-hidden rounded-xl bg-white/[0.03] px-2 pt-2 pb-1">
          <svg
            viewBox={`0 0 ${curve.width} ${curve.height}`}
            className={`h-[56px] w-full transition-opacity duration-200 ${
              eq.enabled ? 'opacity-100' : 'opacity-40'
            }`}
            aria-hidden="true"
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient id="vesper-eq-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--vesper-accent)" stopOpacity="0.28" />
                <stop offset="100%" stopColor="var(--vesper-accent)" stopOpacity="0" />
              </linearGradient>
            </defs>
            <line
              x1="0"
              y1={curve.midY}
              x2={curve.width}
              y2={curve.midY}
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="1"
              strokeDasharray="3 4"
            />
            <path d={curve.area} fill="url(#vesper-eq-fill)" />
            <path
              d={curve.line}
              fill="none"
              stroke={eq.enabled ? 'var(--vesper-accent)' : 'rgba(255,255,255,0.4)'}
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
          <div className="flex items-center justify-between px-1 pb-1 font-mono text-[9.5px] text-[#6d6d7c] tabular-nums">
            <span>180 Hz</span>
            <span>1 kHz</span>
            <span>3.8 kHz</span>
          </div>
        </div>

        {/* Single-Row Presets (zero orphan wrap) */}
        <div className="mt-3 grid grid-cols-5 gap-1 rounded-xl bg-white/[0.04] p-1">
          {PRESET_LIST.map((preset) => {
            const active = eq.enabled && eq.preset === preset.key;
            return (
              <button
                key={preset.key}
                type="button"
                title={preset.key}
                onClick={() => applyPreset(preset)}
                className={`min-h-[32px] whitespace-nowrap rounded-lg text-[11.5px] font-medium transition-colors md:min-h-[28px] ${
                  active
                    ? 'bg-[#FCFCFC] text-[#09090D]'
                    : 'text-[#A2A2B0] hover:bg-white/[0.06] hover:text-[#FCFCFC]'
                }`}
              >
                {preset.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Band Sliders */}
        <div className="mt-3.5 space-y-3.5 border-t border-white/[0.07] pt-3.5">
          {BANDS.map((band) => {
            const val = eq[band.key];
            const fillLeftPct = val < 0 ? 50 + (val / 6) * 50 : 50;
            const fillWidthPct = Math.abs(val / 6) * 50;
            return (
              <div key={band.key}>
                <div className="mb-1.5 flex items-center justify-between text-[12px]">
                  <span className="font-medium text-[#E4E4EC]">
                    {band.label}{' '}
                    <span className="font-mono text-[10.5px] text-[#787886]">{band.hz}</span>
                  </span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      Math.abs(val) > 0.05 && eq.enabled
                        ? 'text-[var(--vesper-accent)]'
                        : 'text-[#787886]'
                    }`}
                  >
                    {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)} dB
                  </span>
                </div>
                <div className="group/range relative flex h-6 items-center md:h-4">
                  <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.09]">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2 bg-white/[0.34]"
                    />
                    {fillWidthPct > 0 && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-0 bottom-0 rounded-full transition-all duration-100"
                        style={{
                          left: `${fillLeftPct}%`,
                          width: `${fillWidthPct}%`,
                          background: eq.enabled
                            ? 'linear-gradient(90deg, var(--vesper-accent-deep), var(--vesper-accent))'
                            : 'rgba(255, 255, 255, 0.28)',
                        }}
                      />
                    )}
                  </div>
                  <input
                    type="range"
                    min={-6}
                    max={6}
                    step={0.5}
                    value={val}
                    onChange={(e) => updateBand(band.key, Number(e.target.value))}
                    onDoubleClick={() => updateBand(band.key, 0)}
                    aria-label={`${band.label} gain`}
                    title="Double-click to reset band to 0 dB"
                    className="vesper-range vesper-range-visible vesper-range-touch-visible absolute inset-0 h-full w-full"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
