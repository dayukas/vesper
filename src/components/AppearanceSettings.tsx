import { useEffect, useState } from 'react';
import { Check, RotateCcw, Sparkles } from 'lucide-react';
import type { GlassAccentId, MiniPlayerThemeId, ThemeMode, Track } from '../types/music';
import {
  APP_THEME_OPTIONS,
  getGlassAccentOption,
  getMiniPlayerThemeOption,
  GLASS_ACCENT_OPTIONS,
  MINI_PLAYER_THEME_OPTIONS,
} from '../utils/theme';
import {
  CUSTOM_ACCENT_SWATCHES,
  deriveAccentTokens,
  getReadableTextOnHex,
  isValidHexColor,
  type ArtworkStylePreset,
  type CornerRadiusPreset,
  type FontPreset,
  type SurfaceDepthPreset,
  type UiCustomization,
} from '../utils/customization';

interface AppearanceSettingsProps {
  activeTheme: ThemeMode;
  activeGlassAccent: GlassAccentId;
  activeMiniPlayerTheme: MiniPlayerThemeId;
  customization: UiCustomization;
  ambientRgb?: string;
  currentTrack?: Track | null;
  isPlaying?: boolean;
  showThemesCard: boolean;
  showMiniPlayerCard: boolean;
  showSurfaceCard: boolean;
  onChangeTheme: (theme: ThemeMode, glassAccent?: GlassAccentId) => void;
  onChangeMiniPlayerTheme: (theme: MiniPlayerThemeId) => void;
  onUpdateCustomization: (patch: Partial<UiCustomization>) => void;
  onUpdateMiniPlayerStyle: (patch: Partial<UiCustomization['miniPlayer']>) => void;
  onResetAppearance: () => void;
  canvasClipsEnabled?: boolean;
  onToggleCanvasClips?: (enabled: boolean) => void;
}

function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '1:42';
  const clamped = Math.floor(sec * 0.4);
  const mins = Math.floor(clamped / 60);
  const rem = clamped % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function NeutralSegmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  return (
    <div
      className="inline-flex shrink-0 flex-wrap items-center rounded-full border border-white/[0.08] bg-white/[0.03] p-0.5"
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={`cursor-pointer rounded-full px-3 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
              active
                ? 'bg-white/[0.14] text-[#FCFCFC]'
                : 'text-[#9696a4] hover:text-[#FCFCFC]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function SwitchRow({
  title,
  description,
  checked,
  onToggle,
}: {
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3.5">
      <div className="min-w-0">
        <p className="text-[13.5px] font-medium text-[#FCFCFC]">{title}</p>
        <p className="mt-0.5 text-[12px] leading-relaxed text-[#9696a4]">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        onClick={onToggle}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F06078]/60 ${
          checked ? 'bg-[#D01840]' : 'bg-white/[0.14]'
        }`}
      >
        <span
          className={`inline-block h-4.5 w-4.5 transform rounded-full bg-[#FCFCFC] transition-transform duration-150 ${
            checked ? 'translate-x-[22px]' : 'translate-x-[3px]'
          }`}
        />
      </button>
    </div>
  );
}

