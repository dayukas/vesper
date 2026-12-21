import { X } from 'lucide-react';
import type { EQSettings } from '../types/music';

interface EqualizerPopoverProps {
  eq: EQSettings;
  onChange: (eq: EQSettings) => void;
  onClose: () => void;
}

const PRESETS: Record<Exclude<EQSettings['preset'], 'Custom'>, { bassDb: number; midDb: number; trebleDb: number }> = {
  Flat: { bassDb: 0, midDb: 0, trebleDb: 0 },
  Warm: { bassDb: 2, midDb: 0, trebleDb: 1.5 },
  'Bass Boost': { bassDb: 5, midDb: -1, trebleDb: 1 },
  Vocal: { bassDb: -1, midDb: 3.5, trebleDb: 2 },
  'Late Night': { bassDb: 1.5, midDb: -1.5, trebleDb: -2 },
};

export function EqualizerPopover({ eq, onChange, onClose }: EqualizerPopoverProps) {
  const isFlat = eq.bassDb === 0 && eq.midDb === 0 && eq.trebleDb === 0;

  const applyPreset = (preset: Exclude<EQSettings['preset'], 'Custom'>) => {
    onChange({
      ...eq,
      enabled: true,
      preset,
      ...PRESETS[preset],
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

  const bands: Array<{ key: 'bassDb' | 'midDb' | 'trebleDb'; label: string; hz: string }> = [
    { key: 'bassDb', label: 'Bass', hz: '180 Hz' },
    { key: 'midDb', label: 'Mid', hz: '1 kHz' },
    { key: 'trebleDb', label: 'Treble', hz: '3.8 kHz' },
  ];

  return (
    <div
      role="dialog"
      aria-label="Audio Equalizer"
      className="vesper-glass-popover absolute right-0 bottom-12 z-40 w-[308px] rounded-2xl border border-[#28282C] bg-[#121216] p-4 shadow-2xl"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-[14px] font-semibold text-[#FCFCFC]">Equalizer</h3>
          <p className="text-[11px] text-[#707070]">3-band Web Audio output curve</p>
        </div>
        <div className="flex items-center gap-1.5">
          {!isFlat && (
            <button
              type="button"
              onClick={handleReset}
              title="Reset all bands to 0 dB"
              className="rounded-full px-2 py-1 text-[11px] font-medium text-[#9e9eae] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
            >
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={() => onChange({ ...eq, enabled: !eq.enabled })}
            aria-pressed={eq.enabled}
            className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
              eq.enabled
                ? 'bg-[#D01840] text-[#FCFCFC]'
                : 'bg-[#242428] text-[#B8B8C0] hover:text-[#FCFCFC]'
            }`}
          >
            {eq.enabled ? 'On' : 'Bypass'}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close equalizer"
            className="rounded-full p-1 text-[#707070] transition-colors hover:bg-[#242428] hover:text-[#FCFCFC]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Presets */}
      <div className="mt-3.5 flex flex-wrap gap-1.5">
        {(Object.keys(PRESETS) as Array<Exclude<EQSettings['preset'], 'Custom'>>).map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => applyPreset(preset)}
            className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
              eq.enabled && eq.preset === preset
                ? 'bg-[#FCFCFC] text-[#070709]'
                : 'bg-[#1d1d22] text-[#B8B8C0] hover:bg-[#28282C] hover:text-[#FCFCFC]'
            }`}
          >
            {preset}
          </button>
        ))}
      </div>

      {/* Band Sliders with center-origin 0 dB fill */}
      <div className="mt-4 space-y-3.5">
        {bands.map((band) => {
          const val = eq[band.key];
          const fillLeftPct = val < 0 ? 50 + (val / 6) * 50 : 50;
          const fillWidthPct = Math.abs(val / 6) * 50;
          return (
            <div key={band.key}>
              <div className="mb-1.5 flex items-center justify-between text-[12px]">
                <span className="font-medium text-[#FCFCFC]">
                  {band.label}{' '}
                  <span className="font-mono text-[11px] text-[#707070]">{band.hz}</span>
                </span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    Math.abs(val) > 0.05 && eq.enabled ? 'text-[#F06078]' : 'text-[#848492]'
                  }`}
                >
                  {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)} dB
                </span>
              </div>
              <div className="group/range relative flex h-4 items-center">
                <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.1]">
                  {/* Center 0 dB notch */}
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2 bg-white/[0.32]"
                  />
                  {/* Center-origin fill bar */}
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
                  className="vesper-range vesper-range-visible absolute inset-0 h-full w-full"
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
