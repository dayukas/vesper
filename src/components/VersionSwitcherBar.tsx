import { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Check, RefreshCw, RotateCcw, X } from 'lucide-react';
import type { GlassAccentId, MiniPlayerThemeId, ThemeMode } from '../types/music';
import { APP_THEME_OPTIONS, getGlassAccentOption } from '../utils/theme';
import {
  doesPresetMatchState,
  type SavedUserPreset,
  type UiCustomization,
} from '../utils/customization';

interface VersionSwitcherBarProps {
  activeTheme: ThemeMode;
  activeGlassAccent: GlassAccentId;
  activeMiniPlayerTheme: MiniPlayerThemeId;
  customization: UiCustomization;
  savedPresets: SavedUserPreset[];
  activePresetId: string | null;
  onSaveNewVersion: (name: string) => void;
  onUpdateActiveVersion: () => void;
  onApplyVersion: (preset: SavedUserPreset) => void;
}

function getPresetSwatchHex(preset: {
  theme: ThemeMode;
  glassAccent: GlassAccentId;
  customization: UiCustomization;
}): { bg: string; accent: string } {
  const themeOpt = APP_THEME_OPTIONS.find((t) => t.id === preset.theme) ?? APP_THEME_OPTIONS[0];
  const accent =
    preset.customization.accentMode === 'custom'
      ? preset.customization.customAccentHex
      : preset.theme === 'glassy'
      ? getGlassAccentOption(preset.glassAccent).accent
      : themeOpt.accent;
  return { bg: themeOpt.canvasBg, accent };
}

export function VersionSwitcherBar({
  activeTheme,
  activeGlassAccent,
  activeMiniPlayerTheme,
  customization,
  savedPresets,
  activePresetId,
  onSaveNewVersion,
  onUpdateActiveVersion,
  onApplyVersion,
}: VersionSwitcherBarProps) {
  const [isNaming, setIsNaming] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const currentSnapshot = {
    theme: activeTheme,
    glassAccent: activeGlassAccent,
    miniPlayerTheme: activeMiniPlayerTheme,
    customization,
  };

  const activePreset = activePresetId
    ? savedPresets.find((p) => p.id === activePresetId) ?? null
    : null;
  const isDirty = activePreset ? !doesPresetMatchState(activePreset, currentSnapshot) : false;

  const flash = (msg: string) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    setFeedback(msg);
    feedbackTimerRef.current = window.setTimeout(() => {
      feedbackTimerRef.current = null;
      setFeedback(null);
    }, 2200);
  };

  const handleSubmitNew = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nameDraft.trim();
    if (!clean) return;
    onSaveNewVersion(clean);
    setNameDraft('');
    setIsNaming(false);
    flash(`Saved “${clean}”`);
  };

  const handleOverwrite = () => {
    if (!activePreset) return;
    onUpdateActiveVersion();
    flash(`Updated “${activePreset.name}”`);
  };

  const handleRevert = () => {
    if (!activePreset) return;
    onApplyVersion(activePreset);
    flash(`Reverted to “${activePreset.name}”`);
  };

  const handleSelectPill = (preset: SavedUserPreset) => {
    onApplyVersion(preset);
    flash(`Switched to “${preset.name}”`);
  };

  const currentSwatch = getPresetSwatchHex(currentSnapshot);

  return (
    <div
      data-testid="version-switcher-bar"
      className="mb-6 overflow-hidden rounded-xl border border-white/[0.08] bg-[#0c0c10]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.12]"
            style={{
              background: `linear-gradient(135deg, ${currentSwatch.bg} 45%, ${currentSwatch.accent} 100%)`,
            }}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-[13px] font-semibold text-[#FCFCFC]">
                {activePreset ? activePreset.name : 'Current look'}
              </p>
              <span className="text-[11.5px] text-[#8d8d9d]">
                {activePreset
                  ? isDirty
                    ? 'Unsaved changes'
                    : feedback ?? 'Saved'
                  : feedback ??
                    (savedPresets.length > 0 ? 'Custom' : 'Save your look & layout')}
              </span>
            </div>
          </div>
        </div>

        {!isNaming && (
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {activePreset && isDirty && (
              <>
                <button
                  type="button"
                  data-testid="version-revert-btn"
                  onClick={handleRevert}
                  title="Discard unsaved tweaks and restore saved version"
                  className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.02] px-2.5 text-[12px] font-medium whitespace-nowrap text-[#B8B8C0] transition-colors hover:border-white/[0.2] hover:text-[#FCFCFC]"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  <span>Revert</span>
                </button>
                <button
                  type="button"
                  data-testid="version-update-btn"
                  onClick={handleOverwrite}
                  className="inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-lg bg-[#D01840] px-2.5 text-[12px] font-medium whitespace-nowrap text-[#FCFCFC] transition-colors hover:bg-[#e1244d]"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>Update</span>
                </button>
              </>
            )}
            <button
              type="button"
              data-testid="version-save-new-trigger"
              onClick={() => setIsNaming(true)}
              className="inline-flex h-7.5 cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-2.5 text-[12px] font-medium whitespace-nowrap text-[#FCFCFC] transition-colors hover:bg-white/[0.1]"
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-[#b8b8c8]" aria-hidden="true" />
              <span>{activePreset ? 'Save as new' : 'Save version'}</span>
            </button>
          </div>
        )}
      </div>

      {isNaming && (
        <form
          onSubmit={handleSubmitNew}
          className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] bg-white/[0.015] px-4 py-2.5"
        >
          <input
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            maxLength={36}
            autoFocus
            placeholder="Name your version (e.g. Late Night Vinyl)…"
            aria-label="New version name"
            data-testid="version-name-input"
            className="h-8 min-w-[190px] flex-1 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 text-[12.5px] text-[#FCFCFC] placeholder-[#7f7f90] focus:border-[#F06078]/65 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!nameDraft.trim()}
            data-testid="version-name-submit"
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#D01840] px-3 text-[12px] font-medium whitespace-nowrap text-[#FCFCFC] transition-colors hover:bg-[#e1244d] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Save</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setIsNaming(false);
              setNameDraft('');
            }}
            aria-label="Cancel saving version"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#9696a4] transition-colors hover:bg-white/[0.08] hover:text-[#FCFCFC]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </form>
      )}

      {savedPresets.length > 0 && (
        <div
          className="flex items-center gap-1.5 overflow-x-auto border-t border-white/[0.06] px-4 py-2"
          role="tablist"
          aria-label="Your saved versions"
        >
          {savedPresets.map((sp) => {
            const selected = sp.id === activePresetId;
            const sw = getPresetSwatchHex(sp);
            return (
              <button
                key={sp.id}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`quick-version-${sp.id}`}
                onClick={() => handleSelectPill(sp)}
                className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                  selected
                    ? 'border-[#F06078]/55 bg-[#D01840]/14 text-[#FCFCFC]'
                    : 'border-white/[0.07] bg-white/[0.025] text-[#a0a0b0] hover:border-white/[0.18] hover:text-[#FCFCFC]'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/20"
                  style={{
                    background: `linear-gradient(135deg, ${sw.bg} 35%, ${sw.accent} 100%)`,
                  }}
                  aria-hidden="true"
                />
                <span className="max-w-[140px] truncate">{sp.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