function RangeRow({
  id,
  label,
  value,
  valueLabel,
  min,
  max,
  step = 1,
  disabled = false,
  note,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  valueLabel: string;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  note?: string;
  onChange: (next: number) => void;
}) {
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <div className={`px-4 py-3.5 ${disabled ? 'opacity-45' : ''}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <label htmlFor={id} className="text-[13px] font-medium text-[#FCFCFC]">
            {label}
          </label>
          {note && <p className="mt-0.5 text-[11.5px] text-[#9696a4]">{note}</p>}
        </div>
        <span className="shrink-0 font-mono text-[12px] text-[#B8B8C0] tabular-nums">
          {valueLabel}
        </span>
      </div>
      <div className="relative flex h-5 items-center">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.1]">
          <div
            className="h-full rounded-full transition-[width] duration-75"
            style={{
              width: `${pct}%`,
              background:
                'linear-gradient(90deg, var(--vesper-accent-deep, #D01840), var(--vesper-accent, #F06078))',
            }}
          />
        </div>
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className={`vesper-range absolute inset-0 h-full w-full ${
            disabled ? 'cursor-not-allowed' : ''
          }`}
        />
      </div>
    </div>
  );
}

function SectionHeader({
  id,
  title,
  action,
}: {
  id?: string;
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-2.5 flex items-center justify-between gap-3">
      <h2 id={id} className="text-[13.5px] font-semibold tracking-tight text-[#FCFCFC]">
        {title}
      </h2>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function AppearanceSettings({
  activeTheme,
  activeGlassAccent,
  activeMiniPlayerTheme,
  customization,
  ambientRgb = '208, 24, 64',
  currentTrack = null,
  isPlaying = false,
  showThemesCard,
  showMiniPlayerCard,
  showSurfaceCard,
  onChangeTheme,
  onChangeMiniPlayerTheme,
  onUpdateCustomization,
  onUpdateMiniPlayerStyle,
  onResetAppearance,
  canvasClipsEnabled = true,
  onToggleCanvasClips,
}: AppearanceSettingsProps) {
  const glassMeta = getGlassAccentOption(activeGlassAccent);
  const miniThemeMeta = getMiniPlayerThemeOption(activeMiniPlayerTheme);
  const [hexDraft, setHexDraft] = useState(customization.customAccentHex);

  useEffect(() => {
    setHexDraft(customization.customAccentHex);
  }, [customization.customAccentHex]);

  const activeAccentHex =
    customization.accentMode === 'custom'
      ? customization.customAccentHex
      : activeTheme === 'glassy'
      ? glassMeta.accent
      : APP_THEME_OPTIONS.find((t) => t.id === activeTheme)?.accent ?? '#F06078';
  const activeAccentTokens = deriveAccentTokens(activeAccentHex);

  const mp = customization.miniPlayer;
  const blurDisabled =
    activeMiniPlayerTheme === 'clear' || activeMiniPlayerTheme === 'minimal';
  const borderDisabled = activeMiniPlayerTheme === 'minimal';
  const radiusClass =
    customization.cornerRadius === 'sharp'
      ? 'rounded-md'
      : customization.cornerRadius === 'soft'
      ? 'rounded-2xl'
      : customization.cornerRadius === 'pill'
      ? 'rounded-3xl'
      : 'rounded-xl';

  const previewBgStyle: React.CSSProperties = (() => {
    const alpha = Math.max(0.2, Math.min(1, mp.opacity / 100));
    const blur = `blur(${mp.blurPx}px)`;
    switch (activeMiniPlayerTheme) {
      case 'clear':
        return {
          background: 'transparent',
          backdropFilter: 'none',
          borderColor: mp.showBorderGlow ? 'rgba(255,255,255,0.28)' : 'transparent',
        };
      case 'glass':
        return {
          background: `rgba(14, 20, 34, ${(alpha * 0.44).toFixed(2)})`,
          backdropFilter: blur,
          borderColor: mp.showBorderGlow ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.08)',
        };
      case 'frosted':
        return {
          background: `rgba(12, 14, 22, ${(alpha * 0.68).toFixed(2)})`,
          backdropFilter: `blur(${Math.max(12, mp.blurPx)}px) saturate(160%)`,
          borderColor: mp.showBorderGlow ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.06)',
        };
      case 'tinted':
        return {
          background: `linear-gradient(155deg, rgba(${activeAccentTokens.rgb}, ${(alpha * 0.34).toFixed(2)}), rgba(10, 12, 20, ${(alpha * 0.7).toFixed(2)}))`,
          backdropFilter: blur,
          borderColor: mp.showBorderGlow
            ? `rgba(${activeAccentTokens.rgb}, 0.48)`
            : 'rgba(255,255,255,0.08)',
        };
      case 'ambient':
        return {
          background: `radial-gradient(ellipse at 20% 10%, rgba(${ambientRgb}, ${(alpha * 0.45).toFixed(2)}), transparent 65%), rgba(8, 10, 18, ${(alpha * 0.62).toFixed(2)})`,
          backdropFilter: blur,
          borderColor: mp.showBorderGlow ? `rgba(${ambientRgb}, 0.45)` : 'rgba(255,255,255,0.08)',
        };
      case 'minimal':
        return {
          background: `linear-gradient(180deg, rgba(0,0,0,${(alpha * 0.2).toFixed(2)}) 0%, rgba(0,0,0,${(alpha * 0.62).toFixed(2)}) 100%)`,
          backdropFilter: 'none',
          borderColor: 'transparent',
        };
      default:
        return {
          background: `rgba(7, 7, 9, ${Math.max(0.55, alpha).toFixed(2)})`,
          backdropFilter: mp.opacity < 98 ? blur : 'none',
          borderColor: mp.showBorderGlow ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)',
        };
    }
  })();

  const handleHexInput = (val: string) => {
    setHexDraft(val);
    const normalized = val.startsWith('#') ? val : `#${val}`;
    if (isValidHexColor(normalized)) {
      onUpdateCustomization({ accentMode: 'custom', customAccentHex: normalized.toUpperCase() });
    }
  };

  const previewTitle = currentTrack ? `${currentTrack.title} · ${currentTrack.artist}` : 'Midnight City · M83';
  const previewTime = currentTrack ? formatDuration(currentTrack.durationSec) : '1:42';
  const previewArtworkUrl = currentTrack?.artwork?.imageUrl;
  const previewBackdrop = previewArtworkUrl
    ? `linear-gradient(135deg, rgba(9, 9, 14, 0.56), rgba(9, 9, 14, 0.72)), url("${previewArtworkUrl.replace(/"/g, '\\"')}") center/cover no-repeat`
    : currentTrack?.artwork?.palette
    ? `radial-gradient(circle at 22% 20%, ${currentTrack.artwork.palette[0]}99 0%, transparent 58%), radial-gradient(circle at 80% 82%, ${currentTrack.artwork.palette[1]}88 0%, transparent 60%), linear-gradient(135deg, ${currentTrack.artwork.palette[2]}, #0b0d14 70%)`
    : `radial-gradient(circle at 18% 20%, rgba(${ambientRgb}, 0.55) 0%, transparent 55%), radial-gradient(circle at 82% 85%, rgba(${activeAccentTokens.rgb}, 0.42) 0%, transparent 58%), linear-gradient(135deg, #1b1530 0%, #0d1626 55%, #1d0e1a 100%)`;

  return (
    <div className="space-y-7">
      {/* ───────────── App Theme Gallery ───────────── */}
      {showThemesCard && (
        <section aria-labelledby="appearance-themes-heading">
          <SectionHeader
            id="appearance-themes-heading"
            title="Theme"
            action={
              <button
                type="button"
                onClick={onResetAppearance}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.02] px-2.5 py-1 text-[12px] font-medium whitespace-nowrap text-[#B8B8C0] transition-colors hover:border-white/[0.2] hover:text-[#FCFCFC]"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reset look</span>
              </button>
            }
          />

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {APP_THEME_OPTIONS.map((themeOpt) => {
              const selected = activeTheme === themeOpt.id;
              const previewAccent =
                themeOpt.id === 'glassy' ? glassMeta.accent : themeOpt.accent;
              const previewBg = themeOpt.isGlass
                ? `radial-gradient(circle at 18% 22%, rgba(${glassMeta.rgb}, 0.45) 0%, transparent 58%), radial-gradient(circle at 86% 78%, rgba(${glassMeta.secondaryRgb}, 0.42) 0%, transparent 60%), ${themeOpt.canvasBg}`
                : themeOpt.canvasBg;

              return (
                <button
                  key={themeOpt.id}
                  type="button"
                  data-testid={`theme-card-${themeOpt.id}`}
                  aria-pressed={selected}
                  onClick={() => onChangeTheme(themeOpt.id)}
                  className={`group flex cursor-pointer flex-col gap-2 rounded-xl border p-2.5 text-left transition-colors ${
                    selected
                      ? 'border-[#F06078]/65 bg-[#D01840]/10'
                      : 'border-white/[0.07] bg-[#0c0c10] hover:border-white/[0.16] hover:bg-white/[0.025]'
                  }`}
                >
                  <div
                    className="relative h-14 w-full overflow-hidden rounded-lg border p-1.5"
                    style={{
                      background: previewBg,
                      borderColor: themeOpt.borderColor,
                    }}
                  >
                    <div className="flex h-full gap-1.5">
                      <div
                        className="w-5 rounded-sm border border-white/[0.08]"
                        style={{ background: themeOpt.sidebarBg }}
                      />
                      <div className="flex flex-1 flex-col justify-between">
                        <div className="flex items-center gap-1">
                          <span className="h-1.5 w-8 rounded-full bg-white/[0.28]" />
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: previewAccent }}
                          />
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {[0, 1, 2].map((idx) => (
                            <span
                              key={idx}
                              className="h-5 rounded-sm border border-white/[0.06]"
                              style={{ background: themeOpt.cardBg }}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-[#FCFCFC]">
                        {themeOpt.label}
                      </p>
                      <p className="truncate text-[11px] text-[#9696a4]">
                        {themeOpt.id === 'glassy' ? glassMeta.label : themeOpt.tagline}
                      </p>
                    </div>
                    {selected && (
                      <span
                        className="flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full"
                        style={{
                          backgroundColor: themeOpt.id === 'graphite' ? '#E4E4E7' : previewAccent,
                          color:
                            themeOpt.id === 'graphite'
                              ? '#070709'
                              : getReadableTextOnHex(previewAccent),
                        }}
                      >
                        <Check className="h-2.5 w-2.5 stroke-[3]" aria-hidden="true" />
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Adaptive Accent Color Controls */}
          <div className="mt-4 overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d0d11]/90 divide-y divide-white/[0.06]">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">Accent color</p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  {customization.accentMode === 'theme'
                    ? 'Uses your active theme’s signature highlight.'
                    : customization.accentMode === 'custom'
                    ? 'Pick any custom color to tint active states across Vesper.'
                    : 'Adapts live to the colors of the track currently playing.'}
                </p>
              </div>
              <NeutralSegmented
                value={customization.accentMode}
                ariaLabel="Accent color source"
                options={[
                  { value: 'theme', label: 'Theme' },
                  { value: 'custom', label: 'Custom' },
                  { value: 'artwork', label: 'Match Cover' },
                ]}
                onChange={(mode) => onUpdateCustomization({ accentMode: mode })}
              />
            </div>

            {customization.accentMode === 'custom' && (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {CUSTOM_ACCENT_SWATCHES.map((swatch) => {
                    const active =
                      customization.customAccentHex.toUpperCase() === swatch.hex.toUpperCase();
                    return (
                      <button
                        key={swatch.hex}
                        type="button"
                        title={swatch.label}
                        aria-label={`Set custom accent to ${swatch.label}`}
                        aria-pressed={active}
                        onClick={() => {
                          setHexDraft(swatch.hex);
                          onUpdateCustomization({
                            accentMode: 'custom',
                            customAccentHex: swatch.hex,
                          });
                        }}
                        className={`h-6.5 w-6.5 cursor-pointer rounded-full border transition-transform hover:scale-110 ${
                          active ? 'border-white ring-2 ring-white/30' : 'border-white/20'
                        }`}
                        style={{ backgroundColor: swatch.hex }}
                      />
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="custom-accent-picker" className="sr-only">
                    Pick custom accent color
                  </label>
                  <input
                    id="custom-accent-picker"
                    type="color"
                    value={customization.customAccentHex}
                    onChange={(e) => handleHexInput(e.target.value)}
                    className="h-8 w-9 cursor-pointer rounded-md border border-white/[0.14] bg-transparent p-0.5"
                  />
                  <input
                    type="text"
                    value={hexDraft}
                    onChange={(e) => handleHexInput(e.target.value)}
                    aria-label="Custom accent hex value"
                    maxLength={7}
                    className="h-8 w-24 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 font-mono text-[12px] text-[#FCFCFC] focus:border-[#F06078]/60 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {customization.accentMode === 'artwork' && (
              <div className="flex items-center gap-3 px-4 py-3 text-[12px] text-[#B8B8C0]">
                <span
                  className="h-5 w-5 shrink-0 rounded-full border border-white/25"
                  style={{ backgroundColor: `rgb(${ambientRgb})` }}
                  aria-hidden="true"
                />
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#F06078]" aria-hidden="true" />
                <span>
                  {currentTrack
                    ? `Matched live to “${currentTrack.title}”.`
                    : 'Play any song with album art to see its live color sample.'}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-[#FCFCFC]">
                  {activeTheme === 'glassy' ? 'Glassy aurora tint' : 'Try Glassy tints'}
                </p>
                <p className="text-[11.5px] text-[#9696a4]">
                  {activeTheme === 'glassy'
                    ? 'Color refracting through translucent Glassy panels.'
                    : 'Select any tint to jump into Glassy mode.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {GLASS_ACCENT_OPTIONS.map((opt) => {
                  const selected = activeTheme === 'glassy' && activeGlassAccent === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={selected}
                      title={`Glassy · ${opt.label}`}
                      onClick={() => onChangeTheme('glassy', opt.id)}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                        selected
                          ? 'border-white/[0.3] bg-white/[0.12] text-[#FCFCFC]'
                          : 'border-white/[0.08] bg-white/[0.02] text-[#9696a4] hover:border-white/[0.2] hover:text-[#FCFCFC]'
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white/25"
                        style={{
                          background: `linear-gradient(135deg, ${opt.soft}, ${opt.accent} 55%, ${opt.deep})`,
                        }}
                        aria-hidden="true"
                      />
                      <span className="whitespace-nowrap">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ───────────── Mini Player Studio ───────────── */}
      {showMiniPlayerCard && (
        <section aria-labelledby="appearance-miniplayer-heading">
          <SectionHeader
            id="appearance-miniplayer-heading"
            title="Mini Player"
            action={
              <span className="text-[12px] text-[#9696a4]">
                {miniThemeMeta.label}
                {currentTrack && isPlaying ? ' · Live track' : ''}
              </span>
            }
          />

          <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d0d11]/90 divide-y divide-white/[0.06]">
            {/* Adaptive Live Preview */}
            <div className="p-4">
              <div
                className={`relative overflow-hidden border border-white/[0.08] p-4 sm:p-5 ${radiusClass}`}
                style={{ background: previewBackdrop }}
              >
                <div
                  className={`mx-auto max-w-[332px] overflow-hidden border p-4 transition-all duration-200 ${radiusClass} ${
                    mp.lyricAlign === 'center' ? 'text-center' : 'text-left'
                  }`}
                  style={previewBgStyle}
                >
                  <div className="mb-3 flex items-center justify-between gap-2 text-[11px] text-white/75">
                    <span className="truncate font-medium">{previewTitle}</span>
                    <span className="shrink-0 font-mono text-[10px] text-white/60 tabular-nums">
                      {previewTime}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <p
                      className="font-display font-bold leading-tight text-[#FCFCFC]"
                      style={{
                        fontSize: `${Math.round(17.5 * (mp.lyricScale / 100))}px`,
                        textShadow: '0 2px 10px rgba(0,0,0,0.55)',
                      }}
                    >
                      {currentTrack ? currentTrack.title : 'Waiting in a car'}
                    </p>
                    <p
                      className="font-medium leading-tight text-white/65"
                      style={{ fontSize: `${Math.round(13.5 * (mp.lyricScale / 100))}px` }}
                    >
                      {currentTrack ? currentTrack.artist : 'Waiting for a ride in the dark'}
                    </p>
                    <p
                      className="font-medium leading-tight text-white/40"
                      style={{ fontSize: `${Math.round(12.5 * (mp.lyricScale / 100))}px` }}
                    >
                      {currentTrack?.album && currentTrack.album !== currentTrack.title
                        ? currentTrack.album
                        : 'The night city grows'}
                    </p>
                  </div>
                  <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-white/15">
                    <div
                      className="h-full w-2/5 rounded-full"
                      style={{ backgroundColor: activeAccentHex }}
                    />
                  </div>
                </div>
                <p className="mt-2.5 text-center text-[11px] text-white/70">
                  {miniThemeMeta.description}
                </p>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {MINI_PLAYER_THEME_OPTIONS.map((opt) => {
                  const selected = activeMiniPlayerTheme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`mini-theme-${opt.id}`}
                      aria-pressed={selected}
                      onClick={() => onChangeMiniPlayerTheme(opt.id)}
                      className={`cursor-pointer rounded-full border px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors ${
                        selected
                          ? 'border-[#F06078]/60 bg-[#D01840]/12 text-[#FCFCFC]'
                          : 'border-white/[0.08] bg-white/[0.02] text-[#9696a4] hover:border-white/[0.2] hover:text-[#FCFCFC]'
                      }`}
                    >
                      {opt.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 divide-y divide-white/[0.06] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              <RangeRow
                id="mini-opacity-slider"
                label="Background opacity"
                value={mp.opacity}
                valueLabel={`${mp.opacity}%`}
                min={30}
                max={100}
                onChange={(opacity) => onUpdateMiniPlayerStyle({ opacity })}
              />
              <RangeRow
                id="mini-blur-slider"
                label="Glass blur"
                value={mp.blurPx}
                valueLabel={blurDisabled ? 'Off' : `${mp.blurPx}px`}
                min={0}
                max={28}
                disabled={blurDisabled}
                note={blurDisabled ? `Not used by ${miniThemeMeta.shortLabel} surface.` : undefined}
                onChange={(blurPx) => onUpdateMiniPlayerStyle({ blurPx })}
              />
            </div>

            <div className="grid grid-cols-1 items-center divide-y divide-white/[0.06] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              <RangeRow
                id="mini-lyric-scale-slider"
                label="Lyrics text size"
                value={mp.lyricScale}
                valueLabel={`${mp.lyricScale}%`}
                min={85}
                max={130}
                step={5}
                onChange={(lyricScale) => onUpdateMiniPlayerStyle({ lyricScale })}
              />
              <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                <div>
                  <p className="text-[13px] font-medium text-[#FCFCFC]">Lyrics alignment</p>
                  <p className="text-[11.5px] text-[#9696a4]">Align lines inside window</p>
                </div>
                <NeutralSegmented
                  value={mp.lyricAlign}
                  ariaLabel="Mini player lyrics alignment"
                  options={[
                    { value: 'left', label: 'Left' },
                    { value: 'center', label: 'Center' },
                  ]}
                  onChange={(lyricAlign) => onUpdateMiniPlayerStyle({ lyricAlign })}
                />
              </div>
            </div>

            <SwitchRow
              title="Ambient artwork glow"
              description="Wash the mini player gently with colors extracted from the current cover."
              checked={mp.showAmbientGlow}
              onToggle={() => onUpdateMiniPlayerStyle({ showAmbientGlow: !mp.showAmbientGlow })}
            />
            {!borderDisabled && (
              <SwitchRow
                title="Rim border sheen"
                description="Show a crisp translucent edge around the floating mini player window."
                checked={mp.showBorderGlow}
                onToggle={() => onUpdateMiniPlayerStyle({ showBorderGlow: !mp.showBorderGlow })}
              />
            )}
          </div>
        </section>
      )}

      {/* ───────────── Typography, Surfaces & Motion ───────────── */}
      {showSurfaceCard && (
        <section aria-labelledby="appearance-surface-heading">
          <SectionHeader id="appearance-surface-heading" title="Typography & Surfaces" />

          <div className="vesper-settings-card overflow-hidden rounded-xl border border-white/[0.07] bg-[#0c0c10] divide-y divide-white/[0.06]">
            {/* Live Typography, Radius, Artwork & Accent Preview */}
            <div className="p-4" data-testid="surface-live-preview">
              <div
                className={`flex flex-wrap items-center justify-between gap-3.5 border border-white/[0.07] bg-white/[0.025] p-3.5 transition-all ${radiusClass} ${
                  customization.surfaceDepth === 'flat'
                    ? 'shadow-none'
                    : customization.surfaceDepth === 'elevated'
                    ? 'shadow-[0_14px_32px_-16px_rgba(0,0,0,0.9)]'
                    : 'shadow-[0_6px_18px_-12px_rgba(0,0,0,0.7)]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className="vesper-mini-art relative h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-white/[0.1]"
                    style={{
                      background: previewArtworkUrl
                        ? `url("${previewArtworkUrl.replace(/"/g, '\\"')}") center/cover no-repeat`
                        : `radial-gradient(circle at 24% 24%, rgba(${ambientRgb}, 0.7), transparent 65%), linear-gradient(135deg, ${activeAccentHex}44, #14141d)`,
                    }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="font-display truncate text-[14.5px] font-semibold leading-tight text-[#FCFCFC]">
                      {currentTrack ? currentTrack.title : 'After Hours'}
                    </p>
                    <p className="mt-0.5 truncate text-[12px] text-[#9696a4]">
                      {currentTrack
                        ? `${currentTrack.artist} · Preview`
                        : 'Sample heading, artwork corners & font scale'}
                    </p>
                  </div>
                </div>
                <span
                  aria-hidden="true"
                  className="shrink-0 rounded-full px-3.5 py-1.5 text-[12px] font-semibold whitespace-nowrap"
                  style={{
                    backgroundColor: activeAccentHex,
                    color: activeAccentTokens.onAccent,
                    borderRadius:
                      customization.cornerRadius === 'sharp'
                        ? '4px'
                        : customization.cornerRadius === 'rounded'
                        ? '8px'
                        : '999px',
                  }}
                >
                  Sample
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div>
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">Heading font</p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Change the personality of titles and headings across Vesper.
                </p>
              </div>
              <NeutralSegmented<FontPreset>
                value={customization.fontPreset}
                ariaLabel="Heading font style"
                options={[
                  { value: 'modern', label: 'Modern' },
                  { value: 'editorial', label: 'Editorial' },
                  { value: 'clean', label: 'System' },
                  { value: 'mono', label: 'Mono' },
                ]}
                onChange={(fontPreset) => onUpdateCustomization({ fontPreset })}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div>
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">Corner radius</p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Sharp studio edges, balanced rounded corners, or softer curves.
                </p>
              </div>
              <NeutralSegmented<CornerRadiusPreset>
                value={customization.cornerRadius}
                ariaLabel="Corner radius"
                options={[
                  { value: 'sharp', label: 'Sharp' },
                  { value: 'rounded', label: 'Rounded' },
                  { value: 'soft', label: 'Soft' },
                  { value: 'pill', label: 'Plush' },
                ]}
                onChange={(cornerRadius) => onUpdateCustomization({ cornerRadius })}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div>
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">Surface depth</p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Control how elevated cards and panels feel above the background.
                </p>
              </div>
              <NeutralSegmented<SurfaceDepthPreset>
                value={customization.surfaceDepth}
                ariaLabel="Surface depth"
                options={[
                  { value: 'flat', label: 'Flat' },
                  { value: 'layered', label: 'Layered' },
                  { value: 'elevated', label: 'Elevated' },
                ]}
                onChange={(surfaceDepth) => onUpdateCustomization({ surfaceDepth })}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
              <div>
                <p className="text-[13.5px] font-medium text-[#FCFCFC]">Album artwork corners</p>
                <p className="mt-0.5 text-[12px] text-[#9696a4]">
                  Frame album covers crisp square, gently rounded, or soft.
                </p>
              </div>
              <NeutralSegmented<ArtworkStylePreset>
                value={customization.artworkStyle}
                ariaLabel="Album artwork corners"
                options={[
                  { value: 'square', label: 'Square' },
                  { value: 'rounded', label: 'Rounded' },
                  { value: 'soft', label: 'Soft' },
                ]}
                onChange={(artworkStyle) => onUpdateCustomization({ artworkStyle })}
              />
            </div>

            <RangeRow
              id="font-scale-slider"
              label="Font size"
              note="Scale text comfortably across views, lists, and settings."
              value={customization.fontScale}
              valueLabel={`${customization.fontScale}%`}
              min={90}
              max={115}
              step={5}
              onChange={(fontScale) => onUpdateCustomization({ fontScale })}
            />

            <div className="grid grid-cols-1 divide-y divide-white/[0.06] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              <RangeRow
                id="ambient-glow-slider"
                label="Ambient glow"
                value={customization.ambientGlowIntensity}
                valueLabel={`${customization.ambientGlowIntensity}%`}
                min={0}
                max={100}
                step={5}
                onChange={(ambientGlowIntensity) => onUpdateCustomization({ ambientGlowIntensity })}
              />
              <RangeRow
                id="glass-blur-slider"
                label="UI blur"
                value={customization.glassBlurIntensity}
                valueLabel={`${customization.glassBlurIntensity}%`}
                min={0}
                max={100}
                step={5}
                onChange={(glassBlurIntensity) => onUpdateCustomization({ glassBlurIntensity })}
              />
            </div>

            {onToggleCanvasClips && (
              <SwitchRow
                title="Now Playing clips"
                description="Show looping motion artwork or short music clips behind the current track."
                checked={canvasClipsEnabled}
                onToggle={() => onToggleCanvasClips(!canvasClipsEnabled)}
              />
            )}
            <SwitchRow
              title="Ambient player edge line"
              description="Subtle color-matched glow line along the player bar edge while playing."
              checked={customization.showAmbientEdgeLine}
              onToggle={() =>
                onUpdateCustomization({ showAmbientEdgeLine: !customization.showAmbientEdgeLine })
              }
            />
            <SwitchRow
              title="Reduce animations"
              description="Minimize transitions and motion across Vesper for instant response."
              checked={customization.reduceMotion}
              onToggle={() => onUpdateCustomization({ reduceMotion: !customization.reduceMotion })}
            />
          </div>
        </section>
      )}
    </div>
  );
}
